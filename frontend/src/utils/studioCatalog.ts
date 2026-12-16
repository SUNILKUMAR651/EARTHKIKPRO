import type { StudioQuestionType } from '../types/studio.ts';

export const STUDIO_QUESTION_TYPE_META: Array<{
  id: StudioQuestionType;
  label: string;
  hasOptions: boolean;
  hint: string;
}> = [
  { id: 'single_mcq', label: 'Single Correct MCQ', hasOptions: true, hint: '4 options, single correct key (A–D)' },
  { id: 'multiple_mcq', label: 'Multiple Correct MCQ', hasOptions: true, hint: 'Multiple correct keys e.g. A,C' },
  { id: 'true_false', label: 'True or False', hasOptions: true, hint: 'True (A) or False (B)' },
  { id: 'fill_blank', label: 'Fill in the Blanks', hasOptions: false, hint: 'Blank response or exact keyword' },
  { id: 'very_short', label: 'Very Short Answer', hasOptions: false, hint: '1-line or 1-sentence factual answer' },
  { id: 'short_answer', label: 'Short Answer', hasOptions: false, hint: '2–3 marks structured response' },
  { id: 'long_answer', label: 'Long Answer', hasOptions: false, hint: '5–8 marks detailed descriptive answer' },
  { id: 'descriptive', label: 'Descriptive Questions', hasOptions: false, hint: 'Essay / mains descriptive prompt' },
  { id: 'numerical', label: 'Numerical Questions', hasOptions: false, hint: 'Exact numeric value / calculation' },
  { id: 'assertion_reason', label: 'Assertion and Reason', hasOptions: true, hint: 'Assertion (A) & Reason (R) pair' },
  { id: 'match_following', label: 'Match the Following', hasOptions: true, hint: 'List I & List II code matching' },
  { id: 'statement_based', label: 'Statement-Based Questions', hasOptions: true, hint: 'Statement 1 & 2 evaluation' },
  { id: 'case_study', label: 'Case Study Questions', hasOptions: true, hint: 'Case passage + linked question' },
  { id: 'passage_based', label: 'Passage-Based Questions', hasOptions: true, hint: 'Source passage + question' },
  { id: 'comprehension', label: 'Comprehension Questions', hasOptions: true, hint: 'Reading comprehension + question' },
];

export const STUDIO_QUESTION_TYPE_LABELS: Record<StudioQuestionType, string> = Object.fromEntries(
  STUDIO_QUESTION_TYPE_META.map((m) => [m.id, m.label]),
) as Record<StudioQuestionType, string>;

export const SCHOOL_CLASSES: string[] = [
  'Nursery',
  'LKG',
  'UKG',
  'Class 1',
  'Class 2',
  'Class 3',
  'Class 4',
  'Class 5',
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
];

export const SCHOOL_BOARDS: string[] = [
  'CBSE',
  'ICSE',
  'Bihar Board',
  'Other State Boards',
  'Custom Board',
];

export const COMPETITIVE_EXAMS: string[] = [
  'BPSC',
  'BPSC TRE',
  'BPSC AEDO',
  'UPSC',
  'SSC CGL',
  'SSC CHSL',
  'SSC MTS',
  'Railway RRB',
  'Banking',
  'IBPS',
  'SBI',
  'CTET',
  'STET',
  'BTET',
  'Bihar Police',
  'Bihar SI',
  'BSSC',
  'BTSC',
  'NEET',
  'JEE Main',
  'JEE Advanced',
  'CUET',
  'NDA',
  'CDS',
  'UGC NET',
  'GATE',
  'Polytechnic',
  'ITI',
  'Other Competitive Exams',
];

export const ALL_SUBJECTS: string[] = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Science',
  'Social Science',
  'History',
  'Geography',
  'Political Science',
  'Indian Polity',
  'Economics',
  'Hindi',
  'English',
  'Sanskrit',
  'Computer Science',
  'Information Technology',
  'General Knowledge',
  'General Studies',
  'Current Affairs',
  'Reasoning',
  'Quantitative Aptitude',
  'Teaching Aptitude',
  'Child Development and Pedagogy',
  'Environmental Studies',
  'Bihar Special GK',
  'Agriculture',
  'Engineering Subjects',
  'Custom Subject',
];

