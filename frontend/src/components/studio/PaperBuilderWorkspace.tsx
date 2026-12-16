import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ClipboardPaste,
  Database,
  Download,
  Edit3,
  Eye,
  FileText,
  Image as ImageIcon,
  Languages,
  LayoutTemplate,
  MonitorPlay,
  Palette,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { apiDownload, apiFetch, buildApiUrl, getActiveBearerToken } from '../../lib/api.ts';
import type {
  QuestionPaperRecord,
  StudioCustomCategory,
  StudioExamTemplateItem,
  StudioPaperLayout,
  StudioPaperSection,
  StudioPaperTheme,
  StudioQuestionItem,
  StudioQuestionType,
} from '../../types/studio.ts';
import {
  ALL_SUBJECTS,
  COMPETITIVE_EXAMS,
  formatAnswerBadge,
  getSuggestedSubjectsForExam,
  SCHOOL_BOARDS,
  SCHOOL_CLASSES,
  STUDIO_PAPER_LAYOUTS,
  STUDIO_PAPER_THEMES,
  STUDIO_QUESTION_TYPE_LABELS,
  STUDIO_QUESTION_TYPE_META,
  SUBJECT_CHAPTER_SUGGESTIONS,
} from '../../utils/studioCatalog.ts';
import { MathText } from '../MathText.tsx';
import { ExplanationView } from '../ExplanationView.tsx';
import { MultiSubjectCombobox, SearchableCombobox } from './SearchableCombobox.tsx';

export type BuilderModeTab = 'paste' | 'ai' | 'upload' | 'manual' | 'bank';

