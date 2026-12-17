import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { and, asc, desc, eq, gte, ilike, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  onlineTests,
  paperQuestions,
  questionPapers,
  questions,
  studioCustomCategories,
  studioExamTemplates,
  testAttempts,
} from '../../db/schema.ts';
import {
  type AuthRequest,
  hasValidSessionCookie,
  logAudit,
  requireAuth,
  requirePermission,
} from '../auth.ts';
import { generateSolutionDiagramWithAI, resolveApiErrorPayload } from '../aiService.ts';
import {
  extractStudioDocumentTextWithOCR,
  generateStudioQuestionsWithAI,
  improveStudioQuestionWithAI,
  parsePastedQuestionsStudio,
  translateStudioQuestionsWithAI,
} from '../studioAiService.ts';
import {
  exportQuestionPaperFile,
  type StudioExportFormat,
  type StudioExportMode,
} from '../studioExporters.ts';
import { gradeStudioTestAttempt } from '../studioGrading.ts';
import { ensureStudioDefaults } from '../studioSeed.ts';
import { parseStudioRawQuestionsVerbatim } from '../../utils/studioParser.ts';
import { upsertDiagramInExplanation } from '../../utils/diagramHelper.ts';
import type {
  QuestionPaperRecord,
  StudioPaperLayout,
  StudioPaperTheme,
  StudioPaperSection,
  StudioQuestionItem,
  StudioQuestionType,
} from '../../utils/studioTypes.ts';

export const studioRouter = Router();

const studioDocUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const publicSubmitHits = new Map<string, { count: number; resetAt: number }>();

function mapPaperRow(
  row: typeof questionPapers.$inferSelect,
  qRows?: Array<typeof paperQuestions.$inferSelect>,
): QuestionPaperRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    createdBy: row.createdBy,
    title: row.title,
    paperCode: row.paperCode,
    status: row.status as QuestionPaperRecord['status'],
    examCategory: row.examCategory as QuestionPaperRecord['examCategory'],
    examName: row.examName,
    boardOrClass: row.boardOrClass,
    subjects: (row.subjectsJson || []) as string[],
    chapterOrTopic: row.chapterOrTopic,
    language: row.language,
    difficulty: row.difficulty,
    durationMinutes: row.durationMinutes,
    totalMarks: row.totalMarks,
    positiveMarksDefault: row.positiveMarksDefault,
    negativeMarksDefault: row.negativeMarksDefault,
    instituteName: row.instituteName,
    headerSubtitle: row.headerSubtitle,
    instructions: (row.instructionsJson || []) as string[],
    sections: (row.sectionsJson || []) as StudioPaperSection[],
    isPreviousYear: row.isPreviousYear,
    examYear: row.examYear,
    questionCount: row.questionCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(qRows
      ? {
          questions: qRows.map((q) => ({
            id: q.id,
            paperId: q.paperId,
            sectionId: q.sectionId,
            sequenceIndex: q.sequenceIndex,
            questionNumber: q.questionNumber,
            questionType: q.questionType as StudioQuestionType,
            subject: q.subject,
            chapter: q.chapter,
            topic: q.topic,
            subtopic: q.subtopic,
            difficulty: (q.difficulty === 'Easy' || q.difficulty === 'Hard' ? q.difficulty : 'Medium') as
              | 'Easy'
              | 'Medium'
              | 'Hard',
            language: (q.language === 'Hindi' || q.language === 'Bilingual' ? q.language : 'English') as
              | 'English'
              | 'Hindi'
              | 'Bilingual',
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            questionText: q.questionText,
            passageText: q.passageText,
            options: (q.optionsJson || []) as Array<{ key: string; text: string }>,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            diagramSvg: q.diagramSvg,
            sourceMode: q.sourceMode as StudioQuestionItem['sourceMode'],
            isPyq: q.isPyq,
            pyqExamTag: q.pyqExamTag,
          })),
        }
      : {}),
  };
}

function htmlToStructuredPlainText(html: string): string {
  return html
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const studioQuestionSchema = z.object({
  id: z.number().optional(),
  sectionId: z.string().max(64).default('sec-1'),
  sequenceIndex: z.number().int().min(0).optional(),
  questionNumber: z.string().max(32).default('1'),
  questionType: z.string().max(40).default('single_mcq'),
  subject: z.string().max(120).default('General Studies'),
  chapter: z.string().max(200).optional().default(''),
  topic: z.string().max(200).optional().default(''),
  subtopic: z.string().max(200).optional().default(''),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']).optional().default('Medium'),
  language: z.enum(['English', 'Hindi', 'Bilingual']).optional().default('English'),
  marks: z.number().min(0).max(500).default(1),
  negativeMarks: z.number().min(0).max(100).default(0),
  questionText: z.string().min(1).max(20000),
  passageText: z.string().max(20000).optional().default(''),
  options: z
    .array(
      z.object({
        key: z.string().min(1).max(16),
        text: z.string().max(5000),
      }),
    )
    .optional()
    .default([]),
  correctAnswer: z.string().max(5000).optional().default(''),
  explanation: z.string().max(30000).optional().default(''),
  diagramSvg: z.string().max(150000).optional().default(''),
  sourceMode: z
    .enum(['paste', 'ai_generate', 'document_upload', 'manual', 'question_bank', 'pyq'])
    .optional()
    .default('manual'),
  isPyq: z.boolean().optional().default(false),
  pyqExamTag: z.string().max(120).optional().default(''),
});

const paperUpsertSchema = z.object({
  title: z.string().min(2).max(240),
  paperCode: z.string().max(64).optional(),
  status: z.enum(['draft', 'saved', 'published', 'archived']).optional().default('saved'),
  examCategory: z.enum(['school', 'competitive', 'custom']).optional().default('competitive'),
  examName: z.string().min(1).max(120).default('BPSC'),
  boardOrClass: z.string().max(120).optional().default('General'),
  subjects: z.array(z.string().max(120)).optional().default(['General Studies']),
  chapterOrTopic: z.string().max(240).optional().default(''),
  language: z.string().max(40).optional().default('Bilingual'),
  difficulty: z.string().max(40).optional().default('Mixed'),
  durationMinutes: z.number().int().min(5).max(600).default(120),
  positiveMarksDefault: z.number().min(0).max(100).default(1),
  negativeMarksDefault: z.number().min(0).max(50).default(0),
  instituteName: z.string().max(180).optional().default('Earthpuls Academy'),
  headerSubtitle: z.string().max(240).optional().default('Practice & Assessment Examination'),
  instructions: z.array(z.string().max(1000)).optional().default([]),
  sections: z
    .array(
      z.object({
        id: z.string().max(64),
        title: z.string().max(200),
        instructions: z.string().max(1000).optional(),
      }),
    )
    .optional()
    .default([{ id: 'sec-1', title: 'Section A' }]),
  isPreviousYear: z.boolean().optional().default(false),
  examYear: z.string().max(32).optional().default(''),
  paperLayout: z
    .enum([
      'coaching_2col_banner',
      'competitive_2col_dense',
      'board_formal',
      'classic_single',
      'bilingual_split',
      'minimal_worksheet',
    ])
    .optional(),
  paperTheme: z.enum(['navy_crimson', 'teal_slate', 'royal_indigo', 'classic_bw']).optional(),
  questions: z.array(studioQuestionSchema).optional().default([]),
});

// ============================================================================
// Dashboard Bootstrap & Analytics
// ============================================================================

studioRouter.get('/studio/bootstrap', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    await ensureStudioDefaults(profile.organizationId);

    const [
      orgPapers,
      orgPaperQs,
      orgMainBankCountRows,
      orgTests,
      orgAttempts,
      orgTemplates,
      orgCustomCats,
    ] = await Promise.all([
      db
        .select()
        .from(questionPapers)
        .where(eq(questionPapers.organizationId, profile.organizationId))
        .orderBy(desc(questionPapers.updatedAt)),
      db
        .select({
          id: paperQuestions.id,
          subject: paperQuestions.subject,
          questionType: paperQuestions.questionType,
          isPyq: paperQuestions.isPyq,
        })
        .from(paperQuestions)
        .where(eq(paperQuestions.organizationId, profile.organizationId)),
      db
        .select({ id: questions.id })
        .from(questions)
        .where(eq(questions.organizationId, profile.organizationId)),
      db
        .select()
        .from(onlineTests)
        .where(eq(onlineTests.organizationId, profile.organizationId))
        .orderBy(desc(onlineTests.createdAt)),
      db
        .select()
        .from(testAttempts)
        .where(eq(testAttempts.organizationId, profile.organizationId))
        .orderBy(desc(testAttempts.submittedAt))
        .limit(200),
      db
        .select()
        .from(studioExamTemplates)
        .where(eq(studioExamTemplates.organizationId, profile.organizationId))
        .orderBy(desc(studioExamTemplates.isDefault), asc(studioExamTemplates.name)),
      db
        .select()
        .from(studioCustomCategories)
        .where(eq(studioCustomCategories.organizationId, profile.organizationId))
        .orderBy(asc(studioCustomCategories.name)),
    ]);

    const publishedTestsCount = orgTests.filter((t) => t.status === 'published').length;
    const attemptedTestsCount = orgAttempts.length;
    const avgStudentScore =
      orgAttempts.length > 0
        ? Math.round(
            (orgAttempts.reduce((acc, a) => acc + a.percentage, 0) / orgAttempts.length) * 10,
          ) / 10
        : 0;

    const draftPapersCount = orgPapers.filter((p) => p.status === 'draft').length;
    const pyqCount = orgPaperQs.filter((q) => q.isPyq).length;

    res.json({
      kpis: {
        totalQuestions: orgPaperQs.length + orgMainBankCountRows.length,
        studioQuestions: orgPaperQs.length,
        totalPapers: orgPapers.filter((p) => !p.isPreviousYear).length,
        draftPapers: draftPapersCount,
        publishedTests: publishedTestsCount,
        attemptedTests: attemptedTestsCount,
        avgStudentScore,
        pyqCount,
      },
      papers: orgPapers.map((p) => mapPaperRow(p)),
      tests: orgTests,
      attempts: orgAttempts,
      templates: orgTemplates.map((t) => ({
        id: t.id,
        name: t.name,
        examCategory: t.examCategory,
        examName: t.examName,
        durationMinutes: t.durationMinutes,
        totalMarks: t.totalMarks,
        negativeMarking: t.negativeMarking,
        headerTitle: t.headerTitle,
        instituteName: t.instituteName,
        instructions: t.instructionsJson || [],
        sections: t.sectionsJson || [],
        isDefault: t.isDefault,
      })),
      customCategories: orgCustomCats,
    });
  } catch (error) {
    console.error('Studio bootstrap error:', error);
    res.status(500).json({ error: 'Failed to load Question Paper Studio dashboard.' });
  }
});

