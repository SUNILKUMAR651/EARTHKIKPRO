import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { paperQuestions, questionPapers, studioExamTemplates } from '../db/schema.ts';
import type { StudioQuestionItem } from '../utils/studioTypes.ts';

interface DefaultTemplateSeed {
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
    questionType:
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
    questionCount: number;
    marksPerQuestion: number;
    negativeMarks: number;
    subject?: string;
  }>;
  isDefault: boolean;
}

const DEFAULT_EXAM_TEMPLATES: DefaultTemplateSeed[] = [
  {
    name: 'BPSC Prelims (150 Qs · 1/3 Negative)',
    examCategory: 'competitive',
    examName: 'BPSC',
    durationMinutes: 120,
    totalMarks: 150,
    negativeMarking: 0.33,
    headerTitle: 'BPSC Combined Competitive (Preliminary) Examination Practice Paper',
    instituteName: 'Earthpuls Academy',
    instructions: [
      'All questions carry equal marks (1 mark each).',
      'There is a negative marking of 1/3 (0.33) mark for each wrong answer.',
      'Attempt all questions carefully; both English and Hindi versions are provided where applicable.',
    ],
    sections: [
      {
        id: 'sec-1',
        name: 'General Studies & Bihar Special',
        questionType: 'single_mcq',
        questionCount: 120,
        marksPerQuestion: 1,
        negativeMarks: 0.33,
        subject: 'General Studies',
      },
      {
        id: 'sec-2',
        name: 'Statement & Assertion-Reason',
        questionType: 'statement_based',
        questionCount: 20,
        marksPerQuestion: 1,
        negativeMarks: 0.33,
        subject: 'Indian Polity',
      },
      {
        id: 'sec-3',
        name: 'Quantitative Aptitude & Reasoning',
        questionType: 'numerical',
        questionCount: 10,
        marksPerQuestion: 1,
        negativeMarks: 0.33,
        subject: 'Quantitative Aptitude',
      },
    ],
    isDefault: true,
  },
  {
    name: 'UPSC CSE Prelims GS Paper I (100 Qs)',
    examCategory: 'competitive',
    examName: 'UPSC',
    durationMinutes: 120,
    totalMarks: 200,
    negativeMarking: 0.66,
    headerTitle: 'UPSC Civil Services (Preliminary) General Studies Paper I',
    instituteName: 'Earthpuls Academy',
    instructions: [
      'Each question carries 2 marks.',
      'One-third (0.66) of the marks assigned to a question will be deducted as penalty for wrong answer.',
    ],
    sections: [
      {
        id: 'sec-1',
        name: 'Polity, History, Geography & Economy',
        questionType: 'statement_based',
        questionCount: 70,
        marksPerQuestion: 2,
        negativeMarks: 0.66,
        subject: 'General Studies',
      },
      {
        id: 'sec-2',
        name: 'Match the Following & Current Affairs',
        questionType: 'match_following',
        questionCount: 30,
        marksPerQuestion: 2,
        negativeMarks: 0.66,
        subject: 'Current Affairs',
      },
    ],
    isDefault: false,
  },
  {
    name: 'SSC CGL Tier-1 Pattern (100 Qs · +2/-0.5)',
    examCategory: 'competitive',
    examName: 'SSC CGL',
    durationMinutes: 60,
    totalMarks: 200,
    negativeMarking: 0.5,
    headerTitle: 'SSC Combined Graduate Level Tier-I Mock Paper',
    instituteName: 'Earthpuls Academy',
    instructions: [
      'Total 100 objective questions divided into 4 sections of 25 questions each.',
      'Each correct answer carries +2 marks; 0.50 marks will be deducted for each wrong answer.',
    ],
    sections: [
      { id: 'sec-1', name: 'General Intelligence & Reasoning', questionType: 'single_mcq', questionCount: 25, marksPerQuestion: 2, negativeMarks: 0.5, subject: 'Reasoning' },
      { id: 'sec-2', name: 'General Awareness', questionType: 'single_mcq', questionCount: 25, marksPerQuestion: 2, negativeMarks: 0.5, subject: 'General Knowledge' },
      { id: 'sec-3', name: 'Quantitative Aptitude', questionType: 'single_mcq', questionCount: 25, marksPerQuestion: 2, negativeMarks: 0.5, subject: 'Quantitative Aptitude' },
      { id: 'sec-4', name: 'English Comprehension', questionType: 'comprehension', questionCount: 25, marksPerQuestion: 2, negativeMarks: 0.5, subject: 'English' },
    ],
    isDefault: false,
  },
  {
    name: 'NEET UG Pattern (PCB · +4/-1)',
    examCategory: 'competitive',
    examName: 'NEET',
    durationMinutes: 200,
    totalMarks: 720,
    negativeMarking: 1,
    headerTitle: 'NEET (UG) Medical Entrance Practice Test',
    instituteName: 'Earthpuls Academy',
    instructions: [
      'Each question carries 4 marks; 1 mark will be deducted for each incorrect response.',
      'Sections cover Physics, Chemistry, and Biology (Botany & Zoology).',
    ],
    sections: [
      { id: 'sec-1', name: 'Physics', questionType: 'single_mcq', questionCount: 45, marksPerQuestion: 4, negativeMarks: 1, subject: 'Physics' },
      { id: 'sec-2', name: 'Chemistry', questionType: 'single_mcq', questionCount: 45, marksPerQuestion: 4, negativeMarks: 1, subject: 'Chemistry' },
      { id: 'sec-3', name: 'Biology', questionType: 'assertion_reason', questionCount: 90, marksPerQuestion: 4, negativeMarks: 1, subject: 'Biology' },
    ],
    isDefault: false,
  },
  {
    name: 'JEE Main PCM Blueprint (MCQ + Numerical)',
    examCategory: 'competitive',
    examName: 'JEE Main',
    durationMinutes: 180,
    totalMarks: 300,
    negativeMarking: 1,
    headerTitle: 'JEE (Main) Engineering Entrance Mock Examination',
    instituteName: 'Earthpuls Academy',
    instructions: [
      'Section A consists of Single Correct MCQs (+4 / -1).',
      'Section B consists of Numerical Value Questions (+4 / -1).',
    ],
    sections: [
      { id: 'sec-1', name: 'Physics MCQs & Numerical', questionType: 'single_mcq', questionCount: 25, marksPerQuestion: 4, negativeMarks: 1, subject: 'Physics' },
      { id: 'sec-2', name: 'Chemistry MCQs & Numerical', questionType: 'single_mcq', questionCount: 25, marksPerQuestion: 4, negativeMarks: 1, subject: 'Chemistry' },
      { id: 'sec-3', name: 'Mathematics MCQs & Numerical', questionType: 'numerical', questionCount: 25, marksPerQuestion: 4, negativeMarks: 1, subject: 'Mathematics' },
    ],
    isDefault: false,
  },
  {
    name: 'CBSE Class 10 Board Science (80 Marks · Mixed Format)',
    examCategory: 'school',
    examName: 'CBSE',
    durationMinutes: 180,
    totalMarks: 80,
    negativeMarking: 0,
    headerTitle: 'CBSE Class 10 Science Annual Board Sample Paper',
    instituteName: 'Earthpuls Public School',
    instructions: [
      'No negative marking in any section.',
      'Section A: Objective MCQs & Assertion-Reason (1 mark each).',
      'Section B & C: Short Answer (2 & 3 marks). Section D: Long Answer (5 marks). Section E: Case Study (4 marks).',
    ],
    sections: [
      { id: 'sec-1', name: 'Section A — MCQ & Assertion-Reason', questionType: 'single_mcq', questionCount: 20, marksPerQuestion: 1, negativeMarks: 0, subject: 'Science' },
      { id: 'sec-2', name: 'Section B — Very Short Answer', questionType: 'very_short', questionCount: 6, marksPerQuestion: 2, negativeMarks: 0, subject: 'Science' },
      { id: 'sec-3', name: 'Section C — Short Answer', questionType: 'short_answer', questionCount: 7, marksPerQuestion: 3, negativeMarks: 0, subject: 'Science' },
      { id: 'sec-4', name: 'Section D — Long Answer', questionType: 'long_answer', questionCount: 3, marksPerQuestion: 5, negativeMarks: 0, subject: 'Science' },
      { id: 'sec-5', name: 'Section E — Case Study', questionType: 'case_study', questionCount: 3, marksPerQuestion: 4, negativeMarks: 0, subject: 'Science' },
    ],
    isDefault: false,
  },
  {
    name: 'Bihar Board (BSEB) Class 12 Objective + Subjective',
    examCategory: 'school',
    examName: 'Bihar Board',
    durationMinutes: 195,
    totalMarks: 100,
    negativeMarking: 0,
    headerTitle: 'Bihar School Examination Board Intermediate Pattern Paper',
    instituteName: 'Earthpuls Academy',
    instructions: [
      '15 minutes extra reading time is allotted to candidates.',
      'Section A contains objective MCQs (1 mark each, no negative marking). Section B contains short & long descriptive questions.',
    ],
    sections: [
      { id: 'sec-1', name: 'Section A — Objective Questions', questionType: 'single_mcq', questionCount: 50, marksPerQuestion: 1, negativeMarks: 0, subject: 'Physics' },
      { id: 'sec-2', name: 'Section B — Short Answer Questions', questionType: 'short_answer', questionCount: 10, marksPerQuestion: 2, negativeMarks: 0, subject: 'Physics' },
      { id: 'sec-3', name: 'Section C — Long Answer Questions', questionType: 'long_answer', questionCount: 6, marksPerQuestion: 5, negativeMarks: 0, subject: 'Physics' },
    ],
    isDefault: false,
  },
  {
    name: 'CTET & BPSC TRE Teaching Aptitude (150 Qs)',
    examCategory: 'competitive',
    examName: 'BPSC TRE',
    durationMinutes: 150,
    totalMarks: 150,
    negativeMarking: 0,
    headerTitle: 'Teacher Recruitment & Eligibility Assessment Paper',
    instituteName: 'Earthpuls Academy',
    instructions: [
      'All questions are compulsory and carry 1 mark each.',
      'There is no negative marking.',
    ],
    sections: [
      { id: 'sec-1', name: 'Child Development & Pedagogy', questionType: 'single_mcq', questionCount: 30, marksPerQuestion: 1, negativeMarks: 0, subject: 'Child Development and Pedagogy' },
      { id: 'sec-2', name: 'Language & Comprehension', questionType: 'comprehension', questionCount: 30, marksPerQuestion: 1, negativeMarks: 0, subject: 'Hindi' },
      { id: 'sec-3', name: 'General Studies & Subject Specialization', questionType: 'single_mcq', questionCount: 90, marksPerQuestion: 1, negativeMarks: 0, subject: 'General Studies' },
    ],
    isDefault: false,
  },
];

