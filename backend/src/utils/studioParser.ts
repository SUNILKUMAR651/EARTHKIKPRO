import { detectLanguage, parseMCQText } from './mcqParser.ts';
import type { StudioOption, StudioQuestionItem, StudioQuestionType } from './studioTypes.ts';

const ASSERTION_REGEX = /Assertion\s*\(A\)|अभिकथन|कथन\s*\(A\)|Reason\s*\(R\)|कारण\s*\(R\)/i;
const MATCH_REGEX = /Match\s+the\s+following|Match\s+List|सुमेलित\s+कीजिए|मिलान\s+कीजिए|सूची\s*[-–—]?\s*I|List\s*[-–—]?\s*I|Column\s*[-–—]?\s*A/i;
const STATEMENT_REGEX = /Consider\s+the\s+following\s+statements?|कथनों\s+पर\s+विचार|निम्नलिखित\s+कथन/i;
const TRUE_FALSE_REGEX = /\b(?:True\s*(?:or|\/)\s*False|सत्य\s*(?:या|अथवा|\/)\s*असत्य)\b/i;
const FILL_BLANK_REGEX = /_{3,}|\[\s*blank\s*\]|रिक्त\s+स्थान\s+भरें/i;
const CASE_STUDY_REGEX = /\bCase\s+Study\b|केस\s+स्टडी/i;
const PASSAGE_REGEX = /\bRead\s+the\s+(?:following\s+)?passage\b|गद्यांश\s+को\s+पढ़कर|अपठित\s+गद्यांश/i;
const COMPREHENSION_REGEX = /\bComprehension\b|बोधगम्यता/i;

export function inferStudioQuestionType(
  questionText: string,
  options: StudioOption[],
  correctAnswer: string,
  explicitType?: string,
): StudioQuestionType {
  if (explicitType) {
    const clean = explicitType.trim().toLowerCase();
    const valid: StudioQuestionType[] = [
      'single_mcq',
      'multiple_mcq',
      'true_false',
      'fill_blank',
      'very_short',
      'short_answer',
      'long_answer',
      'descriptive',
      'numerical',
      'assertion_reason',
      'match_following',
      'statement_based',
      'case_study',
      'passage_based',
      'comprehension',
    ];
    if (valid.includes(clean as StudioQuestionType)) {
      return clean as StudioQuestionType;
    }
  }

  if (CASE_STUDY_REGEX.test(questionText)) return 'case_study';
  if (COMPREHENSION_REGEX.test(questionText)) return 'comprehension';
  if (PASSAGE_REGEX.test(questionText)) return 'passage_based';
  if (ASSERTION_REGEX.test(questionText)) return 'assertion_reason';
  if (MATCH_REGEX.test(questionText)) return 'match_following';
  if (STATEMENT_REGEX.test(questionText)) return 'statement_based';

  if (options.length >= 2) {
    if (
      options.length === 2 &&
      options.every((o) => /^(?:true|false|सत्य|असत्य)$/i.test(o.text.trim()))
    ) {
      return 'true_false';
    }
    if (correctAnswer && /^[A-E](?:\s*,\s*[A-E])+$/i.test(correctAnswer.trim())) {
      return 'multiple_mcq';
    }
    return 'single_mcq';
  }

  if (TRUE_FALSE_REGEX.test(questionText)) return 'true_false';
  if (FILL_BLANK_REGEX.test(questionText)) return 'fill_blank';

  if (/\b(?:calculate|find\s+the\s+value|compute|numerical|मान\s+ज्ञात\s+कीजिए|गणना\s+कीजिए)\b/i.test(questionText)) {
    return 'numerical';
  }
  if (/\b(?:define|name\s+any|one\s+word|very\s+short|अति\s+लघु)\b/i.test(questionText)) {
    return 'very_short';
  }
  if (/\b(?:explain\s+in\s+detail|long\s+answer|essay|derive|दीर्घ\s+उत्तरीय)\b/i.test(questionText)) {
    return 'long_answer';
  }
  if (/\b(?:describe|discuss|descriptive|वर्णन\s+कीजिए)\b/i.test(questionText)) {
    return 'descriptive';
  }
  return 'short_answer';
}

/**
 * Deterministic verbatim parser for Mode A (Paste Existing Questions).
 * Preserves exact original text, numbers, formulas, option order, and meaning without rewriting.
 */