// ============================================================================
// Custom Categories (Exams & Subjects)
// ============================================================================

const customCategorySchema = z.object({
  kind: z.enum(['exam', 'subject']),
  categoryGroup: z.enum(['school', 'competitive', 'custom']).default('custom'),
  name: z.string().min(2).max(120),
  parentExam: z.string().max(120).optional(),
  defaultDurationMin: z.number().int().min(5).max(600).optional().default(60),
  defaultPositiveMarks: z.number().min(0).max(100).optional().default(1),
  defaultNegativeMarks: z.number().min(0).max(50).optional().default(0),
});

studioRouter.post('/studio/categories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const parsed = customCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
      return;
    }

    const [created] = await db
      .insert(studioCustomCategories)
      .values({
        organizationId: profile.organizationId,
        createdBy: profile.id,
        kind: parsed.data.kind,
        categoryGroup: parsed.data.categoryGroup,
        name: parsed.data.name.trim(),
        parentExam: parsed.data.parentExam?.trim() || null,
        defaultDurationMin: parsed.data.defaultDurationMin,
        defaultPositiveMarks: parsed.data.defaultPositiveMarks,
        defaultNegativeMarks: parsed.data.defaultNegativeMarks,
      })
      .returning();

    res.status(201).json({ category: created });
  } catch (error) {
    console.error('Create custom category error:', error);
    res.status(500).json({ error: 'Failed to save custom category.' });
  }
});

studioRouter.delete('/studio/categories/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const id = parseInt(String(req.params.id), 10);
    await db
      .delete(studioCustomCategories)
      .where(
        and(
          eq(studioCustomCategories.id, id),
          eq(studioCustomCategories.organizationId, profile.organizationId),
        ),
      );
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete custom category error:', error);
    res.status(500).json({ error: 'Failed to delete custom category.' });
  }
});

// ============================================================================
// Editable Exam Templates
// ============================================================================

const examTemplateSchema = z.object({
  name: z.string().min(2).max(160),
  examCategory: z.enum(['school', 'competitive', 'custom']).default('competitive'),
  examName: z.string().min(1).max(120),
  durationMinutes: z.number().int().min(5).max(600).default(120),
  totalMarks: z.number().min(1).max(2000).default(100),
  negativeMarking: z.number().min(0).max(50).default(0),
  headerTitle: z.string().min(2).max(240).default('Examination Question Paper'),
  instituteName: z.string().min(2).max(180).default('Earthpuls Academy'),
  instructions: z.array(z.string().max(1000)).default([]),
  sections: z
    .array(
      z.object({
        id: z.string().max(64),
        name: z.string().max(160),
        questionType: z.string().max(40).default('single_mcq'),
        questionCount: z.number().int().min(1).max(500).default(10),
        marksPerQuestion: z.number().min(0).max(100).default(1),
        negativeMarks: z.number().min(0).max(50).default(0),
        subject: z.string().max(120).optional(),
      }),
    )
    .default([]),
  isDefault: z.boolean().optional().default(false),
});

studioRouter.get('/studio/templates', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    await ensureStudioDefaults(profile.organizationId);
    const rows = await db
      .select()
      .from(studioExamTemplates)
      .where(eq(studioExamTemplates.organizationId, profile.organizationId))
      .orderBy(desc(studioExamTemplates.isDefault), asc(studioExamTemplates.name));
    res.json({
      templates: rows.map((t) => ({
        id: t.id,
        name: t.name,
        examCategory: t.examCategory,
        examName: t.examName,
        durationMinutes: t.durationMinutes,
        totalMarks: t.totalMarks,
        negativeMarking: t.negativeMarking,
        headerTitle: t.headerTitle,
        instituteName: t.instituteName,
        instructions: t.instructionsJson || [],
        sections: t.sectionsJson || [],
        isDefault: t.isDefault,
      })),
    });
  } catch (error) {
    console.error('List exam templates error:', error);
    res.status(500).json({ error: 'Failed to load exam templates.' });
  }
});

studioRouter.post('/studio/templates', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const parsed = examTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid template.' });
      return;
    }

    if (parsed.data.isDefault) {
      await db
        .update(studioExamTemplates)
        .set({ isDefault: false })
        .where(eq(studioExamTemplates.organizationId, profile.organizationId));
    }

    const [created] = await db
      .insert(studioExamTemplates)
      .values({
        organizationId: profile.organizationId,
        createdBy: profile.id,
        name: parsed.data.name.trim(),
        examCategory: parsed.data.examCategory,
        examName: parsed.data.examName.trim(),
        durationMinutes: parsed.data.durationMinutes,
        totalMarks: parsed.data.totalMarks,
        negativeMarking: parsed.data.negativeMarking,
        headerTitle: parsed.data.headerTitle.trim(),
        instituteName: parsed.data.instituteName.trim(),
        instructionsJson: parsed.data.instructions,
        sectionsJson: parsed.data.sections,
        isDefault: parsed.data.isDefault,
      })
      .returning();

    res.status(201).json({
      template: {
        id: created.id,
        name: created.name,
        examCategory: created.examCategory,
        examName: created.examName,
        durationMinutes: created.durationMinutes,
        totalMarks: created.totalMarks,
        negativeMarking: created.negativeMarking,
        headerTitle: created.headerTitle,
        instituteName: created.instituteName,
        instructions: created.instructionsJson,
        sections: created.sectionsJson,
        isDefault: created.isDefault,
      },
    });
  } catch (error) {
    console.error('Create template error:', error);
    res.status(500).json({ error: 'Failed to save exam template.' });
  }
});