const SEEDED_PYQ_BANK: Array<
  Omit<StudioQuestionItem, 'sequenceIndex' | 'sectionId'> & { examYear: string }
> = [
  {
    questionNumber: '1',
    questionType: 'single_mcq',
    subject: 'Bihar Special GK',
    chapter: 'History of Bihar',
    topic: 'Champaran Satyagraha',
    subtopic: 'Gandhian Movement',
    difficulty: 'Easy',
    language: 'Bilingual',
    marks: 1,
    negativeMarks: 0.33,
    questionText:
      'Who invited Mahatma Gandhi to Champaran in 1917 to investigate the plight of indigo cultivators? / 1917 में नील किसानों की दुर्दशा की जांच के लिए महात्मा गांधी को चंपारण किसने आमंत्रित किया था?',
    passageText: '',
    options: [
      { key: 'A', text: 'Raj Kumar Shukla / राज कुमार शुक्ल' },
      { key: 'B', text: 'Dr. Rajendra Prasad / डॉ. राजेंद्र प्रसाद' },
      { key: 'C', text: 'Anugrah Narayan Sinha / अनुग्रह नारायण सिन्हा' },
      { key: 'D', text: 'Brajkishore Prasad / ब्रजकिशोर प्रसाद' },
    ],
    correctAnswer: 'A',
    explanation:
      '1 राज कुमार शुक्ल चंपारण के एक स्थानीय किसान नेता थे जिन्होंने 1916 के लखनऊ कांग्रेस अधिवेशन में महात्मा गांधी से भेंट की।\n2 उनके निरंतर आग्रह पर गांधीजी अप्रैल 1917 में चंपारण पहुंचे और तिनकठिया प्रणाली के विरुद्ध भारत में अपना पहला सफल सत्याग्रह किया।',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'BPSC Prelims 2023',
    examYear: '2023',
  },
  {
    questionNumber: '2',
    questionType: 'match_following',
    subject: 'Indian Polity',
    chapter: 'Salient Features of Constitution',
    topic: 'Borrowed Provisions',
    subtopic: 'Constitutional Sources',
    difficulty: 'Medium',
    language: 'Bilingual',
    marks: 2,
    negativeMarks: 0.66,
    questionText:
      'Match List I (Constitutional Feature) with List II (Source Country):\n1. Federal system with strong centre — (i) Canada\n2. Constitutional amendment procedure — (ii) South Africa\n3. Procedure established by law — (iii) Japan\n4. Concurrent List — (iv) Australia',
    passageText: '',
    options: [
      { key: 'A', text: '1-(i), 2-(ii), 3-(iii), 4-(iv)' },
      { key: 'B', text: '1-(ii), 2-(i), 3-(iv), 4-(iii)' },
      { key: 'C', text: '1-(i), 2-(iii), 3-(ii), 4-(iv)' },
      { key: 'D', text: '1-(iv), 2-(ii), 3-(iii), 4-(i)' },
    ],
    correctAnswer: 'A',
    explanation:
      '1 एक मजबूत केंद्र वाली संघीय व्यवस्था कनाडा के संविधान से ली गई है।\n2 संविधान संशोधन की प्रक्रिया दक्षिण अफ्रीका से प्रेरित है।\n3 कानून द्वारा स्थापित प्रक्रिया (Procedure established by law) जापान के संविधान से ली गई है।\n4 समवर्ती सूची का प्रावधान ऑस्ट्रेलिया से लिया गया है।',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'UPSC CSE Prelims 2022',
    examYear: '2022',
  },
  {
    questionNumber: '3',
    questionType: 'single_mcq',
    subject: 'Physics',
    chapter: 'Ray Optics',
    topic: 'Laws of Reflection',
    subtopic: 'Plane Mirror Reflection',
    difficulty: 'Easy',
    language: 'Hindi',
    marks: 1,
    negativeMarks: 0,
    questionText:
      'यदि प्रकाश की एक किरण अभिलम्ब से 60° के कोण पर समतल दर्पण पर आपतित होती है, तो अभिलम्ब से परावर्तित किरण के बीच का कोण कितना होगा?',
    passageText: '',
    options: [
      { key: 'A', text: '30°' },
      { key: 'B', text: '60°' },
      { key: 'C', text: '90°' },
      { key: 'D', text: '120°' },
    ],
    correctAnswer: 'B',
    explanation:
      '1 प्रकाश की किरण अभिलम्ब से 60° के कोण पर समतल दर्पण पर आपतित होती है, इसलिए आपतन कोण i = 60° है।\n2 परावर्तन के नियम से आपतन कोण = परावर्तन कोण होता है।\n3 अतः अभिलम्ब से परावर्तित किरण के बीच का कोण r = 60° होगा।',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'BPSC TRE 3.0 Science 2024',
    examYear: '2024',
  },
  {
    questionNumber: '4',
    questionType: 'assertion_reason',
    subject: 'Chemistry',
    chapter: 'Chemical Bonding',
    topic: 'Hydrogen Bonding',
    subtopic: 'Boiling Point Trends',
    difficulty: 'Medium',
    language: 'English',
    marks: 4,
    negativeMarks: 1,
    questionText:
      'Assertion (A): Boiling point of H2O is significantly higher than that of H2S.\nReason (R): Water molecules form strong intermolecular hydrogen bonds, whereas H2S does not.',
    passageText: '',
    options: [
      { key: 'A', text: 'Both A and R are true, and R is the correct explanation of A' },
      { key: 'B', text: 'Both A and R are true, but R is NOT the correct explanation of A' },
      { key: 'C', text: 'A is true, but R is false' },
      { key: 'D', text: 'A is false, but R is true' },
    ],
    correctAnswer: 'A',
    explanation:
      '1 Oxygen has high electronegativity (3.44) and small atomic size, enabling strong intermolecular hydrogen bonding in liquid H2O.\n2 Sulfur has lower electronegativity (2.58), so H2S molecules experience only weak dipole-dipole and van der Waals forces.\n3 Consequently, water boils at 100°C while H2S is a gas at room temperature (-60°C).',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'NEET UG 2023',
    examYear: '2023',
  },
  {
    questionNumber: '5',
    questionType: 'numerical',
    subject: 'Physics',
    chapter: 'Kinematics',
    topic: 'Projectile Motion',
    subtopic: 'Maximum Range',
    difficulty: 'Medium',
    language: 'English',
    marks: 4,
    negativeMarks: 1,
    questionText:
      'A ball is projected with a speed of 20 m/s at an angle of 45° with the horizontal. Taking g = 10 m/s², find the horizontal range in metres.',
    passageText: '',
    options: [],
    correctAnswer: '40',
    explanation:
      '1 Horizontal range formula is R = (u² sin 2θ) / g.\n2 Substituting u = 20 m/s, θ = 45°, and g = 10 m/s² gives R = (400 × sin 90°) / 10.\n3 Since sin 90° = 1, R = 40 metres.',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'JEE Main 2024',
    examYear: '2024',
  },
  {
    questionNumber: '6',
    questionType: 'statement_based',
    subject: 'Economics',
    chapter: 'Monetary Policy',
    topic: 'RBI Tools',
    subtopic: 'Repo & CRR',
    difficulty: 'Medium',
    language: 'English',
    marks: 2,
    negativeMarks: 0.66,
    questionText:
      'Consider the following statements regarding Reserve Bank of India (RBI) monetary tools:\nStatement 1: An increase in the Repo Rate generally helps curb inflation by reducing liquidity.\nStatement 2: Cash Reserve Ratio (CRR) earns commercial banks a fixed interest from the RBI.\nWhich of the statements given above is/are correct?',
    passageText: '',
    options: [
      { key: 'A', text: '1 only' },
      { key: 'B', text: '2 only' },
      { key: 'C', text: 'Both 1 and 2' },
      { key: 'D', text: 'Neither 1 nor 2' },
    ],
    correctAnswer: 'A',
    explanation:
      '1 Raising the Repo Rate increases the cost of borrowing for commercial banks, which tightens credit supply and helps moderate inflation.\n2 Under RBI rules, commercial banks do NOT earn any interest on Cash Reserve Ratio (CRR) balances maintained with the RBI.\n3 Therefore only Statement 1 is correct.',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'UPSC CSE Prelims 2023',
    examYear: '2023',
  },
  {
    questionNumber: '7',
    questionType: 'case_study',
    subject: 'Science',
    chapter: 'Acids, Bases and Salts',
    topic: 'pH Scale in Daily Life',
    subtopic: 'Soil & Tooth Decay',
    difficulty: 'Medium',
    language: 'English',
    marks: 4,
    negativeMarks: 0,
    passageText:
      'A farmer tests his agricultural soil and finds its pH is 4.8. Meanwhile, a student checks the pH of rainwater near an industrial belt and records 5.1. Tooth enamel made of calcium hydroxyapatite begins to corrode when mouth pH drops below 5.5.',
    questionText:
      'Which substance should the farmer mix into the acidic soil to neutralize excess acidity for healthy crop growth?',
    options: [
      { key: 'A', text: 'Quick lime (CaO) or slaked lime Ca(OH)2' },
      { key: 'B', text: 'Dilute hydrochloric acid' },
      { key: 'C', text: 'Sodium chloride solution' },
      { key: 'D', text: 'Vinegar (acetic acid)' },
    ],
    correctAnswer: 'A',
    explanation:
      '1 Soil at pH 4.8 is strongly acidic and unsuitable for most crops.\n2 Quick lime (CaO), slaked lime Ca(OH)2, or chalk (CaCO3) are basic compounds that neutralize excess soil acid.\n3 Therefore option A is correct.',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'CBSE Class 10 Science 2024',
    examYear: '2024',
  },
  {
    questionNumber: '8',
    questionType: 'single_mcq',
    subject: 'Child Development and Pedagogy',
    chapter: 'Cognitive Development',
    topic: 'Vygotsky Sociocultural Theory',
    subtopic: 'Zone of Proximal Development',
    difficulty: 'Easy',
    language: 'Bilingual',
    marks: 1,
    negativeMarks: 0,
    questionText:
      'According to Lev Vygotsky, the gap between what a learner can do independently and what they can achieve with guided support is called: / लेव वायगोत्स्की के अनुसार, शिक्षार्थी स्वतंत्र रूप से क्या कर सकता है और मार्गदर्शन के साथ क्या कर सकता है, इसके बीच के अंतर को क्या कहते हैं?',
    passageText: '',
    options: [
      { key: 'A', text: 'Zone of Proximal Development (ZPD) / समीपस्थ विकास का क्षेत्र' },
      { key: 'B', text: 'Schema Assimilation / स्कीमा आत्मसातकरण' },
      { key: 'C', text: 'Operant Conditioning / क्रिया-प्रसूत अनुबंधन' },
      { key: 'D', text: 'Object Permanence / वस्तु स्थायित्व' },
    ],
    correctAnswer: 'A',
    explanation:
      '1 लेव वायगोत्स्की ने समीपस्थ विकास के क्षेत्र (ZPD) को स्वतंत्र प्रदर्शन और कुशल मार्गदर्शक की सहायता से संभव प्रदर्शन के बीच की दूरी बताया।\n2 शिक्षक द्वारा दी जाने वाली अस्थायी सहायता को स्कैफोल्डिंग (पाड़) कहा जाता है।',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'CTET Paper 1 2024',
    examYear: '2024',
  },
  {
    questionNumber: '9',
    questionType: 'single_mcq',
    subject: 'Quantitative Aptitude',
    chapter: 'Percentage & Profit Loss',
    topic: 'Successive Discounts',
    subtopic: 'Effective Discount',
    difficulty: 'Easy',
    language: 'English',
    marks: 2,
    negativeMarks: 0.5,
    questionText:
      'What is the single equivalent discount for two successive discounts of 20% and 10%?',
    passageText: '',
    options: [
      { key: 'A', text: '28%' },
      { key: 'B', text: '30%' },
      { key: 'C', text: '26%' },
      { key: 'D', text: '32%' },
    ],
    correctAnswer: 'A',
    explanation:
      '1 Using successive discount formula: D = a + b - (ab / 100).\n2 Substituting a = 20 and b = 10 gives D = 20 + 10 - (200 / 100) = 30 - 2 = 28%.\n3 Therefore the single equivalent discount is 28%.',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'SSC CGL Tier-1 2023',
    examYear: '2023',
  },
  {
    questionNumber: '10',
    questionType: 'multiple_mcq',
    subject: 'Mathematics',
    chapter: 'Calculus',
    topic: 'Differentiability',
    subtopic: 'Continuous Functions',
    difficulty: 'Hard',
    language: 'English',
    marks: 4,
    negativeMarks: 1,
    questionText:
      'Which of the following statements are ALWAYS true for a real-valued function f(x) defined on (a, b)? (Multiple Correct)',
    passageText: '',
    options: [
      { key: 'A', text: 'Every differentiable function at x = c is continuous at x = c' },
      { key: 'B', text: 'Every continuous function at x = c is differentiable at x = c' },
      { key: 'C', text: 'f(x) = |x| is continuous everywhere but not differentiable at x = 0' },
      { key: 'D', text: 'A function with a sharp corner at x = c cannot be continuous at x = c' },
    ],
    correctAnswer: 'A,C',
    explanation:
      '1 Differentiability implies continuity, so statement A is always true.\n2 Continuity does not guarantee differentiability, as shown by f(x) = |x| having a corner at x = 0 (making C true and B, D false).\n3 Hence options A and C are correct.',
    diagramSvg: '',
    sourceMode: 'pyq',
    isPyq: true,
    pyqExamTag: 'JEE Advanced 2022',
    examYear: '2022',
  },
];