interface PaperBuilderWorkspaceProps {
  initialTab?: BuilderModeTab;
  initialPaperId?: number | null;
  templates: StudioExamTemplateItem[];
  customCategories: StudioCustomCategory[];
  orgName: string;
  onBack: () => void;
  onPaperSaved: (paper: QuestionPaperRecord) => void;
  onCustomCategoriesChanged: () => void;
  onTestPublished: (shareCode: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const DEFAULT_SECTIONS: StudioPaperSection[] = [
  { id: 'sec-1', title: 'Section A — Core Questions' },
];

export const PaperBuilderWorkspace: React.FC<PaperBuilderWorkspaceProps> = ({
  initialTab = 'paste',
  initialPaperId = null,
  templates,
  customCategories,
  orgName,
  onBack,
  onPaperSaved,
  onCustomCategoriesChanged,
  onTestPublished,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<BuilderModeTab>(initialTab);
  const [paperId, setPaperId] = useState<number | null>(initialPaperId);
  const [loadingPaper, setLoadingPaper] = useState(Boolean(initialPaperId));

  // Paper Blueprint Metadata
  const [title, setTitle] = useState('New Practice Question Paper');
  const [paperCode, setPaperCode] = useState('');
  const [status, setStatus] = useState<'draft' | 'saved' | 'published' | 'archived'>('draft');
  const [examCategory, setExamCategory] = useState<'school' | 'competitive' | 'custom'>('competitive');
  const [examName, setExamName] = useState('BPSC');
  const [boardOrClass, setBoardOrClass] = useState('Combined Prelims');
  const [subjects, setSubjects] = useState<string[]>(['General Studies']);
  const [chapterOrTopic, setChapterOrTopic] = useState('');
  const [language, setLanguage] = useState<'English' | 'Hindi' | 'Bilingual'>('Bilingual');
  const [difficulty, setDifficulty] = useState<'Easy' | 'Medium' | 'Hard' | 'Mixed'>('Mixed');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [positiveMarksDefault, setPositiveMarksDefault] = useState(1);
  const [negativeMarksDefault, setNegativeMarksDefault] = useState(0);
  const [instituteName, setInstituteName] = useState(orgName || 'Earthpuls Academy');
  const [headerSubtitle, setHeaderSubtitle] = useState('Assessment & Practice Examination');
  const [instructionsText, setInstructionsText] = useState(
    'All questions are compulsory.\nRead each question carefully before answering.',
  );
  const [sections, setSections] = useState<StudioPaperSection[]>(DEFAULT_SECTIONS);
  const [questions, setQuestions] = useState<StudioQuestionItem[]>([]);

  // Saving & Bulk Actions
  const [saving, setSaving] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState<number | null>(null);

  // Mode A: Paste Existing
  const [pasteText, setPasteText] = useState('');
  const [pasteUseAi, setPasteUseAi] = useState(true);
  const [pasteSubject, setPasteSubject] = useState('General Studies');

  // Mode B: AI Generator
  const [aiChapter, setAiChapter] = useState('');
  const [aiTopic, setAiTopic] = useState('');
  const [aiSubtopic, setAiSubtopic] = useState('');
  const [aiTypes, setAiTypes] = useState<StudioQuestionType[]>(['single_mcq']);
  const [aiCount, setAiCount] = useState(5);
  const [aiNotes, setAiNotes] = useState('');
  const [aiSyllabus, setAiSyllabus] = useState('');
  const [aiTextbook, setAiTextbook] = useState('');
  const [aiReference, setAiReference] = useState('');
  const [aiCustomPrompt, setAiCustomPrompt] = useState('');
  const [aiIncludeDiagrams, setAiIncludeDiagrams] = useState(false);

  // Mode C: Upload Document
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadForceOcr, setUploadForceOcr] = useState(false);
  const [extractedVerifyText, setExtractedVerifyText] = useState('');
  const [extractedPreviewQs, setExtractedPreviewQs] = useState<StudioQuestionItem[]>([]);

  // Mode D: Manual Question Creation
  const [manType, setManType] = useState<StudioQuestionType>('single_mcq');
  const [manSubject, setManSubject] = useState('General Studies');
  const [manChapter, setManChapter] = useState('');
  const [manTopic, setManTopic] = useState('');
  const [manSubtopic, setManSubtopic] = useState('');
  const [manDifficulty, setManDifficulty] = useState<'Easy' | 'Medium' | 'Hard'>('Medium');
  const [manLanguage, setManLanguage] = useState<'English' | 'Hindi' | 'Bilingual'>('English');
  const [manMarks, setManMarks] = useState(1);
  const [manNegMarks, setManNegMarks] = useState(0);
  const [manPassage, setManPassage] = useState('');
  const [manQuestion, setManQuestion] = useState('');
  const [manOptions, setManOptions] = useState<Array<{ key: string; text: string }>>([
    { key: 'A', text: '' },
    { key: 'B', text: '' },
    { key: 'C', text: '' },
    { key: 'D', text: '' },
  ]);
  const [manAnswer, setManAnswer] = useState('A');
  const [manExplanation, setManExplanation] = useState('');

  // Mode E: Question Bank Selector
  const [bankQuery, setBankQuery] = useState('');
  const [bankPyqOnly, setBankPyqOnly] = useState(false);
  const [bankItems, setBankItems] = useState<Array<StudioQuestionItem & { bankId: string }>>([]);
  const [bankSelected, setBankSelected] = useState<Set<string>>(new Set());
  const [bankLoading, setBankLoading] = useState(false);

  // Paper Print Layout & Color Theme + Modals
  const [paperLayout, setPaperLayout] = useState<StudioPaperLayout>('coaching_2col_banner');
  const [paperTheme, setPaperTheme] = useState<StudioPaperTheme>('navy_crimson');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'pdf' | 'docx' | 'html' | 'txt'>('pdf');
  const [exportMode, setExportMode] = useState<
    'paper_only' | 'paper_with_key' | 'paper_with_solutions' | 'answer_key_only'
  >('paper_only');
  const [exportWatermark, setExportWatermark] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const [publishOpen, setPublishOpen] = useState(false);
  const [testTitle, setTestTitle] = useState('');
  const [testDuration, setTestDuration] = useState(60);
  const [testPassing, setTestPassing] = useState(40);
  const [testShuffleQs, setTestShuffleQs] = useState(false);
  const [testShuffleOpts, setTestShuffleOpts] = useState(false);
  const [testShowResult, setTestShowResult] = useState(true);
  const [testAllowReview, setTestAllowReview] = useState(true);
  const [publishing, setPublishing] = useState(false);

  // Load existing paper if editing
  useEffect(() => {
    if (!initialPaperId) {
      setLoadingPaper(false);
      return;
    }
    let active = true;
    setLoadingPaper(true);
    apiFetch<{ paper: QuestionPaperRecord }>(`/api/studio/papers/${initialPaperId}`)
      .then((res) => {
        if (!active) return;
        const p = res.paper;
        setPaperId(p.id);
        setTitle(p.title);
        setPaperCode(p.paperCode);
        setStatus(p.status);
        setExamCategory(p.examCategory);
        setExamName(p.examName);
        setBoardOrClass(p.boardOrClass);
        setSubjects(p.subjects.length ? p.subjects : ['General Studies']);
        setChapterOrTopic(p.chapterOrTopic);
        setLanguage((p.language as 'English' | 'Hindi' | 'Bilingual') || 'Bilingual');
        setDifficulty((p.difficulty as 'Easy' | 'Medium' | 'Hard' | 'Mixed') || 'Mixed');
        setDurationMinutes(p.durationMinutes);
        setPositiveMarksDefault(p.positiveMarksDefault);
        setNegativeMarksDefault(p.negativeMarksDefault);
        setInstituteName(p.instituteName);
        setHeaderSubtitle(p.headerSubtitle);
        setInstructionsText((p.instructions || []).join('\n'));
        setSections(p.sections?.length ? p.sections : DEFAULT_SECTIONS);
        setQuestions(p.questions || []);
        try {
          const savedStyle = localStorage.getItem(`studio_paper_style_${p.id}`);
          if (savedStyle) {
            const parsedStyle = JSON.parse(savedStyle) as {
              paperLayout?: StudioPaperLayout;
              paperTheme?: StudioPaperTheme;
            };
            if (parsedStyle.paperLayout) setPaperLayout(parsedStyle.paperLayout);
            if (parsedStyle.paperTheme) setPaperTheme(parsedStyle.paperTheme);
          } else if (p.paperLayout) {
            setPaperLayout(p.paperLayout);
          }
        } catch {
          // ignore localStorage read failure
        }
      })
      .catch((err) => {
        onNotify(err instanceof Error ? err.message : 'Failed to load paper.', 'error');
      })
      .finally(() => {
        if (active) setLoadingPaper(false);
      });
    return () => {
      active = false;
    };
  }, [initialPaperId, onNotify]);

  useEffect(() => {
    try {
      const key = `studio_paper_style_${paperId || 'draft'}`;
      localStorage.setItem(key, JSON.stringify({ paperLayout, paperTheme }));
    } catch {
      // ignore localStorage write failure
    }
  }, [paperId, paperLayout, paperTheme]);

  const customExamNames = useMemo(
    () => customCategories.filter((c) => c.kind === 'exam').map((c) => c.name),
    [customCategories],
  );
  const customSubjectNames = useMemo(
    () => customCategories.filter((c) => c.kind === 'subject').map((c) => c.name),
    [customCategories],
  );

  const examOptions = useMemo(() => {
    if (examCategory === 'school') {
      return [...SCHOOL_BOARDS, ...customExamNames];
    }
    return [...COMPETITIVE_EXAMS, ...customExamNames];
  }, [examCategory, customExamNames]);

  const subjectOptions = useMemo(() => {
    const suggested = getSuggestedSubjectsForExam(examCategory, examName, boardOrClass);
    return Array.from(new Set([...suggested, ...ALL_SUBJECTS, ...customSubjectNames]));
  }, [examCategory, examName, boardOrClass, customSubjectNames]);

  const totalPaperMarks = useMemo(
    () => Math.round(questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0) * 100) / 100,
    [questions],
  );

  const handleAddCustomCategory = async (kind: 'exam' | 'subject', name: string) => {
    try {
      await apiFetch('/api/studio/categories', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          categoryGroup: examCategory,
          name,
          defaultDurationMin: durationMinutes,
          defaultPositiveMarks: positiveMarksDefault,
          defaultNegativeMarks: negativeMarksDefault,
        }),
      });
      onCustomCategoriesChanged();
      onNotify(`Saved custom ${kind}: ${name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Failed to save custom ${kind}.`, 'error');
    }
  };

  const applyTemplate = (tplId: number) => {
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setExamCategory(tpl.examCategory);
    setExamName(tpl.examName);
    setDurationMinutes(tpl.durationMinutes);
    setNegativeMarksDefault(tpl.negativeMarking);
    setInstituteName(tpl.instituteName);
    setHeaderSubtitle(tpl.headerTitle);
    setInstructionsText((tpl.instructions || []).join('\n'));
    if (tpl.sections?.length) {
      setSections(tpl.sections.map((s) => ({ id: s.id, title: s.name })));
      const subjList = Array.from(
        new Set(tpl.sections.map((s) => s.subject).filter((x): x is string => Boolean(x))),
      );
      if (subjList.length) setSubjects(subjList);
      setPositiveMarksDefault(tpl.sections[0].marksPerQuestion || 1);
    }
    onNotify(`Applied template: ${tpl.name}`);
  };

  const appendQuestions = (incoming: StudioQuestionItem[]) => {
    setQuestions((prev) => {
      const start = prev.length;
      const mapped = incoming.map((q, idx) => ({
        ...q,
        sectionId: q.sectionId || sections[0]?.id || 'sec-1',
        sequenceIndex: start + idx,
        questionNumber: q.questionNumber || String(start + idx + 1),
      }));
      return [...prev, ...mapped];
    });
  };

  const buildPaperPayload = (overrideStatus?: 'draft' | 'saved' | 'published') => ({
    title: title.trim() || 'Untitled Question Paper',
    paperCode: paperCode.trim() || undefined,
    status: overrideStatus || status,
    examCategory,
    examName,
    boardOrClass,
    subjects,
    chapterOrTopic,
    language,
    difficulty,
    durationMinutes,
    positiveMarksDefault,
    negativeMarksDefault,
    instituteName,
    headerSubtitle,
    instructions: instructionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
    sections,
    isPreviousYear: false,
    examYear: '',
    paperLayout,
    paperTheme,
    questions: questions.map((q, idx) => ({
      ...q,
      sequenceIndex: idx,
      questionNumber: String(idx + 1),
    })),
  });

  const handleSavePaper = async (targetStatus: 'draft' | 'saved'): Promise<QuestionPaperRecord | null> => {
    setSaving(true);
    try {
      const payload = buildPaperPayload(targetStatus);
      const res = paperId
        ? await apiFetch<{ paper: QuestionPaperRecord }>(`/api/studio/papers/${paperId}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await apiFetch<{ paper: QuestionPaperRecord }>('/api/studio/papers', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      setPaperId(res.paper.id);
      setPaperCode(res.paper.paperCode);
      setStatus(res.paper.status);
      onPaperSaved(res.paper);
      onNotify(
        targetStatus === 'draft'
          ? 'Question paper saved to Drafts.'
          : 'Question paper saved successfully.',
      );
      return res.paper;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save paper.', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Mode A: Paste Existing Questions (Verbatim)
  const handleParsePasted = async () => {
    if (!pasteText.trim()) {
      onNotify('Paste question text first.', 'error');
      return;
    }
    setBusyMessage('Parsing pasted questions verbatim (with automatic chunking)...');
    try {
      const res = await apiFetch<{ questions: StudioQuestionItem[]; chunksProcessed: number }>(
        '/api/studio/ai/parse-pasted',
        {
          method: 'POST',
          body: JSON.stringify({
            rawText: pasteText,
            subject: pasteSubject || subjects[0] || 'General Studies',
            marks: positiveMarksDefault,
            negativeMarks: negativeMarksDefault,
            sectionId: sections[0]?.id || 'sec-1',
            useAiExtractor: pasteUseAi,
          }),
        },
      );
      if (!res.questions?.length) {
        onNotify('No structured questions detected. Try AI Chunk Extractor or check numbering.', 'error');
        return;
      }
      appendQuestions(res.questions);
      setPasteText('');
      onNotify(
        `Added ${res.questions.length} verbatim question(s) across ${res.chunksProcessed} chunk(s).`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse pasted text.', 'error');
    } finally {
      setBusyMessage(null);
    }
  };

  // Mode B: AI Generator
  const handleGenerateAi = async () => {
    setBusyMessage(`Generating ${aiCount} ${language} questions with AI...`);
    try {
      const res = await apiFetch<{ questions: StudioQuestionItem[] }>('/api/studio/ai/generate', {
        method: 'POST',
        body: JSON.stringify({
          examCategory,
          examName,
          boardOrClass,
          subjects,
          chapter: aiChapter || chapterOrTopic,
          topic: aiTopic,
          subtopic: aiSubtopic,
          questionTypes: aiTypes.length ? aiTypes : ['single_mcq'],
          count: aiCount,
          difficulty,
          language,
          marksPerQuestion: positiveMarksDefault,
          negativeMarks: negativeMarksDefault,
          studyNotes: aiNotes,
          syllabus: aiSyllabus,
          textbookContent: aiTextbook,
          referenceMaterial: aiReference,
          customInstructions: aiCustomPrompt,
          includeDiagrams: aiIncludeDiagrams,
          sectionId: sections[0]?.id || 'sec-1',
        }),
      });
      if (!res.questions?.length) {
        onNotify('AI did not return questions. Refine your prompt or notes and retry.', 'error');
        return;
      }
      appendQuestions(res.questions);
      onNotify(`Generated and added ${res.questions.length} question(s).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI question generation failed.', 'error');
    } finally {
      setBusyMessage(null);
    }
  };

  // Mode C: Document Extract
  const handleExtractDocument = async () => {
    if (!uploadFile) {
      onNotify('Select a PDF, DOCX, TXT, or Image file first.', 'error');
      return;
    }
    setBusyMessage('Extracting text and scanning questions verbatim...');
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('subject', subjects[0] || 'General Studies');
      fd.append('marks', String(positiveMarksDefault));
      fd.append('negativeMarks', String(negativeMarksDefault));
      if (uploadForceOcr) fd.append('forceOcr', 'true');

      const token = await getActiveBearerToken();
      const headers = new Headers();
      if (token) headers.set('Authorization', `Bearer ${token}`);

      const res = await fetch(buildApiUrl('/api/studio/documents/extract'), {
        method: 'POST',
        headers,
        credentials: 'include',
        body: fd,
      });
      const json = (await res.json()) as {
        error?: string;
        extractedText?: string;
        questions?: StudioQuestionItem[];
        method?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Document extraction failed.');

      setExtractedVerifyText(json.extractedText || '');
      setExtractedPreviewQs(json.questions || []);
      onNotify(
        `Extracted text via ${json.method}. Verify text below before adding ${json.questions?.length || 0} detected question(s).`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Document extraction failed.', 'error');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleParseVerifiedDocText = async () => {
    if (!extractedVerifyText.trim()) return;
    setBusyMessage('Parsing verified document text into questions...');
    try {
      const res = await apiFetch<{ questions: StudioQuestionItem[] }>(
        '/api/studio/ai/parse-pasted',
        {
          method: 'POST',
          body: JSON.stringify({
            rawText: extractedVerifyText,
            subject: subjects[0] || 'General Studies',
            marks: positiveMarksDefault,
            negativeMarks: negativeMarksDefault,
            sectionId: sections[0]?.id || 'sec-1',
            useAiExtractor: true,
          }),
        },
      );
      const tagged = (res.questions || []).map((q) => ({
        ...q,
        sourceMode: 'document_upload' as const,
      }));
      if (tagged.length === 0) {
        onNotify('No questions found in verified text.', 'error');
        return;
      }
      appendQuestions(tagged);
      setExtractedVerifyText('');
      setExtractedPreviewQs([]);
      setUploadFile(null);
      onNotify(`Added ${tagged.length} question(s) from verified document.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to parse document text.', 'error');
    } finally {
      setBusyMessage(null);
    }
  };

  // Mode D: Manual Add
  const manTypeMeta = STUDIO_QUESTION_TYPE_META.find((m) => m.id === manType);
  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manQuestion.trim()) {
      onNotify('Enter the question statement.', 'error');
      return;
    }
    const cleanOpts = manTypeMeta?.hasOptions
      ? manOptions
          .filter((o) => o.text.trim())
          .map((o) => ({ key: o.key.trim().toUpperCase(), text: o.text.trim() }))
      : [];

    const item: StudioQuestionItem = {
      sectionId: sections[0]?.id || 'sec-1',
      sequenceIndex: questions.length,
      questionNumber: String(questions.length + 1),
      questionType: manType,
      subject: manSubject || subjects[0] || 'General Studies',
      chapter: manChapter,
      topic: manTopic,
      subtopic: manSubtopic,
      difficulty: manDifficulty,
      language: manLanguage,
      marks: manMarks,
      negativeMarks: manNegMarks,
      questionText: manQuestion.trim(),
      passageText: manPassage.trim(),
      options: cleanOpts,
      correctAnswer: manAnswer.trim(),
      explanation: manExplanation.trim(),
      diagramSvg: '',
      sourceMode: 'manual',
    };
    appendQuestions([item]);
    setManQuestion('');
    setManPassage('');
    setManExplanation('');
    setManOptions([
      { key: 'A', text: '' },
      { key: 'B', text: '' },
      { key: 'C', text: '' },
      { key: 'D', text: '' },
    ]);
    onNotify('Added manual question to paper.');
  };

  // Mode E: Question Bank Search
  const loadBankQuestions = useCallback(async () => {
    setBankLoading(true);
    try {
      const qs = new URLSearchParams();
      if (bankQuery.trim()) qs.set('q', bankQuery.trim());
      if (bankPyqOnly) qs.set('pyqOnly', 'true');
      const res = await apiFetch<{ questions: Array<StudioQuestionItem & { bankId: string }> }>(
        `/api/studio/question-bank?${qs.toString()}`,
      );
      setBankItems(res.questions || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load question bank.', 'error');
    } finally {
      setBankLoading(false);
    }
  }, [bankQuery, bankPyqOnly, onNotify]);

  useEffect(() => {
    if (activeTab === 'bank') {
      void loadBankQuestions();
    }
  }, [activeTab, loadBankQuestions]);

  const handleInsertFromBank = () => {
    const picked = bankItems.filter((item) => bankSelected.has(item.bankId));
    if (picked.length === 0) {
      onNotify('Select at least one question from the Question Bank.', 'error');
      return;
    }
    appendQuestions(
      picked.map((q) => ({
        ...q,
        id: undefined,
        sectionId: sections[0]?.id || 'sec-1',
      })),
    );
    setBankSelected(new Set());
    onNotify(`Inserted ${picked.length} question(s) into paper.`);
  };

  // Question Actions: Improve, Diagram SVG, Translate, Move, Delete
  const handleImproveQuestion = async (idx: number) => {
    const q = questions[idx];
    if (!q) return;
    setBusyMessage(`Improving question #${idx + 1} with AI...`);
    try {
      const res = await apiFetch<{ question: StudioQuestionItem }>('/api/studio/ai/improve', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setQuestions((prev) => prev.map((item, i) => (i === idx ? res.question : item)));
      onNotify(`Question #${idx + 1} improved.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Improve failed.', 'error');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleGenerateDiagram = async (idx: number) => {
    const q = questions[idx];
    if (!q) return;
    setBusyMessage(`Generating Python/SVG diagram for question #${idx + 1}...`);
    try {
      const res = await apiFetch<{ diagramSvg: string; explanation: string }>(
        '/api/studio/ai/diagram',
        {
          method: 'POST',
          body: JSON.stringify({
            questionText: q.questionText,
            options: q.options,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            subject: q.subject,
            language: q.language,
          }),
        },
      );
      setQuestions((prev) =>
        prev.map((item, i) =>
          i === idx
            ? { ...item, diagramSvg: res.diagramSvg, explanation: res.explanation }
            : item,
        ),
      );
      onNotify(`Diagram attached to Question #${idx + 1}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Diagram generation failed.', 'error');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleTranslatePaper = async (targetLanguage: 'English' | 'Hindi' | 'Bilingual') => {
    if (questions.length === 0) return;
    setBusyMessage(`Translating ${questions.length} question(s) to ${targetLanguage}...`);
    try {
      const res = await apiFetch<{ questions: StudioQuestionItem[] }>('/api/studio/ai/translate', {
        method: 'POST',
        body: JSON.stringify({ targetLanguage, questions }),
      });
      setQuestions(res.questions || questions);
      setLanguage(targetLanguage);
      onNotify(`Paper translated to ${targetLanguage}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Translation failed.', 'error');
    } finally {
      setBusyMessage(null);
    }
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return next;
    });
  };

  const handlePreviewLayout = async () => {
    if (questions.length === 0) {
      onNotify('Add at least one question before previewing.', 'error');
      return;
    }
    setPreviewLoading(true);
    try {
      const token = await getActiveBearerToken();
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const res = await fetch(buildApiUrl('/api/studio/export-preview'), {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          format: 'html',
          mode: exportMode,
          paperLayout,
          paperTheme,
          includeWatermark: exportWatermark,
          watermarkText: instituteName,
          paper: buildPaperPayload(),
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(errText || 'Failed to render layout preview.');
      }
      const html = await res.text();
      setPreviewHtml(html);
      setPreviewOpen(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Preview failed.', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExport = async (overrideFormat?: 'pdf' | 'docx' | 'html' | 'txt') => {
    if (questions.length === 0) {
      onNotify('Add at least one question before exporting.', 'error');
      return;
    }
    const targetFormat = overrideFormat || exportFormat;
    setExporting(true);
    try {
      const payload = buildPaperPayload();
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'paper';
      await apiDownload(
        '/api/studio/export-preview',
        {
          format: targetFormat,
          mode: exportMode,
          paperLayout,
          paperTheme,
          includeWatermark: exportWatermark,
          watermarkText: instituteName,
          paper: payload,
        },
        `${slug}-${paperLayout}-${exportMode}.${targetFormat}`,
      );
      setExportOpen(false);
      onNotify(`Exported ${targetFormat.toUpperCase()} (${paperLayout.replace(/_/g, ' ')}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handlePublishOnlineTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (questions.length === 0) {
      onNotify('Add questions before publishing an online test.', 'error');
      return;
    }
    setPublishing(true);
    try {
      const saved = await handleSavePaper('saved');
      if (!saved) return;
      const res = await apiFetch<{ test: { shareCode: string } }>('/api/studio/tests', {
        method: 'POST',
        body: JSON.stringify({
          paperId: saved.id,
          title: testTitle.trim() || saved.title,
          durationMinutes: testDuration,
          shuffleQuestions: testShuffleQs,
          shuffleOptions: testShuffleOpts,
          showResultImmediately: testShowResult,
          allowAnswerReview: testAllowReview,
          passingScorePercent: testPassing,
          accessMode: 'public_link',
          status: 'published',
        }),
      });
      setPublishOpen(false);
      onNotify(`Online test published! Share code: ${res.test.shareCode}`);
      onTestPublished(res.test.shareCode);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to publish test.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  if (loadingPaper) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Loading question paper workspace...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </button>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{title}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {questions.length} Questions · {totalPaperMarks} Total Marks · {durationMinutes} mins ·{' '}
              {status}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative inline-flex items-center">
            <select
              aria-label="Translate entire paper"
              defaultValue=""
              onChange={(e) => {
                const v = e.target.value as 'English' | 'Hindi' | 'Bilingual' | '';
                if (v) {
                  void handleTranslatePaper(v);
                  e.target.value = '';
                }
              }}
              className="pl-3 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <option value="">Translate Paper...</option>
              <option value="English">Translate to English</option>
              <option value="Hindi">Translate to Hindi</option>
              <option value="Bilingual">Make Bilingual (EN + HI)</option>
            </select>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSavePaper('draft')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSavePaper('saved')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Paper'}</span>
          </button>

          <button
            type="button"
            disabled={previewLoading}
            onClick={() => void handlePreviewLayout()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-[#0D9488]" />
            <span>{previewLoading ? 'Rendering...' : 'Preview Paper'}</span>
          </button>

          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export / Answer Key</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTestTitle(title);
              setTestDuration(durationMinutes);
              setPublishOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0D9488] text-[#0D9488] hover:bg-teal-50 dark:hover:bg-teal-950/40 text-xs font-semibold cursor-pointer"
          >
            <MonitorPlay className="w-3.5 h-3.5" />
            <span>Publish Online Test</span>
          </button>
        </div>
      </div>

      {busyMessage && (
        <div className="px-4 py-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-800 dark:text-teal-300">
          {busyMessage}
        </div>
      )}

      {/* Paper Metadata & Examination Configuration */}
      <details
        open
        className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <summary className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-900 dark:text-white cursor-pointer flex items-center justify-between">
          <span>Examination, Class, Subject & Marking Blueprint</span>
          <span className="text-xs font-normal text-slate-500">
            {examName} · {boardOrClass} · {subjects.join(', ')}
          </span>
        </summary>
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Question Paper Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Apply Exam Blueprint Template
              </label>
              <select
                defaultValue=""
                onChange={(e) => {
                  const id = Number(e.target.value);
                  if (id) applyTemplate(id);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Select template (optional)...</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Education Stream
              </label>
              <select
                value={examCategory}
                onChange={(e) => {
                  const cat = e.target.value as 'school' | 'competitive' | 'custom';
                  setExamCategory(cat);
                  if (cat === 'school') {
                    setExamName('CBSE');
                    setBoardOrClass('Class 10');
                  } else {
                    setExamName('BPSC');
                    setBoardOrClass('Prelims');
                  }
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="competitive">Competitive Examinations</option>
                <option value="school">School Education (Nursery–Class 12)</option>
                <option value="custom">Custom Category</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <SearchableCombobox
              label={examCategory === 'school' ? 'Board' : 'Competitive Exam'}
              value={examName}
              options={examOptions}
              allowCustom
              customActionLabel="Add Custom Exam / Board"
              onChange={setExamName}
              onAddCustom={(name) => handleAddCustomCategory('exam', name)}
            />

            {examCategory === 'school' ? (
              <SearchableCombobox
                label="Class / Grade"
                value={boardOrClass}
                options={SCHOOL_CLASSES}
                allowCustom
                customActionLabel="Add Custom Class"
                onChange={setBoardOrClass}
              />
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Exam Stage / Target
                </label>
                <input
                  type="text"
                  value={boardOrClass}
                  onChange={(e) => setBoardOrClass(e.target.value)}
                  placeholder="e.g. Prelims, Tier-1, Mains"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            <MultiSubjectCombobox
              label="Subjects (Multi-Subject Supported)"
              selected={subjects}
              options={subjectOptions}
              onChange={setSubjects}
              onAddCustom={(name) => handleAddCustomCategory('subject', name)}
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'English' | 'Hindi' | 'Bilingual')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="English">English</option>
                <option value="Hindi">Hindi</option>
                <option value="Bilingual">Bilingual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Duration (Mins)
              </label>
              <input
                type="number"
                min={5}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Default +Marks
              </label>
              <input
                type="number"
                step="0.25"
                min={0}
                value={positiveMarksDefault}
                onChange={(e) => setPositiveMarksDefault(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Negative Marks
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={negativeMarksDefault}
                onChange={(e) => setNegativeMarksDefault(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Institute / School Header Name
              </label>
              <input
                type="text"
                value={instituteName}
                onChange={(e) => setInstituteName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Header Subtitle / Exam Session
              </label>
              <input
                type="text"
                value={headerSubtitle}
                onChange={(e) => setHeaderSubtitle(e.target.value)}
                placeholder="e.g. बिहार बोर्ड मैट्रिक परीक्षा – 2027"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                General Instructions (one per line)
              </label>
              <textarea
                rows={2}
                value={instructionsText}
                onChange={(e) => setInstructionsText(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Optional Question Paper Print Types & Color Themes */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                <LayoutTemplate className="w-3.5 h-3.5 text-[#0D9488]" />
                <span>Question Paper Type (6 Print & Export Layouts)</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-slate-400" />
                {STUDIO_PAPER_THEMES.map((th) => {
                  const active = paperTheme === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => setPaperTheme(th.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                        active
                          ? 'border-[#0D9488] bg-teal-50 dark:bg-teal-950/40 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: th.primary }}
                      />
                      <span>{th.name.split(' (')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {STUDIO_PAPER_LAYOUTS.map((layout) => {
                const selected = paperLayout === layout.id;
                return (
                  <button
                    key={layout.id}
                    type="button"
                    onClick={() => setPaperLayout(layout.id)}
                    className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#0D9488] bg-teal-50/70 dark:bg-teal-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {layout.name}
                      </span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                        {layout.columns}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-[#0D9488] mt-0.5">
                      {layout.badge}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {layout.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </details>

      {/* Main Split: 5 Creation Modes + Active Paper Canvas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left 5 Creation Modes Panel */}
        <div className="xl:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden h-fit">
          <div className="p-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex flex-wrap gap-1">
            {[
              { id: 'paste' as const, label: 'Paste Text', icon: ClipboardPaste },
              { id: 'ai' as const, label: 'AI Generate', icon: Sparkles },
              { id: 'upload' as const, label: 'Upload Docs', icon: Upload },
              { id: 'manual' as const, label: 'Manual', icon: Plus },
              { id: 'bank' as const, label: 'Bank / PYQ', icon: Database },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0D9488] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4">
            {/* MODE A: Paste Existing Questions */}
            {activeTab === 'paste' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-900 text-xs text-teal-900 dark:text-teal-200">
                  <strong>Strict Verbatim Preservation:</strong> Original wording, numbers, dates,
                  math formulas, option order, and Hindi/English text are preserved exactly. Use{' '}
                  <em>Improve Question</em> later if optional edits are needed.
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Default Subject Tag
                    </label>
                    <input
                      type="text"
                      value={pasteSubject}
                      onChange={(e) => setPasteSubject(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <label className="flex items-center gap-2 pt-5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pasteUseAi}
                      onChange={(e) => setPasteUseAi(e.target.checked)}
                    />
                    <span>Smart Chunk Extraction (for messy/table/website pastes)</span>
                  </label>
                </div>

                <textarea
                  rows={12}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  placeholder={
                    'Paste unlimited questions in English, Hindi, or Bilingual format...\n\n1. Who invited Mahatma Gandhi to Champaran?\n(A) Raj Kumar Shukla\n(B) Dr. Rajendra Prasad\n(C) Anugrah Narayan Sinha\n(D) Brajkishore Prasad\nAnswer: A'
                  }
                  className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />

                <button
                  type="button"
                  disabled={Boolean(busyMessage)}
                  onClick={() => void handleParsePasted()}
                  className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  Extract & Add Questions Verbatim
                </button>
              </div>
            )}

            {/* MODE B: AI Generator */}
            {activeTab === 'ai' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Chapter / Unit
                    </label>
                    <input
                      type="text"
                      list="chapter-suggestions"
                      value={aiChapter}
                      onChange={(e) => setAiChapter(e.target.value)}
                      placeholder="e.g. Ray Optics / Polity"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                    <datalist id="chapter-suggestions">
                      {(SUBJECT_CHAPTER_SUGGESTIONS[subjects[0]] || []).map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Topic / Subtopic
                    </label>
                    <input
                      type="text"
                      value={aiTopic}
                      onChange={(e) => setAiTopic(e.target.value)}
                      placeholder="e.g. Laws of Reflection"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Question Formats (Select 1 or more of all 15 types)
                  </label>
                  <div className="max-h-32 overflow-y-auto p-2 rounded-lg border border-slate-200 dark:border-slate-700 grid grid-cols-2 gap-1.5">
                    {STUDIO_QUESTION_TYPE_META.map((qt) => {
                      const checked = aiTypes.includes(qt.id);
                      return (
                        <label
                          key={qt.id}
                          className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setAiTypes((prev) =>
                                checked
                                  ? prev.length > 1
                                    ? prev.filter((x) => x !== qt.id)
                                    : prev
                                  : [...prev, qt.id],
                              );
                            }}
                          />
                          <span className="truncate">{qt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Count (1–50)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={aiCount}
                      onChange={(e) => setAiCount(Number(e.target.value) || 5)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Difficulty
                    </label>
                    <select
                      value={difficulty}
                      onChange={(e) =>
                        setDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard' | 'Mixed')
                      }
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      <option value="Mixed">Mixed</option>
                      <option value="Easy">Easy</option>
                      <option value="Medium">Medium</option>
                      <option value="Hard">Hard</option>
                    </select>
                  </div>
                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={aiIncludeDiagrams}
                        onChange={(e) => setAiIncludeDiagrams(e.target.checked)}
                      />
                      <span>Auto SVG Diagrams</span>
                    </label>
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={aiNotes}
                  onChange={(e) => setAiNotes(e.target.value)}
                  placeholder="Study notes, syllabus points, or textbook excerpt..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={aiSyllabus}
                    onChange={(e) => setAiSyllabus(e.target.value)}
                    placeholder="Syllabus reference (optional)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                  <input
                    type="text"
                    value={aiCustomPrompt}
                    onChange={(e) => setAiCustomPrompt(e.target.value)}
                    placeholder="Custom instructions (e.g. BPSC 5-option style)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={aiTextbook}
                    onChange={(e) => setAiTextbook(e.target.value)}
                    placeholder="Textbook content / NCERT chapter snippet"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                  <input
                    type="text"
                    value={aiReference}
                    onChange={(e) => setAiReference(e.target.value)}
                    placeholder="Subtopic / Reference material"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>

                <button
                  type="button"
                  disabled={Boolean(busyMessage)}
                  onClick={() => void handleGenerateAi()}
                  className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  Generate {aiCount} Questions with AI
                </button>
              </div>
            )}

            {/* MODE C: Upload Documents */}
            {activeTab === 'upload' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                  Upload <strong>PDF, DOCX, TXT, or Scanned Image/Screenshot</strong>. Extracted text
                  is displayed below verbatim for verification before importing questions.
                </div>

                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-700 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-teal-50 file:text-[#0D9488] file:font-semibold"
                />

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={uploadForceOcr}
                    onChange={(e) => setUploadForceOcr(e.target.checked)}
                  />
                  <span>Force Gemini Vision OCR (recommended for scanned PDFs/screenshots)</span>
                </label>

                <button
                  type="button"
                  disabled={Boolean(busyMessage) || !uploadFile}
                  onClick={() => void handleExtractDocument()}
                  className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  Extract Document Text
                </button>

                {extractedVerifyText && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                      <span>Verify Extracted Text</span>
                      <span className="text-[#0D9488]">
                        {extractedPreviewQs.length} quick-detected
                      </span>
                    </div>
                    <textarea
                      rows={8}
                      value={extractedVerifyText}
                      onChange={(e) => setExtractedVerifyText(e.target.value)}
                      className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={() => void handleParseVerifiedDocText()}
                      className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirm & Import Questions into Paper
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* MODE D: Manual Question Creation */}
            {activeTab === 'manual' && (
              <form onSubmit={handleAddManual} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Question Type (All 15)
                    </label>
                    <select
                      value={manType}
                      onChange={(e) => {
                        const next = e.target.value as StudioQuestionType;
                        setManType(next);
                        if (next === 'true_false') {
                          setManOptions([
                            { key: 'A', text: 'True' },
                            { key: 'B', text: 'False' },
                          ]);
                          setManAnswer('A');
                        }
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      {STUDIO_QUESTION_TYPE_META.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Subject
                    </label>
                    <input
                      type="text"
                      value={manSubject}
                      onChange={(e) => setManSubject(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      +Marks
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      value={manMarks}
                      onChange={(e) => setManMarks(Number(e.target.value) || 1)}
                      className="w-full px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      -Marks
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={manNegMarks}
                      onChange={(e) => setManNegMarks(Number(e.target.value) || 0)}
                      className="w-full px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Difficulty
                    </label>
                    <select
                      value={manDifficulty}
                      onChange={(e) => setManDifficulty(e.target.value as 'Easy' | 'Medium' | 'Hard')}
                      className="w-full px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      <option value="Easy">Easy</option>
                      <option value="Medium">Medium</option>
                      <option value="Hard">Hard</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      Language
                    </label>
                    <select
                      value={manLanguage}
                      onChange={(e) =>
                        setManLanguage(e.target.value as 'English' | 'Hindi' | 'Bilingual')
                      }
                      className="w-full px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      <option value="English">English</option>
                      <option value="Hindi">Hindi</option>
                      <option value="Bilingual">Bilingual</option>
                    </select>
                  </div>
                </div>

                {(manType === 'case_study' ||
                  manType === 'passage_based' ||
                  manType === 'comprehension') && (
                  <textarea
                    rows={3}
                    value={manPassage}
                    onChange={(e) => setManPassage(e.target.value)}
                    placeholder="Case study / comprehension passage text..."
                    className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                )}

                <textarea
                  rows={3}
                  required
                  value={manQuestion}
                  onChange={(e) => setManQuestion(e.target.value)}
                  placeholder="Question statement (supports Hindi, English, LaTeX $x^2$)..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />

                {manTypeMeta?.hasOptions && (
                  <div className="space-y-1.5">
                    {manOptions.map((opt, oIdx) => (
                      <div key={opt.key} className="flex items-center gap-1.5">
                        <span className="w-6 text-center text-xs font-bold text-slate-600">
                          {opt.key}
                        </span>
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) =>
                            setManOptions((prev) =>
                              prev.map((o, i) => (i === oIdx ? { ...o, text: e.target.value } : o)),
                            )
                          }
                          placeholder={`Option ${opt.key}`}
                          className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Correct Answer ({manTypeMeta?.hint})
                    </label>
                    <input
                      type="text"
                      value={manAnswer}
                      onChange={(e) => setManAnswer(e.target.value)}
                      placeholder="e.g. A or A,C or 40"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Chapter / Topic
                    </label>
                    <input
                      type="text"
                      value={manChapter}
                      onChange={(e) => setManChapter(e.target.value)}
                      placeholder="Optional chapter tag"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={manExplanation}
                  onChange={(e) => setManExplanation(e.target.value)}
                  placeholder="Solution / Explanation (start points with 1 ..., 2 ...)"
                  className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Add Question to Paper
                </button>
              </form>
            )}

            {/* MODE E: Question Bank Selection */}
            {activeTab === 'bank' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={bankQuery}
                      onChange={(e) => setBankQuery(e.target.value)}
                      placeholder="Search questions, subjects, PYQ tags..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={bankPyqOnly}
                      onChange={(e) => setBankPyqOnly(e.target.checked)}
                    />
                    <span>PYQs only</span>
                  </label>
                </div>

                <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {bankLoading ? (
                    <div className="p-4 text-center text-xs text-slate-500">Searching bank...</div>
                  ) : bankItems.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      No matching questions found.
                    </div>
                  ) : (
                    bankItems.map((item) => {
                      const checked = bankSelected.has(item.bankId);
                      return (
                        <label
                          key={item.bankId}
                          className="p-2.5 flex items-start gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setBankSelected((prev) => {
                                const next = new Set(prev);
                                if (next.has(item.bankId)) next.delete(item.bankId);
                                else next.add(item.bankId);
                                return next;
                              });
                            }}
                            className="mt-1"
                          />
                          <div className="min-w-0 flex-1 text-xs">
                            <div className="font-semibold text-slate-900 dark:text-white line-clamp-2">
                              {item.questionText}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {item.subject} · {STUDIO_QUESTION_TYPE_LABELS[item.questionType] || item.questionType}
                              {item.pyqExamTag ? ` · ${item.pyqExamTag}` : ''}
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <button
                  type="button"
                  disabled={bankSelected.size === 0}
                  onClick={handleInsertFromBank}
                  className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                >
                  Insert Selected ({bankSelected.size}) into Paper
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Paper Question List & Preview Canvas */}
        <div className="xl:col-span-7 space-y-3">
          {questions.length === 0 ? (
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Your Question Paper Canvas is Empty
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Use any of the 5 creation modes on the left — Paste Existing Verbatim, AI Generator,
                Upload PDF/DOCX/Image, Manual Creator, or Question Bank / PYQs — to populate this
                paper.
              </p>
            </div>
          ) : (
            questions.map((q, idx) => {
              const isEditing = activeQuestionIdx === idx;
              return (
                <div
                  key={`${idx}-${q.questionText.slice(0, 16)}`}
                  className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  {/* Question Meta & Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-white mr-1.5">
                        Q{idx + 1}.
                      </span>
                      {STUDIO_QUESTION_TYPE_LABELS[q.questionType] || q.questionType} · {q.subject}{' '}
                      · +{q.marks}/-{q.negativeMarks} · {q.language}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => void handleImproveQuestion(idx)}
                        title="Optional AI Improve Question (grammar, clarity & solution)"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Wand2 className="w-3 h-3 text-[#0D9488]" />
                        <span>Improve Question</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => void handleGenerateDiagram(idx)}
                        title="Generate Python/SVG Diagram"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ImageIcon className="w-3 h-3 text-[#0D9488]" />
                        <span>Diagram</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveQuestionIdx(isEditing ? null : idx)}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        title="Edit question"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveQuestion(idx, -1)}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === questions.length - 1}
                        onClick={() => moveQuestion(idx, 1)}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30 cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        title="Remove question"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Editor */}
                  {isEditing ? (
                    <div className="space-y-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                      <textarea
                        rows={3}
                        value={q.questionText}
                        onChange={(e) =>
                          setQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, questionText: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full p-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      {q.options.map((opt, oIdx) => (
                        <div key={opt.key} className="flex items-center gap-2">
                          <span className="w-6 text-xs font-bold">{opt.key}</span>
                          <input
                            type="text"
                            value={opt.text}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        options: item.options.map((o, oi) =>
                                          oi === oIdx ? { ...o, text: e.target.value } : o,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                            className="flex-1 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>
                      ))}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold">Answer</label>
                          <input
                            type="text"
                            value={q.correctAnswer}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, correctAnswer: e.target.value } : item,
                                ),
                              )
                            }
                            className="w-full px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold">Marks</label>
                          <input
                            type="number"
                            step="0.25"
                            value={q.marks}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, marks: Number(e.target.value) || 0 } : item,
                                ),
                              )
                            }
                            className="w-full px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold">Negative</label>
                          <input
                            type="number"
                            step="0.01"
                            value={q.negativeMarks}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, negativeMarks: Number(e.target.value) || 0 }
                                    : item,
                                ),
                              )
                            }
                            className="w-full px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                          />
                        </div>
                      </div>
                      <textarea
                        rows={3}
                        value={q.explanation}
                        onChange={(e) =>
                          setQuestions((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, explanation: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Solution..."
                        className="w-full p-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setActiveQuestionIdx(null)}
                        className="px-3 py-1 rounded-md bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                      >
                        Done Editing
                      </button>
                    </div>
                  ) : (
                    <>
                      {q.passageText && (
                        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-700 dark:text-slate-300">
                          <MathText text={q.passageText} />
                        </div>
                      )}
                      <div className="text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
                        <MathText text={q.questionText} />
                      </div>
                      {q.options && q.options.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {q.options.map((opt) => (
                            <div
                              key={opt.key}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40"
                            >
                              <span className="font-bold mr-1.5">({opt.key})</span>
                              <MathText text={opt.text} />
                            </div>
                          ))}
                        </div>
                      )}
                      {q.correctAnswer && (
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          Answer: {formatAnswerBadge(q.correctAnswer)}
                        </div>
                      )}
                      {q.explanation && <ExplanationView text={q.explanation} label="Solution:" />}
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Export Paper & Answer Key Modal */}
      {exportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Export Question Paper & Answer Key
              </h3>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Question Paper Type / Layout Style
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {STUDIO_PAPER_LAYOUTS.map((layout) => {
                    const selected = paperLayout === layout.id;
                    return (
                      <button
                        key={layout.id}
                        type="button"
                        onClick={() => setPaperLayout(layout.id)}
                        className={`text-left p-2.5 rounded-lg border cursor-pointer ${
                          selected
                            ? 'border-[#0D9488] bg-teal-50/70 dark:bg-teal-950/30'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            {layout.name}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {layout.columns}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {layout.badge}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Color Theme
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {STUDIO_PAPER_THEMES.map((th) => {
                    const active = paperTheme === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => setPaperTheme(th.id)}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                          active
                            ? 'border-[#0D9488] bg-teal-50 dark:bg-teal-950/40 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: th.primary }}
                        />
                        <span className="truncate">{th.name.split(' (')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Document Mode
                  </label>
                  <select
                    value={exportMode}
                    onChange={(e) => setExportMode(e.target.value as typeof exportMode)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="paper_only">Student Question Paper Only (No Answers)</option>
                    <option value="paper_with_key">Question Paper + Separate Answer Key</option>
                    <option value="paper_with_solutions">Question Paper with Inline Solutions</option>
                    <option value="answer_key_only">Answer Key & Detailed Solutions Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    File Format
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {(['pdf', 'docx', 'html', 'txt'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setExportFormat(fmt)}
                        className={`py-2 rounded-lg border text-xs font-bold uppercase cursor-pointer ${
                          exportFormat === fmt
                            ? 'bg-[#0D9488] border-[#0D9488] text-white'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={exportWatermark}
                  onChange={(e) => setExportWatermark(e.target.checked)}
                />
                <span>Include Institute Header & Watermark ({instituteName})</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={previewLoading}
                onClick={() => void handlePreviewLayout()}
                className="w-full py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Eye className="w-4 h-4 text-[#0D9488]" />
                <span>{previewLoading ? 'Rendering Preview...' : 'Preview Selected Layout'}</span>
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExport()}
                className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>{exporting ? 'Generating File...' : `Download ${exportFormat.toUpperCase()}`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Printable Question Paper Layout Preview Modal */}
      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-5xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Layout Preview —{' '}
                  {STUDIO_PAPER_LAYOUTS.find((l) => l.id === paperLayout)?.name || paperLayout}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Theme: {STUDIO_PAPER_THEMES.find((t) => t.id === paperTheme)?.name || paperTheme}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExport('pdf')}
                  className="px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Download PDF
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExport('docx')}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Download DOCX
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <iframe
              title="Question Paper Layout Preview"
              srcDoc={previewHtml}
              className="w-full h-[72vh] rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
            />
          </div>
        </div>
      )}

      {/* Publish Online Test Modal */}
      {publishOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handlePublishOnlineTest}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Publish Live Online Test (CBT)
              </h3>
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Test Title</label>
              <input
                type="text"
                required
                value={testTitle}
                onChange={(e) => setTestTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Timer (Minutes)</label>
                <input
                  type="number"
                  min={1}
                  value={testDuration}
                  onChange={(e) => setTestDuration(Number(e.target.value) || 60)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Passing %</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={testPassing}
                  onChange={(e) => setTestPassing(Number(e.target.value) || 40)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testShuffleQs}
                  onChange={(e) => setTestShuffleQs(e.target.checked)}
                />
                <span>Shuffle question order per student</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testShuffleOpts}
                  onChange={(e) => setTestShuffleOpts(e.target.checked)}
                />
                <span>Shuffle MCQ option order</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testShowResult}
                  onChange={(e) => setTestShowResult(e.target.checked)}
                />
                <span>Show score immediately upon submission</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testAllowReview}
                  onChange={(e) => setTestAllowReview(e.target.checked)}
                />
                <span>Allow students to review detailed solutions</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={publishing}
              className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-semibold cursor-pointer"
            >
              {publishing ? 'Publishing Test...' : 'Save Paper & Publish Online Test'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

void Languages;
