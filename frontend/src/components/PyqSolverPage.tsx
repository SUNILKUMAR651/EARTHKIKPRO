import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  FileText,
  FileUp,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { ParsedMCQ } from '../utils/mcqParser.ts';
import { formatQuestionNumberLabel } from '../utils/explanationFormatter.ts';
import { QuestionStemView } from './QuestionStemView.tsx';
import type {
  AIModelRecord,
  AIProviderRecord,
  BatchRecord,
  PromptTemplateRecord,
} from '../types/app.ts';

interface PyqSolverPageProps {
  onBatchCreated: (batchId: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const PYQ_SUBJECTS = [
  'General Studies',
  'BPSC',
  'UPSC',
  'SSC',
  'Railway / RRB',
  'General Knowledge',
  'Current Affairs',
  'History',
  'Geography',
  'Polity',
  'Economics',
  'Science',
  'Mathematics',
  'Reasoning',
  'Computer Science',
  'Hindi',
  'English',
  'Custom Subject',
];

const SOLUTION_TYPES = [
  'Numbered Exam Points (1, 2, 3...)',
  'Point-wise Exam Discussion',
  'Normal Explanation',
  'Detailed Explanation',
  'Exam-Oriented Explanation',
  'Step-by-Step Solution',
  'Short Explanation',
  'Answer Only',
];

const OUTPUT_LANGUAGES = [
  'Same as original question',
  'Hindi',
  'English',
  'Bilingual Hindi and English',
  'Custom language',
];

const ACCEPTED_EXTENSIONS = '.pdf,.doc,.docx,.txt';

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function derivePaperTitle(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const PyqSolverPage: React.FC<PyqSolverPageProps> = ({
  onBatchCreated,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Upload & parsing state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceType, setSourceType] = useState<string>('');
  const [dragActive, setDragActive] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parsedQuestions, setParsedQuestions] = useState<ParsedMCQ[]>([]);
  const [previewFilter, setPreviewFilter] = useState<'all' | 'warnings'>('all');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  // Batch / solution settings
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('General Studies');
  const [customSubject, setCustomSubject] = useState('');
  const [solutionLength, setSolutionLength] = useState('Numbered Exam Points (1, 2, 3...)');
  const [outputLanguage, setOutputLanguage] = useState('Same as original question');
  const [customLanguage, setCustomLanguage] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [optionFormat, setOptionFormat] = useState('A. B. C. D.');
  const [answerFormat, setAnswerFormat] = useState('Answer : A');
  const [difficultyTarget, setDifficultyTarget] = useState('auto');
  const [sourceCitationRequired, setSourceCitationRequired] = useState(false);
  const [aiProvider, setAiProvider] = useState('gemini');
  const [aiModel, setAiModel] = useState('gemini-3.5-flash-lite');
  const [promptTemplateId, setPromptTemplateId] = useState<number | ''>('');
  const [concurrency, setConcurrency] = useState(2);

  // Metadata & history
  const [prompts, setPrompts] = useState<PromptTemplateRecord[]>([]);
  const [providers, setProviders] = useState<AIProviderRecord[]>([]);
  const [models, setModels] = useState<AIModelRecord[]>([]);
  const [recentBatches, setRecentBatches] = useState<BatchRecord[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRecentBatches = useCallback(async () => {
    setLoadingRecent(true);
    try {
      const res = await apiFetch<{ batches: BatchRecord[] }>('/api/batches?pageSize=6');
      setRecentBatches(res.batches || []);
    } catch {
      // Non-blocking
    } finally {
      setLoadingRecent(false);
    }
  }, []);

  useEffect(() => {
    void loadRecentBatches();
    Promise.all([
      apiFetch<{ prompts: PromptTemplateRecord[] }>('/api/prompts'),
      apiFetch<{ providers: AIProviderRecord[]; models: AIModelRecord[] }>('/api/admin/providers'),
    ])
      .then(([pRes, mRes]) => {
        setPrompts(pRes.prompts || []);
        const defaultPrompt = pRes.prompts?.find((p) => p.isDefault);
        if (defaultPrompt) setPromptTemplateId(defaultPrompt.id);
        setProviders(mRes.providers || []);
        setModels(mRes.models || []);
      })
      .catch(() => {
        // Fallback defaults already active
      });
  }, [loadRecentBatches]);

  const handleFileSelected = async (file: File) => {
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (!['pdf', 'doc', 'docx', 'txt'].includes(ext)) {
      setError('Please upload a PDF, DOCX, DOC, or TXT question paper file.');
      return;
    }

    setError(null);
    setSelectedFile(file);
    setParsing(true);
    setEditingIndex(null);
    setPreviewFilter('all');

    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch<{ rawText: string; questions: ParsedMCQ[]; sourceType: string }>(
        '/api/batches/parse',
        { method: 'POST', body: formData },
      );
      const list = res.questions || [];
      setParsedQuestions(list);
      setSourceType(res.sourceType || ext);
      setTitle((prev) => prev.trim() || derivePaperTitle(file.name));

      if (list.length === 0) {
        setError(
          'No MCQs were automatically detected in this file. Check that questions are numbered (Q1., 1., etc.) with options A–D, or try a clearer PDF/DOCX.',
        );
      } else {
        onNotify(`Extracted ${list.length} PYQ question(s) from ${file.name}.`, 'success');
      }
    } catch (err) {
      setParsedQuestions([]);
      setSourceType('');
      setError(err instanceof Error ? err.message : 'Failed to read the uploaded PYQ file.');
    } finally {
      setParsing(false);
    }
  };

  const resetFile = () => {
    setSelectedFile(null);
    setSourceType('');
    setParsedQuestions([]);
    setEditingIndex(null);
    setPreviewFilter('all');
    setError(null);
  };

  const warningCount = useMemo(
    () => parsedQuestions.filter((q) => q.validationWarnings.length > 0).length,
    [parsedQuestions],
  );

  const visibleQuestions = useMemo(() => {
    return parsedQuestions
      .map((q, index) => ({ q, index }))
      .filter(({ q }) => (previewFilter === 'warnings' ? q.validationWarnings.length > 0 : true));
  }, [parsedQuestions, previewFilter]);

  const updateQuestionField = (
    idx: number,
    field: 'originalNumber' | 'originalText',
    value: string,
  ) => {
    setParsedQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== idx) return q;
        const nextWarnings = q.validationWarnings.filter((w) =>
          field === 'originalText' ? !w.includes('Incomplete') : true,
        );
        return { ...q, [field]: value, validationWarnings: nextWarnings };
      }),
    );
  };

  const updateOptionText = (qIdx: number, optIdx: number, value: string) => {
    setParsedQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = q.options.map((o, oi) => (oi === optIdx ? { ...o, text: value } : o));
        return { ...q, options: nextOpts };
      }),
    );
  };

  const addMissingOption = (qIdx: number) => {
    setParsedQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextKey = String.fromCharCode(65 + q.options.length);
        const nextOpts = [...q.options, { key: nextKey, rawLabel: `${nextKey}.`, text: '' }];
        const nextWarnings =
          nextOpts.length >= 4
            ? q.validationWarnings.filter(
                (w) => !w.includes('Missing options') && !w.includes('Only '),
              )
            : q.validationWarnings;
        return { ...q, options: nextOpts, validationWarnings: nextWarnings };
      }),
    );
  };

  const removeQuestion = (idx: number) => {
    setParsedQuestions((prev) => prev.filter((_, i) => i !== idx));
    if (editingIndex === idx) setEditingIndex(null);
  };

  const handleCreateAndSolve = async (startImmediately: boolean) => {
    setError(null);
    if (!title.trim()) {
      setError('Please enter a paper title before creating the batch.');
      return;
    }
    if (parsedQuestions.length === 0) {
      setError('Upload a PYQ PDF, DOCX, or DOC file with at least one detected question first.');
      return;
    }

    const finalSubject =
      subject === 'Custom Subject' ? customSubject.trim() || 'General Studies' : subject;
    const finalLang =
      outputLanguage === 'Custom language' ? customLanguage.trim() || 'English' : outputLanguage;

    setSubmitting(true);
    try {
      const res = await apiFetch<{ batch: BatchRecord }>('/api/batches', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          subject: finalSubject,
          solutionLength,
          outputLanguage: finalLang,
          answerFormat,
          optionFormat,
          numberingStyle: 'preserve',
          mathNotation: 'latex',
          difficultyTarget,
          sourceCitationRequired,
          aiProvider,
          aiModel,
          promptTemplateId: promptTemplateId === '' ? null : Number(promptTemplateId),
          startImmediately,
          concurrency,
          questions: parsedQuestions.map((q) => ({
            originalNumber: q.originalNumber,
            originalText: q.originalText,
            options: q.options.map((o) => ({ key: o.key, text: o.text })),
            correctOption: startImmediately ? null : q.correctOption ?? null,
            explanation: startImmediately ? null : q.explanation ?? null,
            detectedLanguage: q.detectedLanguage,
            sourcePage: q.sourcePage ?? null,
            validationWarnings: q.validationWarnings,
          })),
        }),
      });
      onNotify(
        startImmediately
          ? `PYQ batch "${title.trim()}" started — generating answers and solutions.`
          : `PYQ batch "${title.trim()}" saved as draft.`,
        'success',
      );
      onBatchCreated(res.batch.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create PYQ solving batch.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeProviderModels = useMemo(() => {
    const filtered = models.filter((m) => m.providerSlug === aiProvider && m.enabled);
    return filtered;
  }, [models, aiProvider]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileSelected(file);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            PYQ Paper Solver
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Upload a previous-year question paper (PDF, DOCX, or DOC) to extract questions and generate answers with exam-ready solutions as a batch.
          </p>
        </div>
        {parsedQuestions.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || parsing}
              onClick={() => void handleCreateAndSolve(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={submitting || parsing}
              onClick={() => void handleCreateAndSolve(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>{submitting ? 'Starting Solver...' : 'Solve PYQ & Create Batch'}</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Upload + Batch Settings */}
        <div className="lg:col-span-5 space-y-5">
          {/* Upload Dropzone */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                1. Upload PYQ File
              </h2>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                PDF · DOCX · DOC
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_EXTENSIONS}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelected(file);
                e.target.value = '';
              }}
            />

            {!selectedFile ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-7 text-center transition-colors cursor-pointer ${
                  dragActive
                    ? 'border-[#0D9488] bg-teal-50/70 dark:bg-teal-950/30'
                    : 'border-slate-300 dark:border-slate-700 hover:border-[#0D9488] hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#0D9488] mx-auto flex items-center justify-center mb-3">
                  <FileUp className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Drop your PYQ paper here, or click to browse
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Supports text &amp; scanned Hindi/English PDFs (auto OCR), Word .docx, and HTML/text .doc up to 25 MB.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-4 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-[#0D9488] flex items-center justify-center shrink-0">
                    {parsing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileCheck2 className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {selectedFile.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                      {formatFileSize(selectedFile.size)}
                      {sourceType ? ` · ${sourceType.toUpperCase()}` : ''}
                      {parsing ? ' · Extracting...' : ` · ${parsedQuestions.length} Qs`}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    aria-label="Remove file"
                    disabled={parsing}
                    onClick={resetFile}
                    className="p-1 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Solution & Batch Configuration */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              2. Solution &amp; Batch Settings
            </h2>

            <div>
              <label
                htmlFor="pyq-title"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Paper / Batch Title
              </label>
              <input
                id="pyq-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., 70th BPSC Prelims PYQ 2024"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pyq-subject"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Exam / Subject
                </label>
                <select
                  id="pyq-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  {PYQ_SUBJECTS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pyq-language"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Output Language
                </label>
                <select
                  id="pyq-language"
                  value={outputLanguage}
                  onChange={(e) => setOutputLanguage(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  {OUTPUT_LANGUAGES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {subject === 'Custom Subject' && (
              <input
                type="text"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="Enter custom exam or subject name"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            )}

            {outputLanguage === 'Custom language' && (
              <input
                type="text"
                value={customLanguage}
                onChange={(e) => setCustomLanguage(e.target.value)}
                placeholder="Enter custom output language"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            )}

            <div>
              <label
                htmlFor="pyq-solution-type"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Solution Style
              </label>
              <select
                id="pyq-solution-type"
                value={solutionLength}
                onChange={(e) => setSolutionLength(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {SOLUTION_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            {/* Clean format preview line */}
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
              Output format:{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                Q1. / 1 2 3 4 / {optionFormat} / {answerFormat}
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Exports cleanly to PDF, Word (DOCX), HTML, Markdown &amp; TXT without header/title clutter.
              </span>
            </div>

            {/* Collapsible Advanced Batch Controls */}
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white pt-1 cursor-pointer"
            >
              <span>Advanced Batch Options</span>
              {showAdvanced ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {showAdvanced && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pyq-opt-fmt" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Option Format
                    </label>
                    <select
                      id="pyq-opt-fmt"
                      value={optionFormat}
                      onChange={(e) => setOptionFormat(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="A. B. C. D.">A. B. C. D.</option>
                      <option value="(A) (B) (C) (D)">(A) (B) (C) (D)</option>
                      <option value="A) B) C) D)">A) B) C) D)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pyq-ans-fmt" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Answer Label
                    </label>
                    <select
                      id="pyq-ans-fmt"
                      value={answerFormat}
                      onChange={(e) => setAnswerFormat(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="Answer : A">Answer : A</option>
                      <option value="(A) Option Text">(A) Option Text</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pyq-provider" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      AI Provider
                    </label>
                    <select
                      id="pyq-provider"
                      value={aiProvider}
                      onChange={(e) => {
                        const next = e.target.value;
                        setAiProvider(next);
                        const firstModel = models.find((m) => m.providerSlug === next && m.enabled);
                        if (firstModel) setAiModel(firstModel.modelId);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {providers.length === 0 ? (
                        <option value="gemini">Google Gemini</option>
                      ) : (
                        providers
                          .filter((p) => p.enabled)
                          .map((p) => (
                            <option key={p.slug} value={p.slug}>
                              {p.displayName}
                            </option>
                          ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="pyq-model" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      AI Model
                    </label>
                    <select
                      id="pyq-model"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {activeProviderModels.length === 0 ? (
                        <option value={aiModel}>{aiModel}</option>
                      ) : (
                        activeProviderModels.map((m) => (
                          <option key={m.modelId} value={m.modelId}>
                            {m.displayName}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>

                {prompts.length > 0 && (
                  <div>
                    <label htmlFor="pyq-prompt" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Prompt Template
                    </label>
                    <select
                      id="pyq-prompt"
                      value={promptTemplateId}
                      onChange={(e) =>
                        setPromptTemplateId(e.target.value ? Number(e.target.value) : '')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Default System Prompt</option>
                      {prompts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pyq-difficulty" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Difficulty Target
                    </label>
                    <select
                      id="pyq-difficulty"
                      value={difficultyTarget}
                      onChange={(e) => setDifficultyTarget(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="auto">Auto Detect</option>
                      <option value="easy">Easy</option>
                      <option value="medium">Medium</option>
                      <option value="hard">Hard</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pyq-concurrency" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Parallel Workers ({concurrency})
                    </label>
                    <input
                      id="pyq-concurrency"
                      type="range"
                      min={1}
                      max={4}
                      value={concurrency}
                      onChange={(e) => setConcurrency(Number(e.target.value))}
                      className="w-full accent-[#0D9488]"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sourceCitationRequired}
                    onChange={(e) => setSourceCitationRequired(e.target.checked)}
                    className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                  />
                  <span>Include exam / source references in solutions when known</span>
                </label>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || parsing || parsedQuestions.length === 0}
              onClick={() => void handleCreateAndSolve(true)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Creating Batch &amp; Starting Solver...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>
                    {parsedQuestions.length > 0
                      ? `Solve ${parsedQuestions.length} PYQ Question${parsedQuestions.length === 1 ? '' : 's'}`
                      : 'Upload PYQ File to Start'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right: Extracted PYQ Questions Preview */}
        <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                3. Extracted PYQ Preview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {parsedQuestions.length === 0
                  ? 'Questions parsed from your PDF, DOCX, or DOC will appear here.'
                  : `${parsedQuestions.length} question(s) ready${warningCount > 0 ? ` · ${warningCount} need review` : ''}`}
              </p>
            </div>

            {parsedQuestions.length > 0 && warningCount > 0 && (
              <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    previewFilter === 'all'
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All ({parsedQuestions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFilter('warnings')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    previewFilter === 'warnings'
                      ? 'bg-amber-600 text-white'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  Flagged ({warningCount})
                </button>
              </div>
            )}
          </div>

          {parsing ? (
            <div className="p-12 text-center space-y-2.5">
              <Loader2 className="w-7 h-7 animate-spin text-[#0D9488] mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Reading &amp; parsing PYQ paper...
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Scanned PDFs automatically fall back to Vision OCR for Hindi, English &amp; math text.
              </p>
            </div>
          ) : parsedQuestions.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No PYQ paper uploaded yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Upload a previous-year question paper on the left. Once parsed, you can review or tweak any question before solving the full batch.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[640px] overflow-y-auto">
              {visibleQuestions.map(({ q, index }) => {
                const isEditing = editingIndex === index;
                return (
                  <div key={`${q.contentHash}-${index}`} className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {formatQuestionNumberLabel(q.originalNumber)}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {q.detectedLanguage}
                        </span>
                        {q.sourcePage ? (
                          <span className="text-slate-400">· Page {q.sourcePage}</span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingIndex(isEditing ? null : index)}
                          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          {isEditing ? 'Done' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove question ${q.originalNumber}`}
                          onClick={() => removeQuestion(index)}
                          className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {q.validationWarnings.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{q.validationWarnings.join(' · ')}</span>
                      </div>
                    )}

                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={q.originalNumber}
                            onChange={(e) =>
                              updateQuestionField(index, 'originalNumber', e.target.value)
                            }
                            aria-label="Question number"
                            className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                          />
                          <textarea
                            rows={3}
                            value={q.originalText}
                            onChange={(e) =>
                              updateQuestionField(index, 'originalText', e.target.value)
                            }
                            aria-label="Question text"
                            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div className="space-y-1.5">
                          {q.options.map((opt, optIdx) => (
                            <div key={opt.key} className="flex items-center gap-2">
                              <span className="w-6 text-xs font-mono font-semibold text-slate-600 dark:text-slate-300">
                                {opt.key}.
                              </span>
                              <input
                                type="text"
                                value={opt.text}
                                onChange={(e) => updateOptionText(index, optIdx, e.target.value)}
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                              />
                            </div>
                          ))}
                          {q.options.length < 5 && (
                            <button
                              type="button"
                              onClick={() => addMissingOption(index)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline pt-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Option {String.fromCharCode(65 + q.options.length)}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed">
                          <QuestionStemView text={q.originalText} />
                        </div>
                        <div className="space-y-1 pl-1">
                          {q.options.map((opt) => (
                            <div
                              key={opt.key}
                              className="text-sm text-slate-700 dark:text-slate-300 leading-snug"
                            >
                              <span className="font-semibold text-slate-900 dark:text-slate-100 mr-1.5">
                                {opt.key}.
                              </span>
                              <span>{opt.text}</span>
                            </div>
                          ))}
                          {q.options.length === 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                addMissingOption(index);
                                setEditingIndex(index);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add missing options</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Solved PYQ & Batches */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recent Batches &amp; Solved Papers
          </h2>
          <button
            type="button"
            onClick={() => void loadRecentBatches()}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingRecent ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {loadingRecent && recentBatches.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">Loading recent papers...</div>
        ) : recentBatches.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Solved PYQ batches will appear here for one-click viewing and PDF/DOCX export.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {recentBatches.map((batch) => (
              <div
                key={batch.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {batch.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {batch.subject} · {batch.solutionLength} · {batch.completedQuestions}/
                    {batch.totalQuestions} solved ·{' '}
                    <span className="capitalize">{batch.status}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onBatchCreated(batch.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <span>Open Solutions</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