export function getSuggestedSubjectsForExam(examCategory: 'school' | 'competitive' | 'custom', examName: string, boardOrClass: string): string[] {
  const lowerExam = examName.toLowerCase();
  const lowerClass = boardOrClass.toLowerCase();

  if (lowerExam.includes('neet')) {
    return ['Physics', 'Chemistry', 'Biology'];
  }
  if (lowerExam.includes('jee')) {
    return ['Physics', 'Chemistry', 'Mathematics'];
  }
  if (lowerExam.includes('bpsc') || lowerExam.includes('upsc')) {
    return [
      'General Studies',
      'Indian Polity',
      'History',
      'Geography',
      'Economics',
      'Bihar Special GK',
      'Science',
      'Current Affairs',
      ...(lowerExam.includes('tre') ? ['Teaching Aptitude', 'Child Development and Pedagogy', 'Hindi', 'English'] : []),
    ];
  }
  if (lowerExam.includes('ssc') || lowerExam.includes('rrb') || lowerExam.includes('bssc')) {
    return ['Reasoning', 'Quantitative Aptitude', 'General Knowledge', 'General Studies', 'English', 'Current Affairs'];
  }
  if (lowerExam.includes('bank') || lowerExam.includes('ibps') || lowerExam.includes('sbi')) {
    return ['Quantitative Aptitude', 'Reasoning', 'English', 'General Knowledge', 'Current Affairs', 'Computer Science'];
  }
  if (lowerExam.includes('ctet') || lowerExam.includes('stet') || lowerExam.includes('btet')) {
    return ['Child Development and Pedagogy', 'Teaching Aptitude', 'Hindi', 'English', 'Mathematics', 'Environmental Studies', 'Science', 'Social Science'];
  }
  if (lowerExam.includes('gate') || lowerExam.includes('polytechnic') || lowerExam.includes('iti')) {
    return ['Engineering Subjects', 'Computer Science', 'Information Technology', 'Mathematics', 'Physics', 'Chemistry'];
  }
  if (examCategory === 'school') {
    if (lowerClass.includes('nursery') || lowerClass.includes('lkg') || lowerClass.includes('ukg')) {
      return ['English', 'Hindi', 'Mathematics', 'Environmental Studies'];
    }
    if (['class 1', 'class 2', 'class 3', 'class 4', 'class 5'].some((c) => lowerClass.includes(c))) {
      return ['English', 'Hindi', 'Mathematics', 'Environmental Studies', 'General Knowledge', 'Computer Science'];
    }
    if (['class 6', 'class 7', 'class 8', 'class 9', 'class 10'].some((c) => lowerClass.includes(c))) {
      return ['Mathematics', 'Science', 'Social Science', 'English', 'Hindi', 'Sanskrit', 'Computer Science', 'Information Technology'];
    }
    return ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'History', 'Geography', 'Political Science', 'Economics', 'English', 'Hindi', 'Computer Science'];
  }
  return ALL_SUBJECTS;
}

export const SUBJECT_CHAPTER_SUGGESTIONS: Record<string, string[]> = {
  Mathematics: ['Number System', 'Algebra & Quadratic Equations', 'Trigonometry', 'Calculus', 'Probability & Statistics', 'Coordinate Geometry'],
  Physics: ['Kinematics & Laws of Motion', 'Work, Energy & Power', 'Electrostatics & Current Electricity', 'Ray & Wave Optics', 'Thermodynamics', 'Modern Physics'],
  Chemistry: ['Atomic Structure', 'Chemical Bonding', 'Thermodynamics & Equilibrium', 'Electrochemistry', 'Organic Chemistry Principles', 'Acids, Bases & Salts'],
  Biology: ['Cell Structure & Function', 'Genetics & Evolution', 'Human Physiology', 'Plant Physiology', 'Ecology & Environment', 'Biotechnology'],
  Science: ['Chemical Reactions & Equations', 'Acids, Bases & Salts', 'Life Processes', 'Light — Reflection & Refraction', 'Electricity & Magnetism', 'Our Environment'],
  'Indian Polity': ['Preamble & Salient Features', 'Fundamental Rights & DPSP', 'Parliament & State Legislature', 'Union Executive & Judiciary', 'Panchayati Raj', 'Constitutional Bodies'],
  History: ['Indus Valley & Vedic Age', 'Mauryan & Gupta Empires', 'Medieval India', '1857 Revolt', 'Indian National Movement', 'Post-Independence India'],
  'Bihar Special GK': ['Ancient History of Magadha', 'Champaran Satyagraha & Bihar Role', 'Geography & Rivers of Bihar', 'Bihar Economy & Budget', 'Art, Culture & Festivals'],
  'Child Development and Pedagogy': ['Growth & Development', 'Piaget, Vygotsky & Kohlberg', 'Inclusive Education', 'Learning Theories & Motivation', 'Assessment & Evaluation'],
  'Quantitative Aptitude': ['Percentage & Profit-Loss', 'Ratio & Proportion', 'Time, Speed & Distance', 'Time & Work', 'Simple & Compound Interest', 'Data Interpretation'],
  Reasoning: ['Number & Letter Series', 'Coding-Decoding', 'Syllogism', 'Blood Relations', 'Seating Arrangement', 'Puzzles & Direction Sense'],
};

