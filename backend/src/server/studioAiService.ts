import { GoogleGenAI } from '@google/genai';
import { safeParseAIJson } from '../utils/mcqParser.ts';
import { normalizeBareLatexOutsideDelimiters } from '../utils/mathSanitizer.ts';
import { questionBenefitsFromDiagram, upsertDiagramInExplanation } from '../utils/diagramHelper.ts';
import {
  chunkLargeQuestionText,
  inferStudioQuestionType,
  isCleanDeterministicParse,
  parseStudioRawQuestionsVerbatim,
} from '../utils/studioParser.ts';
import type { StudioOption, StudioQuestionItem, StudioQuestionType } from '../utils/studioTypes.ts';
import { STUDIO_QUESTION_TYPE_LABELS } from '../utils/studioTypes.ts';
import {
  generateSolutionDiagramWithAI,
  AIProviderError,
  classifyProviderError,
  resolveGeminiApiKey,
} from './aiService.ts';
import {
  callGroqJsonCompletion,
  DEFAULT_GROQ_MODEL,
  isGroqConfigured,
} from './visualGenerators.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new AIProviderError(
      'unconfigured',
      'Google Gemini API key is not configured. Set GEMINI_API_KEY in AI Studio Secrets or in your server .env file and restart the server.',
      false,
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new AIProviderError('timeout', `${label} timed out after ${Math.round(timeoutMs / 1000)}s.`, true));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runSingleGeminiJsonCall<T>(params: {
  model: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  systemInstruction: string;
  input:
    | string
    | Array<{ type: 'text'; text: string } | { type: 'image' | 'document'; mime_type: string; data: string }>;
  schema?: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  timeoutMs: number;
}): Promise<T> {
  const ai = getGeminiClient();
  const effectiveThinking =
    params.model === 'gemini-4-hydrogen' && params.thinkingLevel === 'minimal'
      ? 'low'
      : params.thinkingLevel;

  const interaction = await withTimeout(
    ai.interactions.create({
      model: params.model,
      input: params.input as never,
      system_instruction: params.systemInstruction,
      ...(effectiveThinking
        ? { generation_config: { thinking_level: effectiveThinking } }
        : {}),
      response_format: (params.schema
        ? { type: 'text', mime_type: 'application/json', schema: params.schema }
        : { type: 'text', mime_type: 'application/json' }) as never,
      store: false,
    }),
    params.timeoutMs,
    `Gemini Studio (${params.model})`,
  );

  const rawText = (interaction.output_text || '').trim();
  if (!rawText) {
    throw new AIProviderError('invalid_response', 'AI returned an empty response.', true);
  }
  const parsed = safeParseAIJson(rawText);
  if (!parsed) {
    throw new AIProviderError('invalid_json', 'AI returned malformed JSON output. Please retry.', true);
  }
  return parsed as T;
}

async function runGeminiJsonInteraction<T>(params: {
  model?: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';
  systemInstruction: string;
  input:
    | string
    | Array<{ type: 'text'; text: string } | { type: 'image' | 'document'; mime_type: string; data: string }>;
  schema?: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  timeoutMs?: number;
}): Promise<T> {
  const primary = params.model || 'gemini-4-hydrogen';
  const fallback: 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite' =
    primary === 'gemini-3.5-flash-lite' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
  const timeoutMs = params.timeoutMs ?? 55000;

  if (!resolveGeminiApiKey() && typeof params.input === 'string' && isGroqConfigured()) {
    const groqRes = await callGroqJsonCompletion({
      systemInstruction: params.systemInstruction,
      userPrompt: params.input,
      modelId: DEFAULT_GROQ_MODEL,
      timeoutMs: 30000,
      temperature: 0.1,
    });
    const groqParsed = safeParseAIJson(groqRes.rawText);
    if (groqParsed) return groqParsed as T;
  }

  try {
    return await runSingleGeminiJsonCall<T>({
      model: primary,
      systemInstruction: params.systemInstruction,
      input: params.input,
      schema: params.schema,
      thinkingLevel: params.thinkingLevel,
      timeoutMs,
    });
  } catch (err) {
    // Try Groq JSON fast fallback for string-only prompts if configured
    if (typeof params.input === 'string' && isGroqConfigured()) {
      try {
        const groqRes = await callGroqJsonCompletion({
          systemInstruction: params.systemInstruction,
          userPrompt: params.input,
          modelId: DEFAULT_GROQ_MODEL,
          timeoutMs: 30000,
          temperature: 0.1,
        });
        const groqParsed = safeParseAIJson(groqRes.rawText);
        if (groqParsed) return groqParsed as T;
      } catch {
        // Proceed to Gemini alternate model fallback
      }
    }

    // Retry once on alternate Gemini model if retryable / transient / timeout
    const classifiedErr = classifyProviderError(err);
    if (classifiedErr.retryable) {
      try {
        return await runSingleGeminiJsonCall<T>({
          model: fallback,
          systemInstruction: params.systemInstruction,
          input: params.input,
          schema: params.schema,
          thinkingLevel: fallback === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
          timeoutMs,
        });
      } catch (retryErr) {
        throw classifyProviderError(retryErr);
      }
    }
    throw classifiedErr;
  }
}

