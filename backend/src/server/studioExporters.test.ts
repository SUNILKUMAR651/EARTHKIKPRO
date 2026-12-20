import assert from 'node:assert/strict';
import test from 'node:test';
import { exportQuestionPaperFile } from './studioExporters.ts';
import type {
  QuestionPaperRecord,
  StudioPaperLayout,
  StudioPaperTheme,
  StudioQuestionItem,
} from '../utils/studioTypes.ts';

const samplePaper: QuestionPaperRecord = {
  id: 1,
  organizationId: 1,
  createdBy: 1,
  title: 'Bihar Board Matric Exam – 2027',
  paperCode: 'MODEL-2027',
  status: 'saved',
  examCategory: 'school',
  examName: 'Bihar Board',
  boardOrClass: 'Class 10',
  subjects: ['Mathematics'],
  chapterOrTopic: 'Real Numbers & Trigonometry',
  language: 'Bilingual',
  difficulty: 'Medium',
  durationMinutes: 195,
  totalMarks: 100,
  positiveMarksDefault: 1,
  negativeMarksDefault: 0,
  instituteName: 'Aryabhatta Science Classes',
  headerSubtitle: 'मॉडल प्रश्नपत्र – 2027 | Bihar Board Class 10 Mathematics',
  instructions: [
    'All questions in Section A carry 1 mark each.',
    'Do not use calculators inside the examination hall.',
  ],
  sections: [{ id: 'sec-1', title: 'Section A — Objective Questions' }],
  isPreviousYear: false,
  examYear: '2027',
  questionCount: 4,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const sampleQuestions: StudioQuestionItem[] = [
  {
    sectionId: 'sec-1',
    sequenceIndex: 0,
    questionNumber: '1',
    questionType: 'single_mcq',
    subject: 'Mathematics',
    chapter: 'Real Numbers',
    topic: 'HCF',
    subtopic: '',
    difficulty: 'Easy',
    language: 'Hindi',
    marks: 1,
    negativeMarks: 0,
    questionText: '12 और 18 का महत्तम समापवर्तक (HCF) क्या है?',
    passageText: '',
    options: [
      { key: 'A', text: '2' },
      { key: 'B', text: '3' },
      { key: 'C', text: '6' },
      { key: 'D', text: '9' },
    ],
    correctAnswer: 'C',
    explanation: '1 12 के अभाज्य गुणनखंड $2^2 \\times 3$ हैं\n2 18 के गुणनखंड $2 \\times 3^2$ हैं\n3 अतः HCF = $2 \\times 3 = 6$ होगा',
    diagramSvg: '',
    sourceMode: 'manual',
  },
  {
    sectionId: 'sec-1',
    sequenceIndex: 1,
    questionNumber: '2',
    questionType: 'single_mcq',
    subject: 'Mathematics',
    chapter: 'Trigonometry',
    topic: 'Values',
    subtopic: '',
    difficulty: 'Easy',
    language: 'English',
    marks: 1,
    negativeMarks: 0,
    questionText: 'What is the exact value of $\\sin^2 30^\\circ + \\cos^2 30^\\circ$?',
    passageText: '',
    options: [
      { key: 'A', text: '0' },
      { key: 'B', text: '1' },
      { key: 'C', text: '2' },
      { key: 'D', text: '1/2' },
    ],
    correctAnswer: 'B',
    explanation: '1 By trigonometric identity $\\sin^2\\theta + \\cos^2\\theta = 1$\n2 Therefore value is 1',
    diagramSvg: '',
    sourceMode: 'manual',
  },
];

const layouts: StudioPaperLayout[] = [
  'coaching_2col_banner',
  'competitive_2col_dense',
  'board_formal',
  'classic_single',
  'bilingual_split',
  'minimal_worksheet',
];

const themes: StudioPaperTheme[] = [
  'navy_crimson',
  'teal_slate',
  'royal_indigo',
  'classic_bw',
];

test('exportQuestionPaperFile renders valid PDF and HTML across all 6 question paper layouts and 4 themes', async () => {
  for (let i = 0; i < layouts.length; i++) {
    const layout = layouts[i];
    const theme = themes[i % themes.length];

    const pdfOut = await exportQuestionPaperFile(samplePaper, sampleQuestions, {
      format: 'pdf',
      mode: 'paper_with_solutions',
      paperLayout: layout,
      paperTheme: theme,
      watermarkText: samplePaper.instituteName,
    });
    assert.equal(pdfOut.extension, 'pdf');
    assert.ok(pdfOut.buffer.subarray(0, 5).toString('ascii') === '%PDF-', `Expected %PDF- for ${layout}`);
    assert.ok(pdfOut.buffer.length > 2000, `Expected non-trivial PDF for ${layout}`);

    const htmlOut = await exportQuestionPaperFile(samplePaper, sampleQuestions, {
      format: 'html',
      mode: 'paper_with_key',
      paperLayout: layout,
      paperTheme: theme,
      watermarkText: samplePaper.instituteName,
    });
    const htmlStr = htmlOut.buffer.toString('utf8');
    assert.ok(htmlStr.includes('Aryabhatta Science Classes'));
    assert.ok(htmlStr.includes('Answer : C') || htmlStr.includes('<strong>1.</strong> C'));
    assert.ok(htmlStr.includes('<strong>Q1.'));
    assert.ok(htmlStr.includes('<strong>A.</strong>'));
    assert.ok(!htmlStr.includes('(C) Answer:'), 'Answer key should not wrap letter in parentheses');
  }
});

test('exportQuestionPaperFile renders valid DOCX and dotless TXT solutions', async () => {
  const docxOut = await exportQuestionPaperFile(samplePaper, sampleQuestions, {
    format: 'docx',
    mode: 'paper_with_solutions',
    paperLayout: 'coaching_2col_banner',
    paperTheme: 'navy_crimson',
  });
  assert.equal(docxOut.extension, 'docx');
  // DOCX is a ZIP archive starting with PK\x03\x04
  assert.equal(docxOut.buffer.subarray(0, 2).toString('ascii'), 'PK');
  assert.ok(docxOut.buffer.length > 3000);

  const txtOut = await exportQuestionPaperFile(samplePaper, sampleQuestions, {
    format: 'txt',
    mode: 'paper_with_solutions',
  });
  const txt = txtOut.buffer.toString('utf8');
  assert.ok(txt.includes('Q1. '));
  assert.ok(txt.includes('\nA. '));
  assert.ok(txt.includes('Answer : C'));
  assert.ok(txt.includes('Solution:'));
  assert.ok(txt.includes('  1 12 के अभाज्य गुणनखंड'));
});