export function formatAnswerBadge(raw: string | undefined | null): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '—';
  // Never wrap option letter in brackets like (A); keep direct A or exact value
  const singleMatch = cleaned.match(/^\(([A-Ea-e])\)$/);
  if (singleMatch) return singleMatch[1].toUpperCase();
  return cleaned;
}

export const STUDIO_PAPER_LAYOUTS: Array<{
  id: 'coaching_2col_banner' | 'competitive_2col_dense' | 'board_formal' | 'classic_single' | 'bilingual_split' | 'minimal_worksheet';
  name: string;
  columns: '2-Column' | '1-Column';
  badge: string;
  description: string;
}> = [
  {
    id: 'coaching_2col_banner',
    name: 'Coaching 2-Column Model Paper',
    columns: '2-Column',
    badge: 'Banner + Pills + 2-Col',
    description:
      'Institute banner pill, exam heading, class/subject strip, 3 metadata badges, bordered instruction box, and compact 2-column layout with center divider.',
  },
  {
    id: 'competitive_2col_dense',
    name: 'Competitive Exam Booklet',
    columns: '2-Column',
    badge: 'BPSC / UPSC / SSC / NEET',
    description:
      'High-density 2-column exam booklet with vertical separator, Set code badge, negative marking notice, and compact MCQ options.',
  },
  {
    id: 'board_formal',
    name: 'Official Board Exam Paper',
    columns: '1-Column',
    badge: 'CBSE / Bihar Board / ICSE',
    description:
      'Formal double-border header, Candidate Name & Roll No. strip, General Instructions box, and right-aligned section marks.',
  },
  {
    id: 'classic_single',
    name: 'Classic Single-Column Paper',
    columns: '1-Column',
    badge: 'Spacious Standard',
    description:
      'Clean full-width single-column layout ideal for descriptive, numerical, case-study, and mixed question types.',
  },
  {
    id: 'bilingual_split',
    name: 'Bilingual Dual-Language Paper',
    columns: '1-Column',
    badge: 'English + Hindi',
    description:
      'Balanced typography and generous line spacing designed for English + Hindi Devanagari bilingual papers.',
  },
  {
    id: 'minimal_worksheet',
    name: 'Classroom Practice Worksheet',
    columns: '1-Column',
    badge: 'Ink-Saver Print',
    description:
      'Minimalist low-ink header with Name / Date / Score strip and clean spacing for daily classroom tests and homework.',
  },
];

export const STUDIO_PAPER_THEMES: Array<{
  id: 'navy_crimson' | 'teal_slate' | 'royal_indigo' | 'classic_bw';
  name: string;
  primary: string;
  accent: string;
  badge: string;
}> = [
  {
    id: 'navy_crimson',
    name: 'Navy & Crimson (Coaching Banner)',
    primary: '#0B2A6F',
    accent: '#C81E1E',
    badge: '#15803D',
  },
  {
    id: 'teal_slate',
    name: 'Teal & Slate (Modern Academic)',
    primary: '#0D9488',
    accent: '#0F172A',
    badge: '#0369A1',
  },
  {
    id: 'royal_indigo',
    name: 'Royal Indigo & Maroon',
    primary: '#312E81',
    accent: '#991B1B',
    badge: '#047857',
  },
  {
    id: 'classic_bw',
    name: 'Classic Black & White (Ink-Saver)',
    primary: '#111827',
    accent: '#111827',
    badge: '#374151',
  },
];