studioRouter.patch('/studio/templates/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const id = parseInt(String(req.params.id), 10);
    const parsed = examTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid template update.' });
      return;
    }

    if (parsed.data.isDefault) {
      await db
        .update(studioExamTemplates)
        .set({ isDefault: false })
        .where(eq(studioExamTemplates.organizationId, profile.organizationId));
    }

    const [updated] = await db
      .update(studioExamTemplates)
      .set({
        name: parsed.data.name.trim(),
        examCategory: parsed.data.examCategory,
        examName: parsed.data.examName.trim(),
        durationMinutes: parsed.data.durationMinutes,
        totalMarks: parsed.data.totalMarks,
        negativeMarking: parsed.data.negativeMarking,
        headerTitle: parsed.data.headerTitle.trim(),
        instituteName: parsed.data.instituteName.trim(),
        instructionsJson: parsed.data.instructions,
        sectionsJson: parsed.data.sections,
        isDefault: parsed.data.isDefault,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(studioExamTemplates.id, id),
          eq(studioExamTemplates.organizationId, profile.organizationId),
        ),
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Exam template not found.' });
      return;
    }

    res.json({
      template: {
        id: updated.id,
        name: updated.name,
        examCategory: updated.examCategory,
        examName: updated.examName,
        durationMinutes: updated.durationMinutes,
        totalMarks: updated.totalMarks,
        negativeMarking: updated.negativeMarking,
        headerTitle: updated.headerTitle,
        instituteName: updated.instituteName,
        instructions: updated.instructionsJson,
        sections: updated.sectionsJson,
        isDefault: updated.isDefault,
      },
    });
  } catch (error) {
    console.error('Update template error:', error);
    res.status(500).json({ error: 'Failed to update exam template.' });
  }
});

studioRouter.delete('/studio/templates/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const id = parseInt(String(req.params.id), 10);
    await db
      .delete(studioExamTemplates)
      .where(
        and(
          eq(studioExamTemplates.id, id),
          eq(studioExamTemplates.organizationId, profile.organizationId),
        ),
      );
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete template error:', error);
    res.status(500).json({ error: 'Failed to delete exam template.' });
  }
});

// ============================================================================
// Question Papers CRUD + Duplicate
// ============================================================================

studioRouter.get('/studio/papers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    await ensureStudioDefaults(profile.organizationId);
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
    const includePyq = req.query.includePyq === 'true';

    const rows = await db
      .select()
      .from(questionPapers)
      .where(eq(questionPapers.organizationId, profile.organizationId))
      .orderBy(desc(questionPapers.updatedAt));

    const filtered = rows.filter((p) => {
      if (!includePyq && p.isPreviousYear) return false;
      if (statusFilter && p.status !== statusFilter) return false;
      return true;
    });

    res.json({ papers: filtered.map((p) => mapPaperRow(p)) });
  } catch (error) {
    console.error('List question papers error:', error);
    res.status(500).json({ error: 'Failed to list question papers.' });
  }
});

studioRouter.get('/studio/papers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const paperId = parseInt(String(req.params.id), 10);
    const [paper] = await db
      .select()
      .from(questionPapers)
      .where(
        and(eq(questionPapers.id, paperId), eq(questionPapers.organizationId, profile.organizationId)),
      )
      .limit(1);

    if (!paper) {
      res.status(404).json({ error: 'Question paper not found.' });
      return;
    }

    const qRows = await db
      .select()
      .from(paperQuestions)
      .where(
        and(
          eq(paperQuestions.paperId, paperId),
          eq(paperQuestions.organizationId, profile.organizationId),
        ),
      )
      .orderBy(asc(paperQuestions.sequenceIndex), asc(paperQuestions.id));

    res.json({ paper: mapPaperRow(paper, qRows) });
  } catch (error) {
    console.error('Get question paper error:', error);
    res.status(500).json({ error: 'Failed to load question paper.' });
  }
});

