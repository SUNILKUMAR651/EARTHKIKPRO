export type StudioQuestionType =
  | 'single_mcq'
  | 'multiple_mcq'
  | 'true_false'
  | 'fill_blank'
  | 'very_short'
  | 'short_answer'
  | 'long_answer'
  | 'descriptive'
  | 'numerical'
  | 'assertion_reason'
  | 'match_following'
  | 'statement_based'
  | 'case_study'
  | 'passage_based'
  | 'comprehension';

export interface StudioOption {
  key: string;
  text: string;
}

export interface StudioPaperSection {
  id: string;
  title: string;
  instructions?: string;
}

export interface StudioQuestionItem {
  id?: number;
  paperId?: number;
  sectionId: string;
  sequenceIndex: number;
  questionNumber: string;
  questionType: StudioQuestionType;
  subject: string;
  chapter: string;
  topic: string;
  subtopic: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  language: 'English' | 'Hindi' | 'Bilingual';
  marks: number;
  negativeMarks: number;
  questionText: string;
  passageText: string;
  options: StudioOption[];
  correctAnswer: string;
  explanation: string;
  diagramSvg: string;
  sourceMode: 'paste' | 'ai_generate' | 'document_upload' | 'manual' | 'question_bank' | 'pyq';
  isPyq?: boolean;
  pyqExamTag?: string;
}

export interface StudioExamTemplateItem {
  id?: number;
  name: string;
  examCategory: 'school' | 'competitive' | 'custom';
  examName: string;
  durationMinutes: number;
  totalMarks: number;
  negativeMarking: number;
  headerTitle: string;
  instituteName: string;
  instructions: string[];
  sections: Array<{
    id: string;
    name: string;
    questionType: StudioQuestionType;
    questionCount: number;
    marksPerQuestion: number;
    negativeMarks: number;
    subject?: string;
  }>;
  isDefault?: boolean;
}

export interface StudioCustomCategory {
  id: number;
  kind: 'exam' | 'subject';
  categoryGroup: 'school' | 'competitive' | 'custom';
  name: string;
  parentExam?: string | null;
  defaultDurationMin: number;
  defaultPositiveMarks: number;
  defaultNegativeMarks: number;
}

export type StudioPaperLayout =
  | 'coaching_2col_banner'
  | 'competitive_2col_dense'
  | 'board_formal'
  | 'classic_single'
  | 'bilingual_split'
  | 'minimal_worksheet';

export type StudioPaperTheme = 'navy_crimson' | 'teal_slate' | 'royal_indigo' | 'classic_bw';

export interface QuestionPaperRecord {
  id: number;
  organizationId: number;
  createdBy: number | null;
  title: string;
  paperCode: string;
  status: 'draft' | 'saved' | 'published' | 'archived';
  examCategory: 'school' | 'competitive' | 'custom';
  examName: string;
  boardOrClass: string;
  subjects: string[];
  chapterOrTopic: string;
  language: string;
  difficulty: string;
  durationMinutes: number;
  totalMarks: number;
  positiveMarksDefault: number;
  negativeMarksDefault: number;
  instituteName: string;
  headerSubtitle: string;
  instructions: string[];
  sections: StudioPaperSection[];
  isPreviousYear: boolean;
  examYear: string;
  questionCount: number;
  paperLayout?: StudioPaperLayout;
  paperTheme?: StudioPaperTheme;
  createdAt: string;
  updatedAt: string;
  questions?: StudioQuestionItem[];
}

export interface OnlineTestRecord {
  id: number;
  paperId: number;
  organizationId: number;
  title: string;
  shareCode: string;
  status: 'draft' | 'published' | 'closed';
  durationMinutes: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showResultImmediately: boolean;
  allowAnswerReview: boolean;
  passingScorePercent: number;
  accessMode: 'public_link' | 'org_only';
  attemptCount: number;
  avgScorePercent: number;
  createdAt: string;
  updatedAt: string;
}

export interface TestAttemptRecord {
  id: number;
  testId: number;
  paperId: number;
  studentName: string;
  studentEmail: string;
  studentRollNo: string;
  scoreObtained: number;
  maxScore: number;
  percentage: number;
  correctCount: number;
  wrongCount: number;
  unattemptedCount: number;
  timeSpentSeconds: number;
  passed: boolean;
  submittedAt: string;
  testTitle?: string;
  paperTitle?: string;
  examName?: string;
  questionResultsJson?: Array<{
    questionId: number;
    given: string;
    expected: string;
    isCorrect: boolean;
    marksAwarded: number;
  }>;
}

export interface StudioBootstrapResponse {
  kpis: {
    totalQuestions: number;
    studioQuestions: number;
    totalPapers: number;
    draftPapers: number;
    publishedTests: number;
    attemptedTests: number;
    avgStudentScore: number;
    pyqCount: number;
  };
  papers: QuestionPaperRecord[];
  tests: OnlineTestRecord[];
  attempts: TestAttemptRecord[];
  templates: StudioExamTemplateItem[];
  customCategories: StudioCustomCategory[];
}

export interface StudioAnalyticsResponse {
  summary: {
    totalPapers: number;
    totalStudioQuestions: number;
    publishedTests: number;
    totalAttempts: number;
    passRate: number;
    avgScore: number;
  };
  subjectBreakdown: Array<{ subject: string; count: number }>;
  questionTypeBreakdown: Array<{ type: string; count: number }>;
  scoreDistribution: Array<{ range: string; count: number }>;
  testPerformance: Array<{
    id: number;
    title: string;
    shareCode: string;
    attempts: number;
    avgScorePercent: number;
    status: string;
  }>;
}

export type StudioSubView =
  | 'dashboard'
  | 'builder'
  | 'question-bank'
  | 'saved-papers'
  | 'draft-papers'
  | 'published-tests'
  | 'student-results'
  | 'answer-key'
  | 'pyqs'
  | 'templates'
  | 'analytics'
  | 'take-test';