const QUESTION_ARRAY_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionNumber: { type: 'string' },
          questionType: { type: 'string' },
          subject: { type: 'string' },
          chapter: { type: 'string' },
          topic: { type: 'string' },
          subtopic: { type: 'string' },
          difficulty: { type: 'string' },
          language: { type: 'string' },
          marks: { type: 'number' },
          negativeMarks: { type: 'number' },
          passageText: { type: 'string' },
          questionText: { type: 'string' },
          options: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                text: { type: 'string' },
              },
              required: ['key', 'text'],
            },
          },
          correctAnswer: { type: 'string' },
          explanation: { type: 'string' },
          needsDiagram: { type: 'boolean' },
        },
        required: ['questionText', 'questionType', 'correctAnswer'],
      },
    },
  },
  required: ['questions'],
};

function sanitizeStudioQuestion(
  raw: Record<string, unknown>,
  idx: number,
  defaults: {
    subject: string;
    chapter?: string;
    topic?: string;
    marks: number;
    negativeMarks: number;
    sectionId: string;
    sourceMode: StudioQuestionItem['sourceMode'];
    preserveVerbatim?: boolean;
  },
): StudioQuestionItem {
  const rawOptions = Array.isArray(raw.options) ? raw.options : [];
  const options: StudioOption[] = rawOptions
    .map((o, oIdx) => {
      const obj = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
      const key = String(obj.key || String.fromCharCode(65 + oIdx))
        .replace(/[().\s]/g, '')
        .toUpperCase();
      const text = String(obj.text || '').trim();
      return {
        key,
        text: defaults.preserveVerbatim ? text : normalizeBareLatexOutsideDelimiters(text),
      };
    })
    .filter((o) => o.text.length > 0);

  const rawText = String(raw.questionText || '').trim();
  const questionText = defaults.preserveVerbatim ? rawText : normalizeBareLatexOutsideDelimiters(rawText);
  const rawPassage = String(raw.passageText || '').trim();
  const passageText = defaults.preserveVerbatim ? rawPassage : normalizeBareLatexOutsideDelimiters(rawPassage);
  const correctAnswer = String(raw.correctAnswer || '').trim();
  const qType = inferStudioQuestionType(
    questionText,
    options,
    correctAnswer,
    typeof raw.questionType === 'string' ? raw.questionType : undefined,
  );

  const diffRaw = String(raw.difficulty || 'Medium');
  const difficulty: 'Easy' | 'Medium' | 'Hard' =
    diffRaw === 'Easy' || diffRaw === 'Hard' ? diffRaw : 'Medium';

  const langRaw = String(raw.language || 'English');
  const language: 'English' | 'Hindi' | 'Bilingual' =
    langRaw === 'Hindi' || langRaw === 'Bilingual' ? langRaw : 'English';

  const marksVal = typeof raw.marks === 'number' && raw.marks > 0 ? raw.marks : defaults.marks;
  const negVal =
    typeof raw.negativeMarks === 'number' && raw.negativeMarks >= 0
      ? raw.negativeMarks
      : defaults.negativeMarks;

  return {
    sectionId: defaults.sectionId,
    sequenceIndex: idx,
    questionNumber: String(raw.questionNumber || idx + 1).trim(),
    questionType: qType,
    subject: String(raw.subject || defaults.subject || 'General Studies').trim(),
    chapter: String(raw.chapter || defaults.chapter || '').trim(),
    topic: String(raw.topic || defaults.topic || '').trim(),
    subtopic: String(raw.subtopic || '').trim(),
    difficulty,
    language,
    marks: marksVal,
    negativeMarks: negVal,
    questionText,
    passageText,
    options,
    correctAnswer,
    explanation: normalizeBareLatexOutsideDelimiters(String(raw.explanation || '').trim()),
    diagramSvg: '',
    sourceMode: defaults.sourceMode,
  };
}