export function parseStudioRawQuestionsVerbatim(
  rawText: string,
  defaults: {
    subject: string;
    marks: number;
    negativeMarks: number;
    sectionId?: string;
    sourceMode?: StudioQuestionItem['sourceMode'];
  },
): StudioQuestionItem[] {
  const trimmed = rawText.replace(/\r\n/g, '\n').trim();
  if (!trimmed) return [];

  // First try the existing battle-tested MCQ/Hindi/English/Table parser
  const parsedMcqs = parseMCQText(trimmed);

  // If MCQ parser detected structured questions cleanly, map them verbatim
  if (parsedMcqs.length > 0 && (parsedMcqs.some((m) => m.options.length >= 2) || parsedMcqs.length >= 2)) {
    return parsedMcqs.map((q, idx) => {
      const options: StudioOption[] = q.options.map((o) => ({
        key: o.key,
        text: o.text,
      }));
      const marksMatch = q.originalText.match(/\[\s*(\d+(?:\.\d+)?)\s*(?:marks?|m|अंक)\s*\]/i);
      const parsedMarks = marksMatch ? Number(marksMatch[1]) : defaults.marks;
      const ans = q.correctOption || '';
      const qType = inferStudioQuestionType(q.originalText, options, ans);

      return {
        sectionId: defaults.sectionId || 'sec-1',
        sequenceIndex: idx,
        questionNumber: q.originalNumber || String(idx + 1),
        questionType: qType,
        subject: defaults.subject,
        chapter: '',
        topic: '',
        subtopic: '',
        difficulty: 'Medium',
        language: q.detectedLanguage,
        marks: Number.isFinite(parsedMarks) && parsedMarks > 0 ? parsedMarks : defaults.marks,
        negativeMarks: options.length >= 2 ? defaults.negativeMarks : 0,
        questionText: q.originalText,
        passageText: '',
        options:
          qType === 'true_false' && options.length === 0
            ? [
                { key: 'A', text: 'True' },
                { key: 'B', text: 'False' },
              ]
            : options,
        correctAnswer: ans,
        explanation: q.explanation || '',
        diagramSvg: '',
        sourceMode: defaults.sourceMode || 'paste',
      };
    });
  }

  // Fallback block splitter for non-MCQ pasted questions (True/False, Fill in the blank, Short/Long answer, Numerical)
  const lines = trimmed.split('\n');
  const blocks: Array<{ num: string; lines: string[] }> = [];
  let current: { num: string; lines: string[] } | null = null;
  const startRe = /^\s*(?:(?:Q(?:uestion)?|Que|प्रश्न|प्र)\.?\s*(\d{1,5})\s*[.):\-]?|(\d{1,5})\s*[.)])\s+(.*)$/i;

  for (const line of lines) {
    const m = line.match(startRe);
    if (m) {
      if (current) blocks.push(current);
      current = { num: m[1] || m[2] || String(blocks.length + 1), lines: [m[3]] };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim()) {
      current = { num: '1', lines: [line] };
    }
  }
  if (current) blocks.push(current);

  if (blocks.length === 0) {
    blocks.push({ num: '1', lines: [trimmed] });
  }

  return blocks.map((blk, idx) => {
    const bodyLines: string[] = [];
    let ans = '';
    const solLines: string[] = [];
    let inSol = false;

    for (const ln of blk.lines) {
      const ansMatch = ln.match(/^(?:Correct\s*Answer|Answer|Ans|उत्तर)\s*[:：\-]\s*(.+)$/i);
      const solMatch = ln.match(/^(?:Solution|Explanation|व्याख्या|हल)\s*[:：\-]?\s*(.*)$/i);
      if (solMatch) {
        inSol = true;
        if (solMatch[1]?.trim()) solLines.push(solMatch[1].trim());
        continue;
      }
      if (inSol) {
        solLines.push(ln);
        continue;
      }
      if (ansMatch) {
        ans = ansMatch[1].trim();
        continue;
      }
      bodyLines.push(ln);
    }

    const qText = bodyLines.join('\n').trim();
    const marksMatch = qText.match(/\[\s*(\d+(?:\.\d+)?)\s*(?:marks?|m|अंक)\s*\]/i);
    const parsedMarks = marksMatch ? Number(marksMatch[1]) : defaults.marks;
    const qType = inferStudioQuestionType(qText, [], ans);

    return {
      sectionId: defaults.sectionId || 'sec-1',
      sequenceIndex: idx,
      questionNumber: blk.num || String(idx + 1),
      questionType: qType,
      subject: defaults.subject,
      chapter: '',
      topic: '',
      subtopic: '',
      difficulty: 'Medium',
      language: detectLanguage(qText),
      marks: Number.isFinite(parsedMarks) && parsedMarks > 0 ? parsedMarks : defaults.marks,
      negativeMarks: 0,
      questionText: qText,
      passageText: '',
      options:
        qType === 'true_false'
          ? [
              { key: 'A', text: 'True' },
              { key: 'B', text: 'False' },
            ]
          : [],
      correctAnswer: ans,
      explanation: solLines.join('\n').trim(),
      diagramSvg: '',
      sourceMode: defaults.sourceMode || 'paste',
    };
  });
}

