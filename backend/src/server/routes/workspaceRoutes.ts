import { Router } from 'express';
import multer from 'multer';
import { extractText } from 'unpdf';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDatabaseConnectionError, isDatabaseSchemaMissingError } from '../../db/index.ts';
import {
  batches,
  exportJobs,
  exportTemplates,
  notifications,
  profiles,
  promptTemplates,
  promptVersions,
  questions,
  uploadedDocuments,
  usageRecords,
} from '../../db/schema.ts';
import { type AuthRequest, logAudit, requireAuth, requirePermission } from '../auth.ts';
import {
  extractDocumentWithVisionOCR,
  generateMCQsFromMaterial,
  resolveApiErrorPayload,
} from '../aiService.ts';
import { generateExportFile, type ExportQuestionItem } from '../exporters.ts';
import { computeContentHash, parseMCQText } from '../../utils/mcqParser.ts';
import { clampRequestedCount, slicePdfPagesByRange } from '../../utils/mcqGeneratorHelper.ts';

export const workspaceRouter = Router();

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function toIsoDayKey(value: Date | string | null | undefined): string {
  const date = value instanceof Date ? value : value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return date.toISOString().slice(0, 10);
}

function resolveDateFilter(range: string, fromStr?: string, toStr?: string): { start: Date | null; end: Date | null } {
  const now = new Date();
  if (range === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return { start, end: now };
  }
  if (range === '7d') {
    return { start: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000), end: now };
  }
  if (range === '30d') {
    return { start: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000), end: now };
  }
  if (range === 'month') {
    return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now };
  }
  if (range === 'custom' && fromStr) {
    const start = new Date(fromStr);
    const end = toStr ? new Date(`${toStr}T23:59:59.999Z`) : now;
    if (!Number.isNaN(start.getTime())) {
      return { start, end: Number.isNaN(end.getTime()) ? now : end };
    }
  }
  return { start: null, end: null };
}

