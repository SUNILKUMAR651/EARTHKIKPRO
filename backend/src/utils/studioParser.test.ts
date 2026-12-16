import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chunkLargeQuestionText,
  inferStudioQuestionType,
  isCleanDeterministicParse,
  parseStudioRawQuestionsVerbatim,
} from './studioParser.ts';
import { gradeStudioTestAttempt } from '../server/studioGrading.ts';
import { parsePastedQuestionsStudio } from '../server/studioAiService.ts';

test('parseStudioRawQuestionsVerbatim preserves exact wording, numbers, dates, and option order', () => {
  const raw = [
    '1. On 15 August 1947, what was the exact literacy rate reported as 12.2% in Sample X?',
    '(A) 12.2% exact value',
    '(B) 18.5%',
    '(C) 24.0%',
    '(D) 9.8%',
    'Answer: A',
    '',
    '2. प्रकाश की किरण अभिलम्ब से 60° के कोण पर समतल दर्पण पर आपतित होती है।',
    '(A) 30°',
    '(B) 60°',
    '(C) 90°',
    '(D) 120°',
    'Answer: B',
  ].join('\n');

  const parsed = parseStudioRawQuestionsVerbatim(raw, {
    subject: 'General Studies',
    marks: 2,
    negativeMarks: 0.5,
  });

  assert.equal(parsed.length, 2);
  assert.ok(parsed[0].questionText.includes('15 August 1947'));
  assert.ok(parsed[0].questionText.includes('12.2%'));
  assert.equal(parsed[0].options[0].key, 'A');
  assert.equal(parsed[0].options[0].text, '12.2% exact value');
  assert.equal(parsed[0].correctAnswer, 'A');
  assert.equal(parsed[0].marks, 2);
  assert.equal(parsed[0].negativeMarks, 0.5);

  assert.ok(parsed[1].questionText.includes('60°'));
  assert.equal(parsed[1].language, 'Hindi');
  assert.equal(parsed[1].correctAnswer, 'B');
});

test('chunkLargeQuestionText splits large pastes cleanly on question boundaries', () => {
  const blocks = Array.from({ length: 15 }, (_, idx) => {
    const n = idx + 1;
    return `${n}. Sample question number ${n} with enough text to test clean boundary splitting?\n(A) Alpha\n(B) Beta\n(C) Gamma\n(D) Delta`;
  }).join('\n\n');

  const chunks = chunkLargeQuestionText(blocks, 450);
  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) {
    assert.ok(chunk.trim().length > 0);
  }
});

test('inferStudioQuestionType detects specialized exam question formats', () => {
  assert.equal(
    inferStudioQuestionType(
      'Assertion (A): Ice floats.\nReason (R): Lower density.',
      [
        { key: 'A', text: 'Both true' },
        { key: 'B', text: 'False' },
      ],
      'A',
    ),
    'assertion_reason',
  );
  assert.equal(
    inferStudioQuestionType('Match List I with List II:', [{ key: 'A', text: '1-(i)' }], 'A'),
    'match_following',
  );
  assert.equal(
    inferStudioQuestionType(
      'Consider the following statements:\nStatement 1: ...',
      [{ key: 'A', text: '1 only' }],
      'A',
    ),
    'statement_based',
  );
  assert.equal(
    inferStudioQuestionType('Calculate the kinetic energy in Joules:', [], '40'),
    'numerical',
  );
  assert.equal(
    inferStudioQuestionType('The boiling point of water is ____ °C.', [], '100'),
    'fill_blank',
  );
});

test('gradeStudioTestAttempt evaluates single MCQ, multiple MCQ, numerical, and negative marking accurately', () => {
  const summary = gradeStudioTestAttempt({
    questions: [
      { id: 1, questionType: 'single_mcq', marks: 4, negativeMarks: 1, correctAnswer: 'A' },
      { id: 2, questionType: 'multiple_mcq', marks: 4, negativeMarks: 1, correctAnswer: 'A,C' },
      { id: 3, questionType: 'numerical', marks: 4, negativeMarks: 0, correctAnswer: '40' },
      { id: 4, questionType: 'single_mcq', marks: 4, negativeMarks: 1, correctAnswer: 'B' },
    ],
    answers: {
      '1': 'A', // +4
      '2': 'C, A', // +4 (order-insensitive)
      '3': '40.0', // +4
      '4': 'D', // -1
    },
    passingScorePercent: 50,
  });

  assert.equal(summary.correctCount, 3);
  assert.equal(summary.wrongCount, 1);
  assert.equal(summary.unattemptedCount, 0);
  assert.equal(summary.scoreObtained, 11);
  assert.equal(summary.maxScore, 16);
  assert.equal(summary.percentage, 68.8);
  assert.equal(summary.passed, true);
});

test('isCleanDeterministicParse fast-paths structured MCQs and rejects unformatted blobs', () => {
  const cleanRaw = Array.from({ length: 5 }, (_, i) =>
    `${i + 1}. Question statement ${i + 1}?\n(A) Opt1\n(B) Opt2\n(C) Opt3\n(D) Opt4\nAnswer: A`,
  ).join('\n\n');
  const parsedClean = parseStudioRawQuestionsVerbatim(cleanRaw, {
    subject: 'GK',
    marks: 1,
    negativeMarks: 0,
  });
  assert.equal(isCleanDeterministicParse(cleanRaw, parsedClean), true);

  const messyRaw = '1. Inline trapped options (A) First (B) Second (C) Third (D) Fourth without line breaks';
  const parsedMessy = parseStudioRawQuestionsVerbatim(messyRaw, {
    subject: 'GK',
    marks: 1,
    negativeMarks: 0,
  });
  assert.equal(isCleanDeterministicParse(messyRaw, parsedMessy), false);
});

test('parsePastedQuestionsStudio completes fast on structured pastes and falls back cleanly on messy text without API timeout failures', async () => {
  const prevKey = process.env['GEMINI_API_KEY'];
  process.env['GEMINI_API_KEY'] = '';
  try {
    const cleanRaw = '1. What is 2+2?\n(A) 3\n(B) 4\n(C) 5\n(D) 6\nAnswer: B';
    const resClean = await parsePastedQuestionsStudio({
      rawText: cleanRaw,
      subject: 'Math',
      marks: 1,
      negativeMarks: 0,
      useAiExtractor: true,
    });
    assert.equal(resClean.questions.length, 1);
    assert.equal(resClean.questions[0].correctAnswer, 'B');

    const messyRaw = '1. Inline question without newline options? (A) One (B) Two\n2. Second question?\n(A) Yes\n(B) No';
    const resFallback = await parsePastedQuestionsStudio({
      rawText: messyRaw,
      subject: 'General Studies',
      marks: 1,
      negativeMarks: 0,
      useAiExtractor: true,
    });
    assert.ok(resFallback.questions.length >= 1);
  } finally {
    if (prevKey !== undefined) {
      process.env['GEMINI_API_KEY'] = prevKey;
    } else {
      delete process.env['GEMINI_API_KEY'];
    }
  }
});