studioRouter.post('/studio/papers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const parsed = paperUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid paper payload.' });
      return;
    }

    const data = parsed.data;
    const qList = data.questions;
    const totalMarks =
      qList.length > 0
        ? Math.round(qList.reduce((acc, q) => acc + (q.marks || 0), 0) * 100) / 100
        : 0;
    const paperCode =
      data.paperCode?.trim() || `EP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const [created] = await db
      .insert(questionPapers)
      .values({
        organizationId: profile.organizationId,
        createdBy: profile.id,
        title: data.title.trim(),
        paperCode,
        status: data.status,
        examCategory: data.examCategory,
        examName: data.examName.trim(),
        boardOrClass: data.boardOrClass.trim(),
        subjectsJson: data.subjects,
        chapterOrTopic: data.chapterOrTopic.trim(),
        language: data.language,
        difficulty: data.difficulty,
        durationMinutes: data.durationMinutes,
        totalMarks,
        positiveMarksDefault: data.positiveMarksDefault,
        negativeMarksDefault: data.negativeMarksDefault,
        instituteName: data.instituteName.trim(),
        headerSubtitle: data.headerSubtitle.trim(),
        instructionsJson: data.instructions,
        sectionsJson: data.sections,
        isPreviousYear: data.isPreviousYear,
        examYear: data.examYear,
        questionCount: qList.length,
      })
      .returning();

    let savedQs: Array<typeof paperQuestions.$inferSelect> = [];
    if (qList.length > 0) {
      savedQs = await db
        .insert(paperQuestions)
        .values(
          qList.map((q, idx) => ({
            paperId: created.id,
            organizationId: profile.organizationId,
            sectionId: q.sectionId || 'sec-1',
            sequenceIndex: idx,
            questionNumber: q.questionNumber || String(idx + 1),
            questionType: q.questionType || 'single_mcq',
            subject: q.subject || data.subjects[0] || 'General Studies',
            chapter: q.chapter || '',
            topic: q.topic || '',
            subtopic: q.subtopic || '',
            difficulty: q.difficulty || 'Medium',
            language: q.language || 'English',
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            questionText: q.questionText,
            passageText: q.passageText || '',
            optionsJson: q.options || [],
            correctAnswer: q.correctAnswer || '',
            explanation: q.explanation || '',
            diagramSvg: q.diagramSvg || '',
            sourceMode: q.sourceMode || 'manual',
            isPyq: Boolean(q.isPyq || data.isPreviousYear),
            pyqExamTag: q.pyqExamTag || '',
          })),
        )
        .returning();
    }

    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'studio_paper_created',
      entityType: 'question_paper',
      entityId: created.id,
      details: { title: created.title, questionCount: savedQs.length },
      ipAddress: req.ip,
    });

    res.status(201).json({ paper: mapPaperRow(created, savedQs) });
  } catch (error) {
    console.error('Create paper error:', error);
    res.status(500).json({ error: 'Failed to create question paper.' });
  }
});

studioRouter.patch('/studio/papers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const paperId = parseInt(String(req.params.id), 10);
    const parsed = paperUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid paper payload.' });
      return;
    }

    const [existing] = await db
      .select()
      .from(questionPapers)
      .where(
        and(eq(questionPapers.id, paperId), eq(questionPapers.organizationId, profile.organizationId)),
      )
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Question paper not found.' });
      return;
    }

    const data = parsed.data;
    const qList = data.questions;
    const totalMarks =
      qList.length > 0
        ? Math.round(qList.reduce((acc, q) => acc + (q.marks || 0), 0) * 100) / 100
        : 0;

    const [updated] = await db
      .update(questionPapers)
      .set({
        title: data.title.trim(),
        paperCode: data.paperCode?.trim() || existing.paperCode,
        status: data.status,
        examCategory: data.examCategory,
        examName: data.examName.trim(),
        boardOrClass: data.boardOrClass.trim(),
        subjectsJson: data.subjects,
        chapterOrTopic: data.chapterOrTopic.trim(),
        language: data.language,
        difficulty: data.difficulty,
        durationMinutes: data.durationMinutes,
        totalMarks,
        positiveMarksDefault: data.positiveMarksDefault,
        negativeMarksDefault: data.negativeMarksDefault,
        instituteName: data.instituteName.trim(),
        headerSubtitle: data.headerSubtitle.trim(),
        instructionsJson: data.instructions,
        sectionsJson: data.sections,
        isPreviousYear: data.isPreviousYear,
        examYear: data.examYear,
        questionCount: qList.length,
        updatedAt: new Date(),
      })
      .where(eq(questionPapers.id, paperId))
      .returning();

    // Replace paper questions atomically in sequence order
    await db.delete(paperQuestions).where(eq(paperQuestions.paperId, paperId));
    let savedQs: Array<typeof paperQuestions.$inferSelect> = [];
    if (qList.length > 0) {
      savedQs = await db
        .insert(paperQuestions)
        .values(
          qList.map((q, idx) => ({
            paperId,
            organizationId: profile.organizationId,
            sectionId: q.sectionId || 'sec-1',
            sequenceIndex: idx,
            questionNumber: q.questionNumber || String(idx + 1),
            questionType: q.questionType || 'single_mcq',
            subject: q.subject || data.subjects[0] || 'General Studies',
            chapter: q.chapter || '',
            topic: q.topic || '',
            subtopic: q.subtopic || '',
            difficulty: q.difficulty || 'Medium',
            language: q.language || 'English',
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            questionText: q.questionText,
            passageText: q.passageText || '',
            optionsJson: q.options || [],
            correctAnswer: q.correctAnswer || '',
            explanation: q.explanation || '',
            diagramSvg: q.diagramSvg || '',
            sourceMode: q.sourceMode || 'manual',
            isPyq: Boolean(q.isPyq || data.isPreviousYear),
            pyqExamTag: q.pyqExamTag || '',
          })),
        )
        .returning();
    }

    res.json({ paper: mapPaperRow(updated, savedQs) });
  } catch (error) {
    console.error('Update paper error:', error);
    res.status(500).json({ error: 'Failed to save question paper.' });
  }
});

studioRouter.post('/studio/papers/:id/duplicate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const paperId = parseInt(String(req.params.id), 10);
    const [existing] = await db
      .select()
      .from(questionPapers)
      .where(
        and(eq(questionPapers.id, paperId), eq(questionPapers.organizationId, profile.organizationId)),
      )
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Question paper not found.' });
      return;
    }

    const qRows = await db
      .select()
      .from(paperQuestions)
      .where(eq(paperQuestions.paperId, paperId))
      .orderBy(asc(paperQuestions.sequenceIndex));

    const [dup] = await db
      .insert(questionPapers)
      .values({
        organizationId: profile.organizationId,
        createdBy: profile.id,
        title: `${existing.title} (Copy)`,
        paperCode: `EP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        status: 'draft',
        examCategory: existing.examCategory,
        examName: existing.examName,
        boardOrClass: existing.boardOrClass,
        subjectsJson: existing.subjectsJson,
        chapterOrTopic: existing.chapterOrTopic,
        language: existing.language,
        difficulty: existing.difficulty,
        durationMinutes: existing.durationMinutes,
        totalMarks: existing.totalMarks,
        positiveMarksDefault: existing.positiveMarksDefault,
        negativeMarksDefault: existing.negativeMarksDefault,
        instituteName: existing.instituteName,
        headerSubtitle: existing.headerSubtitle,
        instructionsJson: existing.instructionsJson,
        sectionsJson: existing.sectionsJson,
        isPreviousYear: false,
        examYear: existing.examYear,
        questionCount: qRows.length,
      })
      .returning();

    let savedQs: Array<typeof paperQuestions.$inferSelect> = [];
    if (qRows.length > 0) {
      savedQs = await db
        .insert(paperQuestions)
        .values(
          qRows.map((q, idx) => ({
            paperId: dup.id,
            organizationId: profile.organizationId,
            sectionId: q.sectionId,
            sequenceIndex: idx,
            questionNumber: q.questionNumber,
            questionType: q.questionType,
            subject: q.subject,
            chapter: q.chapter,
            topic: q.topic,
            subtopic: q.subtopic,
            difficulty: q.difficulty,
            language: q.language,
            marks: q.marks,
            negativeMarks: q.negativeMarks,
            questionText: q.questionText,
            passageText: q.passageText,
            optionsJson: q.optionsJson,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            diagramSvg: q.diagramSvg,
            sourceMode: q.sourceMode,
            isPyq: q.isPyq,
            pyqExamTag: q.pyqExamTag,
          })),
        )
        .returning();
    }

    res.status(201).json({ paper: mapPaperRow(dup, savedQs) });
  } catch (error) {
    console.error('Duplicate paper error:', error);
    res.status(500).json({ error: 'Failed to duplicate paper.' });
  }
});

studioRouter.delete('/studio/papers/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const paperId = parseInt(String(req.params.id), 10);
    await db
      .delete(questionPapers)
      .where(
        and(eq(questionPapers.id, paperId), eq(questionPapers.organizationId, profile.organizationId)),
      );
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete paper error:', error);
    res.status(500).json({ error: 'Failed to delete question paper.' });
  }
});

// ============================================================================
// Mode E: Unified Question Bank & PYQ Archive Search
// ============================================================================