// Real database-driven dashboard analytics
workspaceRouter.get('/dashboard/analytics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const range = String(req.query.range || '30d');
    const { start, end } = resolveDateFilter(
      range,
      typeof req.query.from === 'string' ? req.query.from : undefined,
      typeof req.query.to === 'string' ? req.query.to : undefined,
    );

    const batchConds = [eq(batches.organizationId, profile.organizationId)];
    const qConds = [eq(questions.organizationId, profile.organizationId)];
    const usageConds = [eq(usageRecords.organizationId, profile.organizationId)];

    if (start) {
      batchConds.push(gte(batches.createdAt, start));
      qConds.push(gte(questions.createdAt, start));
      usageConds.push(gte(usageRecords.createdAt, start));
    }
    if (end) {
      batchConds.push(lte(batches.createdAt, end));
      qConds.push(lte(questions.createdAt, end));
      usageConds.push(lte(usageRecords.createdAt, end));
    }

    const [orgBatches, orgQuestions, orgUsage, orgMembers] = await Promise.all([
      db
        .select({
          batch: batches,
          creatorName: profiles.displayName,
        })
        .from(batches)
        .leftJoin(profiles, eq(batches.createdBy, profiles.id))
        .where(and(...batchConds))
        .orderBy(desc(batches.createdAt)),
      db.select().from(questions).where(and(...qConds)),
      db.select().from(usageRecords).where(and(...usageConds)),
      db.select().from(profiles).where(eq(profiles.organizationId, profile.organizationId)),
    ]);

    const totalQuestions = orgQuestions.length;
    const completedQuestions = orgQuestions.filter(
      (q) => q.processingStatus === 'completed' || q.processingStatus === 'needs_review',
    ).length;
    const failedQuestions = orgQuestions.filter((q) => q.processingStatus === 'failed').length;
    const awaitingReview = orgQuestions.filter(
      (q) => q.reviewStatus === 'needs_review' || (q.processingStatus === 'completed' && q.reviewStatus === 'pending'),
    ).length;

    const totalBatches = orgBatches.length;
    const activeBatches = orgBatches.filter((b) =>
      ['queued', 'processing', 'paused'].includes(b.batch.status),
    ).length;

    const totalApiRequests = orgUsage.reduce((acc, u) => acc + (u.requestCount || 0), 0);
    const totalTokens = orgUsage.reduce((acc, u) => acc + (u.totalTokens || 0), 0);
    const estimatedApiCost = Number(
      orgUsage.reduce((acc, u) => acc + (u.estimatedCostUsd || 0), 0).toFixed(4),
    );

    const timedQuestions = orgQuestions.filter((q) => (q.processingTimeMs || 0) > 0);
    const avgProcessingMs =
      timedQuestions.length > 0
        ? Math.round(
            timedQuestions.reduce((acc, q) => acc + (q.processingTimeMs || 0), 0) / timedQuestions.length,
          )
        : 0;

    const attemptedCount = completedQuestions + failedQuestions;
    const successRate = attemptedCount > 0 ? Math.round((completedQuestions / attemptedCount) * 1000) / 10 : 0;
    const activeTeamMembers = orgMembers.filter((m) => m.status === 'active').length;

    // Daily timeline aggregation
    const dayMap = new Map<
      string,
      { date: string; completed: number; failed: number; total: number; costUsd: number; avgMs: number; msSum: number; msCount: number }
    >();
    for (const q of orgQuestions) {
      const key = toIsoDayKey(q.createdAt);
      const entry = dayMap.get(key) ?? {
        date: key,
        completed: 0,
        failed: 0,
        total: 0,
        costUsd: 0,
        avgMs: 0,
        msSum: 0,
        msCount: 0,
      };
      entry.total++;
      if (q.processingStatus === 'completed' || q.processingStatus === 'needs_review') entry.completed++;
      if (q.processingStatus === 'failed') entry.failed++;
      if ((q.processingTimeMs || 0) > 0) {
        entry.msSum += q.processingTimeMs || 0;
        entry.msCount++;
      }
      dayMap.set(key, entry);
    }
    for (const u of orgUsage) {
      const key = toIsoDayKey(u.createdAt);
      const entry = dayMap.get(key) ?? {
        date: key,
        completed: 0,
        failed: 0,
        total: 0,
        costUsd: 0,
        avgMs: 0,
        msSum: 0,
        msCount: 0,
      };
      entry.costUsd = Number((entry.costUsd + (u.estimatedCostUsd || 0)).toFixed(5));
      dayMap.set(key, entry);
    }

    const timeline = Array.from(dayMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({
        date: d.date,
        completed: d.completed,
        failed: d.failed,
        total: d.total,
        costUsd: d.costUsd,
        avgMs: d.msCount > 0 ? Math.round(d.msSum / d.msCount) : 0,
      }));

    // Provider breakdown
    const providerMap = new Map<string, { provider: string; requests: number; tokens: number; costUsd: number }>();
    for (const u of orgUsage) {
      const slug = u.providerSlug || 'unknown';
      const p = providerMap.get(slug) ?? {
        provider: slug,
        requests: 0,
        tokens: 0,
        costUsd: 0,
      };
      p.requests += u.requestCount || 0;
      p.tokens += u.totalTokens || 0;
      p.costUsd = Number((p.costUsd + (u.estimatedCostUsd || 0)).toFixed(5));
      providerMap.set(slug, p);
    }

    // Team productivity
    const memberMap = new Map<number, { name: string; role: string; batches: number; questions: number }>();
    for (const m of orgMembers) {
      memberMap.set(m.id, { name: m.displayName, role: m.role, batches: 0, questions: 0 });
    }
    for (const b of orgBatches) {
      if (b.batch.createdBy && memberMap.has(b.batch.createdBy)) {
        const entry = memberMap.get(b.batch.createdBy)!;
        entry.batches++;
        entry.questions += b.batch.totalQuestions || 0;
      }
    }

    res.json({
      kpis: {
        totalQuestions,
        completedQuestions,
        failedQuestions,
        awaitingReview,
        totalBatches,
        activeBatches,
        totalApiRequests,
        totalTokens,
        estimatedApiCost,
        avgProcessingMs,
        successRate,
        activeTeamMembers,
      },
      timeline,
      providerUsage: Array.from(providerMap.values()),
      teamProductivity: Array.from(memberMap.values()).filter((t) => t.batches > 0 || t.questions > 0),
      recentBatches: orgBatches.slice(0, 8).map((r) => ({
        ...r.batch,
        createdByName: r.creatorName || 'Team Member',
      })),
    });
  } catch (error) {
    console.error('Analytics error:', error);
    if (isDatabaseSchemaMissingError(error)) {
      res.status(503).json({
        error: 'Database tables are missing. Run "npm run db:migrate" to initialize PostgreSQL.',
        code: 'DB_UNINITIALIZED',
      });
      return;
    }
    if (isDatabaseConnectionError(error)) {
      res.status(503).json({
        error: 'PostgreSQL connection unavailable while loading analytics.',
        code: 'DB_UNAVAILABLE',
      });
      return;
    }
    res.status(500).json({ error: 'Failed to load analytics.' });
  }
});

