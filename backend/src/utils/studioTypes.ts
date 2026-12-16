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

export const STUDIO_QUESTION_TYPE_LABELS: Record<StudioQuestionType, string> = {
  single_mcq: 'Single Correct MCQ',
  multiple_mcq: 'Multiple Correct MCQ',
  true_false: 'True or False',
  fill_blank: 'Fill in the Blanks',
  very_short: 'Very Short Answer',
  short_answer: 'Short Answer',
  long_answer: 'Long Answer',
  descriptive: 'Descriptive Questions',
  numerical: 'Numerical Questions',
  assertion_reason: 'Assertion and Reason',
  match_following: 'Match the Following',
  statement_based: 'Statement-Based Questions',
  case_study: 'Case Study Questions',
  passage_based: 'Passage-Based Questions',
  comprehension: 'Comprehension Questions',
};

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