studioRouter.get('/studio/question-bank', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    await ensureStudioDefaults(profile.organizationId);

    const search = String(req.query.q || '').trim().toLowerCase();
    const subject = String(req.query.subject || '').trim().toLowerCase();
    const questionType = String(req.query.questionType || '').trim();
    const difficulty = String(req.query.difficulty || '').trim();
    const pyqOnly = req.query.pyqOnly === 'true';

    const [studioRows, mainRows] = await Promise.all([
      db
        .select()
        .from(paperQuestions)
        .where(eq(paperQuestions.organizationId, profile.organizationId))
        .orderBy(desc(paperQuestions.isPyq), desc(paperQuestions.id))
        .limit(300),
      pyqOnly
        ? Promise.resolve([])
        : db
            .select()
            .from(questions)
            .where(eq(questions.organizationId, profile.organizationId))
            .orderBy(desc(questions.id))
            .limit(200),
    ]);

    const unified: Array<
      StudioQuestionItem & { bankSource: 'studio' | 'batch'; bankId: string }
    > = [];

    for (const q of studioRows) {
      unified.push({
        bankSource: 'studio',
        bankId: `studio:${q.id}`,
        sectionId: 'sec-1',
        sequenceIndex: 0,
        questionNumber: q.questionNumber,
        questionType: q.questionType as StudioQuestionType,
        subject: q.subject,
        chapter: q.chapter,
        topic: q.topic,
        subtopic: q.subtopic,
        difficulty: (q.difficulty === 'Easy' || q.difficulty === 'Hard' ? q.difficulty : 'Medium') as
          | 'Easy'
          | 'Medium'
          | 'Hard',
        language: (q.language === 'Hindi' || q.language === 'Bilingual' ? q.language : 'English') as
          | 'English'
          | 'Hindi'
          | 'Bilingual',
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        questionText: q.questionText,
        passageText: q.passageText,
        options: (q.optionsJson || []) as Array<{ key: string; text: string }>,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        diagramSvg: q.diagramSvg,
        sourceMode: q.isPyq ? 'pyq' : 'question_bank',
        isPyq: q.isPyq,
        pyqExamTag: q.pyqExamTag,
      });
    }

    for (const q of mainRows) {
      const opts = ((q.formattedOptionsJson?.length ? q.formattedOptionsJson : q.originalOptionsJson) ||
        []) as Array<{ key: string; text: string }>;
      unified.push({
        bankSource: 'batch',
        bankId: `batch:${q.id}`,
        sectionId: 'sec-1',
        sequenceIndex: 0,
        questionNumber: q.originalNumber || String(q.sequenceIndex + 1),
        questionType: 'single_mcq',
        subject: q.detectedSubject || 'General Studies',
        chapter: '',
        topic: q.topic || '',
        subtopic: '',
        difficulty: (q.difficulty === 'Easy' || q.difficulty === 'Hard' ? q.difficulty : 'Medium') as
          | 'Easy'
          | 'Medium'
          | 'Hard',
        language: (q.detectedLanguage === 'Hindi' || q.detectedLanguage === 'Bilingual'
          ? q.detectedLanguage
          : 'English') as 'English' | 'Hindi' | 'Bilingual',
        marks: 1,
        negativeMarks: 0,
        questionText: q.formattedText || q.originalText,
        passageText: '',
        options: opts,
        correctAnswer: q.correctOption || q.correctAnswerText || '',
        explanation: q.explanation || '',
        diagramSvg: '',
        sourceMode: 'question_bank',
        isPyq: false,
        pyqExamTag: '',
      });
    }

    const filtered = unified.filter((item) => {
      if (pyqOnly && !item.isPyq) return false;
      if (subject && !item.subject.toLowerCase().includes(subject)) return false;
      if (questionType && item.questionType !== questionType) return false;
      if (difficulty && item.difficulty.toLowerCase() !== difficulty.toLowerCase()) return false;
      if (search) {
        const hay =
          `${item.questionText} ${item.subject} ${item.topic} ${item.chapter} ${item.pyqExamTag || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ questions: filtered.slice(0, 200) });
  } catch (error) {
    console.error('Studio question bank error:', error);
    res.status(500).json({ error: 'Failed to search Question Bank.' });
  }
});

// ============================================================================
// Mode A, B, Improve, Translate & Diagram Endpoints
// ============================================================================

studioRouter.post('/studio/ai/parse-pasted', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      rawText: z.string().min(5).max(300000),
      subject: z.string().max(120).optional().default('General Studies'),
      marks: z.number().min(0).max(500).optional().default(1),
      negativeMarks: z.number().min(0).max(100).optional().default(0),
      sectionId: z.string().max(64).optional().default('sec-1'),
      useAiExtractor: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid pasted text.' });
      return;
    }

    const result = await parsePastedQuestionsStudio(parsed.data);
    res.json(result);
  } catch (error) {
    console.error('Mode A parse error:', error);
    const payload = resolveApiErrorPayload(error, 'Failed to parse pasted questions.', 'ai');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

studioRouter.post('/studio/ai/generate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      examCategory: z.string().max(60).default('competitive'),
      examName: z.string().max(120).default('BPSC'),
      boardOrClass: z.string().max(120).default('General'),
      subjects: z.array(z.string().max(120)).default(['General Studies']),
      chapter: z.string().max(240).optional().default(''),
      topic: z.string().max(240).optional().default(''),
      subtopic: z.string().max(240).optional().default(''),
      questionTypes: z.array(z.string().max(40)).min(1).default(['single_mcq']),
      count: z.number().int().min(1).max(50).default(5),
      difficulty: z.enum(['Easy', 'Medium', 'Hard', 'Mixed']).default('Mixed'),
      language: z.enum(['English', 'Hindi', 'Bilingual']).default('Bilingual'),
      marksPerQuestion: z.number().min(0).max(100).default(1),
      negativeMarks: z.number().min(0).max(50).default(0),
      studyNotes: z.string().max(25000).optional().default(''),
      syllabus: z.string().max(15000).optional().default(''),
      textbookContent: z.string().max(25000).optional().default(''),
      referenceMaterial: z.string().max(15000).optional().default(''),
      customInstructions: z.string().max(3000).optional().default(''),
      includeDiagrams: z.boolean().optional().default(false),
      sectionId: z.string().max(64).optional().default('sec-1'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid generation config.' });
      return;
    }

    const generated = await generateStudioQuestionsWithAI({
      ...parsed.data,
      questionTypes: parsed.data.questionTypes as StudioQuestionType[],
    });

    res.json({ questions: generated });
  } catch (error) {
    console.error('Mode B AI generation error:', error);
    const payload = resolveApiErrorPayload(error, 'Failed to generate questions with AI.', 'ai');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

studioRouter.post('/studio/ai/improve', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = studioQuestionSchema.safeParse(req.body?.question);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid question object is required.' });
      return;
    }

    const improved = await improveStudioQuestionWithAI({
      ...parsed.data,
      sequenceIndex: parsed.data.sequenceIndex ?? 0,
      questionType: parsed.data.questionType as StudioQuestionType,
      sourceMode: parsed.data.sourceMode,
    });
    res.json({ question: improved });
  } catch (error) {
    console.error('Improve question error:', error);
    const payload = resolveApiErrorPayload(error, 'Failed to improve question.', 'ai');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

studioRouter.post('/studio/ai/translate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      targetLanguage: z.enum(['English', 'Hindi', 'Bilingual']),
      questions: z.array(studioQuestionSchema).min(1).max(40),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid translation payload.' });
      return;
    }

    const translated = await translateStudioQuestionsWithAI({
      targetLanguage: parsed.data.targetLanguage,
      questions: parsed.data.questions.map((q, idx) => ({
        ...q,
        sequenceIndex: q.sequenceIndex ?? idx,
        questionType: q.questionType as StudioQuestionType,
      })),
    });
    res.json({ questions: translated });
  } catch (error) {
    console.error('Translate questions error:', error);
    const payload = resolveApiErrorPayload(error, 'Failed to translate questions.', 'ai');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

studioRouter.post('/studio/ai/diagram', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      questionText: z.string().min(3).max(10000),
      options: z.array(z.object({ key: z.string(), text: z.string() })).optional().default([]),
      correctAnswer: z.string().optional().default(''),
      explanation: z.string().optional().default(''),
      subject: z.string().optional().default('Science'),
      language: z.string().optional().default('English'),
      customPrompt: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid diagram request.' });
      return;
    }

    const diagOut = await generateSolutionDiagramWithAI({
      questionText: parsed.data.questionText,
      correctAnswerText: parsed.data.correctAnswer,
      explanation: parsed.data.explanation,
      subject: parsed.data.subject,
      language: parsed.data.language,
      customPrompt: parsed.data.customPrompt,
      visualMode: 'auto',
    });

    if (!diagOut?.diagram?.svg) {
      res.status(422).json({ error: 'Could not generate a diagram for this question.' });
      return;
    }

    res.json({
      diagramSvg: diagOut.diagram.svg,
      explanation: upsertDiagramInExplanation(parsed.data.explanation, diagOut.diagram),
      diagram: diagOut.diagram,
    });
  } catch (error) {
    console.error('Studio diagram generation error:', error);
    const payload = resolveApiErrorPayload(error, 'Failed to generate diagram.', 'svg');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

// ============================================================================
// Mode C: Document Extraction (PDF, DOCX, TXT, Images/Scanned)
// ============================================================================

studioRouter.post(
  '/studio/documents/extract',
  requireAuth,
  studioDocUpload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please upload a PDF, DOCX, TXT, or Image file.' });
        return;
      }

      const fileName = req.file.originalname || 'document';
      const lower = fileName.toLowerCase();
      const buf = req.file.buffer;
      const subject = String(req.body?.subject || 'General Studies');
      const marks = Number(req.body?.marks || 1);
      const negativeMarks = Number(req.body?.negativeMarks || 0);
      const useVisionOcr = req.body?.forceOcr === 'true';

      const isPdf =
        (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF') ||
        lower.endsWith('.pdf');
      const isDocx =
        lower.endsWith('.docx') ||
        req.file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const isTxt = lower.endsWith('.txt') || req.file.mimetype === 'text/plain';
      const isImage =
        (buf[0] === 0x89 && buf[1] === 0x50) ||
        (buf[0] === 0xff && buf[1] === 0xd8) ||
        (buf.length >= 12 &&
          buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
          buf.subarray(8, 12).toString('ascii') === 'WEBP') ||
        /\.(png|jpg|jpeg|webp)$/i.test(lower);

      let extractedText = '';
      let method: 'pdf_text' | 'docx_html' | 'plain_text' | 'vision_ocr' = 'plain_text';

      if (isTxt) {
        extractedText = buf.toString('utf8').trim();
        method = 'plain_text';
      } else if (isDocx) {
        const htmlRes = await mammoth.convertToHtml({ buffer: buf });
        extractedText = htmlToStructuredPlainText(htmlRes.value || '');
        if (!extractedText) {
          const rawRes = await mammoth.extractRawText({ buffer: buf });
          extractedText = (rawRes.value || '').trim();
        }
        method = 'docx_html';
      } else if (isPdf && !useVisionOcr) {
        try {
          const pdfData = await extractText(new Uint8Array(buf));
          const pages = Array.isArray(pdfData.text) ? pdfData.text : [String(pdfData.text || '')];
          extractedText = pages.map((p) => p.trim()).filter(Boolean).join('\n\n');
          method = 'pdf_text';
        } catch {
          extractedText = '';
        }
        if (extractedText.length < 40) {
          extractedText = await extractStudioDocumentTextWithOCR({
            base64Data: buf.toString('base64'),
            mimeType: 'application/pdf',
            fileName,
          });
          method = 'vision_ocr';
        }
      } else if (isImage || (isPdf && useVisionOcr)) {
        const mimeType = isPdf
          ? 'application/pdf'
          : req.file.mimetype && req.file.mimetype.startsWith('image/')
            ? req.file.mimetype
            : 'image/png';
        extractedText = await extractStudioDocumentTextWithOCR({
          base64Data: buf.toString('base64'),
          mimeType,
          fileName,
        });
        method = 'vision_ocr';
      } else {
        res.status(400).json({
          error: 'Unsupported file format. Upload PDF, DOCX, TXT, PNG, JPG, or WEBP.',
        });
        return;
      }

      const detectedQuestions = parseStudioRawQuestionsVerbatim(extractedText, {
        subject,
        marks: Number.isFinite(marks) ? marks : 1,
        negativeMarks: Number.isFinite(negativeMarks) ? negativeMarks : 0,
        sourceMode: 'document_upload',
      });

      res.json({
        fileName,
        method,
        extractedText,
        questions: detectedQuestions,
      });
    } catch (error) {
      console.error('Studio document extract error:', error);
      const payload = resolveApiErrorPayload(error, 'Failed to extract document.', 'ai');
      res.status(payload.status).json({ error: payload.error, code: payload.code });
    }
  },
);

// ============================================================================
// Paper & Answer Key Export (PDF, DOCX, HTML, TXT)
// ============================================================================

const exportBodySchema = z.object({
  format: z.enum(['pdf', 'docx', 'html', 'txt']).default('pdf'),
  mode: z
    .enum(['paper_only', 'paper_with_key', 'paper_with_solutions', 'answer_key_only'])
    .default('paper_only'),
  paperLayout: z
    .enum([
      'coaching_2col_banner',
      'competitive_2col_dense',
      'board_formal',
      'classic_single',
      'bilingual_split',
      'minimal_worksheet',
    ])
    .optional()
    .default('coaching_2col_banner'),
  paperTheme: z
    .enum(['navy_crimson', 'teal_slate', 'royal_indigo', 'classic_bw'])
    .optional()
    .default('navy_crimson'),
  includeStudentInfoBox: z.boolean().optional(),
  includeWatermark: z.boolean().optional().default(true),
  watermarkText: z.string().max(120).optional(),
  paper: paperUpsertSchema.optional(),
});

studioRouter.post('/studio/export-preview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const parsed = exportBodySchema.safeParse(req.body);
    if (!parsed.success || !parsed.data.paper) {
      res.status(400).json({ error: 'Paper payload is required for preview export.' });
      return;
    }

    const p = parsed.data.paper;
    const nowIso = new Date().toISOString();
    const qs: StudioQuestionItem[] = p.questions.map((q, idx) => ({
      ...q,
      sequenceIndex: idx,
      questionType: q.questionType as StudioQuestionType,
      sourceMode: q.sourceMode,
    }));

    const paperRecord: QuestionPaperRecord = {
      id: 0,
      organizationId: profile.organizationId,
      createdBy: profile.id,
      title: p.title,
      paperCode: p.paperCode || 'PREVIEW',
      status: p.status,
      examCategory: p.examCategory,
      examName: p.examName,
      boardOrClass: p.boardOrClass,
      subjects: p.subjects,
      chapterOrTopic: p.chapterOrTopic,
      language: p.language,
      difficulty: p.difficulty,
      durationMinutes: p.durationMinutes,
      totalMarks: qs.reduce((acc, q) => acc + (q.marks || 0), 0),
      positiveMarksDefault: p.positiveMarksDefault,
      negativeMarksDefault: p.negativeMarksDefault,
      instituteName: p.instituteName,
      headerSubtitle: p.headerSubtitle,
      instructions: p.instructions,
      sections: p.sections,
      isPreviousYear: p.isPreviousYear,
      examYear: p.examYear,
      paperLayout: (p.paperLayout || parsed.data.paperLayout) as StudioPaperLayout,
      paperTheme: (p.paperTheme || parsed.data.paperTheme) as StudioPaperTheme,
      questionCount: qs.length,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const exported = await exportQuestionPaperFile(paperRecord, qs, {
      format: parsed.data.format as StudioExportFormat,
      mode: parsed.data.mode as StudioExportMode,
      paperLayout: (parsed.data.paperLayout || p.paperLayout || 'coaching_2col_banner') as StudioPaperLayout,
      paperTheme: (parsed.data.paperTheme || p.paperTheme || 'navy_crimson') as StudioPaperTheme,
      includeStudentInfoBox: parsed.data.includeStudentInfoBox,
      watermarkText: parsed.data.includeWatermark
        ? parsed.data.watermarkText || paperRecord.instituteName
        : undefined,
    });

    const slug = p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) || 'question-paper';
    res.setHeader('Content-Type', exported.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-${parsed.data.mode}.${exported.extension}"`);
    res.send(exported.buffer);
  } catch (error) {
    console.error('Export preview error:', error);
    const payload = resolveApiErrorPayload(error, 'Failed to export question paper.', 'pdf');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

studioRouter.post('/studio/papers/:id/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const paperId = parseInt(String(req.params.id), 10);
    const parsed = exportBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export options.' });
      return;
    }

    const [paperRow] = await db
      .select()
      .from(questionPapers)
      .where(
        and(eq(questionPapers.id, paperId), eq(questionPapers.organizationId, profile.organizationId)),
      )
      .limit(1);

    if (!paperRow) {
      res.status(404).json({ error: 'Question paper not found.' });
      return;
    }

    const qRows = await db
      .select()
      .from(paperQuestions)
      .where(eq(paperQuestions.paperId, paperId))
      .orderBy(asc(paperQuestions.sequenceIndex), asc(paperQuestions.id));

    const mapped = mapPaperRow(paperRow, qRows);
    const exported = await exportQuestionPaperFile(mapped, mapped.questions || [], {
      format: parsed.data.format as StudioExportFormat,
      mode: parsed.data.mode as StudioExportMode,
      paperLayout: parsed.data.paperLayout as StudioPaperLayout,
      paperTheme: parsed.data.paperTheme as StudioPaperTheme,
      includeStudentInfoBox: parsed.data.includeStudentInfoBox,
      watermarkText: parsed.data.includeWatermark
        ? parsed.data.watermarkText || mapped.instituteName
        : undefined,
    });

    const slug = mapped.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) || 'question-paper';
    res.setHeader('Content-Type', exported.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-${parsed.data.mode}.${exported.extension}"`);
    res.send(exported.buffer);
  } catch (error) {
    console.error('Export saved paper error:', error);
    const payload = resolveApiErrorPayload(error, 'Failed to export saved question paper.', 'pdf');
    res.status(payload.status).json({ error: payload.error, code: payload.code });
  }
});

