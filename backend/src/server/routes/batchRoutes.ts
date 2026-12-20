import { Router } from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import { extractText } from 'unpdf';
import { and, asc, desc, eq, gte, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  batches,
  processingAttempts,
  profiles,
  promptTemplates,
  questionRevisions,
  questions,
  usageRecords,
  userLimits,
} from '../../db/schema.ts';
import { type AuthRequest, logAudit, requireAuth, requirePermission } from '../auth.ts';
import {
  cancelBatchWorker,
  enqueueBatchProcessing,
  pauseBatchWorker,
  recalculateBatchStats,
  subscribeBatchSSE,
} from '../batchWorker.ts';
import {
  extractDocumentWithVisionOCR,
  generateSolutionDiagramWithAI,
  solveMCQWithAI,
} from '../aiService.ts';
import { computeContentHash, parseMCQText, parseStructuredRowsToMCQs } from '../../utils/mcqParser.ts';
import { extractDiagramsFromExplanation, upsertDiagramInExplanation } from '../../utils/diagramHelper.ts';
import { ensurePythonSvgServiceRunning, getPythonSvgHealth } from '../pythonSvgClient.ts';

export const batchRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
    });
}

const SUP_DIGIT_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻',
};
const SUB_DIGIT_MAP: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋',
};

function inlineHtmlToText(fragment: string): string {
  const withScripts = fragment
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUP_DIGIT_MAP[c]) ? [...plain].map((c) => SUP_DIGIT_MAP[c]).join('') : `^${plain}`;
    })
    .replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUB_DIGIT_MAP[c]) ? [...plain].map((c) => SUB_DIGIT_MAP[c]).join('') : plain;
    })
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withScripts).replace(/\s+/g, ' ').trim();
}

async function extractDocxCleanText(buffer: Buffer): Promise<string> {
  const [rawRes, htmlRes] = await Promise.all([
    mammoth.extractRawText({ buffer }),
    mammoth.convertToHtml({ buffer }),
  ]);
  const html = htmlRes.value || '';
  const hasRichStructure = /<table\b|<ol\b/i.test(html);
  if (!hasRichStructure) {
    return rawRes.value || '';
  }

  let transformed = html;
  // Convert <table> rows into tab-separated lines
  transformed = transformed.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableInner: string) => {
    const rowLines: string[] = [];
    const trMatches = tableInner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const tr of trMatches) {
      const cells: string[] = [];
      const cellMatches = tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi);
      for (const cell of cellMatches) {
        cells.push(inlineHtmlToText(cell[1]));
      }
      if (cells.some(Boolean)) {
        rowLines.push(cells.join('\t'));
      }
    }
    return `\n${rowLines.join('\n')}\n`;
  });

  // Preserve Word ordered list (<ol>) numbers (e.g. 1 ..., 2 ..., 3 ...)
  transformed = transformed.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, olInner: string) => {
    let idx = 1;
    const itemLines: string[] = [];
    const liMatches = olInner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
    for (const li of liMatches) {
      const txt = inlineHtmlToText(li[1]);
      if (txt) {
        itemLines.push(`${idx} ${txt}`);
        idx++;
      }
    }
    return `\n${itemLines.join('\n')}\n`;
  });

  transformed = transformed.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, ulInner: string) => {
    const itemLines: string[] = [];
    const liMatches = ulInner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
    for (const li of liMatches) {
      const txt = inlineHtmlToText(li[1]);
      if (txt) itemLines.push(`• ${txt}`);
    }
    return `\n${itemLines.join('\n')}\n`;
  });

  // Convert remaining paragraphs/headings/breaks to newlines
  transformed = transformed
    .replace(/<\/?(?:p|h[1-6]|div|blockquote)[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUP_DIGIT_MAP[c]) ? [...plain].map((c) => SUP_DIGIT_MAP[c]).join('') : `^${plain}`;
    })
    .replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUB_DIGIT_MAP[c]) ? [...plain].map((c) => SUB_DIGIT_MAP[c]).join('') : plain;
    })
    .replace(/<[^>]+>/g, '');

  const lines = decodeHtmlEntities(transformed)
    .split('\n')
    .map((l) => l.replace(/[ ]{2,}/g, ' ').trimEnd())
    .filter((l, idx, arr) => l.trim().length > 0 || (idx > 0 && arr[idx - 1].trim().length > 0));

  return lines.join('\n').trim() || rawRes.value || '';
}

function validateFileSignature(buffer: Buffer, fileName: string): 'pdf' | 'docx' | 'xlsx' | 'csv' | 'txt' | 'image' | null {
  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF') return 'pdf';
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    if (ext === 'docx') return 'docx';
    if (ext === 'xlsx') return 'xlsx';
  }
  if (
    (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) ||
    (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP')
  ) {
    return 'image';
  }
  if (ext === 'csv') return 'csv';
  if (ext === 'txt' || ext === 'md') return 'txt';
  return null;
}