/**
 * Checks whether the deterministic parser already produced a clean, complete question breakdown
 * so Mode A can return verbatim results instantly without risking an AI timeout.
 */
export function isCleanDeterministicParse(
  rawText: string,
  parsed: StudioQuestionItem[],
): boolean {
  if (parsed.length === 0) return false;
  const clean = rawText.trim();
  if (!clean) return false;

  // Reject if a single giant block likely hides multiple unnumbered questions
  const avgCharsPerQuestion = clean.length / parsed.length;
  if (avgCharsPerQuestion > 1500 && parsed.length < 3) return false;
  if (parsed.some((q) => q.questionText.length > 2600 && q.options.length === 0)) {
    return false;
  }

  // Reject if options appear inline/trapped inside questionText without being extracted
  const hasTrappedOptions = parsed.some(
    (q) =>
      q.options.length === 0 &&
      /\(\s*A\s*\).+\(\s*B\s*\)|(?:^|\n)\s*A\s*[).]\s+.+\n\s*B\s*[).]/is.test(q.questionText),
  );
  if (hasTrappedOptions) return false;

  // If multiple MCQs were cleanly parsed with options, deterministic parse is exact
  const withOptionsCount = parsed.filter((q) => q.options.length >= 2).length;
  if (withOptionsCount > 0 && withOptionsCount >= Math.ceil(parsed.length * 0.6)) {
    return true;
  }

  // Cleanly numbered open-ended / short / numerical / true-false questions
  const numberedStartCount = (
    clean.match(/^\s*(?:(?:Q(?:uestion)?|Que|प्रश्न|प्र)\.?\s*\d{1,5}\s*[.):\-]?|\d{1,5}\s*[.)])\s+/gim) ||
    []
  ).length;
  if (parsed.length >= 2 && numberedStartCount >= parsed.length && avgCharsPerQuestion <= 1000) {
    return true;
  }

  return false;
}

/**
 * Splits a huge pasted text into safe chunks without breaking inside a question.
 */
export function chunkLargeQuestionText(rawText: string, maxCharsPerChunk = 2500): string[] {
  const clean = rawText.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  if (clean.length <= maxCharsPerChunk) return [clean];

  const lines = clean.split('\n');
  const startRe = /^\s*(?:(?:Q(?:uestion)?|Que|प्रश्न|प्र)\.?\s*\d{1,5}\s*[.):\-]?|\d{1,5}\s*[.)])\s+/i;
  const chunks: string[] = [];
  let buf: string[] = [];
  let bufLen = 0;

  for (const line of lines) {
    const isNewQuestion = startRe.test(line);
    const isBlankBoundary = line.trim().length === 0 && bufLen >= Math.round(maxCharsPerChunk * 1.2);
    const isHardBoundary = bufLen >= Math.round(maxCharsPerChunk * 1.5);
    if ((isNewQuestion && bufLen >= maxCharsPerChunk) || isBlankBoundary || isHardBoundary) {
      if (buf.length > 0) {
        chunks.push(buf.join('\n').trim());
        buf = [];
        bufLen = 0;
      }
    }
    buf.push(line);
    bufLen += line.length + 1;
  }

  if (buf.length > 0) {
    chunks.push(buf.join('\n').trim());
  }
  return chunks.filter(Boolean);
}