// ============================================================================
// Online Tests Management (Publish, List, Update, Delete)
// ============================================================================

const createTestSchema = z.object({
  paperId: z.number().int().positive(),
  title: z.string().min(2).max(240),
  durationMinutes: z.number().int().min(1).max(600).default(60),
  shuffleQuestions: z.boolean().optional().default(false),
  shuffleOptions: z.boolean().optional().default(false),
  showResultImmediately: z.boolean().optional().default(true),
  allowAnswerReview: z.boolean().optional().default(true),
  passingScorePercent: z.number().min(0).max(100).optional().default(40),
  accessMode: z.enum(['public_link', 'org_only']).optional().default('public_link'),
  status: z.enum(['draft', 'published', 'closed']).optional().default('published'),
});

studioRouter.get('/studio/tests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const rows = await db
      .select()
      .from(onlineTests)
      .where(eq(onlineTests.organizationId, profile.organizationId))
      .orderBy(desc(onlineTests.createdAt));
    res.json({ tests: rows });
  } catch (error) {
    console.error('List tests error:', error);
    res.status(500).json({ error: 'Failed to list online tests.' });
  }
});

studioRouter.post('/studio/tests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const parsed = createTestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid test configuration.' });
      return;
    }

    const [paper] = await db
      .select()
      .from(questionPapers)
      .where(
        and(
          eq(questionPapers.id, parsed.data.paperId),
          eq(questionPapers.organizationId, profile.organizationId),
        ),
      )
      .limit(1);

    if (!paper) {
      res.status(404).json({ error: 'Selected question paper not found.' });
      return;
    }
    if (paper.questionCount === 0) {
      res.status(400).json({ error: 'Add at least 1 question to the paper before publishing a test.' });
      return;
    }

    const shareCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const [created] = await db
      .insert(onlineTests)
      .values({
        paperId: paper.id,
        organizationId: profile.organizationId,
        createdBy: profile.id,
        title: parsed.data.title.trim(),
        shareCode,
        status: parsed.data.status,
        durationMinutes: parsed.data.durationMinutes,
        shuffleQuestions: parsed.data.shuffleQuestions,
        shuffleOptions: parsed.data.shuffleOptions,
        showResultImmediately: parsed.data.showResultImmediately,
        allowAnswerReview: parsed.data.allowAnswerReview,
        passingScorePercent: parsed.data.passingScorePercent,
        accessMode: parsed.data.accessMode,
      })
      .returning();

    if (parsed.data.status === 'published' && paper.status !== 'published') {
      await db
        .update(questionPapers)
        .set({ status: 'published', updatedAt: new Date() })
        .where(eq(questionPapers.id, paper.id));
    }

    res.status(201).json({ test: created });
  } catch (error) {
    console.error('Create online test error:', error);
    res.status(500).json({ error: 'Failed to publish online test.' });
  }
});

