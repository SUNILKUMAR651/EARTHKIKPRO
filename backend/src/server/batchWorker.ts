import '../lib/loadEnv.ts';
import crypto from 'node:crypto';
import type { Response } from 'express';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  batches,
  notifications,
  processingAttempts,
  processingJobs,
  promptTemplates,
  questions,
  usageRecords,
} from '../db/schema.ts';
import { AIProviderError, solveMCQChunkWithAI, solveMCQWithAI, type SolvedMCQOutput } from './aiService.ts';
import { splitIntoChunks } from '../utils/mcqParser.ts';
import { isRetryableRateLimitCode } from '../utils/mcqAccuracy.ts';

interface ActiveWorkerState {
  paused: boolean;
  cancelled: boolean;
  running: boolean;
}

const activeWorkers = new Map<number, ActiveWorkerState>();
const sseClients = new Map<number, Set<Response>>();

export function getWorkerQueueStats() {
  let runningCount = 0;
  let pausedCount = 0;
  for (const state of activeWorkers.values()) {
    if (state.running) runningCount++;
    if (state.paused) pausedCount++;
  }
  return {
    activeWorkers: runningCount,
    pausedWorkers: pausedCount,
    trackedBatches: activeWorkers.size,
  };
}

export function subscribeBatchSSE(batchId: number, res: Response) {
  let set = sseClients.get(batchId);
  if (!set) {
    set = new Set();
    sseClients.set(batchId, set);
  }
  set.add(res);
  res.on('close', () => {
    set?.delete(res);
    if (set && set.size === 0) sseClients.delete(batchId);
  });
}

function broadcastBatchUpdate(batchId: number, payload: Record<string, unknown>) {
  const clients = sseClients.get(batchId);
  if (!clients || clients.size === 0) return;
  const serialized = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(serialized);
    } catch {
      clients.delete(client);
    }
  }
}

export async function recalculateBatchStats(batchId: number) {
  const rows = await db
    .select({
      processingStatus: questions.processingStatus,
      reviewStatus: questions.reviewStatus,
      processingTimeMs: questions.processingTimeMs,
      retryAttempts: questions.retryAttempts,
    })
    .from(questions)
    .where(eq(questions.batchId, batchId));

  const total = rows.length;
  let completed = 0;
  let failed = 0;
  let review = 0;
  let pendingOrActive = 0;
  let totalMs = 0;
  let timedCount = 0;
  let totalRetries = 0;

  for (const r of rows) {
    totalRetries += Math.max(0, r.retryAttempts - 1);
    if (r.processingTimeMs > 0) {
      totalMs += r.processingTimeMs;
      timedCount++;
    }
    if (r.processingStatus === 'completed') {
      completed++;
    } else if (r.processingStatus === 'needs_review') {
      completed++;
      review++;
    } else if (r.processingStatus === 'failed') {
      failed++;
    } else if (
      r.processingStatus === 'pending' ||
      r.processingStatus === 'queued' ||
      r.processingStatus === 'processing' ||
      r.processingStatus === 'retrying'
    ) {
      pendingOrActive++;
    }
  }

  const usageRows = await db
    .select({ cost: usageRecords.estimatedCostUsd })
    .from(usageRecords)
    .where(eq(usageRecords.batchId, batchId));
  const estimatedCostUsd = Number(
    usageRows.reduce((sum, u) => sum + (u.cost || 0), 0).toFixed(6),
  );

  const avgProcessingMs = timedCount > 0 ? Math.round(totalMs / timedCount) : 0;

  const [updated] = await db
    .update(batches)
    .set({
      totalQuestions: total,
      completedQuestions: completed,
      failedQuestions: failed,
      reviewQuestions: review,
      retryCount: totalRetries,
      estimatedCostUsd,
      avgProcessingMs,
      updatedAt: new Date(),
    })
    .where(eq(batches.id, batchId))
    .returning();

  broadcastBatchUpdate(batchId, {
    type: 'stats',
    batch: updated,
    pendingQuestions: pendingOrActive,
  });

  return { updated, pendingOrActive, completed, failed, review, total };
}