// Parse text or uploaded file into previewable MCQs
batchRouter.post(
  '/batches/parse',
  requireAuth,
  requirePermission('create_batch'),
  upload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      if (req.file) {
        const kind = validateFileSignature(req.file.buffer, req.file.originalname);
        if (!kind) {
          res.status(400).json({
            error: 'Unsupported file content. Upload a valid PDF, DOCX, XLSX, CSV, TXT, or PNG/JPG/WEBP image.',
          });
          return;
        }

        if (kind === 'txt') {
          const text = req.file.buffer.toString('utf8');
          const parsed = parseMCQText(text);
          res.json({ rawText: text, questions: parsed, sourceType: 'txt' });
          return;
        }

        if (kind === 'csv' || kind === 'xlsx') {
          let rows: Record<string, unknown>[] = [];
          if (kind === 'csv') {
            const csvText = req.file.buffer.toString('utf8').replace(/^\uFEFF/, '');
            const grid: string[][] = [];
            let currentRow: string[] = [];
            let currentCell = '';
            let inQuotes = false;
            for (let i = 0; i < csvText.length; i++) {
              const ch = csvText[i];
              if (inQuotes) {
                if (ch === '"' && csvText[i + 1] === '"') {
                  currentCell += '"';
                  i++;
                } else if (ch === '"') {
                  inQuotes = false;
                } else {
                  currentCell += ch;
                }
              } else if (ch === '"') {
                inQuotes = true;
              } else if (ch === ',') {
                currentRow.push(currentCell);
                currentCell = '';
              } else if (ch === '\r' || ch === '\n') {
                if (ch === '\r' && csvText[i + 1] === '\n') i++;
                currentRow.push(currentCell);
                if (currentRow.some((c) => c.trim().length > 0)) grid.push(currentRow);
                currentRow = [];
                currentCell = '';
              } else {
                currentCell += ch;
              }
            }
            if (currentCell.length > 0 || currentRow.length > 0) {
              currentRow.push(currentCell);
              if (currentRow.some((c) => c.trim().length > 0)) grid.push(currentRow);
            }
            if (grid.length > 1) {
              const headers = grid[0].map((h) => h.trim());
              rows = grid.slice(1).map((r) => {
                const obj: Record<string, unknown> = {};
                headers.forEach((h, idx) => {
                  if (h) obj[h] = r[idx] ?? '';
                });
                return obj;
              });
            }
          } else {
            const wb = new ExcelJS.Workbook();
            await wb.xlsx.load(req.file.buffer as unknown as ArrayBuffer);
            const ws = wb.worksheets[0];
            if (ws) {
              const headers: string[] = [];
              ws.eachRow((row, rowNumber) => {
                const vals = row.values as Array<unknown>;
                if (rowNumber === 1) {
                  for (let c = 1; c < vals.length; c++) {
                    headers[c] = String(vals[c] ?? '').trim();
                  }
                } else {
                  const obj: Record<string, unknown> = {};
                  for (let c = 1; c < headers.length; c++) {
                    if (headers[c]) {
                      const cellVal = vals[c];
                      obj[headers[c]] =
                        cellVal && typeof cellVal === 'object' && 'text' in (cellVal as Record<string, unknown>)
                          ? String((cellVal as Record<string, unknown>).text ?? '')
                          : String(cellVal ?? '');
                    }
                  }
                  if (Object.values(obj).some((v) => String(v).trim().length > 0)) {
                    rows.push(obj);
                  }
                }
              });
            }
          }
          const parsed = parseStructuredRowsToMCQs(rows);
          const rawText = parsed
            .map(
              (q) =>
                `${q.originalNumber}. ${q.originalText}\n${q.options.map((o) => `(${o.key}) ${o.text}`).join('\n')}`,
            )
            .join('\n\n');
          res.json({ rawText, questions: parsed, sourceType: kind });
          return;
        }

        if (kind === 'docx') {
          const text = await extractDocxCleanText(req.file.buffer);
          const parsed = parseMCQText(text);
          res.json({ rawText: text, questions: parsed, sourceType: 'docx' });
          return;
        }

        if (kind === 'pdf') {
          let combinedText = '';
          try {
            const pdfResult = await extractText(new Uint8Array(req.file.buffer));
            const pagesArr = Array.isArray(pdfResult.text) ? pdfResult.text : [String(pdfResult.text || '')];
            combinedText = pagesArr
              .map((p, idx) => `--- Page ${idx + 1} ---\n${p}`)
              .join('\n\n')
              .trim();
          } catch {
            combinedText = '';
          }

          // Fallback to Gemini Vision OCR if PDF is scanned (very little embedded text)
          if (combinedText.replace(/---\s*Page\s+\d+\s*---/g, '').trim().length < 40) {
            const ocr = await extractDocumentWithVisionOCR({
              base64Data: req.file.buffer.toString('base64'),
              mimeType: 'application/pdf',
              fileName: req.file.originalname,
            });
            combinedText = ocr.pages
              .map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`)
              .join('\n\n');
          }

          const parsed = parseMCQText(combinedText);
          res.json({ rawText: combinedText, questions: parsed, sourceType: 'pdf' });
          return;
        }

        if (kind === 'image') {
          const ocr = await extractDocumentWithVisionOCR({
            base64Data: req.file.buffer.toString('base64'),
            mimeType: req.file.mimetype || 'image/png',
            fileName: req.file.originalname,
          });
          const combinedText = ocr.pages.map((p) => p.text).join('\n\n');
          const parsed = parseMCQText(combinedText, 1);
          res.json({ rawText: combinedText, questions: parsed, sourceType: 'image_ocr' });
          return;
        }
      }

      const rawText = String(req.body?.rawText || '');
      const parsed = parseMCQText(rawText);
      res.json({ rawText, questions: parsed, sourceType: 'text' });
    } catch (error) {
      console.error('Parse MCQ error:', error);
      const message = error instanceof Error ? error.message : 'Failed to parse document.';
      res.status(500).json({ error: message });
    }
  },
);

// List batches with filtering and pagination
batchRouter.get('/batches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const subject = String(req.query.subject || '').trim();
    const archived = req.query.archived === 'true';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const pageSize = Math.min(50, Math.max(5, parseInt(String(req.query.pageSize || '15'), 10) || 15));

    const conditions = [
      eq(batches.organizationId, profile.organizationId),
      eq(batches.isArchived, archived),
    ];

    if (status && status !== 'all') {
      conditions.push(eq(batches.status, status));
    }
    if (subject && subject !== 'all') {
      conditions.push(eq(batches.subject, subject));
    }
    if (search) {
      conditions.push(ilike(batches.title, `%${search}%`));
    }

    // Non-admin/manager members see their own or assigned batches
    if (profile.role === 'member') {
      conditions.push(
        or(eq(batches.createdBy, profile.id), eq(batches.assignedTo, profile.id))!,
      );
    }

    const allMatches = await db
      .select({
        batch: batches,
        creatorName: profiles.displayName,
      })
      .from(batches)
      .leftJoin(profiles, eq(batches.createdBy, profiles.id))
      .where(and(...conditions))
      .orderBy(desc(batches.createdAt));

    const total = allMatches.length;
    const paged = allMatches.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
      ...r.batch,
      createdByName: r.creatorName || 'Team Member',
    }));

    res.json({
      batches: paged,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (error) {
    console.error('List batches error:', error);
    res.status(500).json({ error: 'Failed to load batches.' });
  }
});

const createBatchSchema = z.object({
  title: z.string().min(2).max(160),
  subject: z.string().min(1).max(80).default('General Knowledge'),
  solutionLength: z.string().default('Numbered Exam Points (1, 2, 3...)'),
  outputLanguage: z.string().default('Same as original question'),
  answerFormat: z.string().default('(A) Option Text'),
  optionFormat: z.string().default('(A) (B) (C) (D)'),
  numberingStyle: z.string().default('preserve'),
  mathNotation: z.string().default('latex'),
  difficultyTarget: z.string().default('auto'),
  sourceCitationRequired: z.boolean().default(false),
  aiProvider: z.string().default('gemini'),
  aiModel: z.string().default('gemini-3.5-flash-lite'),
  promptTemplateId: z.number().int().nullable().optional(),
  startImmediately: z.boolean().default(true),
  concurrency: z.number().int().min(1).max(6).default(2),
  questions: z
    .array(
      z.object({
        originalNumber: z.string().min(1).max(32),
        originalText: z.string().min(1),
        options: z.array(
          z.object({
            key: z.string().min(1).max(8),
            text: z.string(),
          }),
        ),
        correctOption: z.string().max(16).nullable().optional(),
        explanation: z.string().nullable().optional(),
        detectedLanguage: z.string().optional(),
        sourcePage: z.number().int().nullable().optional(),
        validationWarnings: z.array(z.string()).optional(),
      }),
    )
    .min(1, 'At least one question is required to create a batch.'),
});

batchRouter.post(
  '/batches',
  requireAuth,
  requirePermission('create_batch'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const parsed = createBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch payload.' });
        return;
      }

      const data = parsed.data;

      // Backend enforcement of user limits
      const [limits] = await db
        .select()
        .from(userLimits)
        .where(eq(userLimits.userId, profile.id))
        .limit(1);

      if (limits) {
        if (data.questions.length > limits.maxBatchSize) {
          res.status(400).json({
            error: `Batch exceeds your configured maximum batch size of ${limits.maxBatchSize} questions.`,
          });
          return;
        }

        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const [dailyUsed] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(questions)
          .innerJoin(batches, eq(questions.batchId, batches.id))
          .where(and(eq(batches.createdBy, profile.id), gte(questions.createdAt, todayStart)));

        if ((dailyUsed?.count ?? 0) + data.questions.length > limits.dailyQuestionLimit) {
          res.status(429).json({
            error: `This batch would exceed your daily limit of ${limits.dailyQuestionLimit} questions.`,
          });
          return;
        }
      }

      let promptVersion: number | null = null;
      if (data.promptTemplateId) {
        const [tpl] = await db
          .select()
          .from(promptTemplates)
          .where(
            and(
              eq(promptTemplates.id, data.promptTemplateId),
              eq(promptTemplates.organizationId, profile.organizationId),
            ),
          )
          .limit(1);
        promptVersion = tpl?.currentVersion ?? null;
      }

      const preSolvedCount = !data.startImmediately
        ? data.questions.filter((q) => Boolean(q.correctOption?.trim() && q.explanation?.trim())).length
        : 0;
      const allPreSolved = !data.startImmediately && preSolvedCount === data.questions.length;

      const createdBatch = await db.transaction(async (tx) => {
        const [batch] = await tx
          .insert(batches)
          .values({
            organizationId: profile.organizationId,
            createdBy: profile.id,
            title: data.title.trim(),
            subject: data.subject,
            solutionLength: data.solutionLength,
            outputLanguage: data.outputLanguage,
            answerFormat: data.answerFormat,
            optionFormat: data.optionFormat,
            numberingStyle: data.numberingStyle,
            mathNotation: data.mathNotation,
            difficultyTarget: data.difficultyTarget,
            sourceCitationRequired: data.sourceCitationRequired,
            aiProvider: data.aiProvider,
            aiModel: data.aiModel,
            promptTemplateId: data.promptTemplateId ?? null,
            promptVersion,
            status: data.startImmediately ? 'queued' : allPreSolved ? 'completed' : 'pending',
            totalQuestions: data.questions.length,
            completedQuestions: preSolvedCount,
          })
          .returning();

        const questionValues = data.questions.map((q, idx) => {
          const cleanOpt = q.correctOption?.trim() || null;
          const cleanExp = q.explanation?.trim() || null;
          const isPreSolved = !data.startImmediately && Boolean(cleanOpt && cleanExp);
          const matchedOpt = cleanOpt ? q.options.find((o) => o.key === cleanOpt) : undefined;
          return {
            batchId: batch.id,
            organizationId: profile.organizationId,
            originalNumber: q.originalNumber,
            sequenceIndex: idx,
            originalText: q.originalText.trim(),
            originalOptionsJson: q.options,
            ...(cleanOpt || cleanExp
              ? {
                  formattedText: q.originalText.trim(),
                  formattedOptionsJson: q.options,
                  correctOption: cleanOpt,
                  correctAnswerText: matchedOpt?.text ?? null,
                  explanation: cleanExp,
                }
              : {}),
            detectedLanguage: q.detectedLanguage || 'English',
            detectedSubject: data.subject,
            sourcePage: q.sourcePage ?? null,
            validationWarningsJson: q.validationWarnings ?? [],
            processingStatus: data.startImmediately ? 'queued' : isPreSolved ? 'completed' : 'pending',
            reviewStatus: 'pending',
            contentHash: computeContentHash(
              q.originalText,
              q.options.map((o) => ({ key: o.key, rawLabel: `(${o.key})`, text: o.text })),
            ),
          };
        });

        await tx.insert(questions).values(questionValues);
        return batch;
      });

      await logAudit({
        organizationId: profile.organizationId,
        userId: profile.id,
        action: 'batch_created',
        entityType: 'batch',
        entityId: createdBatch.id,
        details: { title: createdBatch.title, totalQuestions: createdBatch.totalQuestions },
        ipAddress: req.ip,
      });

      if (data.startImmediately) {
        await enqueueBatchProcessing({
          batchId: createdBatch.id,
          organizationId: profile.organizationId,
          userId: profile.id,
          concurrency: data.concurrency,
        });
      }

      res.status(201).json({ batch: createdBatch });
    } catch (error) {
      console.error('Create batch error:', error);
      res.status(500).json({ error: 'Failed to create batch.' });
    }
  },
);

batchRouter.get('/batches/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    if (Number.isNaN(batchId)) {
      res.status(400).json({ error: 'Invalid batch ID.' });
      return;
    }

    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);

    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }

    if (profile.role === 'member' && batch.createdBy !== profile.id && batch.assignedTo !== profile.id) {
      res.status(403).json({ error: 'You do not have access to this batch.' });
      return;
    }

    const batchQuestions = await db
      .select()
      .from(questions)
      .where(eq(questions.batchId, batchId))
      .orderBy(asc(questions.sequenceIndex));

    const recentAttempts = await db
      .select()
      .from(processingAttempts)
      .where(eq(processingAttempts.batchId, batchId))
      .orderBy(desc(processingAttempts.createdAt))
      .limit(25);

    res.json({
      batch,
      questions: batchQuestions,
      recentAttempts,
    });
  } catch (error) {
    console.error('Get batch error:', error);
    res.status(500).json({ error: 'Failed to load batch details.' });
  }
});

batchRouter.get('/batches/:id/stream', requireAuth, async (req: AuthRequest, res) => {
  const profile = req.profile!;
  const batchId = parseInt(String(req.params.id), 10);
  if (Number.isNaN(batchId)) {
    res.status(400).json({ error: 'Invalid batch ID.' });
    return;
  }

  const [batch] = await db
    .select()
    .from(batches)
    .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
    .limit(1);

  if (!batch) {
    res.status(404).json({ error: 'Batch not found.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`data: ${JSON.stringify({ type: 'connected', batch })}\n\n`);
  subscribeBatchSSE(batchId, res);
});

batchRouter.post('/batches/:id/start', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);

    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }

    const result = await enqueueBatchProcessing({
      batchId,
      organizationId: profile.organizationId,
      userId: profile.id,
      onlyFailed: false,
    });
    res.json({ message: 'Batch processing started.', ...result });
  } catch (error) {
    console.error('Start batch error:', error);
    res.status(500).json({ error: 'Failed to start batch processing.' });
  }
});

batchRouter.post('/batches/:id/pause', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }
    pauseBatchWorker(batchId);
    const [updated] = await db
      .update(batches)
      .set({ status: 'paused', updatedAt: new Date() })
      .where(eq(batches.id, batchId))
      .returning();
    res.json({ batch: updated });
  } catch (error) {
    console.error('Pause batch error:', error);
    res.status(500).json({ error: 'Failed to pause batch.' });
  }
});

batchRouter.post('/batches/:id/resume', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }
    const result = await enqueueBatchProcessing({
      batchId,
      organizationId: profile.organizationId,
      userId: profile.id,
      onlyFailed: false,
    });
    res.json({ message: 'Batch processing resumed.', ...result });
  } catch (error) {
    console.error('Resume batch error:', error);
    res.status(500).json({ error: 'Failed to resume batch.' });
  }
});

batchRouter.post('/batches/:id/turbo', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }

    await db
      .update(batches)
      .set({
        aiProvider: 'gemini',
        aiModel: 'gemini-3.5-flash-lite',
        updatedAt: new Date(),
      })
      .where(eq(batches.id, batchId));

    const result = await enqueueBatchProcessing({
      batchId,
      organizationId: profile.organizationId,
      userId: profile.id,
      onlyFailed: false,
      concurrency: 2,
      forceRestart: true,
    });

    res.json({ message: 'Turbo Boost enabled (Gemini 3.5 Flash-Lite · 10 Qs/call · 2 parallel waves).', ...result });
  } catch (error) {
    console.error('Turbo boost error:', error);
    res.status(500).json({ error: 'Failed to activate Turbo Boost.' });
  }
});

batchRouter.post('/batches/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }
    cancelBatchWorker(batchId);
    await db
      .update(questions)
      .set({ processingStatus: 'cancelled', updatedAt: new Date() })
      .where(
        and(
          eq(questions.batchId, batchId),
          inArray(questions.processingStatus, ['pending', 'queued', 'retrying']),
        ),
      );
    const [updated] = await db
      .update(batches)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(batches.id, batchId))
      .returning();
    res.json({ batch: updated });
  } catch (error) {
    console.error('Cancel batch error:', error);
    res.status(500).json({ error: 'Failed to cancel batch.' });
  }
});

batchRouter.post('/batches/:id/retry-failed', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      res.status(400).json({ error: 'Invalid batch ID.' });
      return;
    }
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }
    const result = await enqueueBatchProcessing({
      batchId,
      organizationId: profile.organizationId,
      userId: profile.id,
      onlyFailed: true,
    });
    res.json({ message: 'Retrying failed questions only.', ...result });
  } catch (error) {
    console.error('Retry failed error:', error);
    res.status(500).json({ error: 'Failed to retry failed questions.' });
  }
});

batchRouter.patch('/batches/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      updates.title = req.body.title.trim();
    }
    if (typeof req.body?.isArchived === 'boolean') {
      updates.isArchived = req.body.isArchived;
    }
    if (typeof req.body?.assignedTo === 'number' || req.body?.assignedTo === null) {
      updates.assignedTo = req.body.assignedTo;
    }

    const [updated] = await db.update(batches).set(updates).where(eq(batches.id, batchId)).returning();
    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'batch_updated',
      entityType: 'batch',
      entityId: batchId,
      details: updates,
      ipAddress: req.ip,
    });
    res.json({ batch: updated });
  } catch (error) {
    console.error('Update batch error:', error);
    res.status(500).json({ error: 'Failed to update batch.' });
  }
});

batchRouter.post('/batches/:id/duplicate', requireAuth, requirePermission('create_batch'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [source] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!source) {
      res.status(404).json({ error: 'Source batch not found.' });
      return;
    }

    const sourceQuestions = await db
      .select()
      .from(questions)
      .where(eq(questions.batchId, batchId))
      .orderBy(asc(questions.sequenceIndex));

    const duplicated = await db.transaction(async (tx) => {
      const [newBatch] = await tx
        .insert(batches)
        .values({
          organizationId: profile.organizationId,
          createdBy: profile.id,
          title: `${source.title} (Copy)`,
          subject: source.subject,
          solutionLength: source.solutionLength,
          outputLanguage: source.outputLanguage,
          answerFormat: source.answerFormat,
          optionFormat: source.optionFormat,
          numberingStyle: source.numberingStyle,
          mathNotation: source.mathNotation,
          difficultyTarget: source.difficultyTarget,
          sourceCitationRequired: source.sourceCitationRequired,
          aiProvider: source.aiProvider,
          aiModel: source.aiModel,
          promptTemplateId: source.promptTemplateId,
          promptVersion: source.promptVersion,
          status: 'pending',
          totalQuestions: sourceQuestions.length,
        })
        .returning();

      if (sourceQuestions.length > 0) {
        await tx.insert(questions).values(
          sourceQuestions.map((q) => ({
            batchId: newBatch.id,
            organizationId: profile.organizationId,
            originalNumber: q.originalNumber,
            sequenceIndex: q.sequenceIndex,
            originalText: q.originalText,
            originalOptionsJson: q.originalOptionsJson,
            detectedLanguage: q.detectedLanguage,
            detectedSubject: q.detectedSubject,
            sourcePage: q.sourcePage,
            validationWarningsJson: q.validationWarningsJson,
            processingStatus: 'pending',
            reviewStatus: 'pending',
            contentHash: q.contentHash,
          })),
        );
      }
      return newBatch;
    });

    res.status(201).json({ batch: duplicated });
  } catch (error) {
    console.error('Duplicate batch error:', error);
    res.status(500).json({ error: 'Failed to duplicate batch.' });
  }
});

batchRouter.delete('/batches/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const batchId = parseInt(String(req.params.id), 10);
    const [batch] = await db
      .select()
      .from(batches)
      .where(and(eq(batches.id, batchId), eq(batches.organizationId, profile.organizationId)))
      .limit(1);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }
    if (profile.role === 'member' && batch.createdBy !== profile.id) {
      res.status(403).json({ error: 'You can only delete batches you created.' });
      return;
    }

    cancelBatchWorker(batchId);
    await db.delete(batches).where(eq(batches.id, batchId));
    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'batch_deleted',
      entityType: 'batch',
      entityId: batchId,
      details: { title: batch.title },
      ipAddress: req.ip,
    });
    res.json({ message: 'Batch deleted.' });
  } catch (error) {
    console.error('Delete batch error:', error);
    res.status(500).json({ error: 'Failed to delete batch.' });
  }
});

// Centralized Question Bank & Review Center listing
batchRouter.get('/questions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const search = String(req.query.search || '').trim();
    const subject = String(req.query.subject || '').trim();
    const difficulty = String(req.query.difficulty || '').trim();
    const language = String(req.query.language || '').trim();
    const reviewStatus = String(req.query.reviewStatus || '').trim();
    const batchId = req.query.batchId ? parseInt(String(req.query.batchId), 10) : null;
    const onlyDuplicates = req.query.onlyDuplicates === 'true';

    const conditions = [eq(questions.organizationId, profile.organizationId)];
    if (subject && subject !== 'all') conditions.push(eq(questions.detectedSubject, subject));
    if (difficulty && difficulty !== 'all') conditions.push(eq(questions.difficulty, difficulty));
    if (language && language !== 'all') conditions.push(eq(questions.detectedLanguage, language));
    if (reviewStatus && reviewStatus !== 'all') conditions.push(eq(questions.reviewStatus, reviewStatus));
    if (batchId && !Number.isNaN(batchId)) conditions.push(eq(questions.batchId, batchId));
    if (search) {
      conditions.push(
        or(
          ilike(questions.originalText, `%${search}%`),
          ilike(questions.formattedText, `%${search}%`),
          ilike(questions.topic, `%${search}%`),
        )!,
      );
    }

    const rows = await db
      .select({
        question: questions,
        batchTitle: batches.title,
      })
      .from(questions)
      .innerJoin(batches, eq(questions.batchId, batches.id))
      .where(and(...conditions))
      .orderBy(desc(questions.updatedAt))
      .limit(200);

    // Count duplicates by contentHash across org
    const hashCounts = new Map<string, number>();
    for (const r of rows) {
      hashCounts.set(r.question.contentHash, (hashCounts.get(r.question.contentHash) ?? 0) + 1);
    }

    let items = rows.map((r) => ({
      ...r.question,
      batchTitle: r.batchTitle,
      duplicateCount: hashCounts.get(r.question.contentHash) ?? 1,
    }));

    if (onlyDuplicates) {
      items = items.filter((item) => item.duplicateCount > 1);
    }

    res.json({ questions: items });
  } catch (error) {
    console.error('List questions error:', error);
    res.status(500).json({ error: 'Failed to load questions.' });
  }
});

// Edit / Approve / Reject Question in Review Center (never overwrites originalText!)
batchRouter.patch(
  '/questions/:id',
  requireAuth,
  requirePermission('review_questions'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const questionId = parseInt(String(req.params.id), 10);
      const [existing] = await db
        .select()
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.organizationId, profile.organizationId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }

      const previousSnapshot = {
        formattedText: existing.formattedText,
        formattedOptionsJson: existing.formattedOptionsJson,
        correctOption: existing.correctOption,
        correctAnswerText: existing.correctAnswerText,
        explanation: existing.explanation,
        reviewStatus: existing.reviewStatus,
        reviewerComment: existing.reviewerComment,
      };

      const nextData: Record<string, unknown> = {
        updatedAt: new Date(),
        reviewedBy: profile.id,
        reviewedAt: new Date(),
      };

      if (typeof req.body?.formattedText === 'string') nextData.formattedText = req.body.formattedText;
      if (Array.isArray(req.body?.formattedOptionsJson)) {
        nextData.formattedOptionsJson = req.body.formattedOptionsJson;
      }
      if (typeof req.body?.correctOption === 'string') nextData.correctOption = req.body.correctOption;
      if (typeof req.body?.correctAnswerText === 'string') {
        nextData.correctAnswerText = req.body.correctAnswerText;
      }
      if (typeof req.body?.explanation === 'string') nextData.explanation = req.body.explanation;
      if (typeof req.body?.topic === 'string') nextData.topic = req.body.topic;
      if (typeof req.body?.difficulty === 'string') nextData.difficulty = req.body.difficulty;
      if (typeof req.body?.reviewerComment === 'string') {
        nextData.reviewerComment = req.body.reviewerComment;
      }
      if (
        req.body?.reviewStatus === 'approved' ||
        req.body?.reviewStatus === 'rejected' ||
        req.body?.reviewStatus === 'needs_review' ||
        req.body?.reviewStatus === 'pending'
      ) {
        nextData.reviewStatus = req.body.reviewStatus;
        if (req.body.reviewStatus === 'approved' && existing.processingStatus === 'needs_review') {
          nextData.processingStatus = 'completed';
        }
      }

      const [updated] = await db
        .update(questions)
        .set(nextData)
        .where(eq(questions.id, questionId))
        .returning();

      await db.insert(questionRevisions).values({
        questionId,
        editedBy: profile.id,
        previousDataJson: previousSnapshot,
        newDataJson: {
          formattedText: updated.formattedText,
          formattedOptionsJson: updated.formattedOptionsJson,
          correctOption: updated.correctOption,
          correctAnswerText: updated.correctAnswerText,
          explanation: updated.explanation,
          reviewStatus: updated.reviewStatus,
          reviewerComment: updated.reviewerComment,
        },
        reason: String(req.body?.reason || `Review status: ${updated.reviewStatus}`),
      });

      await recalculateBatchStats(existing.batchId);

      await logAudit({
        organizationId: profile.organizationId,
        userId: profile.id,
        action: 'question_reviewed',
        entityType: 'question',
        entityId: questionId,
        details: { reviewStatus: updated.reviewStatus, batchId: existing.batchId },
        ipAddress: req.ip,
      });

      res.json({ question: updated });
    } catch (error) {
      console.error('Update question error:', error);
      res.status(500).json({ error: 'Failed to save question revision.' });
    }
  },
);

batchRouter.post(
  '/questions/bulk-review',
  requireAuth,
  requirePermission('review_questions'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const ids = Array.isArray(req.body?.questionIds)
        ? req.body.questionIds.map(Number).filter((n: number) => !Number.isNaN(n))
        : [];
      const reviewStatus = req.body?.reviewStatus;
      if (ids.length === 0 || !['approved', 'rejected', 'needs_review'].includes(reviewStatus)) {
        res.status(400).json({ error: 'Provide question IDs and a valid review status.' });
        return;
      }

      const updated = await db
        .update(questions)
        .set({
          reviewStatus,
          ...(reviewStatus === 'approved' ? { processingStatus: 'completed' } : {}),
          reviewedBy: profile.id,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(questions.organizationId, profile.organizationId), inArray(questions.id, ids)))
        .returning();

      const touchedBatches = Array.from(new Set(updated.map((u) => u.batchId)));
      for (const bId of touchedBatches) {
        await recalculateBatchStats(bId);
      }

      await logAudit({
        organizationId: profile.organizationId,
        userId: profile.id,
        action: 'questions_bulk_reviewed',
        entityType: 'question',
        details: { count: updated.length, reviewStatus },
        ipAddress: req.ip,
      });

      res.json({ updatedCount: updated.length });
    } catch (error) {
      console.error('Bulk review error:', error);
      res.status(500).json({ error: 'Bulk review action failed.' });
    }
  },
);

batchRouter.post(
  '/questions/:id/regenerate',
  requireAuth,
  requirePermission('review_questions'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const questionId = parseInt(String(req.params.id), 10);
      const [question] = await db
        .select()
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.organizationId, profile.organizationId)))
        .limit(1);
      if (!question) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }
      const [batch] = await db.select().from(batches).where(eq(batches.id, question.batchId)).limit(1);
      if (!batch) {
        res.status(404).json({ error: 'Batch not found.' });
        return;
      }

      const startedAt = Date.now();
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
        providerSlug: batch.aiProvider,
        modelId: batch.aiModel,
      });

      const [updated] = await db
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
          sourceReferencesJson: result.sourceReferences,
          validationWarningsJson: result.validationWarnings,
          processingStatus: result.needsReview ? 'needs_review' : 'completed',
          reviewStatus: result.needsReview ? 'needs_review' : 'pending',
          processingTimeMs: Date.now() - startedAt,
          tokenCount: result.promptTokens + result.completionTokens,
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(questions.id, questionId))
        .returning();

      await recalculateBatchStats(batch.id);
      res.json({ question: updated });
    } catch (error) {
      console.error('Regenerate question error:', error);
      const message = error instanceof Error ? error.message : 'Failed to regenerate solution.';
      res.status(500).json({ error: message });
    }
  },
);

batchRouter.get('/questions/:id/revisions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const questionId = parseInt(String(req.params.id), 10);
    const [q] = await db
      .select({ id: questions.id })
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.organizationId, profile.organizationId)))
      .limit(1);
    if (!q) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const revs = await db
      .select({
        revision: questionRevisions,
        editorName: profiles.displayName,
      })
      .from(questionRevisions)
      .leftJoin(profiles, eq(questionRevisions.editedBy, profiles.id))
      .where(eq(questionRevisions.questionId, questionId))
      .orderBy(desc(questionRevisions.createdAt));

    res.json({
      revisions: revs.map((r) => ({ ...r.revision, editorName: r.editorName || 'Reviewer' })),
    });
  } catch (error) {
    console.error('Get revisions error:', error);
    res.status(500).json({ error: 'Failed to load revision history.' });
  }
});

// Generate or regenerate a textbook diagram/picture inside a saved question's solution
batchRouter.post(
  '/questions/:id/diagram',
  requireAuth,
  requirePermission('review_questions'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const questionId = parseInt(String(req.params.id), 10);
      if (Number.isNaN(questionId)) {
        res.status(400).json({ error: 'Invalid question ID.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.organizationId, profile.organizationId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }

      const customPrompt =
        typeof req.body?.customPrompt === 'string' ? req.body.customPrompt.trim().slice(0, 300) : '';
      const validModes = [
        'auto',
        'python_fast_svg',
        'ai_image',
        'scientific_svg',
        'math_plot',
        'flowchart_mermaid',
      ] as const;
      const rawMode = typeof req.body?.visualMode === 'string' ? req.body.visualMode.trim() : 'auto';
      const visualMode = (validModes as readonly string[]).includes(rawMode)
        ? (rawMode as (typeof validModes)[number])
        : 'auto';

      const result = await generateSolutionDiagramWithAI({
        questionText: existing.formattedText || existing.originalText,
        correctAnswerText: existing.correctAnswerText || '',
        explanation: existing.explanation || '',
        subject: existing.detectedSubject,
        topic: existing.topic,
        language: existing.detectedLanguage,
        customPrompt: customPrompt || undefined,
        visualMode,
      });

      const nextExplanation = upsertDiagramInExplanation(existing.explanation || '', result.diagram);

      const [updated] = await db
        .update(questions)
        .set({
          explanation: nextExplanation,
          tokenCount: (existing.tokenCount || 0) + result.promptTokens + result.completionTokens,
          updatedAt: new Date(),
        })
        .where(eq(questions.id, questionId))
        .returning();

      await db.insert(questionRevisions).values({
        questionId,
        editedBy: profile.id,
        previousDataJson: { explanation: existing.explanation },
        newDataJson: { explanation: updated.explanation },
        reason: customPrompt
          ? `AI Visual generated (${result.diagram.source || visualMode}: ${customPrompt.slice(0, 60)})`
          : `AI Visual generated (${result.diagram.source || visualMode})`,
      });

      await db.insert(usageRecords).values({
        organizationId: profile.organizationId,
        userId: profile.id,
        batchId: existing.batchId,
        providerSlug: result.providerUsed || 'gemini',
        modelId: result.modelUsed,
        requestCount: 1,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        totalTokens: result.promptTokens + result.completionTokens,
        estimatedCostUsd: result.estimatedCostUsd,
      });

      await logAudit({
        organizationId: profile.organizationId,
        userId: profile.id,
        action: 'question_diagram_generated',
        entityType: 'question',
        entityId: questionId,
        details: {
          caption: result.diagram.caption,
          visualKind: result.diagram.visualKind,
          provider: result.providerUsed,
          model: result.modelUsed,
        },
        ipAddress: req.ip,
      });

      res.json({
        question: updated,
        diagram: result.diagram,
        providerUsed: result.providerUsed,
        modelUsed: result.modelUsed,
        fallbackNotice: result.fallbackNotice,
      });
    } catch (error) {
      console.error('Generate question diagram error:', error);
      const message = error instanceof Error ? error.message : 'Failed to generate solution diagram.';
      res.status(500).json({ error: message });
    }
  },
);

// Remove an attached diagram from a saved question's solution
batchRouter.delete(
  '/questions/:id/diagram',
  requireAuth,
  requirePermission('review_questions'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const questionId = parseInt(String(req.params.id), 10);
      if (Number.isNaN(questionId)) {
        res.status(400).json({ error: 'Invalid question ID.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(questions)
        .where(and(eq(questions.id, questionId), eq(questions.organizationId, profile.organizationId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Question not found.' });
        return;
      }

      const nextExplanation = upsertDiagramInExplanation(existing.explanation || '', null);

      const [updated] = await db
        .update(questions)
        .set({
          explanation: nextExplanation,
          updatedAt: new Date(),
        })
        .where(eq(questions.id, questionId))
        .returning();

      await db.insert(questionRevisions).values({
        questionId,
        editedBy: profile.id,
        previousDataJson: { explanation: existing.explanation },
        newDataJson: { explanation: updated.explanation },
        reason: 'Solution Diagram removed',
      });

      res.json({ question: updated });
    } catch (error) {
      console.error('Delete question diagram error:', error);
      res.status(500).json({ error: 'Failed to remove solution diagram.' });
    }
  },
);

// Stateless diagram generation for unsaved Book/Topic Generator preview MCQs
batchRouter.post(
  '/diagrams/generate',
  requireAuth,
  requirePermission('create_batch'),
  async (req: AuthRequest, res) => {
    try {
      const profile = req.profile!;
      const schema = z.object({
        questionText: z.string().min(3).max(2500),
        correctAnswerText: z.string().max(500).optional(),
        explanation: z.string().max(25000).optional(),
        subject: z.string().max(100).optional(),
        topic: z.string().max(160).optional(),
        language: z.string().max(60).optional(),
        customPrompt: z.string().max(300).optional(),
        visualMode: z
          .enum([
            'auto',
            'python_fast_svg',
            'ai_image',
            'scientific_svg',
            'math_plot',
            'flowchart_mermaid',
          ])
          .optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Please provide valid question details to generate a diagram.' });
        return;
      }

      const cleanInput = {
        ...parsed.data,
        explanation: parsed.data.explanation
          ? extractDiagramsFromExplanation(parsed.data.explanation).textOnly.slice(0, 6000)
          : undefined,
      };
      const result = await generateSolutionDiagramWithAI(cleanInput);

      await db.insert(usageRecords).values({
        organizationId: profile.organizationId,
        userId: profile.id,
        providerSlug: result.providerUsed || 'gemini',
        modelId: result.modelUsed,
        requestCount: 1,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        totalTokens: result.promptTokens + result.completionTokens,
        estimatedCostUsd: result.estimatedCostUsd,
      });

      res.json({
        diagram: result.diagram,
        providerUsed: result.providerUsed,
        modelUsed: result.modelUsed,
        fallbackNotice: result.fallbackNotice,
      });
    } catch (error) {
      console.error('Standalone diagram generation error:', error);
      const message = error instanceof Error ? error.message : 'Failed to generate solution diagram.';
      res.status(500).json({ error: message });
    }
  },
);

// Authenticated health status for local Python Fast SVG API engine
batchRouter.get('/diagrams/python-status', requireAuth, async (_req, res) => {
  await ensurePythonSvgServiceRunning();
  const health = await getPythonSvgHealth();
  res.json(health);
});