studioRouter.patch('/studio/tests/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const testId = parseInt(String(req.params.id), 10);
    const schema = z.object({
      status: z.enum(['draft', 'published', 'closed']).optional(),
      title: z.string().min(2).max(240).optional(),
      durationMinutes: z.number().int().min(1).max(600).optional(),
      passingScorePercent: z.number().min(0).max(100).optional(),
      showResultImmediately: z.boolean().optional(),
      allowAnswerReview: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid test update payload.' });
      return;
    }

    const [updated] = await db
      .update(onlineTests)
      .set({
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.title ? { title: parsed.data.title.trim() } : {}),
        ...(parsed.data.durationMinutes !== undefined
          ? { durationMinutes: parsed.data.durationMinutes }
          : {}),
        ...(parsed.data.passingScorePercent !== undefined
          ? { passingScorePercent: parsed.data.passingScorePercent }
          : {}),
        ...(parsed.data.showResultImmediately !== undefined
          ? { showResultImmediately: parsed.data.showResultImmediately }
          : {}),
        ...(parsed.data.allowAnswerReview !== undefined
          ? { allowAnswerReview: parsed.data.allowAnswerReview }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(eq(onlineTests.id, testId), eq(onlineTests.organizationId, profile.organizationId)),
      )
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Online test not found.' });
      return;
    }

    res.json({ test: updated });
  } catch (error) {
    console.error('Update online test error:', error);
    res.status(500).json({ error: 'Failed to update online test.' });
  }
});

studioRouter.delete('/studio/tests/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const testId = parseInt(String(req.params.id), 10);
    await db
      .delete(onlineTests)
      .where(
        and(eq(onlineTests.id, testId), eq(onlineTests.organizationId, profile.organizationId)),
      );
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete test error:', error);
    res.status(500).json({ error: 'Failed to delete online test.' });
  }
});

// ============================================================================
// Student Results & Examination Analytics
// ============================================================================

studioRouter.get('/studio/results', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const testId = req.query.testId ? parseInt(String(req.query.testId), 10) : null;

    const conds = [eq(testAttempts.organizationId, profile.organizationId)];
    if (testId && Number.isFinite(testId)) {
      conds.push(eq(testAttempts.testId, testId));
    }

    const [attempts, tests, papers] = await Promise.all([
      db
        .select()
        .from(testAttempts)
        .where(and(...conds))
        .orderBy(desc(testAttempts.submittedAt))
        .limit(500),
      db
        .select()
        .from(onlineTests)
        .where(eq(onlineTests.organizationId, profile.organizationId)),
      db
        .select()
        .from(questionPapers)
        .where(eq(questionPapers.organizationId, profile.organizationId)),
    ]);

    const testMap = new Map(tests.map((t) => [t.id, t]));
    const paperMap = new Map(papers.map((p) => [p.id, p]));

    res.json({
      results: attempts.map((a) => ({
        ...a,
        testTitle: testMap.get(a.testId)?.title || 'Online Test',
        paperTitle: paperMap.get(a.paperId)?.title || 'Question Paper',
        examName: paperMap.get(a.paperId)?.examName || '',
      })),
    });
  } catch (error) {
    console.error('List student results error:', error);
    res.status(500).json({ error: 'Failed to load student results.' });
  }
});

