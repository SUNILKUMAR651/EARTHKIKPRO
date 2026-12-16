import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  History,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiFetch, deleteQuestionDiagram, generateQuestionDiagram } from '../lib/api.ts';
import {
  extractDiagramsFromExplanation,
  upsertDiagramInExplanation,
  VISUAL_MODE_OPTIONS,
  type SolutionDiagram,
  type SolutionVisualMode,
} from '../utils/diagramHelper.ts';
import { ExplanationView } from './ExplanationView.tsx';
import { MathText } from './MathText.tsx';
import { QuestionStemView } from './QuestionStemView.tsx';
import type { QuestionRecord } from '../types/app.ts';

interface ReviewAndBankPageProps {
  mode: 'bank' | 'review';
  initialBatchId?: number | null;
  canReview: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

interface RevisionRecord {
  id: number;
  editorName: string;
  reason: string;
  createdAt: string;
  newDataJson: Record<string, unknown>;
}

export const ReviewAndBankPage: React.FC<ReviewAndBankPageProps> = ({
  mode,
  initialBatchId = null,
  canReview,
  onNotify,
}) => {
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('all');
  const [difficulty, setDifficulty] = useState('all');
  const [language, setLanguage] = useState('all');
  const [reviewStatus, setReviewStatus] = useState(mode === 'review' ? 'all' : 'all');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [batchFilterId, setBatchFilterId] = useState<number | null>(initialBatchId);

  useEffect(() => {
    setBatchFilterId(initialBatchId);
  }, [initialBatchId]);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [editText, setEditText] = useState('');
  const [editOptions, setEditOptions] = useState<Array<{ key: string; text: string }>>([]);
  const [editCorrectOpt, setEditCorrectOpt] = useState('');
  const [editExplanation, setEditExplanation] = useState('');
  const [attachedDiagram, setAttachedDiagram] = useState<SolutionDiagram | null>(null);
  const [diagramPrompt, setDiagramPrompt] = useState('');
  const [diagramMode, setDiagramMode] = useState<SolutionVisualMode>('auto');
  const [diagramBusy, setDiagramBusy] = useState(false);
  const [editComment, setEditComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [showRevisions, setShowRevisions] = useState(false);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (subject !== 'all') qs.set('subject', subject);
      if (difficulty !== 'all') qs.set('difficulty', difficulty);
      if (language !== 'all') qs.set('language', language);
      if (reviewStatus !== 'all') qs.set('reviewStatus', reviewStatus);
      if (batchFilterId) qs.set('batchId', String(batchFilterId));
      if (onlyDuplicates) qs.set('onlyDuplicates', 'true');

      const res = await apiFetch<{ questions: QuestionRecord[] }>(`/api/questions?${qs.toString()}`);
      const list = res.questions || [];
      setQuestions(list);
      if (list.length > 0 && (!activeId || !list.some((q) => q.id === activeId))) {
        selectQuestion(list[0]);
      } else if (list.length === 0) {
        setActiveId(null);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load questions.', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, subject, difficulty, language, reviewStatus, batchFilterId, onlyDuplicates, onNotify]);

  useEffect(() => {
    void loadQuestions();
  }, [loadQuestions]);

  const selectQuestion = (q: QuestionRecord) => {
    setActiveId(q.id);
    setEditText(q.formattedText || q.originalText);
    setEditOptions(
      q.formattedOptionsJson?.length ? q.formattedOptionsJson : q.originalOptionsJson || [],
    );
    setEditCorrectOpt(q.correctOption || '');
    const extracted = extractDiagramsFromExplanation(q.explanation || '');
    setEditExplanation(extracted.textOnly);
    setAttachedDiagram(extracted.diagrams[0] ?? null);
    setDiagramPrompt('');
    setEditComment(q.reviewerComment || '');
    setShowRevisions(false);
  };

  const activeQuestion = questions.find((q) => q.id === activeId) || null;

  const saveReview = async (nextStatus?: 'approved' | 'rejected' | 'needs_review') => {
    if (!activeQuestion) return;
    setSaving(true);
    try {
      const matchedOpt = editOptions.find((o) => o.key === editCorrectOpt);
      const fullExplanation = upsertDiagramInExplanation(editExplanation, attachedDiagram);
      const res = await apiFetch<{ question: QuestionRecord }>(`/api/questions/${activeQuestion.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          formattedText: editText,
          formattedOptionsJson: editOptions,
          correctOption: editCorrectOpt,
          correctAnswerText: matchedOpt?.text ?? activeQuestion.correctAnswerText ?? '',
          explanation: fullExplanation,
          reviewerComment: editComment,
          ...(nextStatus ? { reviewStatus: nextStatus } : {}),
          reason: nextStatus ? `Marked ${nextStatus}` : 'Edited formatted content',
        }),
      });
      setQuestions((prev) =>
        prev.map((q) => (q.id === res.question.id ? { ...q, ...res.question } : q)),
      );
      onNotify(
        nextStatus ? `Question #${activeQuestion.originalNumber} marked ${nextStatus}.` : 'Changes saved.',
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save review.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerate = async () => {
    if (!activeQuestion) return;
    setRegenerating(true);
    try {
      const res = await apiFetch<{ question: QuestionRecord }>(
        `/api/questions/${activeQuestion.id}/regenerate`,
        { method: 'POST' },
      );
      setQuestions((prev) =>
        prev.map((q) => (q.id === res.question.id ? { ...q, ...res.question } : q)),
      );
      selectQuestion({ ...activeQuestion, ...res.question });
      onNotify('Regenerated AI solution.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Regeneration failed.', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const handleGenerateDiagram = async () => {
    if (!activeQuestion) return;
    setDiagramBusy(true);
    try {
      const res = await generateQuestionDiagram<QuestionRecord>(activeQuestion.id, {
        customPrompt: diagramPrompt.trim() || undefined,
        visualMode: diagramMode,
      });
      setQuestions((prev) =>
        prev.map((q) => (q.id === res.question.id ? { ...q, ...res.question } : q)),
      );
      setAttachedDiagram(res.diagram);
      setDiagramPrompt('');
      onNotify(
        res.fallbackNotice
          ? `${res.diagram.caption} — ${res.fallbackNotice}`
          : `Generated ${res.diagram.source || 'visual'}: ${res.diagram.caption}`,
        'success',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to generate diagram.', 'error');
    } finally {
      setDiagramBusy(false);
    }
  };

  const handleRemoveDiagram = async () => {
    if (!activeQuestion) return;
    setDiagramBusy(true);
    try {
      const res = await deleteQuestionDiagram<QuestionRecord>(activeQuestion.id);
      setQuestions((prev) =>
        prev.map((q) => (q.id === res.question.id ? { ...q, ...res.question } : q)),
      );
      setAttachedDiagram(null);
      onNotify('Removed diagram from solution.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove diagram.', 'error');
    } finally {
      setDiagramBusy(false);
    }
  };

  const handleBulkReview = async (status: 'approved' | 'rejected') => {
    if (selectedIds.length === 0) return;
    try {
      const res = await apiFetch<{ updatedCount: number }>('/api/questions/bulk-review', {
        method: 'POST',
        body: JSON.stringify({ questionIds: selectedIds, reviewStatus: status }),
      });
      onNotify(`${res.updatedCount} question(s) marked ${status}.`, 'success');
      setSelectedIds([]);
      void loadQuestions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bulk update failed.', 'error');
    }
  };

  const loadRevisions = async (questionId: number) => {
    try {
      const res = await apiFetch<{ revisions: RevisionRecord[] }>(
        `/api/questions/${questionId}/revisions`,
      );
      setRevisions(res.revisions || []);
      setShowRevisions(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load revisions.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {mode === 'review' ? 'Question Review Center' : 'Centralized Question Bank'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            {mode === 'review'
              ? 'Compare original input side-by-side with AI solutions, edit safely, and approve for publishing.'
              : 'Search, filter, detect duplicates, and reuse verified MCQs across your organization.'}
          </p>
        </div>

        {canReview && selectedIds.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => void handleBulkReview('approved')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Bulk Approve
            </button>
            <button
              type="button"
              onClick={() => void handleBulkReview('rejected')}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              Bulk Reject
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search question text or topic..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>

        <select
          aria-label="Filter by subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
        >
          <option value="all">All Subjects</option>
          {[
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
          ].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          aria-label="Filter by difficulty"
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
        >
          <option value="all">All Difficulties</option>
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
        </select>

        <select
          aria-label="Filter by language"
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
        >
          <option value="all">All Languages</option>
          <option value="English">English</option>
          <option value="Hindi">Hindi</option>
          <option value="Bilingual">Bilingual</option>
        </select>

        <select
          aria-label="Filter by review status"
          value={reviewStatus}
          onChange={(e) => setReviewStatus(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
        >
          <option value="all">All Review Statuses</option>
          <option value="needs_review">Needs Review</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={onlyDuplicates}
            onChange={(e) => setOnlyDuplicates(e.target.checked)}
            className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
          />
          <span>Duplicates only</span>
        </label>

        {batchFilterId !== null && (
          <button
            type="button"
            onClick={() => setBatchFilterId(null)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-900/50 cursor-pointer"
          >
            <span>Filtered to Batch #{batchFilterId} · Show All</span>
          </button>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="xl:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Questions ({questions.length})
            </span>
            <button
              type="button"
              onClick={() => void loadQuestions()}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading questions...</div>
          ) : questions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No questions match your current filters.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[640px] overflow-y-auto">
              {questions.map((q) => {
                const isSelected = selectedIds.includes(q.id);
                const isActive = activeId === q.id;
                return (
                  <div
                    key={q.id}
                    className={`p-3.5 flex items-start gap-3 transition-colors ${
                      isActive ? 'bg-teal-50/70 dark:bg-teal-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    {canReview && (
                      <input
                        type="checkbox"
                        aria-label={`Select question ${q.originalNumber}`}
                        checked={isSelected}
                        onChange={(e) => {
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, q.id] : prev.filter((id) => id !== q.id),
                          );
                        }}
                        className="mt-1 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => selectQuestion(q)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          #{q.originalNumber} · {q.detectedSubject}
                        </span>
                        <span
                          className={`font-semibold capitalize ${
                            q.reviewStatus === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : q.reviewStatus === 'rejected'
                                ? 'text-red-600 dark:text-red-400'
                                : q.reviewStatus === 'needs_review'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500'
                          }`}
                        >
                          {q.reviewStatus.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="text-sm text-slate-900 dark:text-slate-100 line-clamp-2">
                        <MathText text={q.formattedText || q.originalText} />
                      </div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {q.detectedLanguage} · {q.difficulty}
                        {q.duplicateCount && q.duplicateCount > 1 ? ` · Duplicate (${q.duplicateCount}x)` : ''}
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Review & Comparison Editor */}
        <div className="xl:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          {!activeQuestion ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Select a question from the list to inspect, compare original vs AI output, or edit.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Question #{activeQuestion.originalNumber} — {activeQuestion.batchTitle || `Batch #${activeQuestion.batchId}`}
                  </h2>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {activeQuestion.detectedSubject} · {activeQuestion.topic} · {activeQuestion.difficulty}
                    {activeQuestion.sourcePage ? ` · Page ${activeQuestion.sourcePage}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadRevisions(activeQuestion.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>History</span>
                  </button>
                  {canReview && (
                    <button
                      type="button"
                      disabled={regenerating}
                      onClick={() => void handleRegenerate()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-300 dark:border-teal-800 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{regenerating ? 'Regenerating...' : 'Regenerate AI'}</span>
                    </button>
                  )}
                </div>
              </div>

              {activeQuestion.validationWarningsJson?.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                  {activeQuestion.validationWarningsJson.map((w, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Immutable Original Input Box */}
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Original Unmodified Input (Preserved)
                </div>
                <div className="text-sm text-slate-800 dark:text-slate-200">
                  <QuestionStemView text={activeQuestion.originalText} compact />
                </div>
              </div>

              {/* Editable Formatted Question */}
              <div>
                <label htmlFor="rev-qtext" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Formatted Question Text
                </label>
                <textarea
                  id="rev-qtext"
                  rows={3}
                  disabled={!canReview}
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
                {editText.includes('$') && (
                  <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                    Rendered: <MathText text={editText} />
                  </div>
                )}
              </div>

              {/* Options & Correct Answer Selection */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Options (Select Correct Answer)
                </div>
                {editOptions.map((opt, idx) => (
                  <div key={`${opt.key}-${idx}`} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correctOption"
                      aria-label={`Mark option ${opt.key} correct`}
                      disabled={!canReview}
                      checked={editCorrectOpt === opt.key}
                      onChange={() => setEditCorrectOpt(opt.key)}
                      className="text-teal-600 focus:ring-teal-600"
                    />
                    <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 w-7">
                      ({opt.key})
                    </span>
                    <input
                      type="text"
                      disabled={!canReview}
                      value={opt.text}
                      onChange={(e) =>
                        setEditOptions((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, text: e.target.value } : item)),
                        )
                      }
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                ))}
              </div>

              {/* Explanation */}
              <div>
                <label htmlFor="rev-exp" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  AI Solution / Explanation
                </label>
                <textarea
                  id="rev-exp"
                  rows={5}
                  disabled={!canReview}
                  value={editExplanation}
                  onChange={(e) => setEditExplanation(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 leading-relaxed"
                />
                {(editCorrectOpt || editExplanation.trim()) && (
                  <div className="mt-2 space-y-1.5">
                    {editCorrectOpt && (
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Answer: {editCorrectOpt}
                      </div>
                    )}
                    {editExplanation.trim() && (
                      <ExplanationView
                        text={upsertDiagramInExplanation(editExplanation, attachedDiagram)}
                        label="Solution:"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Solution Diagram / Picture Generator */}
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <ImageIcon className="w-4 h-4 text-[#0D9488]" />
                    <span>Solution Diagram / Picture (Word, PDF & HTML Ready)</span>
                  </div>
                  {attachedDiagram && canReview && (
                    <button
                      type="button"
                      disabled={diagramBusy}
                      onClick={() => void handleRemoveDiagram()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove Diagram</span>
                    </button>
                  )}
                </div>

                {!editExplanation.trim() && attachedDiagram && (
                  <ExplanationView
                    text={upsertDiagramInExplanation('', attachedDiagram)}
                    label="Attached Diagram"
                  />
                )}

                {canReview && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      aria-label="Solution visual style"
                      value={diagramMode}
                      onChange={(e) => setDiagramMode(e.target.value as SolutionVisualMode)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-900 dark:text-slate-100"
                    >
                      {VISUAL_MODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={diagramPrompt}
                      onChange={(e) => setDiagramPrompt(e.target.value)}
                      placeholder="Optional focus (e.g. plot y=x²-4, Parliament flowchart, volcano cross-section)..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={diagramBusy}
                      onClick={() => void handleGenerateDiagram()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {diagramBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {diagramBusy
                          ? 'Generating...'
                          : attachedDiagram
                            ? 'Regenerate Visual'
                            : 'Generate Diagram / Pic'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {activeQuestion.sourceReferencesJson?.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-semibold">Source References:</span>{' '}
                  {activeQuestion.sourceReferencesJson.join(' · ')}
                </div>
              )}

              {/* Reviewer Comment */}
              {canReview && (
                <div>
                  <label htmlFor="rev-comment" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Reviewer Comment / Audit Note
                  </label>
                  <input
                    id="rev-comment"
                    type="text"
                    value={editComment}
                    onChange={(e) => setEditComment(e.target.value)}
                    placeholder="Optional note for editorial log..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              {/* Action Buttons */}
              {canReview && (
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveReview('approved')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Approve Question</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveReview()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>Save Edits</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveReview('needs_review')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-xs font-semibold cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Flag Incorrect</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveReview('rejected')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                </div>
              )}

              {showRevisions && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Revision History ({revisions.length})
                  </h3>
                  {revisions.length === 0 ? (
                    <p className="text-xs text-slate-500">No edits recorded yet.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {revisions.map((r) => (
                        <div
                          key={r.id}
                          className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300"
                        >
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {r.editorName}
                          </span>{' '}
                          · {r.reason} · {new Date(r.createdAt).toLocaleString()}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
