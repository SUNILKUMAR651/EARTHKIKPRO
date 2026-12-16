import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Play, Sparkles, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { parseMCQText, type ParsedMCQ } from '../utils/mcqParser.ts';
import { ExplanationView } from './ExplanationView.tsx';
import { QuestionStemView } from './QuestionStemView.tsx';
import type { AIModelRecord, AIProviderRecord, BatchRecord, PromptTemplateRecord } from '../types/app.ts';

interface NewBatchPageProps {
  initialRawText?: string;
  initialTitle?: string;
  onBatchCreated: (batchId: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const SUBJECTS = [
  'General Knowledge',
  'Current Affairs',
  'Mathematics',
  'Reasoning',
  'Science',
  'History',
  'Geography',
  'Polity',
  'Economics',
  'Computer Science',
  'English',
  'Hindi',
  'General Studies',
  'Custom Subject',
];

const SOLUTION_LENGTHS = [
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

const SAMPLE_MCQ_TEXT = `1. Which planet is known as the Red Planet?
(A) Earth
(B) Mars
(C) Jupiter
(D) Venus

प्रश्न 2. भारत के संविधान का अनुच्छेद 32 किससे संबंधित है?
क. समानता का अधिकार
ख. संवैधानिक उपचारों का अधिकार
ग. शोषण के विरुद्ध अधिकार
घ. धार्मिक स्वतंत्रता का अधिकार

374. Solve for $x$: $3x - 7 = 14$
(A) $x = 5$
(B) $x = 6$
(C) $x = 7$
(D) $x = 8$`;

export const NewBatchPage: React.FC<NewBatchPageProps> = ({
  initialRawText = '',
  initialTitle = '',
  onBatchCreated,
  onNotify,
}) => {
  const [title, setTitle] = useState(initialTitle || 'BPSC & General Studies Practice Set');
  const [rawText, setRawText] = useState(initialRawText);
  const [parsedQuestions, setParsedQuestions] = useState<ParsedMCQ[]>(() =>
    initialRawText ? parseMCQText(initialRawText) : [],
  );

  // Configuration
  const [subject, setSubject] = useState('General Knowledge');
  const [customSubject, setCustomSubject] = useState('');
  const [solutionLength, setSolutionLength] = useState('Numbered Exam Points (1, 2, 3...)');
  const [outputLanguage, setOutputLanguage] = useState('Same as original question');
  const [customLanguage, setCustomLanguage] = useState('');
  const [answerFormat, setAnswerFormat] = useState('(A) Option Text');
  const [optionFormat, setOptionFormat] = useState('(A) (B) (C) (D)');
  const [numberingStyle, setNumberingStyle] = useState('preserve');
  const [mathNotation, setMathNotation] = useState('latex');
  const [difficultyTarget, setDifficultyTarget] = useState('auto');
  const [sourceCitationRequired, setSourceCitationRequired] = useState(false);
  const [aiProvider, setAiProvider] = useState('gemini');
  const [aiModel, setAiModel] = useState('gemini-3.5-flash-lite');
  const [promptTemplateId, setPromptTemplateId] = useState<number | ''>('');
  const [concurrency, setConcurrency] = useState(2);

  const [prompts, setPrompts] = useState<PromptTemplateRecord[]>([]);
  const [providers, setProviders] = useState<AIProviderRecord[]>([]);
  const [models, setModels] = useState<AIModelRecord[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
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
        // Non-blocking fallback defaults already set
      });
  }, []);

  const handleRawTextChange = (next: string) => {
    setRawText(next);
    setParsedQuestions(parseMCQText(next));
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch<{ rawText: string; questions: ParsedMCQ[]; sourceType: string }>(
        '/api/batches/parse',
        { method: 'POST', body: formData },
      );
      setRawText(res.rawText || '');
      setParsedQuestions(res.questions || []);
      if (!title || title === 'BPSC & General Studies Practice Set') {
        setTitle(file.name.replace(/\.[^.]+$/, ''));
      }
      onNotify(`Extracted ${res.questions.length} questions from ${file.name}`, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse uploaded file.');
    } finally {
      setUploading(false);
    }
  };

  const warningCount = useMemo(
    () => parsedQuestions.filter((q) => q.validationWarnings.length > 0).length,
    [parsedQuestions],
  );
  const preSolvedCount = useMemo(
    () => parsedQuestions.filter((q) => Boolean(q.correctOption && q.explanation)).length,
    [parsedQuestions],
  );