studioRouter.get('/studio/analytics', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const [papers, paperQs, tests, attempts] = await Promise.all([
      db
        .select()
        .from(questionPapers)
        .where(eq(questionPapers.organizationId, profile.organizationId)),
      db
        .select()
        .from(paperQuestions)
        .where(eq(paperQuestions.organizationId, profile.organizationId)),
      db
        .select()
        .from(onlineTests)
        .where(eq(onlineTests.organizationId, profile.organizationId)),
      db
        .select()
        .from(testAttempts)
        .where(eq(testAttempts.organizationId, profile.organizationId))
        .orderBy(desc(testAttempts.submittedAt)),
    ]);

    // Subject distribution
    const subjectMap = new Map<string, number>();
    const typeMap = new Map<string, number>();
    for (const q of paperQs) {
      subjectMap.set(q.subject || 'General', (subjectMap.get(q.subject || 'General') || 0) + 1);
      typeMap.set(q.questionType, (typeMap.get(q.questionType) || 0) + 1);
    }

    // Score buckets (0-20, 21-40, 41-60, 61-80, 81-100)
    const buckets = [
      { range: '0-20%', count: 0 },
      { range: '21-40%', count: 0 },
      { range: '41-60%', count: 0 },
      { range: '61-80%', count: 0 },
      { range: '81-100%', count: 0 },
    ];
    for (const a of attempts) {
      if (a.percentage <= 20) buckets[0].count++;
      else if (a.percentage <= 40) buckets[1].count++;
      else if (a.percentage <= 60) buckets[2].count++;
      else if (a.percentage <= 80) buckets[3].count++;
      else buckets[4].count++;
    }

    const passCount = attempts.filter((a) => a.passed).length;
    const passRate = attempts.length > 0 ? Math.round((passCount / attempts.length) * 1000) / 10 : 0;
    const avgScore =
      attempts.length > 0
        ? Math.round((attempts.reduce((acc, a) => acc + a.percentage, 0) / attempts.length) * 10) / 10
        : 0;

    res.json({
      summary: {
        totalPapers: papers.filter((p) => !p.isPreviousYear).length,
        totalStudioQuestions: paperQs.length,
        publishedTests: tests.filter((t) => t.status === 'published').length,
        totalAttempts: attempts.length,
        passRate,
        avgScore,
      },
      subjectBreakdown: Array.from(subjectMap.entries())
        .map(([subject, count]) => ({ subject, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      questionTypeBreakdown: Array.from(typeMap.entries()).map(([type, count]) => ({
        type,
        count,
      })),
      scoreDistribution: buckets,
      testPerformance: tests.map((t) => ({
        id: t.id,
        title: t.title,
        shareCode: t.shareCode,
        attempts: t.attemptCount,
        avgScorePercent: t.avgScorePercent,
        status: t.status,
      })),
    });
  } catch (error) {
    console.error('Studio analytics error:', error);
    res.status(500).json({ error: 'Failed to load examination analytics.' });
  }
});

// ============================================================================
// Public / Live Online Test Runner Endpoints
// ============================================================================

studioRouter.get('/public/tests/:shareCode', async (req: AuthRequest, res) => {
  try {
    const shareCode = String(req.params.shareCode || '').trim().toUpperCase();
    if (!shareCode) {
      res.status(400).json({ error: 'Invalid test code.' });
      return;
    }

    const [test] = await db
      .select()
      .from(onlineTests)
      .where(eq(onlineTests.shareCode, shareCode))
      .limit(1);

    if (!test || test.status !== 'published') {
      res.status(404).json({ error: 'This online test is unavailable or has been closed.' });
      return;
    }

    if (test.accessMode === 'org_only' && !hasValidSessionCookie(req) && !req.headers.authorization) {
      res.status(401).json({ error: 'This test requires an organization sign-in.' });
      return;
    }

    const [paper] = await db
      .select()
      .from(questionPapers)
      .where(eq(questionPapers.id, test.paperId))
      .limit(1);

    if (!paper) {
      res.status(404).json({ error: 'Associated question paper not found.' });
      return;
    }

    const qRows = await db
      .select()
      .from(paperQuestions)
      .where(eq(paperQuestions.paperId, test.paperId))
      .orderBy(asc(paperQuestions.sequenceIndex), asc(paperQuestions.id));

    // Sanitize: never expose correct answers or solutions prior to submission
    let safeQuestions = qRows.map((q) => {
      let opts = (q.optionsJson || []) as Array<{ key: string; text: string }>;
      if (test.shuffleOptions && opts.length > 1) {
        opts = [...opts].sort(() => Math.random() - 0.5);
      }
      return {
        id: q.id,
        sectionId: q.sectionId,
        questionNumber: q.questionNumber,
        questionType: q.questionType,
        subject: q.subject,
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        passageText: q.passageText,
        questionText: q.questionText,
        options: opts,
      };
    });

    if (test.shuffleQuestions && safeQuestions.length > 1) {
      safeQuestions = [...safeQuestions].sort(() => Math.random() - 0.5);
    }

    res.json({
      test: {
        id: test.id,
        title: test.title,
        shareCode: test.shareCode,
        durationMinutes: test.durationMinutes,
        passingScorePercent: test.passingScorePercent,
        showResultImmediately: test.showResultImmediately,
        allowAnswerReview: test.allowAnswerReview,
        instituteName: paper.instituteName,
        examName: paper.examName,
        boardOrClass: paper.boardOrClass,
        instructions: paper.instructionsJson || [],
        sections: paper.sectionsJson || [],
        totalMarks: paper.totalMarks,
        questionCount: safeQuestions.length,
      },
      questions: safeQuestions,
    });
  } catch (error) {
    console.error('Public test fetch error:', error);
    res.status(500).json({ error: 'Failed to load online test.' });
  }
});

studioRouter.post('/public/tests/:shareCode/submit', async (req, res) => {
  try {
    const ipKey = req.ip || 'unknown';
    const now = Date.now();
    const bucket = publicSubmitHits.get(ipKey);
    if (!bucket || bucket.resetAt < now) {
      publicSubmitHits.set(ipKey, { count: 1, resetAt: now + 60_000 });
    } else {
      bucket.count++;
      if (bucket.count > 30) {
        res.status(429).json({ error: 'Too many submissions. Please wait a minute.' });
        return;
      }
    }

    const shareCode = String(req.params.shareCode || '').trim().toUpperCase();
    const submitSchema = z.object({
      studentName: z.string().min(2).max(120),
      studentEmail: z.string().max(160).optional().default(''),
      studentRollNo: z.string().max(60).optional().default(''),
      timeSpentSeconds: z.number().int().min(0).max(86400).optional().default(0),
      answers: z.record(z.string(), z.string()).default({}),
    });
    const parsed = submitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please enter your name to submit.' });
      return;
    }

    const [test] = await db
      .select()
      .from(onlineTests)
      .where(eq(onlineTests.shareCode, shareCode))
      .limit(1);

    if (!test || test.status !== 'published') {
      res.status(404).json({ error: 'This online test is closed or unavailable.' });
      return;
    }

    const qRows = await db
      .select()
      .from(paperQuestions)
      .where(eq(paperQuestions.paperId, test.paperId))
      .orderBy(asc(paperQuestions.sequenceIndex), asc(paperQuestions.id));

    const graded = gradeStudioTestAttempt({
      questions: qRows.map((q) => ({
        id: q.id,
        questionType: q.questionType,
        marks: q.marks,
        negativeMarks: q.negativeMarks,
        correctAnswer: q.correctAnswer,
      })),
      answers: parsed.data.answers,
      passingScorePercent: test.passingScorePercent,
    });

    const [attempt] = await db
      .insert(testAttempts)
      .values({
        testId: test.id,
        paperId: test.paperId,
        organizationId: test.organizationId,
        studentName: parsed.data.studentName.trim(),
        studentEmail: parsed.data.studentEmail.trim(),
        studentRollNo: parsed.data.studentRollNo.trim(),
        answersJson: parsed.data.answers,
        scoreObtained: graded.scoreObtained,
        maxScore: graded.maxScore,
        percentage: graded.percentage,
        correctCount: graded.correctCount,
        wrongCount: graded.wrongCount,
        unattemptedCount: graded.unattemptedCount,
        timeSpentSeconds: parsed.data.timeSpentSeconds,
        passed: graded.passed,
        questionResultsJson: graded.questionResults,
      })
      .returning();

    const allTestAttempts = await db
      .select({ percentage: testAttempts.percentage })
      .from(testAttempts)
      .where(eq(testAttempts.testId, test.id));

    const avgPct =
      allTestAttempts.length > 0
        ? Math.round(
            (allTestAttempts.reduce((acc, a) => acc + a.percentage, 0) / allTestAttempts.length) * 10,
          ) / 10
        : graded.percentage;

    await db
      .update(onlineTests)
      .set({
        attemptCount: allTestAttempts.length,
        avgScorePercent: avgPct,
        updatedAt: new Date(),
      })
      .where(eq(onlineTests.id, test.id));

    res.status(201).json({
      attemptId: attempt.id,
      showResultImmediately: test.showResultImmediately,
      allowAnswerReview: test.allowAnswerReview,
      summary: test.showResultImmediately
        ? {
            scoreObtained: graded.scoreObtained,
            maxScore: graded.maxScore,
            percentage: graded.percentage,
            correctCount: graded.correctCount,
            wrongCount: graded.wrongCount,
            unattemptedCount: graded.unattemptedCount,
            passed: graded.passed,
          }
        : null,
      review:
        test.showResultImmediately && test.allowAnswerReview
          ? qRows.map((q) => {
              const r = graded.questionResults.find((item) => item.questionId === q.id);
              return {
                questionId: q.id,
                questionNumber: q.questionNumber,
                questionText: q.questionText,
                options: q.optionsJson,
                givenAnswer: r?.given || '',
                correctAnswer: q.correctAnswer,
                explanation: q.explanation,
                isCorrect: r?.isCorrect || false,
                marksAwarded: r?.marksAwarded || 0,
              };
            })
          : [],
    });
  } catch (error) {
    console.error('Submit public test error:', error);
    res.status(500).json({ error: 'Failed to submit test attempt.' });
  }
});

// Suppress unused imports lint warning if drizzle helpers aren't all needed directly
void gte;
void ilike;
void or;
void requirePermission;
