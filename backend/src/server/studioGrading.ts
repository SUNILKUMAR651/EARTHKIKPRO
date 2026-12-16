import type { StudioQuestionType } from '../utils/studioTypes.ts';

export interface GradableQuestion {
  id: number;
  questionType: StudioQuestionType | string;
  marks: number;
  negativeMarks: number;
  correctAnswer: string;
}

export interface GradedQuestionResult {
  questionId: number;
  given: string;
  expected: string;
  isCorrect: boolean;
  marksAwarded: number;
}

export interface TestGradingSummary {
  scoreObtained: number;
  maxScore: number;
  percentage: number;
  correctCount: number;
  wrongCount: number;
  unattemptedCount: number;
  passed: boolean;
  questionResults: GradedQuestionResult[];
}

function normalizeMultiKeys(raw: string): string {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.replace(/[().]/g, '').trim().toUpperCase())
    .filter(Boolean)
    .sort()
    .join(',');
}

function normalizeSingleAnswer(raw: string): string {
  return raw
    .replace(/^(?:ans(?:wer)?\s*[:\-]?\s*)/i, '')
    .replace(/[()]/g, '')
    .trim()
    .toUpperCase();
}

function normalizeFreeText(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isStudioResponseCorrect(
  questionType: string,
  givenRaw: string,
  expectedRaw: string,
): boolean {
  const given = givenRaw.trim();
  const expected = expectedRaw.trim();
  if (!given || !expected) return false;

  if (questionType === 'multiple_mcq') {
    return normalizeMultiKeys(given) === normalizeMultiKeys(expected);
  }

  if (questionType === 'numerical') {
    const gNum = Number(given.replace(/,/g, ''));
    const eNum = Number(expected.replace(/,/g, ''));
    if (Number.isFinite(gNum) && Number.isFinite(eNum)) {
      return Math.abs(gNum - eNum) <= 1e-3;
    }
    return normalizeFreeText(given) === normalizeFreeText(expected);
  }

  if (
    questionType === 'single_mcq' ||
    questionType === 'true_false' ||
    questionType === 'assertion_reason' ||
    questionType === 'match_following' ||
    questionType === 'statement_based'
  ) {
    return normalizeSingleAnswer(given) === normalizeSingleAnswer(expected);
  }

  // Case study / passage / comprehension: if expected is an option key (A-E), compare key; otherwise compare text
  if (/^[A-E]$/i.test(expected.replace(/[()]/g, '').trim())) {
    return normalizeSingleAnswer(given) === normalizeSingleAnswer(expected);
  }

  // Fill in the blank / Very short / Short / Long / Descriptive
  const gNorm = normalizeFreeText(given);
  const eNorm = normalizeFreeText(expected);
  if (gNorm === eNorm) return true;

  // For short/long/descriptive answers, award credit when key terms closely match
  if (
    questionType === 'short_answer' ||
    questionType === 'long_answer' ||
    questionType === 'descriptive'
  ) {
    const expectedTokens = eNorm
      .split(/\W+/)
      .filter((w) => w.length >= 4);
    if (expectedTokens.length >= 2) {
      const matched = expectedTokens.filter((tok) => gNorm.includes(tok));
      return matched.length / expectedTokens.length >= 0.5;
    }
  }

  return false;
}

export function gradeStudioTestAttempt(params: {
  questions: GradableQuestion[];
  answers: Record<string, string>;
  passingScorePercent: number;
}): TestGradingSummary {
  let scoreObtained = 0;
  let maxScore = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unattemptedCount = 0;
  const questionResults: GradedQuestionResult[] = [];

  for (const q of params.questions) {
    const marks = Number.isFinite(q.marks) && q.marks > 0 ? q.marks : 1;
    const neg = Number.isFinite(q.negativeMarks) && q.negativeMarks >= 0 ? q.negativeMarks : 0;
    maxScore += marks;

    const given = String(params.answers[String(q.id)] ?? '').trim();
    const expected = String(q.correctAnswer ?? '').trim();

    if (!given) {
      unattemptedCount++;
      questionResults.push({
        questionId: q.id,
        given: '',
        expected,
        isCorrect: false,
        marksAwarded: 0,
      });
      continue;
    }

    const correct = isStudioResponseCorrect(q.questionType, given, expected);
    if (correct) {
      correctCount++;
      scoreObtained += marks;
      questionResults.push({
        questionId: q.id,
        given,
        expected,
        isCorrect: true,
        marksAwarded: marks,
      });
    } else {
      wrongCount++;
      scoreObtained -= neg;
      questionResults.push({
        questionId: q.id,
        given,
        expected,
        isCorrect: false,
        marksAwarded: neg > 0 ? -neg : 0,
      });
    }
  }

  scoreObtained = Math.round(scoreObtained * 100) / 100;
  maxScore = Math.round(maxScore * 100) / 100;
  const percentage =
    maxScore > 0 ? Math.max(0, Math.round((scoreObtained / maxScore) * 1000) / 10) : 0;

  return {
    scoreObtained,
    maxScore,
    percentage,
    correctCount,
    wrongCount,
    unattemptedCount,
    passed: percentage >= params.passingScorePercent,
    questionResults,
  };
}