const seededOrgs = new Set<number>();

export async function ensureStudioDefaults(organizationId: number) {
  if (seededOrgs.has(organizationId)) return;

  try {
    const existingTemplates = await db
      .select({ id: studioExamTemplates.id })
      .from(studioExamTemplates)
      .where(eq(studioExamTemplates.organizationId, organizationId))
      .limit(1);

    if (existingTemplates.length === 0) {
      await db.insert(studioExamTemplates).values(
        DEFAULT_EXAM_TEMPLATES.map((t) => ({
          organizationId,
          name: t.name,
          examCategory: t.examCategory,
          examName: t.examName,
          durationMinutes: t.durationMinutes,
          totalMarks: t.totalMarks,
          negativeMarking: t.negativeMarking,
          headerTitle: t.headerTitle,
          instituteName: t.instituteName,
          instructionsJson: t.instructions,
          sectionsJson: t.sections,
          isDefault: t.isDefault,
        })),
      );
    }

    const existingPyqPaper = await db
      .select({ id: questionPapers.id })
      .from(questionPapers)
      .where(
        and(
          eq(questionPapers.organizationId, organizationId),
          eq(questionPapers.isPreviousYear, true),
        ),
      )
      .limit(1);

    if (existingPyqPaper.length === 0) {
      const totalMarks = SEEDED_PYQ_BANK.reduce((acc, q) => acc + q.marks, 0);
      const [pyqPaper] = await db
        .insert(questionPapers)
        .values({
          organizationId,
          title: 'Multi-Exam Curated Previous Year Questions Archive',
          paperCode: `PYQ-ARC-${organizationId}`,
          status: 'saved',
          examCategory: 'competitive',
          examName: 'BPSC / UPSC / SSC / NEET / JEE / CBSE',
          boardOrClass: 'Multi-Level Archive',
          subjectsJson: [
            'Bihar Special GK',
            'Indian Polity',
            'Physics',
            'Chemistry',
            'Economics',
            'Science',
            'Child Development and Pedagogy',
            'Quantitative Aptitude',
            'Mathematics',
          ],
          chapterOrTopic: 'Previous Year Solved Questions',
          language: 'Bilingual',
          difficulty: 'Mixed',
          durationMinutes: 60,
          totalMarks,
          positiveMarksDefault: 1,
          negativeMarksDefault: 0,
          instituteName: 'Earthpuls PYQ Repository',
          headerSubtitle: 'Verified Competitive & Board Previous Year Questions',
          instructionsJson: [
            'Select questions from this verified archive directly into any custom question paper.',
          ],
          sectionsJson: [{ id: 'sec-1', title: 'Previous Year Question Pool' }],
          isPreviousYear: true,
          examYear: '2022-2024',
          questionCount: SEEDED_PYQ_BANK.length,
        })
        .returning();

      await db.insert(paperQuestions).values(
        SEEDED_PYQ_BANK.map((q, idx) => ({
          paperId: pyqPaper.id,
          organizationId,
          sectionId: 'sec-1',
          sequenceIndex: idx,
          questionNumber: String(idx + 1),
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
          optionsJson: q.options,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          diagramSvg: q.diagramSvg,
          sourceMode: 'pyq',
          isPyq: true,
          pyqExamTag: q.pyqExamTag || q.examYear,
        })),
      );
    }

    seededOrgs.add(organizationId);
  } catch (err) {
    console.error('Studio defaults seeding error:', err);
  }
}