export function pauseBatchWorker(batchId: number) {
  const state = activeWorkers.get(batchId);
  if (state) state.paused = true;
}

export function cancelBatchWorker(batchId: number) {
  const state = activeWorkers.get(batchId);
  if (state) {
    state.cancelled = true;
    state.paused = false;
  }
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function enqueueBatchProcessing(params: {
  batchId: number;
  organizationId: number;
  userId: number;
  onlyFailed?: boolean;
  concurrency?: number;
  forceRestart?: boolean;
}) {
  const {
    batchId,
    organizationId,
    userId,
    onlyFailed = false,
    concurrency = 2,
    forceRestart = false,
  } = params;

  const existing = activeWorkers.get(batchId);
  if (existing && existing.running && !existing.cancelled) {
    if (forceRestart) {
      existing.cancelled = true;
      existing.paused = false;
      activeWorkers.delete(batchId);
    } else if (existing.paused) {
      existing.paused = false;
      await db
        .update(batches)
        .set({ status: 'processing', updatedAt: new Date() })
        .where(eq(batches.id, batchId));
      return { resumed: true };
    } else {
      return { alreadyRunning: true };
    }
  }

  const targetStatuses = onlyFailed
    ? ['failed']
    : ['pending', 'queued', 'failed', 'processing', 'retrying'];
  const queuedQuestions = await db
    .select()
    .from(questions)
    .where(and(eq(questions.batchId, batchId), inArray(questions.processingStatus, targetStatuses)))
    .orderBy(asc(questions.sequenceIndex));

  if (queuedQuestions.length === 0) {
    await recalculateBatchStats(batchId);
    return { queuedCount: 0 };
  }

  // Mark target questions as queued (idempotent — never resets completed questions!)
  await db
    .update(questions)
    .set({ processingStatus: 'queued', lastError: null, updatedAt: new Date() })
    .where(
      and(
        eq(questions.batchId, batchId),
        inArray(
          questions.id,
          queuedQuestions.map((q) => q.id),
        ),
      ),
    );

  const effectiveConcurrency = Math.min(Math.max(concurrency, 1), 10);
  const idempotencyKey = `${batchId}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const [job] = await db
    .insert(processingJobs)
    .values({
      batchId,
      organizationId,
      idempotencyKey,
      status: 'running',
      concurrency: effectiveConcurrency,
      startedAt: new Date(),
    })
    .returning();

  await db
    .update(batches)
    .set({
      status: 'processing',
      startedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(batches.id, batchId));

  const state: ActiveWorkerState = { paused: false, cancelled: false, running: true };
  activeWorkers.set(batchId, state);

  // Fire-and-forget persistent background worker loop detached from HTTP response
  void runWorkerLoop({
    batchId,
    jobId: job.id,
    organizationId,
    userId,
    questionIds: queuedQuestions.map((q) => q.id),
    concurrency: effectiveConcurrency,
    state,
  });

  return { queuedCount: queuedQuestions.length, jobId: job.id };
}

export async function recoverInterruptedBatches() {
  try {
    const interrupted = await db
      .select()
      .from(batches)
      .where(inArray(batches.status, ['processing', 'queued']));

    for (const batch of interrupted) {
      if (activeWorkers.has(batch.id) || batch.createdBy === null) continue;
      await enqueueBatchProcessing({
        batchId: batch.id,
        organizationId: batch.organizationId,
        userId: batch.createdBy,
        concurrency: 2,
      });
    }
  } catch (err) {
    console.error('Interrupted batch recovery warning:', err);
  }
}

async function persistSolvedQuestion(params: {
  question: typeof questions.$inferSelect;
  batchId: number;
  organizationId: number;
  userId: number;
  result: SolvedMCQOutput;
  durationMs: number;
  attempt: number;
}) {
  const { question, batchId, organizationId, userId, result, durationMs, attempt } = params;
  const mergedWarnings = Array.from(
    new Set([...(question.validationWarningsJson || []), ...result.validationWarnings]),
  );

  const finalProcessingStatus = result.needsReview ? 'needs_review' : 'completed';
  const finalReviewStatus = result.needsReview ? 'needs_review' : 'pending';

  await db
    .update(questions)
    .set({
      formattedText: result.formattedText,
      formattedOptionsJson: result.formattedOptions,
      correctOption: result.correctOption,
      correctAnswerText: result.correctAnswerText,
      explanation: result.explanation,
      detectedSubject: result.detectedSubject,
      topic: result.topic,
      difficulty: result.difficulty,
      detectedLanguage: result.detectedLanguage,
      validationWarningsJson: mergedWarnings,
      sourceReferencesJson: result.sourceReferences,
      processingStatus: finalProcessingStatus,
      reviewStatus: finalReviewStatus,
      retryAttempts: attempt,
      lastError: null,
      processingTimeMs: durationMs,
      tokenCount: result.promptTokens + result.completionTokens,
      updatedAt: new Date(),
    })
    .where(eq(questions.id, question.id));

  await db.insert(processingAttempts).values({
    questionId: question.id,
    batchId,
    attemptNumber: attempt,
    providerSlug: result.providerUsed,
    modelId: result.modelUsed,
    status: 'success',
    durationMs,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    estimatedCostUsd: result.estimatedCostUsd,
  });

  await db.insert(usageRecords).values({
    organizationId,
    userId,
    batchId,
    providerSlug: result.providerUsed,
    modelId: result.modelUsed,
    requestCount: 1,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    totalTokens: result.promptTokens + result.completionTokens,
    estimatedCostUsd: result.estimatedCostUsd,
  });
}

async function solveSingleWithFallback(params: {
  question: typeof questions.$inferSelect;
  batch: typeof batches.$inferSelect;
  promptContent?: string;
  organizationId: number;
  userId: number;
  state: ActiveWorkerState;
  startAttempt?: number;
}) {
  const { question, batch, promptContent, organizationId, userId, state, startAttempt = 1 } = params;
  const maxAttempts = 5;
  let solved = false;
  let lastErrMessage = '';
  let lastAttempt = startAttempt;
  let disableAlternateModel = false;

  for (let attempt = startAttempt; attempt <= maxAttempts; attempt++) {
    lastAttempt = attempt;
    if (state.cancelled) break;
    const startedAt = Date.now();
    try {
      const normalizedProvider = (batch.aiProvider || 'gemini').trim().toLowerCase() || 'gemini';
      // Alternate Gemini models across retries to leverage independent RPM quotas
      const alternateModel =
        batch.aiModel === 'gemini-3.5-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
      const effectiveModelId =
        normalizedProvider === 'gemini' && !disableAlternateModel && attempt % 2 === 0
          ? alternateModel
          : batch.aiModel;

      const result = await solveMCQWithAI({
        originalNumber: question.originalNumber,
        originalText: question.originalText,
        options: question.originalOptionsJson || [],
        subject: batch.subject,
        solutionLength: batch.solutionLength,
        outputLanguage: batch.outputLanguage,
        answerFormat: batch.answerFormat,
        optionFormat: batch.optionFormat,
        mathNotation: batch.mathNotation,
        sourceCitationRequired: batch.sourceCitationRequired,
        providerSlug: normalizedProvider,
        modelId: effectiveModelId,
        promptTemplateContent: promptContent,
      });

      const durationMs = Date.now() - startedAt;
      await persistSolvedQuestion({
        question,
        batchId: batch.id,
        organizationId,
        userId,
        result,
        durationMs,
        attempt,
      });
      solved = true;
      break;
    } catch (err) {
      const durationMs = Date.now() - startedAt;
      const aiErr =
        err instanceof AIProviderError
          ? err
          : new AIProviderError('unknown', err instanceof Error ? err.message : 'Processing failed', false);

      lastErrMessage = aiErr.message;

      await db.insert(processingAttempts).values({
        questionId: question.id,
        batchId: batch.id,
        attemptNumber: attempt,
        providerSlug: batch.aiProvider,
        modelId: batch.aiModel,
        status: aiErr.retryable ? 'retryable_error' : 'permanent_error',
        errorType: aiErr.code,
        errorMessage: aiErr.message,
        durationMs,
      });

      if (aiErr.code === 'unsupported_model' && !disableAlternateModel && attempt < maxAttempts && !state.cancelled) {
        disableAlternateModel = true;
        continue;
      }

      if (aiErr.retryable && attempt < maxAttempts && !state.cancelled) {
        await db
          .update(questions)
          .set({
            processingStatus: 'retrying',
            retryAttempts: attempt,
            lastError: aiErr.message,
            updatedAt: new Date(),
          })
          .where(eq(questions.id, question.id));

        const baseDelay = isRetryableRateLimitCode(aiErr.code)
          ? Math.min(4000 * Math.pow(2, attempt - 1), 24000)
          : Math.min(1200 * Math.pow(2, attempt - 1), 6000);
        const jitter = Math.floor(Math.random() * 800);
        await sleep(baseDelay + jitter);
        continue;
      }
      break;
    }
  }

  if (!solved && !state.cancelled) {
    await db
      .update(questions)
      .set({
        processingStatus: 'failed',
        retryAttempts: lastAttempt,
        lastError: lastErrMessage || 'Question failed after maximum retry attempts.',
        updatedAt: new Date(),
      })
      .where(eq(questions.id, question.id));
  }
}

async function runWorkerLoop(params: {
  batchId: number;
  jobId: number;
  organizationId: number;
  userId: number;
  questionIds: number[];
  concurrency: number;
  state: ActiveWorkerState;
}) {
  const { batchId, jobId, organizationId, userId, questionIds, concurrency, state } = params;

  try {
    const [batch] = await db.select().from(batches).where(eq(batches.id, batchId)).limit(1);
    if (!batch) return;

    let promptContent: string | undefined;
    if (batch.promptTemplateId) {
      const [tpl] = await db
        .select()
        .from(promptTemplates)
        .where(eq(promptTemplates.id, batch.promptTemplateId))
        .limit(1);
      promptContent = tpl?.content;
    }

    const normalizedProvider = (batch.aiProvider || 'gemini').trim().toLowerCase() || 'gemini';
    const providerEnvKey = (process.env[`${normalizedProvider.toUpperCase()}_API_KEY`] || '').trim();
    // Pack 3 MCQs per Gemini API call — optimal accuracy, zero truncation, and low RPM failures
    const useChunking = normalizedProvider === 'gemini' || !providerEnvKey;
    const chunkSize = useChunking ? 3 : 1;
    const chunks = splitIntoChunks(questionIds, chunkSize);

    // Keep chunked concurrency rate-limit-safe (max 2 simultaneous 3-question waves = 6 Qs in flight)
    const workerCount = useChunking
      ? Math.min(Math.max(1, concurrency), 2, chunks.length)
      : Math.min(Math.max(1, concurrency), chunks.length);

    let chunkCursor = 0;
    let completedCountSoFar = 0;
    let sharedCooldownUntil = 0;

    const waitForSharedCooldown = async () => {
      while (Date.now() < sharedCooldownUntil && !state.cancelled) {
        await sleep(Math.min(500, sharedCooldownUntil - Date.now()));
      }
    };

    const workerTask = async (workerIdx: number) => {
      // Gently stagger initial worker launches to avoid burst 429s on millisecond 0
      if (workerIdx > 0) {
        await sleep(workerIdx * 450);
      }

      while (chunkCursor < chunks.length) {
        if (state.cancelled) break;

        while (state.paused && !state.cancelled) {
          await sleep(300);
        }
        if (state.cancelled) break;

        await waitForSharedCooldown();
        if (state.cancelled) break;

        const currentChunkIds = chunks[chunkCursor++];
        const chunkRows = await db
          .select()
          .from(questions)
          .where(inArray(questions.id, currentChunkIds))
          .orderBy(asc(questions.sequenceIndex));

        const activeRows = chunkRows.filter(
          (q) => q.processingStatus !== 'completed' && q.processingStatus !== 'needs_review',
        );
        if (activeRows.length === 0) continue;

        await db
          .update(questions)
          .set({ processingStatus: 'processing', updatedAt: new Date() })
          .where(
            inArray(
              questions.id,
              activeRows.map((q) => q.id),
            ),
          );

        broadcastBatchUpdate(batchId, {
          type: 'chunk_processing',
          questionIds: activeRows.map((q) => q.id),
        });

        // Fast-path multi-question chunk execution (10 MCQs per API call)
        if (useChunking && activeRows.length > 1) {
          const startedAt = Date.now();
          let solvedMap: Map<number, SolvedMCQOutput> | null = null;
          let lastChunkErr: AIProviderError | null = null;
          let usedChunkAttempt = 1;

          const alternateModel =
            batch.aiModel === 'gemini-3.5-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';

          // Retry up to 4 times with adaptive shared cooldown and dual-model RPM failover
          for (let chunkAttempt = 1; chunkAttempt <= 4; chunkAttempt++) {
            if (state.cancelled) break;
            await waitForSharedCooldown();
            if (state.cancelled) break;

            usedChunkAttempt = chunkAttempt;
            const modelForChunk = chunkAttempt % 2 === 1 ? batch.aiModel : alternateModel;
            try {
              solvedMap = await solveMCQChunkWithAI({
                items: activeRows.map((q) => ({
                  questionId: q.id,
                  originalNumber: q.originalNumber,
                  originalText: q.originalText,
                  options: q.originalOptionsJson || [],
                })),
                subject: batch.subject,
                solutionLength: batch.solutionLength,
                outputLanguage: batch.outputLanguage,
                answerFormat: batch.answerFormat,
                optionFormat: batch.optionFormat,
                mathNotation: batch.mathNotation,
                sourceCitationRequired: batch.sourceCitationRequired,
                providerSlug: normalizedProvider,
                modelId: modelForChunk,
                promptTemplateContent: promptContent,
              });
              lastChunkErr = null;
              break;
            } catch (err) {
              const aiErr =
                err instanceof AIProviderError
                  ? err
                  : new AIProviderError('unknown', err instanceof Error ? err.message : 'Chunk failed', true);
              lastChunkErr = aiErr;

              if (aiErr.code === 'malformed_json' || aiErr.code === 'timeout') {
                // Split immediately into single-question calls for maximum reliability
                solvedMap = null;
                break;
              }

              if (aiErr.retryable && chunkAttempt < 4 && !state.cancelled) {
                const backoffMs = isRetryableRateLimitCode(aiErr.code)
                  ? Math.min(4000 * Math.pow(2, chunkAttempt - 1), 24000) + Math.floor(Math.random() * 800)
                  : 1500 * chunkAttempt;
                sharedCooldownUntil = Math.max(sharedCooldownUntil, Date.now() + backoffMs);
                await db
                  .update(questions)
                  .set({
                    processingStatus: 'retrying',
                    retryAttempts: chunkAttempt,
                    lastError: aiErr.message,
                    updatedAt: new Date(),
                  })
                  .where(
                    inArray(
                      questions.id,
                      activeRows.map((q) => q.id),
                    ),
                  );
                await sleep(backoffMs);
                continue;
              }
              solvedMap = null;
              break;
            }
          }

          if (solvedMap && solvedMap.size > 0 && !state.cancelled) {
            const perItemDuration = Math.max(200, Math.round((Date.now() - startedAt) / solvedMap.size));
            const missingRows: Array<typeof questions.$inferSelect> = [];

            await Promise.all(
              activeRows.map(async (row) => {
                const solved = solvedMap!.get(row.id);
                if (solved) {
                  await persistSolvedQuestion({
                    question: row,
                    batchId,
                    organizationId,
                    userId,
                    result: solved,
                    durationMs: perItemDuration,
                    attempt: usedChunkAttempt,
                  });
                } else {
                  missingRows.push(row);
                }
              }),
            );

            // Recover any omitted items politely with live progress updates
            for (const row of missingRows) {
              if (state.cancelled) break;
              await waitForSharedCooldown();
              await solveSingleWithFallback({
                question: row,
                batch,
                promptContent,
                organizationId,
                userId,
                state,
                startAttempt: 1,
              });
              await recalculateBatchStats(batchId);
            }
          } else if (!state.cancelled) {
            // Fall back sequentially one by one with live stats recalculation (never fan out on 429)
            if (isRetryableRateLimitCode(lastChunkErr?.code)) {
              await sleep(3000);
            }
            for (const row of activeRows) {
              if (state.cancelled) break;
              await waitForSharedCooldown();
              await solveSingleWithFallback({
                question: row,
                batch,
                promptContent,
                organizationId,
                userId,
                state,
                startAttempt: 1,
              });
              await recalculateBatchStats(batchId);
            }
          }
        } else {
          // Single-question path
          for (const row of activeRows) {
            if (state.cancelled) break;
            await solveSingleWithFallback({
              question: row,
              batch,
              promptContent,
              organizationId,
              userId,
              state,
            });
          }
        }

        completedCountSoFar += activeRows.length;
        await db
          .update(processingJobs)
          .set({
            processedCount: completedCountSoFar,
            lastCheckpointIndex: completedCountSoFar,
          })
          .where(eq(processingJobs.id, jobId));

        await recalculateBatchStats(batchId);
      }
    };

    const workers = Array.from({ length: workerCount }, (_, idx) => workerTask(idx));
    await Promise.all(workers);

    if (state.cancelled) {
      // Only mark cancelled if this worker wasn't superseded by a forceRestart (turbo boost)
      if (!activeWorkers.has(batchId) || activeWorkers.get(batchId) === state) {
        await db
          .update(questions)
          .set({ processingStatus: 'cancelled', updatedAt: new Date() })
          .where(
            and(
              eq(questions.batchId, batchId),
              inArray(questions.processingStatus, ['queued', 'pending', 'processing', 'retrying']),
            ),
          );
        await db
          .update(batches)
          .set({ status: 'cancelled', updatedAt: new Date() })
          .where(eq(batches.id, batchId));
        await db
          .update(processingJobs)
          .set({ status: 'cancelled', completedAt: new Date() })
          .where(eq(processingJobs.id, jobId));
      }
    } else {
      const stats = await recalculateBatchStats(batchId);
      const finalStatus =
        stats.failed === 0
          ? 'completed'
          : stats.completed > 0
            ? 'partial'
            : 'failed';

      await db
        .update(batches)
        .set({
          status: finalStatus,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(batches.id, batchId));

      await db
        .update(processingJobs)
        .set({
          status: finalStatus === 'failed' ? 'failed' : 'completed',
          failedCount: stats.failed,
          completedAt: new Date(),
        })
        .where(eq(processingJobs.id, jobId));

      await db.insert(notifications).values({
        organizationId,
        userId,
        type: finalStatus === 'failed' ? 'batch_failed' : 'batch_completed',
        title:
          finalStatus === 'completed'
            ? `Batch "${batch.title}" completed`
            : finalStatus === 'partial'
              ? `Batch "${batch.title}" partially completed`
              : `Batch "${batch.title}" failed`,
        message: `${stats.completed}/${stats.total} completed, ${stats.failed} failed, ${stats.review} awaiting review.`,
        link: `batch:${batchId}`,
      });
    }

    await recalculateBatchStats(batchId);
  } catch (err) {
    console.error(`Worker crash for batch ${batchId}:`, err);
    await db
      .update(batches)
      .set({ status: 'failed', updatedAt: new Date() })
      .where(eq(batches.id, batchId));
  } finally {
    state.running = false;
    if (activeWorkers.get(batchId) === state) {
      activeWorkers.delete(batchId);
    }
  }
}