/**
 * Mode A: Parse pasted questions strictly verbatim (supports unformatted/messy text + large text chunking).
 * Never rewrites wording, numbers, formulas, names, dates, option order, or grammar.
 */
export async function parsePastedQuestionsStudio(params: {
  rawText: string;
  subject: string;
  marks: number;
  negativeMarks: number;
  sectionId?: string;
  useAiExtractor?: boolean;
}): Promise<{ questions: StudioQuestionItem[]; chunksProcessed: number }> {
  const sectionId = params.sectionId || 'sec-1';
  const chunks = chunkLargeQuestionText(params.rawText, 2200);
  if (chunks.length === 0) {
    return { questions: [], chunksProcessed: 0 };
  }

  // Fast local verbatim parse first
  const localQuestions = parseStudioRawQuestionsVerbatim(params.rawText, {
    subject: params.subject,
    marks: params.marks,
    negativeMarks: params.negativeMarks,
    sectionId,
    sourceMode: 'paste',
  });

  // Skip slow AI calls when user disabled AI extractor OR when local deterministic parser
  // already cleanly extracted structured questions verbatim.
  if (
    (!params.useAiExtractor && localQuestions.length > 0) ||
    isCleanDeterministicParse(params.rawText, localQuestions)
  ) {
    return { questions: localQuestions, chunksProcessed: chunks.length };
  }

  // AI-assisted structured extraction across small chunks (for unformatted / website / table pastes),
  // with guaranteed per-chunk deterministic fallback if the AI provider times out.
  const collected: StudioQuestionItem[] = [];
  for (const chunk of chunks) {
    try {
      const res = await runGeminiJsonInteraction<{ questions?: Array<Record<string, unknown>> }>({
        model: 'gemini-3.5-flash-lite',
        thinkingLevel: 'minimal',
        systemInstruction: [
          'You are a strict verbatim examination question parser.',
          'CRITICAL PRESERVATION RULES:',
          '1. Preserve the exact original question wording, spelling, grammar, numerical values, names, dates, units, mathematical expressions, option order, and meaning.',
          '2. NEVER rephrase, improve, fix grammar, or invent extra questions.',
          '3. Only split and structure the questions already present inside <pasted_questions>.',
          '4. Identify questionNumber, questionType (one of: single_mcq, multiple_mcq, true_false, fill_blank, very_short, short_answer, long_answer, descriptive, numerical, assertion_reason, match_following, statement_based, case_study, passage_based, comprehension), passageText (if any), questionText, options [{key, text}], correctAnswer (if present, else ""), explanation (if present, else ""), marks (if specified in text, else default).',
        ].join('\n'),
        input: `Default Subject: ${params.subject}\nDefault Marks: ${params.marks}\nDefault Negative Marks: ${params.negativeMarks}\n\n<pasted_questions>\n${chunk}\n</pasted_questions>`,
        schema: QUESTION_ARRAY_SCHEMA,
        timeoutMs: 55000,
      });

      const items = Array.isArray(res.questions) ? res.questions : [];
      if (items.length > 0) {
        for (const item of items) {
          collected.push(
            sanitizeStudioQuestion(item, collected.length, {
              subject: params.subject,
              marks: params.marks,
              negativeMarks: params.negativeMarks,
              sectionId,
              sourceMode: 'paste',
              preserveVerbatim: true,
            }),
          );
        }
        continue;
      }
    } catch (chunkErr) {
      console.warn(
        'Mode A AI chunk extraction fell back to deterministic verbatim parser:',
        chunkErr instanceof Error ? chunkErr.message : chunkErr,
      );
    }

    const fallbackChunkQs = parseStudioRawQuestionsVerbatim(chunk, {
      subject: params.subject,
      marks: params.marks,
      negativeMarks: params.negativeMarks,
      sectionId,
      sourceMode: 'paste',
    });
    for (const q of fallbackChunkQs) {
      collected.push({
        ...q,
        sequenceIndex: collected.length,
        questionNumber: q.questionNumber || String(collected.length + 1),
      });
    }
  }

  return {
    questions: collected.length > 0 ? collected : localQuestions,
    chunksProcessed: chunks.length,
  };
}

