import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiDownload, apiFetch, generateStandaloneDiagram } from '../lib/api.ts';
import { recordExportToFirestore, syncBatchSummaryToFirestore } from '../lib/firestoreSync.ts';
import {
  extractDiagramsFromExplanation,
  upsertDiagramInExplanation,
  VISUAL_MODE_OPTIONS,
  type SolutionVisualMode,
} from '../utils/diagramHelper.ts';
import { ExplanationView } from './ExplanationView.tsx';
import { MathText } from './MathText.tsx';
import { QuestionStemView } from './QuestionStemView.tsx';
import type { BatchRecord, ExportTemplateRecord } from '../types/app.ts';
import type { GeneratedMCQItem } from '../utils/mcqGeneratorHelper.ts';

interface BookMcqGeneratorPageProps {
  orgName: string;
  onOpenBatch: (batchId: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const COUNT_PRESETS = [5, 10, 15, 20, 30, 50];

const SUBJECTS = [
  'General Studies',
  'General Knowledge',
  'History',
  'Geography',
  'Polity',
  'Economics',
  'Science',
  'Mathematics',
  'Reasoning',
  'Current Affairs',
  'Computer Science',
  'Hindi',
  'English',
];

const EXAM_STYLES = [
  'Standard Competitive (BPSC / UPSC / SSC)',
  'Statement-Based / Assertion-Reason',
  'Fact & Conceptual (Direct)',
  'Match the Following & Analytical',
  'School / Board Examination',
];

const OUTPUT_LANGUAGES = [
  'Same as Source',
  'Hindi',
  'English',
  'Bilingual (Hindi and English)',
];

const DIFFICULTY_MODES = [
  'Mixed (Exam Standard)',
  'Easy',
  'Medium',
  'Hard',
];

const SOLUTION_LENGTHS = [
  'Numbered Exam Points (1, 2, 3...)',
  'Point-wise Exam Discussion',
  'Normal Explanation',
  'Detailed Explanation',
  'Short Explanation',
  'Answer Only',
];

const EXTRA_FORMATS: Array<{ id: ExportTemplateRecord['format']; label: string }> = [
  { id: 'csv', label: 'CSV (.csv)' },
  { id: 'html', label: 'HTML (.html)' },
  { id: 'json', label: 'JSON (.json)' },
  { id: 'md', label: 'Markdown (.md)' },
  { id: 'txt', label: 'Plain Text (.txt)' },
];

const SAMPLE_TOPIC_NOTES = `भारतीय संविधान के मौलिक अधिकार (भाग-3, अनुच्छेद 12 से 35):
1. समता का अधिकार (अनुच्छेद 14–18): अनुच्छेद 14 विधि के समक्ष समता, अनुच्छेद 17 अस्पृश्यता का अंत, अनुच्छेद 18 उपाधियों का अंत।
2. स्वतंत्रता का अधिकार (अनुच्छेद 19–22): अनुच्छेद 19 वाक् एवं अभिव्यक्ति की स्वतंत्रता, अनुच्छेद 21 प्राण एवं दैहिक स्वतंत्रता, अनुच्छेद 21A (86वां संशोधन, 2002) 6-14 वर्ष के बच्चों के लिए निःशुल्क एवं अनिवार्य शिक्षा।
3. शोषण के विरुद्ध अधिकार (अनुच्छेद 23–24): बलात् श्रम तथा 14 वर्ष से कम आयु के बच्चों के कारखानों में नियोजन पर प्रतिबंध।
4. संवैधानिक उपचारों का अधिकार (अनुच्छेद 32): डॉ. बी. आर. अंबेडकर ने इसे संविधान का हृदय और आत्मा कहा। उच्चतम न्यायालय 5 प्रकार की रिट (बंदी प्रत्यक्षीकरण, परमादेश, प्रतिषेध, उत्प्रेषण, अधिकार पृच्छा) जारी कर सकता है।`;

interface GenerateResponse {
  title: string;
  batch: BatchRecord | null;
  questions: GeneratedMCQItem[];
  stats: {
    requestedCount: number;
    generatedCount: number;
    pagesAnalyzed: number;
    modelUsed: string;
    durationMs: number;
    estimatedCostUsd: number;
  };
}

export const BookMcqGeneratorPage: React.FC<BookMcqGeneratorPageProps> = ({
  orgName,
  onOpenBatch,
  onNotify,
}) => {
  // Input state
  const [files, setFiles] = useState<File[]>([]);
  const [pageRange, setPageRange] = useState('');
  const [topicNotes, setTopicNotes] = useState('');
  const [count, setCount] = useState<number>(10);
  const [subject, setSubject] = useState('General Studies');
  const [examStyle, setExamStyle] = useState(EXAM_STYLES[0]);
  const [outputLanguage, setOutputLanguage] = useState('Same as Source');
  const [difficulty, setDifficulty] = useState(DIFFICULTY_MODES[0]);
  const [solutionLength, setSolutionLength] = useState('Numbered Exam Points (1, 2, 3...)');
  const [customInstructions, setCustomInstructions] = useState('');
  const [saveToWorkspace, setSaveToWorkspace] = useState(true);
  const [includeDiagrams, setIncludeDiagrams] = useState(true);
  const [aiProvider, setAiProvider] = useState<'auto' | 'groq' | 'gemini'>('auto');
  const [visualMode, setVisualMode] = useState<SolutionVisualMode>('auto');
  const [cardVisualMode, setCardVisualMode] = useState<SolutionVisualMode>('auto');

  // Generation result state
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<GeneratedMCQItem[]>([]);
  const [savedBatch, setSavedBatch] = useState<BatchRecord | null>(null);
  const [stats, setStats] = useState<GenerateResponse['stats'] | null>(null);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [diagramBusyIdx, setDiagramBusyIdx] = useState<number | null>(null);

  // Export & formatting state
  const [docTitle, setDocTitle] = useState(`${orgName} Generated MCQ Set`);
  const [headerText, setHeaderText] = useState(`${orgName} — Practice Question Paper`);
  const [footerText, setFooterText] = useState(`Prepared with ${orgName}`);
  const [watermarkText, setWatermarkText] = useState(orgName);
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [includeExplanations, setIncludeExplanations] = useState(true);
  const [separateAnswerKey, setSeparateAnswerKey] = useState(true);
  const [showPageNumbers, setShowPageNumbers] = useState(true);
  const [extraFormat, setExtraFormat] = useState<ExportTemplateRecord['format']>('csv');
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasPdf = files.some((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));

  const handleAddFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    const next = [...files];
    for (const file of Array.from(incoming)) {
      if (next.length >= 4) {
        onNotify('Maximum 4 files can be uploaded per generation.', 'error');
        break;
      }
      if (file.size > 25 * 1024 * 1024) {
        onNotify(`"${file.name}" exceeds the 25 MB limit.`, 'error');
        continue;
      }
      next.push(file);
    }
    setFiles(next);
    if (next[0] && docTitle === `${orgName} Generated MCQ Set`) {
      setDocTitle(next[0].name.replace(/\.[^.]+$/, ''));
    }
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleGenerate = async () => {
    setError(null);
    if (files.length === 0 && topicNotes.trim().length < 10) {
      setError('Upload a Book PDF or Topic Image, or paste chapter/topic notes first.');
      return;
    }

    const clampedCount = Math.min(Math.max(Math.round(Number(count) || 10), 1), 60);
    setCount(clampedCount);
    setGenerating(true);
    setEditingIdx(null);

    try {
      const formData = new FormData();
      files.forEach((f) => formData.append('files', f));
      formData.append('topicNotes', topicNotes.trim());
      formData.append('pageRange', pageRange.trim());
      formData.append('count', String(clampedCount));
      formData.append('title', docTitle.trim());
      formData.append('subject', subject);
      formData.append('examStyle', examStyle);
      formData.append('outputLanguage', outputLanguage);
      formData.append('difficulty', difficulty);
      formData.append('solutionLength', solutionLength);
      formData.append('customInstructions', customInstructions.trim());
      formData.append('saveToWorkspace', String(saveToWorkspace));
      formData.append('includeDiagrams', String(includeDiagrams));
      formData.append('aiProvider', aiProvider);
      formData.append('visualMode', visualMode);

      const res = await apiFetch<GenerateResponse>('/api/generator/mcqs', {
        method: 'POST',
        body: formData,
      });

      setQuestions(res.questions || []);
      setSavedBatch(res.batch);
      setStats(res.stats);
      if (res.title) setDocTitle(res.title);

      if (res.batch) {
        void syncBatchSummaryToFirestore(res.batch);
      }

      onNotify(
        `Generated ${res.questions.length} MCQs in ${(res.stats.durationMs / 1000).toFixed(1)}s — ready to format and download.`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'MCQ generation failed.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const updateQuestion = (idx: number, patch: Partial<GeneratedMCQItem>) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== idx) return q;
        const merged = { ...q, ...patch };
        if (patch.correctOption) {
          const opt = merged.options.find((o) => o.key === patch.correctOption);
          if (opt) merged.correctAnswerText = opt.text;
        }
        return merged;
      }),
    );
  };

  const updateOption = (qIdx: number, optIdx: number, text: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOptions = q.options.map((o, oi) => (oi === optIdx ? { ...o, text } : o));
        const matched = nextOptions.find((o) => o.key === q.correctOption);
        return {
          ...q,
          options: nextOptions,
          correctAnswerText: matched ? matched.text : q.correctAnswerText,
        };
      }),
    );
  };

  const removeQuestion = (idx: number) => {
    setQuestions((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((q, i) => ({ ...q, number: String(i + 1) })),
    );
    if (editingIdx === idx) setEditingIdx(null);
  };

  const handleGenerateCardDiagram = async (idx: number, modeOverride?: SolutionVisualMode) => {
    const q = questions[idx];
    if (!q) return;
    setDiagramBusyIdx(idx);
    try {
      const cleanExplanation = extractDiagramsFromExplanation(q.explanation || '').textOnly.slice(0, 5500);
      const res = await generateStandaloneDiagram({
        questionText: q.questionText,
        correctAnswerText: q.correctAnswerText,
        explanation: cleanExplanation,
        subject: q.subject || subject,
        topic: q.topic,
        language: q.language || outputLanguage,
        visualMode: modeOverride ?? cardVisualMode,
      });
      updateQuestion(idx, {
        explanation: upsertDiagramInExplanation(q.explanation || '', res.diagram),
      });
      onNotify(
        res.fallbackNotice
          ? `Q${idx + 1}: ${res.diagram.caption} — ${res.fallbackNotice}`
          : `${res.diagram.source || 'Visual'} added to Q${idx + 1}: ${res.diagram.caption}`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate diagram.', 'error');
    } finally {
      setDiagramBusyIdx(null);
    }
  };

  const handleRemoveCardDiagram = (idx: number) => {
    const q = questions[idx];
    if (!q) return;
    updateQuestion(idx, {
      explanation: upsertDiagramInExplanation(q.explanation || '', null),
    });
    onNotify(`Removed diagram from Q${idx + 1}.`, 'success');
  };

  const handleDownload = async (format: ExportTemplateRecord['format']) => {
    if (questions.length === 0) return;
    setExportingFormat(format);
    try {
      const safeName =
        docTitle
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 48) || 'generated-mcqs';

      await apiDownload(
        '/api/exports/generate',
        {
          batchId: savedBatch?.id ?? null,
          format,
          title: docTitle.trim() || `${orgName} Practice Set`,
          includeAnswers,
          includeExplanations,
          separateAnswerKey,
          numberingMode: 'sequential',
          headerText,
          footerText,
          watermarkText,
          showPageNumbers,
          customItems: questions.map((q, idx) => ({
            number: String(idx + 1),
            questionText: q.questionText,
            options: q.options,
            correctOption: q.correctOption,
            correctAnswerText: q.correctAnswerText,
            explanation: q.explanation,
            subject: q.subject,
            topic: q.topic,
            difficulty: q.difficulty,
            language: q.language,
          })),
        },
        `${safeName}.${format}`,
      );

      void recordExportToFirestore({
        batchId: savedBatch?.id ?? 0,
        title: docTitle.trim() || 'Generated MCQ Set',
        format,
        questionCount: questions.length,
      });

      onNotify(`Downloaded ${questions.length} MCQs as ${format.toUpperCase()}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.', 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Book PDF & Topic Image MCQ Generator
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Upload a book chapter PDF or topic photos, set the exact number of MCQs you want, edit formatting inline, and download directly in PDF, Word, Excel, or other formats.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setTopicNotes(SAMPLE_TOPIC_NOTES);
            setDocTitle('भारतीय संविधान — मौलिक अधिकार (Practice Set)');
            setSubject('Polity');
            setOutputLanguage('Hindi');
            setCount(5);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer self-start whitespace-nowrap shrink-0"
        >
          <BookOpen className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
          <span>Load Sample Hindi Chapter</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT: Upload & Generation Controls */}
        <div className="xl:col-span-5 space-y-5">
          {/* 1. Upload Book PDF / Topic Images */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                1. Upload Book PDF or Topic Images
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Supports digital or scanned book PDFs and up to 4 topic photos (PNG, JPG, WEBP).
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => {
                handleAddFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleAddFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[#0D9488] dark:hover:border-teal-500 bg-slate-50/70 dark:bg-slate-800/40 p-5 text-center cursor-pointer transition-colors"
            >
              <div className="w-10 h-10 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-[#0D9488] flex items-center justify-center mx-auto mb-2">
                <Upload className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Click or drop Book PDF / Topic Photos here
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                PDF books, chapter notes, textbook pages, or mobile photos (up to 25 MB)
              </div>
            </div>

            {files.length > 0 && (
              <div className="space-y-2">
                {files.map((f, idx) => {
                  const isPdfFile = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
                  return (
                    <div
                      key={`${f.name}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isPdfFile ? (
                          <FileText className="w-4 h-4 text-[#0D9488] shrink-0" />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-teal-600 shrink-0" />
                        )}
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {f.name}
                        </span>
                        <span className="text-slate-400 font-mono shrink-0">
                          {(f.size / (1024 * 1024) >= 1
                            ? `${(f.size / (1024 * 1024)).toFixed(1)} MB`
                            : `${Math.max(1, Math.round(f.size / 1024))} KB`)}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => removeFile(idx)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {hasPdf && (
              <div>
                <label
                  htmlFor="gen-page-range"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  PDF Page Range (Optional — e.g. 1-5 or 12-18)
                </label>
                <input
                  id="gen-page-range"
                  type="text"
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder="Leave blank to read all pages"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="gen-topic-notes"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Topic / Chapter Notes (Optional if file uploaded)
              </label>
              <textarea
                id="gen-topic-notes"
                rows={4}
                value={topicNotes}
                onChange={(e) => setTopicNotes(e.target.value)}
                placeholder="Paste chapter text, key facts, or describe the topic you want MCQs generated from..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {/* 2. Exact Count & Style Settings */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              2. How Many MCQs & Style
            </h2>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="gen-count"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Number of MCQs to Generate (1 – 60)
                </label>
                <span className="text-xs font-mono font-bold text-[#0D9488]">
                  {count} MCQs
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 mb-2">
                {COUNT_PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCount(n)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer ${
                      count === n
                        ? 'bg-[#0D9488] border-[#0D9488] text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <input
                  id="gen-count"
                  type="number"
                  min={1}
                  max={60}
                  value={count}
                  onChange={(e) => setCount(Math.min(60, Math.max(1, Number(e.target.value) || 1)))}
                  aria-label="Custom MCQ count"
                  className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="gen-subject"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Subject
                </label>
                <select
                  id="gen-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="gen-lang"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Output Language
                </label>
                <select
                  id="gen-lang"
                  value={outputLanguage}
                  onChange={(e) => setOutputLanguage(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {OUTPUT_LANGUAGES.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="gen-style"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Exam Pattern
                </label>
                <select
                  id="gen-style"
                  value={examStyle}
                  onChange={(e) => setExamStyle(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {EXAM_STYLES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="gen-diff"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Difficulty
                </label>
                <select
                  id="gen-diff"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {DIFFICULTY_MODES.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="gen-explanation"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Explanation Style
              </label>
              <select
                id="gen-explanation"
                value={solutionLength}
                onChange={(e) => setSolutionLength(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                {SOLUTION_LENGTHS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="gen-instructions"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Special Instructions (Optional)
              </label>
              <input
                id="gen-instructions"
                type="text"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="e.g., Focus on BPSC Prelims style, dates, and constitutional articles"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="gen-ai-engine"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  AI Engine (MCQ & Solution)
                </label>
                <select
                  id="gen-ai-engine"
                  value={aiProvider}
                  onChange={(e) => setAiProvider(e.target.value as 'auto' | 'groq' | 'gemini')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="auto">Auto (Groq Free / Gemini)</option>
                  <option value="groq">Groq API (Llama 3.3 70B · Free)</option>
                  <option value="gemini">Google Gemini</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="gen-visual-mode"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Solution Picture / Diagram Style
                </label>
                <select
                  id="gen-visual-mode"
                  value={visualMode}
                  onChange={(e) => setVisualMode(e.target.value as SolutionVisualMode)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {VISUAL_MODE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDiagrams}
                  onChange={(e) => setIncludeDiagrams(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                <span>Auto-generate diagrams / pictures in solutions when helpful</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveToWorkspace}
                  onChange={(e) => setSaveToWorkspace(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                <span>Also save generated set to Question Bank & All Batches</span>
              </label>
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="w-full py-2.5 px-4 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating {count} MCQs from your material...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generate {count} MCQs</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* RIGHT: Live Preview, Inline Formatting Editor & Instant Downloads */}
        <div className="xl:col-span-7 space-y-5">
          {/* Formatting & Download Studio */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  3. Format & Download Your MCQ Paper
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Customize title, headers, answer key layout, and download immediately in any format.
                </p>
              </div>
              {savedBatch && (
                <button
                  type="button"
                  onClick={() => onOpenBatch(savedBatch.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  <span>Open in Batch Monitor</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="fmt-title"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Document Title
                </label>
                <input
                  id="fmt-title"
                  type="text"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="fmt-header"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Header Text
                </label>
                <input
                  id="fmt-header"
                  type="text"
                  value={headerText}
                  onChange={(e) => setHeaderText(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="fmt-footer"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Footer Text
                </label>
                <input
                  id="fmt-footer"
                  type="text"
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="fmt-watermark"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Watermark
                </label>
                <input
                  id="fmt-watermark"
                  type="text"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-700 dark:text-slate-300">
              {[
                { label: 'Include Answers', checked: includeAnswers, onChange: setIncludeAnswers },
                { label: 'Include Point-wise Discussion', checked: includeExplanations, onChange: setIncludeExplanations },
                {
                  label: 'Separate Answer Key + Discussion (Exam Book)',
                  checked: separateAnswerKey,
                  onChange: setSeparateAnswerKey,
                },
                { label: 'Page Numbers', checked: showPageNumbers, onChange: setShowPageNumbers },
              ].map((opt) => (
                <label key={opt.label} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => opt.onChange(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            {/* Direct Download Actions */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={questions.length === 0 || exportingFormat !== null}
                onClick={() => void handleDownload('docx')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingFormat === 'docx' ? 'Building Word...' : 'Download Word (.docx)'}</span>
              </button>

              <button
                type="button"
                disabled={questions.length === 0 || exportingFormat !== null}
                onClick={() => void handleDownload('pdf')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white dark:text-slate-900 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingFormat === 'pdf' ? 'Building PDF...' : 'Download PDF'}</span>
              </button>

              <button
                type="button"
                disabled={questions.length === 0 || exportingFormat !== null}
                onClick={() => void handleDownload('xlsx')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingFormat === 'xlsx' ? 'Building...' : 'Excel (.xlsx)'}</span>
              </button>

              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Other export format"
                  value={extraFormat}
                  onChange={(e) => setExtraFormat(e.target.value as ExportTemplateRecord['format'])}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200"
                >
                  {EXTRA_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={questions.length === 0 || exportingFormat !== null}
                  onClick={() => void handleDownload(extraFormat)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                >
                  Export
                </button>
              </div>
            </div>
          </div>

          {/* Generated MCQs List */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Generated Questions ({questions.length})
                </h2>
                {stats && (
                  <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {(stats.durationMs / 1000).toFixed(1)}s · {stats.modelUsed}
                    </span>
                  </span>
                )}
              </div>
              {questions.length > 0 && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Click Edit on any card to refine before downloading
                </span>
              )}
            </div>

            {questions.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center mx-auto">
                  <Sparkles className="w-5 h-5 text-[#0D9488]" />
                </div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Ready to generate MCQs from your Book PDF or Topic Image
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Upload any chapter PDF or photo of your textbook/notes on the left, pick how many MCQs you want (e.g., 10, 20, or 50), and click Generate.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[680px] overflow-y-auto">
                {questions.map((q, idx) => {
                  const isEditing = editingIdx === idx;
                  return (
                    <div key={`${q.number}-${idx}`} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">
                            Q{idx + 1}.
                          </span>
                          <span>{q.language}</span>
                          <span aria-hidden="true">·</span>
                          <span>{q.difficulty}</span>
                          {q.topic && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[200px]">{q.topic}</span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditingIdx(isEditing ? null : idx)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                          >
                            {isEditing ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Done</span>
                              </>
                            ) : (
                              <>
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete question ${idx + 1}`}
                            onClick={() => removeQuestion(idx)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-3">
                          <textarea
                            rows={2}
                            value={q.questionText}
                            onChange={(e) => updateQuestion(idx, { questionText: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, oi) => (
                              <div key={`${opt.key}-${oi}`} className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-slate-500 w-6">
                                  ({opt.key})
                                </span>
                                <input
                                  type="text"
                                  value={opt.text}
                                  onChange={(e) => updateOption(idx, oi, e.target.value)}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                                />
                              </div>
                            ))}
                          </div>
                          <div className="flex items-center gap-3">
                            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              Correct Option:
                            </label>
                            <select
                              value={q.correctOption}
                              onChange={(e) => updateQuestion(idx, { correctOption: e.target.value })}
                              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                            >
                              {q.options.map((o, oi) => (
                                <option key={`${o.key}-${oi}`} value={o.key}>
                                  ({o.key})
                                </option>
                              ))}
                            </select>
                          </div>
                          <textarea
                            rows={5}
                            value={extractDiagramsFromExplanation(q.explanation || '').textOnly}
                            onChange={(e) => {
                              const existingDiag =
                                extractDiagramsFromExplanation(q.explanation || '').diagrams[0] ?? null;
                              updateQuestion(idx, {
                                explanation: upsertDiagramInExplanation(e.target.value, existingDiag),
                              });
                            }}
                            placeholder="Numbered solution points (1 ..., 2 ..., 3 ...) or bullet points..."
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 leading-relaxed"
                          />
                        </div>
                      ) : (
                        <>
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                            <QuestionStemView text={q.questionText} />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, oi) => {
                              const isCorrect = opt.key === q.correctOption;
                              return (
                                <div
                                  key={`${opt.key}-${oi}`}
                                  className={`px-3 py-2 rounded-lg border text-xs ${
                                    isCorrect && includeAnswers
                                      ? 'border-teal-500/60 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 font-medium'
                                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="font-mono font-semibold mr-1.5">({opt.key})</span>
                                  <MathText text={opt.text} />
                                </div>
                              );
                            })}
                          </div>

                          {includeAnswers && q.correctOption && (
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              Answer: {q.correctOption}
                            </div>
                          )}

                          {includeExplanations && q.explanation && (
                            <ExplanationView text={q.explanation} />
                          )}

                          {includeExplanations && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {(() => {
                                const hasDiag =
                                  extractDiagramsFromExplanation(q.explanation || '').diagrams.length > 0;
                                const isBusy = diagramBusyIdx === idx;
                                return (
                                  <>
                                    <select
                                      aria-label={`Visual type for Question ${idx + 1}`}
                                      value={cardVisualMode}
                                      onChange={(e) =>
                                        setCardVisualMode(e.target.value as SolutionVisualMode)
                                      }
                                      className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                                    >
                                      {VISUAL_MODE_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.shortLabel}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleGenerateCardDiagram(idx, cardVisualMode)}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 disabled:opacity-50 text-xs font-semibold cursor-pointer"
                                    >
                                      {isBusy ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <ImageIcon className="w-3.5 h-3.5" />
                                      )}
                                      <span>
                                        {isBusy
                                          ? 'Generating Visual...'
                                          : hasDiag
                                            ? 'Regenerate Visual'
                                            : 'Add Diagram / Pic'}
                                      </span>
                                    </button>
                                    {hasDiag && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleRemoveCardDiagram(idx)}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 hover:border-red-200 dark:hover:border-red-900 text-xs font-medium cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Remove Diagram</span>
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