  const updateQuestionField = (idx: number, field: 'originalNumber' | 'originalText', value: string) => {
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
        const nextOpts = [...q.options, { key: nextKey, rawLabel: `(${nextKey})`, text: '' }];
        const nextWarnings =
          nextOpts.length >= 4
            ? q.validationWarnings.filter((w) => !w.includes('Missing options') && !w.includes('Only '))
            : q.validationWarnings;
        return { ...q, options: nextOpts, validationWarnings: nextWarnings };
      }),
    );
  };

  const removeQuestion = (idx: number) => {
    setParsedQuestions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmitBatch = async (startImmediately: boolean) => {
    setError(null);
    if (!title.trim()) {
      setError('Please enter a batch title.');
      return;
    }
    if (parsedQuestions.length === 0) {
      setError('Paste or upload at least one MCQ before submitting.');
      return;
    }

    const finalSubject = subject === 'Custom Subject' ? customSubject.trim() || 'Custom' : subject;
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
          numberingStyle,
          mathNotation,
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
            correctOption: q.correctOption ?? null,
            explanation: q.explanation ?? null,
            detectedLanguage: q.detectedLanguage,
            sourcePage: q.sourcePage ?? null,
            validationWarnings: q.validationWarnings,
          })),
        }),
      });
      onNotify(
        startImmediately
          ? `Batch "${res.batch.title}" queued for AI processing.`
          : `Batch "${res.batch.title}" saved as draft.`,
        'success',
      );
      onBatchCreated(res.batch.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create batch.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeProviders = useMemo(() => {
    const ready = providers.filter((p) => p.enabled && p.keyConfigured);
    return ready.length > 0 ? ready : [{ slug: 'gemini', displayName: 'Google Gemini (Built-in)' }];
  }, [providers]);

  const availableModels = models.filter((m) => m.providerSlug === aiProvider && m.enabled);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Create New MCQ Batch
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Paste English, Hindi, bilingual, or LaTeX MCQs, or upload PDF, DOCX, Excel, CSV, TXT, or scanned images.
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleRawTextChange(SAMPLE_MCQ_TEXT)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer self-start"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#0D9488]" />
          <span>Load Multilingual Sample MCQs</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Input + File Drop + Preview */}
        <div className="xl:col-span-8 space-y-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="batch-title" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Batch Title
                </label>
                <input
                  id="batch-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., BPSC 71st Prelims Practice Set 04"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Import File (PDF, DOCX, XLSX, CSV, TXT, Image OCR)
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileUpload(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  <FileUp className="w-4 h-4 text-[#0D9488]" />
                  <span>{uploading ? 'Extracting & Parsing...' : 'Upload Document or Image'}</span>
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="mcq-raw-input" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Raw MCQ Input (Preserves 1., Q1., प्रश्न 1, 374. & A./(A)/क. options)
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {parsedQuestions.length} detected · {warningCount} warnings
                </span>
              </div>
              <textarea
                id="mcq-raw-input"
                rows={10}
                value={rawText}
                onChange={(e) => handleRawTextChange(e.target.value)}
                placeholder={`Paste one or hundreds of MCQs here...\n\n1. Which planet is known as the Red Planet?\n(A) Earth\n(B) Mars\n(C) Jupiter\n(D) Venus`}
                className="w-full px-3.5 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {/* Live Validation & Editable Preview */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Pre-Submission Validation Preview ({parsedQuestions.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Original numbering is preserved strictly. Edit any warning inline before starting AI processing.
                </p>
              </div>
              {parsedQuestions.length > 0 && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    warningCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {warningCount > 0 ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{warningCount} need attention</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>All questions validated</span>
                    </>
                  )}
                </span>
              )}
            </div>

            {parsedQuestions.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Parsed questions will appear here live as you type, paste, or upload a file.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[520px] overflow-y-auto">
                {parsedQuestions.map((q, idx) => (
                  <div key={`${q.sequenceIndex}-${idx}`} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          #{q.originalNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{q.detectedLanguage}</span>
                        {q.sourcePage && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Page {q.sourcePage}</span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeQuestion(idx)}
                        aria-label={`Remove question ${q.originalNumber}`}
                        className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 p-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {q.validationWarnings.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300 space-y-0.5">
                        {q.validationWarnings.map((w, wi) => (
                          <div key={wi} className="flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <textarea
                      rows={Math.min(8, Math.max(2, q.originalText.split('\n').length))}
                      aria-label={`Question ${q.originalNumber} text`}
                      value={q.originalText}
                      onChange={(e) => updateQuestionField(idx, 'originalText', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-sm text-slate-900 dark:text-slate-100 font-normal leading-relaxed"
                    />

                    {(q.originalText.includes('$') || q.originalText.includes('|') || q.originalText.includes('\n')) && (
                      <div className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/40 px-3 py-2.5 rounded-lg border border-slate-200/70 dark:border-slate-800 space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400">
                          Formatted Preview
                        </div>
                        <QuestionStemView text={q.originalText} compact />
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, oi) => (
                        <div key={`${opt.key}-${oi}`} className="flex items-center gap-2">
                          <span className="text-xs font-mono font-semibold text-slate-500 w-6">
                            ({opt.key})
                          </span>
                          <input
                            type="text"
                            aria-label={`Question ${q.originalNumber} option ${opt.key}`}
                            value={opt.text}
                            onChange={(e) => updateOptionText(idx, oi, e.target.value)}
                            className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      ))}
                    </div>

                    {q.options.length < 4 && (
                      <button
                        type="button"
                        onClick={() => addMissingOption(idx)}
                        className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                      >
                        + Add missing option
                      </button>
                    )}

                    {(q.correctOption || q.explanation) && (
                      <div className="space-y-1.5 pt-1">
                        {q.correctOption && (
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            Answer: {q.correctOption}
                          </div>
                        )}
                        {q.explanation && (
                          <ExplanationView text={q.explanation} label="Solution:" />
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Subject, Solution & AI Configuration */}
        <aside className="xl:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white border-b border-slate-200 dark:border-slate-800 pb-3">
            Processing Configuration
          </h2>

          <div>
            <label htmlFor="cfg-subject" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Subject
            </label>
            <select
              id="cfg-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            {subject === 'Custom Subject' && (
              <input
                type="text"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="Enter custom subject name"
                className="mt-2 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            )}
          </div>

          <div>
            <label htmlFor="cfg-length" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Solution Length
            </label>
            <select
              id="cfg-length"
              value={solutionLength}
              onChange={(e) => setSolutionLength(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {SOLUTION_LENGTHS.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="cfg-lang" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Output Language
            </label>
            <select
              id="cfg-lang"
              value={outputLanguage}
              onChange={(e) => setOutputLanguage(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {OUTPUT_LANGUAGES.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
            {outputLanguage === 'Custom language' && (
              <input
                type="text"
                value={customLanguage}
                onChange={(e) => setCustomLanguage(e.target.value)}
                placeholder="e.g., Marathi, Bengali, Tamil"
                className="mt-2 w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            )}
          </div>

          <div>
            <label htmlFor="cfg-prompt" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Prompt Template
            </label>
            <select
              id="cfg-prompt"
              value={promptTemplateId}
              onChange={(e) => setPromptTemplateId(e.target.value ? Number(e.target.value) : '')}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">Default System Academic Prompt</option>
              {prompts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (v{p.currentVersion})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-provider" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                AI Provider
              </label>
              <select
                id="cfg-provider"
                value={aiProvider}
                onChange={(e) => {
                  const nextProv = e.target.value;
                  setAiProvider(nextProv);
                  const provObj = providers.find((p) => p.slug === nextProv);
                  if (provObj) setAiModel(provObj.defaultModel);
                }}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                {activeProviders.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cfg-model" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                AI Model
              </label>
              <select
                id="cfg-model"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                {(availableModels.length > 0
                  ? availableModels
                  : [
                      { modelId: 'gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash Lite (Turbo)' },
                      { modelId: 'gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen (High Precision)' },
                    ]
                ).map((m) => (
                  <option key={m.modelId} value={m.modelId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-optfmt" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Option Format
              </label>
              <select
                id="cfg-optfmt"
                value={optionFormat}
                onChange={(e) => setOptionFormat(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="(A) (B) (C) (D)">(A) (B) (C) (D)</option>
                <option value="A. B. C. D.">A. B. C. D.</option>
                <option value="क. ख. ग. घ.">क. ख. ग. घ.</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-conc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Worker Concurrency
              </label>
              <select
                id="cfg-conc"
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value={1}>1 wave (5 Qs/call · Safe)</option>
                <option value={2}>2 parallel waves (10 Qs/wave · Turbo)</option>
                <option value={3}>3 parallel waves (15 Qs/wave · Max)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-ansfmt" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Answer Format
              </label>
              <select
                id="cfg-ansfmt"
                value={answerFormat}
                onChange={(e) => setAnswerFormat(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="(A) Option Text">(A) Option Text</option>
                <option value="Option Letter Only">Option Letter Only</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-math" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Math Notation
              </label>
              <select
                id="cfg-math"
                value={mathNotation}
                onChange={(e) => setMathNotation(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="latex">LaTeX / KaTeX</option>
                <option value="plain">Unicode Plain Math</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cfg-num" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Numbering
              </label>
              <select
                id="cfg-num"
                value={numberingStyle}
                onChange={(e) => setNumberingStyle(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="preserve">Preserve Original</option>
                <option value="sequential">Renumber 1..N</option>
              </select>
            </div>

            <div>
              <label htmlFor="cfg-diff" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Difficulty Tagging
              </label>
              <select
                id="cfg-diff"
                value={difficultyTarget}
                onChange={(e) => setDifficultyTarget(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="auto">Auto-classify</option>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={sourceCitationRequired}
              onChange={(e) => setSourceCitationRequired(e.target.checked)}
              className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
            />
            <span>Include verified standard source references (NCERT / Articles)</span>
          </label>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <button
              type="button"
              disabled={submitting || parsedQuestions.length === 0}
              onClick={() => void handleSubmitBatch(true)}
              className="w-full py-2.5 px-4 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Queueing Batch...'
                  : `Start AI Processing (${parsedQuestions.length} Qs)`}
              </span>
            </button>

            <button
              type="button"
              disabled={submitting || parsedQuestions.length === 0}
              onClick={() => void handleSubmitBatch(false)}
              className="w-full py-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-750 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-medium text-xs transition-colors cursor-pointer"
            >
              {preSolvedCount > 0
                ? `Save Solved Batch (${preSolvedCount} with Solutions)`
                : 'Save Draft Without Running AI'}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
};