/**
 * Mode B: Generate high-quality questions using AI (supports all 15 question types + syllabus/notes/exam pattern).
 */
export async function generateStudioQuestionsWithAI(params: {
  examCategory: string;
  examName: string;
  boardOrClass: string;
  subjects: string[];
  chapter: string;
  topic: string;
  subtopic: string;
  questionTypes: StudioQuestionType[];
  count: number;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Mixed';
  language: 'English' | 'Hindi' | 'Bilingual';
  marksPerQuestion: number;
  negativeMarks: number;
  studyNotes: string;
  syllabus: string;
  textbookContent: string;
  referenceMaterial: string;
  customInstructions: string;
  includeDiagrams: boolean;
  sectionId?: string;
}): Promise<StudioQuestionItem[]> {
  const count = Math.min(Math.max(1, Math.round(params.count || 5)), 50);
  const typeNames = (params.questionTypes.length > 0 ? params.questionTypes : (['single_mcq'] as StudioQuestionType[]))
    .map((t) => `${t} (${STUDIO_QUESTION_TYPE_LABELS[t as StudioQuestionType] || t})`)
    .join(', ');
  const subjectList = params.subjects.length > 0 ? params.subjects.join(', ') : 'General Studies';

  const systemInstruction = [
    'You are an expert educational assessment author and competitive examination paper setter.',
    'Generate original, accurate, exam-ready questions tailored to the exact examination level, board/class, marking scheme, and question types requested.',
    'QUESTION TYPE FORMATTING RULES:',
    '- single_mcq / assertion_reason / statement_based / match_following: Provide 4 options with keys A, B, C, D and correctAnswer as "A", "B", "C", or "D".',
    '- multiple_mcq: Provide 4 or 5 options and correctAnswer as comma-separated keys like "A,C".',
    '- true_false: Provide options [{"key":"A","text":"True"},{"key":"B","text":"False"}] (or सत्य/असत्य in Hindi) and correctAnswer "A" or "B".',
    '- fill_blank / numerical / very_short / short_answer / long_answer / descriptive: Provide options as [] and clear model answer/value in correctAnswer.',
    '- case_study / passage_based / comprehension: Put the full case study or reading passage in passageText and the specific question in questionText (with options if MCQ or [] if open-ended).',
    '- SOLUTION FORMATTING: In explanation, write clear numbered exam points without periods after the number ("1 ...", "2 ...", "3 ...") separating each point with \\n.',
    '- Set needsDiagram=true ONLY when a labeled science/geometry/flowchart diagram genuinely enhances the question or solution.',
    '- Write formulas cleanly with Unicode (H₂O, CO₂, 60°, m/s²) or $...$ for complex equations.',
  ].join('\n');

  const prompt = [
    `Generate EXACTLY ${count} questions.`,
    `Examination Category: ${params.examCategory} | Exam/Board: ${params.examName} (${params.boardOrClass})`,
    `Subjects: ${subjectList}`,
    params.chapter ? `Chapter / Unit: ${params.chapter}` : '',
    params.topic ? `Topic: ${params.topic}` : '',
    params.subtopic ? `Subtopic: ${params.subtopic}` : '',
    `Allowed Question Types (use these exact slugs in questionType): ${typeNames}`,
    `Difficulty: ${params.difficulty}`,
    `Output Language: ${params.language}`,
    `Marks per question: ${params.marksPerQuestion} | Negative Marks: ${params.negativeMarks}`,
    params.syllabus ? `\nSyllabus:\n${params.syllabus.slice(0, 4000)}` : '',
    params.studyNotes ? `\nStudy Notes:\n${params.studyNotes.slice(0, 5000)}` : '',
    params.textbookContent ? `\nTextbook Content:\n${params.textbookContent.slice(0, 6000)}` : '',
    params.referenceMaterial ? `\nReference Material:\n${params.referenceMaterial.slice(0, 4000)}` : '',
    params.customInstructions ? `\nCustom Instructions:\n${params.customInstructions.slice(0, 1500)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const res = await runGeminiJsonInteraction<{ questions?: Array<Record<string, unknown>> }>({
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'low',
    systemInstruction,
    input: prompt,
    schema: QUESTION_ARRAY_SCHEMA,
    timeoutMs: 60000,
  });

  const rawItems = Array.isArray(res.questions) ? res.questions : [];
  const normalized: StudioQuestionItem[] = rawItems.slice(0, count).map((item, idx) =>
    sanitizeStudioQuestion(item, idx, {
      subject: params.subjects[0] || 'General Studies',
      chapter: params.chapter,
      topic: params.topic,
      marks: params.marksPerQuestion,
      negativeMarks: params.negativeMarks,
      sectionId: params.sectionId || 'sec-1',
      sourceMode: 'ai_generate',
    }),
  );

  if (params.includeDiagrams) {
    for (let i = 0; i < normalized.length; i++) {
      const q = normalized[i];
      const wantsDiagram = Boolean((rawItems[i] as Record<string, unknown>)?.needsDiagram);
      if (
        wantsDiagram ||
        questionBenefitsFromDiagram({
          questionText: q.questionText,
          subject: q.subject,
          topic: q.topic,
        })
      ) {
        try {
          const diagOut = await generateSolutionDiagramWithAI({
            questionText: q.questionText,
            correctAnswerText: q.correctAnswer,
            explanation: q.explanation,
            subject: q.subject,
            topic: q.topic,
            language: q.language,
            visualMode: 'auto',
          });
          if (diagOut?.diagram?.svg) {
            q.diagramSvg = diagOut.diagram.svg;
            q.explanation = upsertDiagramInExplanation(q.explanation, diagOut.diagram);
          }
        } catch {
          // Non-blocking diagram enrichment
        }
      }
    }
  }

  return normalized;
}

/**
 * Optional "Improve Question" action for Mode A / Manual edits.
 * Only called when the user explicitly clicks "Improve Question".
 */
export async function improveStudioQuestionWithAI(question: StudioQuestionItem): Promise<StudioQuestionItem> {
  const res = await runGeminiJsonInteraction<Record<string, unknown>>({
    model: 'gemini-4-hydrogen',
    thinkingLevel: 'low',
    systemInstruction: [
      'You are an academic editor. Improve the clarity, grammar, typography, mathematical formatting, and provide a crisp numbered exam solution (points starting with "1 ", "2 ", "3 " without periods after digits).',
      'Preserve the core concept, correct answer, and numerical accuracy.',
    ].join('\n'),
    input: JSON.stringify({
      questionType: question.questionType,
      subject: question.subject,
      language: question.language,
      passageText: question.passageText,
      questionText: question.questionText,
      options: question.options,
      correctAnswer: question.correctAnswer,
      explanation: question.explanation,
    }),
    schema: {
      type: 'object',
      properties: {
        passageText: { type: 'string' },
        questionText: { type: 'string' },
        options: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              key: { type: 'string' },
              text: { type: 'string' },
            },
            required: ['key', 'text'],
          },
        },
        correctAnswer: { type: 'string' },
        explanation: { type: 'string' },
      },
      required: ['questionText', 'correctAnswer', 'explanation'],
    },
    timeoutMs: 30000,
  });

  const improvedOptions: StudioOption[] = Array.isArray(res.options) && res.options.length > 0
    ? res.options.map((o: unknown, idx: number) => {
        const obj = o as Record<string, unknown>;
        return {
          key: String(obj.key || String.fromCharCode(65 + idx)).trim(),
          text: normalizeBareLatexOutsideDelimiters(String(obj.text || '').trim()),
        };
      })
    : question.options;

  return {
    ...question,
    passageText: normalizeBareLatexOutsideDelimiters(String(res.passageText ?? question.passageText).trim()),
    questionText: normalizeBareLatexOutsideDelimiters(String(res.questionText || question.questionText).trim()),
    options: improvedOptions,
    correctAnswer: String(res.correctAnswer || question.correctAnswer).trim(),
    explanation: normalizeBareLatexOutsideDelimiters(String(res.explanation || question.explanation).trim()),
  };
}

/**
 * Translate questions into English, Hindi, or Bilingual while keeping numbers/formulas intact.
 */
export async function translateStudioQuestionsWithAI(params: {
  questions: StudioQuestionItem[];
  targetLanguage: 'English' | 'Hindi' | 'Bilingual';
}): Promise<StudioQuestionItem[]> {
  if (params.questions.length === 0) return [];
  const results: StudioQuestionItem[] = [];

  for (let i = 0; i < params.questions.length; i += 8) {
    const slice = params.questions.slice(i, i + 8);
    const res = await runGeminiJsonInteraction<{
      items?: Array<{
        index: number;
        passageText?: string;
        questionText: string;
        options?: Array<{ key: string; text: string }>;
        correctAnswer?: string;
        explanation?: string;
      }>;
    }>({
      model: 'gemini-3.5-flash-lite',
      thinkingLevel: 'minimal',
      systemInstruction: [
        `Translate the provided examination questions accurately into ${params.targetLanguage}.`,
        params.targetLanguage === 'Bilingual'
          ? 'For Bilingual output, put the English text first and the Hindi (Devanagari) translation right below it separated by " / " or a newline.'
          : '',
        'Preserve all numbers, option keys (A, B, C, D), mathematical symbols, LaTeX equations, and factual meaning.',
      ]
        .filter(Boolean)
        .join('\n'),
      input: JSON.stringify(
        slice.map((q, idx) => ({
          index: idx,
          passageText: q.passageText,
          questionText: q.questionText,
          options: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
        })),
      ),
      schema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                index: { type: 'number' },
                passageText: { type: 'string' },
                questionText: { type: 'string' },
                options: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { key: { type: 'string' }, text: { type: 'string' } },
                    required: ['key', 'text'],
                  },
                },
                correctAnswer: { type: 'string' },
                explanation: { type: 'string' },
              },
              required: ['index', 'questionText'],
            },
          },
        },
        required: ['items'],
      },
      timeoutMs: 45000,
    });

    const map = new Map((res.items || []).map((it) => [it.index, it]));
    slice.forEach((orig, idx) => {
      const tr = map.get(idx);
      if (!tr) {
        results.push(orig);
        return;
      }
      results.push({
        ...orig,
        language: params.targetLanguage,
        passageText: tr.passageText !== undefined ? tr.passageText : orig.passageText,
        questionText: tr.questionText || orig.questionText,
        options: Array.isArray(tr.options) && tr.options.length > 0 ? tr.options : orig.options,
        correctAnswer: tr.correctAnswer || orig.correctAnswer,
        explanation: tr.explanation !== undefined ? tr.explanation : orig.explanation,
      });
    });
  }

  return results;
}

/**
 * Mode C: Extract verbatim question paper text from scanned PDF / Image using Gemini Interactions Vision OCR.
 */
export async function extractStudioDocumentTextWithOCR(params: {
  base64Data: string;
  mimeType: string;
  fileName: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const isPdf = params.mimeType === 'application/pdf';

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: [
          'Extract ALL text and questions from this examination document or image strictly verbatim.',
          'Preserve original question numbering, Hindi/English text, tables, mathematical formulas, options (A)/(B)/(C)/(D), answer keys, and solutions exactly as written.',
          'Do not translate, summarize, or invent missing questions.',
        ].join('\n'),
        input: [
          {
            type: isPdf ? 'document' : 'image',
            mime_type: params.mimeType,
            data: params.base64Data,
          },
          {
            type: 'text',
            text: `Extract the exact verbatim question paper text from ${params.fileName}.`,
          },
        ] as never,
        store: false,
      }),
      60000,
      'Studio Document OCR',
    );

    return (interaction.output_text || '').trim();
  } catch (err) {
    throw classifyProviderError(err);
  }
}