// Dedicated PDF / Scanned Document Extraction
workspaceRouter.post(
  '/documents/extract',
  requireAuth,
  requirePermission('create_batch'),
  pdfUpload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a PDF or image file to extract.' });
        return;
      }

      const mode = String(req.body?.mode || 'auto'); // auto | text | vision_ocr
      const pageRange = String(req.body?.pageRange || '').trim();
      const isPdf =
        req.file.buffer.length >= 4 && req.file.buffer.subarray(0, 4).toString('ascii') === '%PDF';
      const isImage =
        (req.file.buffer[0] === 0x89 && req.file.buffer[1] === 0x50) ||
        (req.file.buffer[0] === 0xff && req.file.buffer[1] === 0xd8) ||
        (req.file.buffer.length >= 12 &&
          req.file.buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
          req.file.buffer.subarray(8, 12).toString('ascii') === 'WEBP');

      if (!isPdf && !isImage) {
        res.status(400).json({ error: 'Invalid file signature. Only PDF, PNG, JPG, and WEBP files are accepted.' });
        return;
      }

      let pages: Array<{
        pageNumber: number;
        text: string;
        method: 'embedded_text' | 'ai_vision_ocr';
        confidence: number;
        warnings: string[];
      }> = [];

      if (isPdf && mode !== 'vision_ocr') {
        try {
          const pdfData = await extractText(new Uint8Array(req.file.buffer));
          const rawPages = Array.isArray(pdfData.text) ? pdfData.text : [String(pdfData.text || '')];
          pages = rawPages.map((text, idx) => {
            const clean = text.trim();
            const warnings: string[] = [];
            if (clean.length < 30) warnings.push('Low embedded text density — page may be scanned');
            if (/\uFFFD|\?\?\?/.test(clean)) warnings.push('Contains unreadable characters');
            return {
              pageNumber: idx + 1,
              text: clean,
              method: 'embedded_text' as const,
              confidence: clean.length < 30 ? 0.35 : warnings.length > 0 ? 0.72 : 0.96,
              warnings,
            };
          });
        } catch {
          pages = [];
        }
      }

      // Filter by requested pageRange (e.g. "1-3" or "2")
      if (pageRange && pages.length > 0) {
        const rangeMatch = pageRange.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
        if (rangeMatch) {
          const startP = parseInt(rangeMatch[1], 10);
          const endP = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : startP;
          pages = pages.filter((p) => p.pageNumber >= startP && p.pageNumber <= endP);
        }
      }

      const needsOcr =
        isImage ||
        mode === 'vision_ocr' ||
        pages.length === 0 ||
        pages.every((p) => p.text.length < 30);

      if (needsOcr) {
        const ocrResult = await extractDocumentWithVisionOCR({
          base64Data: req.file.buffer.toString('base64'),
          mimeType: isPdf ? 'application/pdf' : req.file.mimetype || 'image/png',
          fileName: req.file.originalname,
          pageRange: pageRange || undefined,
        });
        pages = ocrResult.pages;
      }

      const rawText = pages.map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`).join('\n\n');
      const lowConfidenceCount = pages.filter(
        (p) => p.confidence < 0.75 || p.text.includes('[UNCLEAR]') || p.warnings.length > 0,
      ).length;

      const [doc] = await db
        .insert(uploadedDocuments)
        .values({
          organizationId: profile.organizationId,
          uploadedBy: profile.id,
          fileName: req.file.originalname,
          mimeType: req.file.mimetype || (isPdf ? 'application/pdf' : 'image/png'),
          fileSizeBytes: req.file.size,
          pageCount: pages.length,
          extractionMode: mode,
          status: 'completed',
          rawText,
          extractedPagesJson: pages,
          lowConfidenceCount,
        })
        .returning();

      const detectedQuestions = parseMCQText(rawText);

      await logAudit({
        organizationId: profile.organizationId,
        userId: profile.id,
        action: 'document_extracted',
        entityType: 'uploaded_document',
        entityId: doc.id,
        details: { fileName: doc.fileName, pageCount: doc.pageCount, questionCount: detectedQuestions.length },
        ipAddress: req.ip,
      });

      res.status(201).json({
        document: doc,
        detectedQuestionsCount: detectedQuestions.length,
      });
    } catch (error) {
      console.error('Document extraction error:', error);
      const payload = resolveApiErrorPayload(error, 'PDF extraction failed.', 'ai');
      res.status(payload.status).json({ error: payload.error, code: payload.code });
    }
  },
);

workspaceRouter.get('/documents', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const docs = await db
      .select()
      .from(uploadedDocuments)
      .where(eq(uploadedDocuments.organizationId, profile.organizationId))
      .orderBy(desc(uploadedDocuments.createdAt))
      .limit(20);
    res.json({ documents: docs });
  } catch (error) {
    console.error('List documents error:', error);
    res.status(500).json({ error: 'Failed to load extracted documents.' });
  }
});

// AI Book PDF & Topic Image MCQ Generator (Custom Count + Instant Workspace Persistence)
workspaceRouter.post(
  '/generator/mcqs',
  requireAuth,
  requirePermission('create_batch'),
  pdfUpload.array('files', 4),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const files = (req.files as Express.Multer.File[] | undefined) ?? [];
      const topicNotes = String(req.body?.topicNotes || '').trim();
      const pageRange = String(req.body?.pageRange || '').trim();
      const count = clampRequestedCount(req.body?.count ?? 10);
      const subject = String(req.body?.subject || 'General Studies').trim().slice(0, 80);
      const examStyle = String(req.body?.examStyle || 'Standard Competitive (BPSC / UPSC / SSC)').trim().slice(0, 100);
      const outputLanguage = String(req.body?.outputLanguage || 'Same as Source').trim().slice(0, 60);
      const difficulty = String(req.body?.difficulty || 'Mixed (Exam Standard)').trim().slice(0, 60);
      const solutionLength = String(req.body?.solutionLength || 'Normal Explanation').trim().slice(0, 60);
      const customInstructions = String(req.body?.customInstructions || '').trim().slice(0, 500);
      const saveToWorkspace = String(req.body?.saveToWorkspace ?? 'true') !== 'false';
      const includeDiagrams = String(req.body?.includeDiagrams ?? 'true') !== 'false';
      const rawProvider = String(req.body?.aiProvider || 'auto').trim().toLowerCase();
      const aiProvider = rawProvider === 'groq' || rawProvider === 'gemini' ? rawProvider : 'auto';
      const validVisualModes = [
        'auto',
        'python_fast_svg',
        'ai_image',
        'scientific_svg',
        'math_plot',
        'flowchart_mermaid',
      ] as const;
      const rawVisualMode = String(req.body?.visualMode || 'auto').trim();
      const visualMode = (validVisualModes as readonly string[]).includes(rawVisualMode)
        ? (rawVisualMode as (typeof validVisualModes)[number])
        : 'auto';
      const requestedTitle = String(req.body?.title || '').trim().slice(0, 140);

      if (files.length === 0 && topicNotes.length < 10) {
        res.status(400).json({
          error: 'Please upload a Book PDF, Topic Image(s), or enter topic notes to generate MCQs.',
        });
        return;
      }

      const textChunks: string[] = [];
      const mediaParts: Array<{ base64Data: string; mimeType: string; fileName: string }> = [];
      let totalPagesRead = 0;

      if (topicNotes) {
        textChunks.push(`User Topic / Notes:\n${topicNotes}`);
      }

      for (const file of files) {
        const buf = file.buffer;
        const isPdf = buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF';
        const isPng = buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50;
        const isJpg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8;
        const isWebp =
          buf.length >= 12 &&
          buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
          buf.subarray(8, 12).toString('ascii') === 'WEBP';

        if (!isPdf && !isPng && !isJpg && !isWebp) {
          res.status(400).json({
            error: `Unsupported file "${file.originalname}". Upload PDF, PNG, JPG, or WEBP files.`,
          });
          return;
        }

        if (isPdf) {
          let extractedPages: string[] = [];
          try {
            const pdfData = await extractText(new Uint8Array(buf));
            extractedPages = Array.isArray(pdfData.text) ? pdfData.text : [String(pdfData.text || '')];
          } catch {
            extractedPages = [];
          }

          const selectedPages = slicePdfPagesByRange(extractedPages, pageRange);
          const joined = selectedPages
            .map((p, idx) => `--- Page ${idx + 1} ---\n${p.trim()}`)
            .join('\n\n')
            .trim();

          if (joined.replace(/---\s*Page\s*\d+\s*---/g, '').trim().length >= 80) {
            textChunks.push(`Book PDF (${file.originalname}):\n${joined}`);
            totalPagesRead += selectedPages.length;
          } else {
            // Scanned or image-based PDF — pass directly to Gemini multimodal vision
            mediaParts.push({
              base64Data: buf.toString('base64'),
              mimeType: 'application/pdf',
              fileName: file.originalname,
            });
            totalPagesRead += Math.max(selectedPages.length, 1);
          }
        } else {
          const mime = isPng ? 'image/png' : isWebp ? 'image/webp' : 'image/jpeg';
          mediaParts.push({
            base64Data: buf.toString('base64'),
            mimeType: mime,
            fileName: file.originalname,
          });
          totalPagesRead += 1;
        }
      }

      const generated = await generateMCQsFromMaterial({
        sourceText: textChunks.join('\n\n'),
        mediaParts,
        count,
        subject,
        examStyle,
        outputLanguage,
        difficulty,
        solutionLength,
        customInstructions,
        includeDiagrams,
        aiProvider,
        visualMode,
      });

      const defaultTitle =
        requestedTitle ||
        (files[0]?.originalname
          ? `${files[0].originalname.replace(/\.[^.]+$/, '')} — ${generated.questions.length} MCQs`
          : `${subject} Practice Set (${generated.questions.length} MCQs)`);

      let savedBatch: typeof batches.$inferSelect | null = null;
      if (saveToWorkspace) {
        const now = new Date();
        const [batch] = await db
          .insert(batches)
          .values({
            organizationId: profile.organizationId,
            createdBy: profile.id,
            title: defaultTitle.slice(0, 140),
            subject,
            solutionLength,
            outputLanguage,
            answerFormat: '(A) Option Text',
            optionFormat: '(A) (B) (C) (D)',
            numberingStyle: 'sequential',
            mathNotation: 'latex',
            difficultyTarget: difficulty,
            sourceCitationRequired: false,
            aiProvider: generated.providerUsed || 'gemini',
            aiModel: generated.modelUsed,
            status: 'completed',
            totalQuestions: generated.questions.length,
            completedQuestions: generated.questions.length,
            failedQuestions: 0,
            reviewQuestions: 0,
            estimatedCostUsd: generated.estimatedCostUsd,
            avgProcessingMs: Math.round(generated.durationMs / Math.max(generated.questions.length, 1)),
            startedAt: new Date(now.getTime() - generated.durationMs),
            completedAt: now,
          })
          .returning();

        savedBatch = batch;

        if (batch && generated.questions.length > 0) {
          await db.insert(questions).values(
            generated.questions.map((q, idx) => ({
              batchId: batch.id,
              organizationId: profile.organizationId,
              originalNumber: String(idx + 1),
              sequenceIndex: idx,
              originalText: q.questionText,
              formattedText: q.questionText,
              originalOptionsJson: q.options,
              formattedOptionsJson: q.options,
              detectedLanguage: q.language,
              detectedSubject: q.subject || subject,
              topic: q.topic || 'Generated Set',
              difficulty: q.difficulty,
              processingStatus: 'completed',
              reviewStatus: 'approved',
              correctOption: q.correctOption,
              correctAnswerText: q.correctAnswerText,
              explanation: q.explanation,
              processingTimeMs: Math.round(generated.durationMs / Math.max(generated.questions.length, 1)),
              tokenCount: Math.round(
                (generated.promptTokens + generated.completionTokens) / Math.max(generated.questions.length, 1),
              ),
              contentHash: computeContentHash(
                q.questionText,
                q.options.map((o) => ({ key: o.key, rawLabel: `(${o.key})`, text: o.text })),
              ),
            })),
          );

          await db.insert(usageRecords).values({
            organizationId: profile.organizationId,
            userId: profile.id,
            batchId: batch.id,
            providerSlug: generated.providerUsed || 'gemini',
            modelId: generated.modelUsed,
            requestCount: 1,
            promptTokens: generated.promptTokens,
            completionTokens: generated.completionTokens,
            totalTokens: generated.promptTokens + generated.completionTokens,
            estimatedCostUsd: generated.estimatedCostUsd,
          });
        }
      }

      await logAudit({
        organizationId: profile.organizationId,
        userId: profile.id,
        action: 'mcqs_generated_from_material',
        entityType: savedBatch ? 'batch' : 'generator',
        entityId: savedBatch?.id ?? undefined,
        details: {
          title: defaultTitle,
          filesCount: files.length,
          requestedCount: count,
          generatedCount: generated.questions.length,
          model: generated.modelUsed,
          durationMs: generated.durationMs,
        },
        ipAddress: req.ip,
      });

      res.status(201).json({
        title: defaultTitle,
        batch: savedBatch,
        questions: generated.questions,
        stats: {
          requestedCount: count,
          generatedCount: generated.questions.length,
          pagesAnalyzed: totalPagesRead,
          modelUsed: generated.modelUsed,
          durationMs: generated.durationMs,
          estimatedCostUsd: generated.estimatedCostUsd,
        },
      });
    } catch (error) {
      console.error('Book/Topic MCQ generation error:', error);
      const payload = resolveApiErrorPayload(error, 'Failed to generate MCQs from the uploaded material.', 'ai');
      res.status(payload.status).json({ error: payload.error, code: payload.code });
    }
  },
);

// Prompt Library CRUD & Version History
workspaceRouter.get('/prompts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const rows = await db
      .select()
      .from(promptTemplates)
      .where(eq(promptTemplates.organizationId, profile.organizationId))
      .orderBy(desc(promptTemplates.isDefault), asc(promptTemplates.name));
    res.json({ prompts: rows });
  } catch (error) {
    console.error('List prompts error:', error);
    res.status(500).json({ error: 'Failed to load prompt templates.' });
  }
});

const promptSchema = z.object({
  name: z.string().min(2).max(120),
  category: z.string().min(1).max(80),
  description: z.string().max(400).optional().default(''),
  content: z.string().min(10).max(8000),
  isDefault: z.boolean().optional().default(false),
  isShared: z.boolean().optional().default(true),
  changeNote: z.string().max(200).optional(),
});

workspaceRouter.post('/prompts', requireAuth, requirePermission('manage_prompts'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const parsed = promptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid prompt data.' });
      return;
    }

    if (parsed.data.isDefault) {
      await db
        .update(promptTemplates)
        .set({ isDefault: false })
        .where(eq(promptTemplates.organizationId, profile.organizationId));
    }

    const [created] = await db
      .insert(promptTemplates)
      .values({
        organizationId: profile.organizationId,
        createdBy: profile.id,
        name: parsed.data.name.trim(),
        category: parsed.data.category.trim(),
        description: parsed.data.description.trim(),
        content: parsed.data.content.trim(),
        isDefault: parsed.data.isDefault,
        isShared: parsed.data.isShared,
        currentVersion: 1,
      })
      .returning();

    await db.insert(promptVersions).values({
      promptId: created.id,
      versionNumber: 1,
      content: created.content,
      changeNote: parsed.data.changeNote || 'Created prompt template',
      createdBy: profile.id,
    });

    res.status(201).json({ prompt: created });
  } catch (error) {
    console.error('Create prompt error:', error);
    res.status(500).json({ error: 'Failed to create prompt template.' });
  }
});

workspaceRouter.patch('/prompts/:id', requireAuth, requirePermission('manage_prompts'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const promptId = parseInt(String(req.params.id), 10);
    const [existing] = await db
      .select()
      .from(promptTemplates)
      .where(and(eq(promptTemplates.id, promptId), eq(promptTemplates.organizationId, profile.organizationId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Prompt template not found.' });
      return;
    }

    const parsed = promptSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid prompt update.' });
      return;
    }

    if (parsed.data.isDefault) {
      await db
        .update(promptTemplates)
        .set({ isDefault: false })
        .where(eq(promptTemplates.organizationId, profile.organizationId));
    }

    const contentChanged = parsed.data.content && parsed.data.content.trim() !== existing.content;
    const nextVersion = contentChanged ? existing.currentVersion + 1 : existing.currentVersion;

    const [updated] = await db
      .update(promptTemplates)
      .set({
        ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.category ? { category: parsed.data.category.trim() } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description.trim() } : {}),
        ...(parsed.data.content ? { content: parsed.data.content.trim() } : {}),
        ...(parsed.data.isDefault !== undefined ? { isDefault: parsed.data.isDefault } : {}),
        ...(parsed.data.isShared !== undefined ? { isShared: parsed.data.isShared } : {}),
        currentVersion: nextVersion,
        updatedAt: new Date(),
      })
      .where(eq(promptTemplates.id, promptId))
      .returning();

    if (contentChanged) {
      await db.insert(promptVersions).values({
        promptId,
        versionNumber: nextVersion,
        content: updated.content,
        changeNote: parsed.data.changeNote || `Updated to v${nextVersion}`,
        createdBy: profile.id,
      });
    }

    res.json({ prompt: updated });
  } catch (error) {
    console.error('Update prompt error:', error);
    res.status(500).json({ error: 'Failed to update prompt template.' });
  }
});

workspaceRouter.post('/prompts/:id/duplicate', requireAuth, requirePermission('manage_prompts'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const promptId = parseInt(String(req.params.id), 10);
    const [source] = await db
      .select()
      .from(promptTemplates)
      .where(and(eq(promptTemplates.id, promptId), eq(promptTemplates.organizationId, profile.organizationId)))
      .limit(1);
    if (!source) {
      res.status(404).json({ error: 'Prompt not found.' });
      return;
    }

    const [copy] = await db
      .insert(promptTemplates)
      .values({
        organizationId: profile.organizationId,
        createdBy: profile.id,
        name: `${source.name} (Copy)`,
        category: source.category,
        description: source.description,
        content: source.content,
        isDefault: false,
        isShared: source.isShared,
        currentVersion: 1,
      })
      .returning();

    await db.insert(promptVersions).values({
      promptId: copy.id,
      versionNumber: 1,
      content: copy.content,
      changeNote: `Duplicated from "${source.name}"`,
      createdBy: profile.id,
    });

    res.status(201).json({ prompt: copy });
  } catch (error) {
    console.error('Duplicate prompt error:', error);
    res.status(500).json({ error: 'Failed to duplicate prompt.' });
  }
});

workspaceRouter.delete('/prompts/:id', requireAuth, requirePermission('manage_prompts'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const promptId = parseInt(String(req.params.id), 10);
    await db
      .delete(promptTemplates)
      .where(and(eq(promptTemplates.id, promptId), eq(promptTemplates.organizationId, profile.organizationId)));
    res.json({ message: 'Prompt deleted.' });
  } catch (error) {
    console.error('Delete prompt error:', error);
    res.status(500).json({ error: 'Failed to delete prompt.' });
  }
});

workspaceRouter.get('/prompts/:id/versions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const promptId = parseInt(String(req.params.id), 10);
    const [tpl] = await db
      .select({ id: promptTemplates.id })
      .from(promptTemplates)
      .where(and(eq(promptTemplates.id, promptId), eq(promptTemplates.organizationId, profile.organizationId)))
      .limit(1);
    if (!tpl) {
      res.status(404).json({ error: 'Prompt not found.' });
      return;
    }
    const versions = await db
      .select()
      .from(promptVersions)
      .where(eq(promptVersions.promptId, promptId))
      .orderBy(desc(promptVersions.versionNumber));
    res.json({ versions });
  } catch (error) {
    console.error('Prompt versions error:', error);
    res.status(500).json({ error: 'Failed to load prompt version history.' });
  }
});

// Export Templates & Multi-Format Export Generation
workspaceRouter.get('/exports/templates', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const templates = await db
      .select()
      .from(exportTemplates)
      .where(eq(exportTemplates.organizationId, profile.organizationId))
      .orderBy(desc(exportTemplates.isDefault), asc(exportTemplates.name));

    const history = await db
      .select()
      .from(exportJobs)
      .where(eq(exportJobs.organizationId, profile.organizationId))
      .orderBy(desc(exportJobs.createdAt))
      .limit(20);

    res.json({ templates, history });
  } catch (error) {
    console.error('Export templates error:', error);
    res.status(500).json({ error: 'Failed to load export templates.' });
  }
});

workspaceRouter.post('/exports/templates', requireAuth, requirePermission('manage_exports'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const schema = z.object({
      name: z.string().min(2).max(120),
      format: z.enum(['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'md', 'html']),
      configJson: z.object({
        includeAnswers: z.boolean(),
        includeExplanations: z.boolean(),
        separateAnswerKey: z.boolean(),
        bilingualLayout: z.boolean(),
        numberingMode: z.enum(['original', 'sequential']),
        headerText: z.string(),
        footerText: z.string(),
        watermarkText: z.string(),
        showPageNumbers: z.boolean(),
        fontFamily: z.string(),
      }),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export template configuration.' });
      return;
    }

    const [created] = await db
      .insert(exportTemplates)
      .values({
        organizationId: profile.organizationId,
        createdBy: profile.id,
        name: parsed.data.name.trim(),
        format: parsed.data.format,
        configJson: parsed.data.configJson,
      })
      .returning();

    res.status(201).json({ template: created });
  } catch (error) {
    console.error('Save export template error:', error);
    res.status(500).json({ error: 'Failed to save export template.' });
  }
});

workspaceRouter.delete('/exports/templates/:id', requireAuth, requirePermission('manage_exports'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const templateId = parseInt(String(req.params.id), 10);
    await db
      .delete(exportTemplates)
      .where(and(eq(exportTemplates.id, templateId), eq(exportTemplates.organizationId, profile.organizationId)));
    res.json({ message: 'Template deleted.' });
  } catch (error) {
    console.error('Delete export template error:', error);
    res.status(500).json({ error: 'Failed to delete export template.' });
  }
});

workspaceRouter.post('/exports/generate', requireAuth, requirePermission('manage_exports'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const schema = z.object({
      batchId: z.number().int().nullable().optional(),
      onlyApproved: z.boolean().optional().default(false),
      format: z.enum(['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'md', 'html']),
      title: z.string().min(1).max(160).optional(),
      includeAnswers: z.boolean().default(true),
      includeExplanations: z.boolean().default(true),
      separateAnswerKey: z.boolean().default(false),
      numberingMode: z.enum(['original', 'sequential']).default('original'),
      headerText: z.string().default(''),
      footerText: z.string().default(''),
      watermarkText: z.string().default(''),
      showPageNumbers: z.boolean().default(true),
      customItems: z
        .array(
          z.object({
            number: z.string().optional(),
            questionText: z.string().min(1),
            options: z.array(z.object({ key: z.string(), text: z.string() })),
            correctOption: z.string().default(''),
            correctAnswerText: z.string().default(''),
            explanation: z.string().default(''),
            subject: z.string().optional().default('General Studies'),
            topic: z.string().optional().default('Generated'),
            difficulty: z.string().optional().default('Medium'),
            language: z.string().optional().default('English'),
          }),
        )
        .max(500)
        .optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export request.' });
      return;
    }

    const cfg = parsed.data;
    let exportTitle = cfg.title || 'Earthpuls Question Export';
    let items: ExportQuestionItem[] = [];

    if (cfg.customItems && cfg.customItems.length > 0) {
      items = cfg.customItems.map((q, idx) => ({
        originalNumber: q.number || String(idx + 1),
        sequenceIndex: idx,
        questionText: q.questionText,
        options: q.options,
        correctOption: q.correctOption || '',
        correctAnswerText: q.correctAnswerText || '',
        explanation: q.explanation || '',
        subject: q.subject || 'General Studies',
        topic: q.topic || 'Generated',
        difficulty: q.difficulty || 'Medium',
        language: q.language || 'English',
        reviewStatus: 'approved',
      }));
    } else {
      const conds = [eq(questions.organizationId, profile.organizationId)];

      if (cfg.batchId) {
        const [batch] = await db
          .select()
          .from(batches)
          .where(and(eq(batches.id, cfg.batchId), eq(batches.organizationId, profile.organizationId)))
          .limit(1);
        if (!batch) {
          res.status(404).json({ error: 'Selected batch not found.' });
          return;
        }
        conds.push(eq(questions.batchId, cfg.batchId));
        exportTitle = cfg.title || batch.title;
      }
      if (cfg.onlyApproved) {
        conds.push(eq(questions.reviewStatus, 'approved'));
      }

      const rows = await db
        .select()
        .from(questions)
        .where(and(...conds))
        .orderBy(asc(questions.sequenceIndex));

      if (rows.length === 0) {
        res.status(400).json({ error: 'No matching questions found to export.' });
        return;
      }

      items = rows.map((q) => ({
        originalNumber: q.originalNumber,
        sequenceIndex: q.sequenceIndex,
        questionText: q.formattedText || q.originalText,
        options:
          q.formattedOptionsJson && q.formattedOptionsJson.length > 0
            ? q.formattedOptionsJson
            : q.originalOptionsJson || [],
        correctOption: q.correctOption || '',
        correctAnswerText: q.correctAnswerText || '',
        explanation: q.explanation || '',
        subject: q.detectedSubject,
        topic: q.topic,
        difficulty: q.difficulty,
        language: q.detectedLanguage,
        reviewStatus: q.reviewStatus,
      }));
    }

    const { buffer, mimeType, extension } = await generateExportFile(items, {
      title: exportTitle,
      format: cfg.format,
      includeAnswers: cfg.includeAnswers,
      includeExplanations: cfg.includeExplanations,
      separateAnswerKey: cfg.separateAnswerKey,
      numberingMode: cfg.numberingMode,
      headerText: cfg.headerText,
      footerText: cfg.footerText,
      watermarkText: cfg.watermarkText,
      showPageNumbers: cfg.showPageNumbers,
    });

    const safeSlug = exportTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'earthpuls-export';
    const fileName = `${safeSlug}.${extension}`;

    await db.insert(exportJobs).values({
      organizationId: profile.organizationId,
      userId: profile.id,
      batchId: cfg.batchId ?? null,
      format: cfg.format,
      fileName,
      questionCount: items.length,
      status: 'completed',
    });

    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'export_generated',
      entityType: 'export',
      details: { format: cfg.format, fileName, questionCount: items.length },
      ipAddress: req.ip,
    });

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(buffer);
  } catch (error) {
    console.error('Generate export error:', error);
    const payload = resolveApiErrorPayload(error, 'Export generation failed.', 'pdf');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

// Notifications
workspaceRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, profile.id))
      .orderBy(desc(notifications.createdAt))
      .limit(30);
    res.json({ notifications: rows });
  } catch (error) {
    console.error('Notifications error:', error);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

workspaceRouter.post('/notifications/mark-read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, profile.id));
    res.json({ ok: true });
  } catch (error) {
    console.error('Mark notifications error:', error);
    res.status(500).json({ error: 'Failed to mark notifications read.' });
  }
});
