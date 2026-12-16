import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FilePlus2,
  MonitorPlay,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { apiDownload, apiFetch } from '../../lib/api.ts';
import type {
  OnlineTestRecord,
  QuestionPaperRecord,
  StudioAnalyticsResponse,
  StudioBootstrapResponse,
  StudioExamTemplateItem,
  StudioPaperLayout,
  StudioPaperTheme,
  StudioQuestionItem,
  StudioSubView,
  TestAttemptRecord,
} from '../../types/studio.ts';
import {
  formatAnswerBadge,
  STUDIO_PAPER_LAYOUTS,
  STUDIO_PAPER_THEMES,
  STUDIO_QUESTION_TYPE_LABELS,
} from '../../utils/studioCatalog.ts';
import { MathText } from '../MathText.tsx';
import { ExplanationView } from '../ExplanationView.tsx';

interface TestsResultsAnalyticsViewProps {
  view: Exclude<StudioSubView, 'dashboard' | 'builder' | 'take-test'>;
  bootstrap: StudioBootstrapResponse;
  onBack: () => void;
  onOpenBuilder: (paperId?: number | null) => void;
  onCreatePaperFromQuestions: (questions: StudioQuestionItem[], title: string) => Promise<void>;
  onLaunchTest: (shareCode: string) => void;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const TestsResultsAnalyticsView: React.FC<TestsResultsAnalyticsViewProps> = ({
  view,
  bootstrap,
  onBack,
  onOpenBuilder,
  onCreatePaperFromQuestions,
  onLaunchTest,
  onRefresh,
  onNotify,
}) => {
  // Question Bank / PYQ Explorer state
  const [qbSearch, setQbSearch] = useState('');
  const [qbSubject, setQbSubject] = useState('');
  const [qbType, setQbType] = useState('');
  const [qbItems, setQbItems] = useState<Array<StudioQuestionItem & { bankId: string }>>([]);
  const [qbSelected, setQbSelected] = useState<Set<string>>(new Set());
  const [qbLoading, setQbLoading] = useState(false);

  // Answer Key & Export Style state
  const [akPaperId, setAkPaperId] = useState<number>(
    bootstrap.papers.find((p) => !p.isPreviousYear)?.id || bootstrap.papers[0]?.id || 0,
  );
  const [akPaperDetail, setAkPaperDetail] = useState<QuestionPaperRecord | null>(null);
  const [akFormat, setAkFormat] = useState<'pdf' | 'docx' | 'html' | 'txt'>('pdf');
  const [exportLayout, setExportLayout] = useState<StudioPaperLayout>('coaching_2col_banner');
  const [exportTheme, setExportTheme] = useState<StudioPaperTheme>('navy_crimson');

  // Online Test Quick Creator
  const [newTestPaperId, setNewTestPaperId] = useState<number>(
    bootstrap.papers.find((p) => !p.isPreviousYear && p.questionCount > 0)?.id || 0,
  );
  const [newTestTitle, setNewTestTitle] = useState('');
  const [newTestDuration, setNewTestDuration] = useState(60);

  // Student Results
  const [results, setResults] = useState<TestAttemptRecord[]>(bootstrap.attempts || []);
  const [selectedAttempt, setSelectedAttempt] = useState<TestAttemptRecord | null>(null);

  // Analytics
  const [analytics, setAnalytics] = useState<StudioAnalyticsResponse | null>(null);

  // Templates & Custom Categories Editor
  const [editingTemplate, setEditingTemplate] = useState<StudioExamTemplateItem | null>(null);
  const [customKind, setCustomKind] = useState<'exam' | 'subject'>('exam');
  const [customGroup, setCustomGroup] = useState<'school' | 'competitive' | 'custom'>('competitive');
  const [customName, setCustomName] = useState('');

  const loadBank = useCallback(async () => {
    setQbLoading(true);
    try {
      const qs = new URLSearchParams();
      if (qbSearch.trim()) qs.set('q', qbSearch.trim());
      if (qbSubject.trim()) qs.set('subject', qbSubject.trim());
      if (qbType) qs.set('questionType', qbType);
      if (view === 'pyqs') qs.set('pyqOnly', 'true');
      const res = await apiFetch<{ questions: Array<StudioQuestionItem & { bankId: string }> }>(
        `/api/studio/question-bank?${qs.toString()}`,
      );
      setQbItems(res.questions || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load questions.', 'error');
    } finally {
      setQbLoading(false);
    }
  }, [qbSearch, qbSubject, qbType, view, onNotify]);

  useEffect(() => {
    if (view === 'question-bank' || view === 'pyqs') {
      void loadBank();
    }
    if (view === 'student-results') {
      apiFetch<{ results: TestAttemptRecord[] }>('/api/studio/results')
        .then((r) => setResults(r.results || []))
        .catch(() => {});
    }
    if (view === 'analytics') {
      apiFetch<StudioAnalyticsResponse>('/api/studio/analytics')
        .then((r) => setAnalytics(r))
        .catch(() => {});
    }
  }, [view, loadBank]);

  useEffect(() => {
    if (view === 'answer-key' && akPaperId) {
      apiFetch<{ paper: QuestionPaperRecord }>(`/api/studio/papers/${akPaperId}`)
        .then((r) => setAkPaperDetail(r.paper))
        .catch(() => setAkPaperDetail(null));
    }
  }, [view, akPaperId]);

  const handleDuplicatePaper = async (id: number) => {
    try {
      await apiFetch(`/api/studio/papers/${id}/duplicate`, { method: 'POST' });
      onNotify('Paper duplicated into Drafts.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Duplicate failed.', 'error');
    }
  };

  const handleDeletePaper = async (id: number) => {
    try {
      await apiFetch(`/api/studio/papers/${id}`, { method: 'DELETE' });
      onNotify('Paper deleted.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleCreateTestFromPaper = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTestPaperId) {
      onNotify('Select a saved question paper with questions.', 'error');
      return;
    }
    const targetPaper = bootstrap.papers.find((p) => p.id === newTestPaperId);
    try {
      const res = await apiFetch<{ test: OnlineTestRecord }>('/api/studio/tests', {
        method: 'POST',
        body: JSON.stringify({
          paperId: newTestPaperId,
          title: newTestTitle.trim() || targetPaper?.title || 'Online Test',
          durationMinutes: newTestDuration,
          status: 'published',
        }),
      });
      setNewTestTitle('');
      onNotify(`Published test (${res.test.shareCode}).`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to publish test.', 'error');
    }
  };

  const handleToggleTestStatus = async (t: OnlineTestRecord) => {
    const nextStatus = t.status === 'published' ? 'closed' : 'published';
    try {
      await apiFetch(`/api/studio/tests/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify(`Test marked ${nextStatus}.`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleDeleteTest = async (id: number) => {
    try {
      await apiFetch(`/api/studio/tests/${id}`, { method: 'DELETE' });
      onNotify('Online test removed.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTemplate) return;
    try {
      if (editingTemplate.id) {
        await apiFetch(`/api/studio/templates/${editingTemplate.id}`, {
          method: 'PATCH',
          body: JSON.stringify(editingTemplate),
        });
      } else {
        await apiFetch('/api/studio/templates', {
          method: 'POST',
          body: JSON.stringify(editingTemplate),
        });
      }
      setEditingTemplate(null);
      onNotify('Exam template saved.');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save template.', 'error');
    }
  };

  const handleAddCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    try {
      await apiFetch('/api/studio/categories', {
        method: 'POST',
        body: JSON.stringify({
          kind: customKind,
          categoryGroup: customGroup,
          name: customName.trim(),
        }),
      });
      setCustomName('');
      onNotify(`Added custom ${customKind}.`);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add custom category.', 'error');
    }
  };

  const viewTitles: Record<typeof view, string> = {
    'question-bank': 'Studio Question Bank',
    pyqs: 'Previous Year Questions Archive',
    'saved-papers': 'Saved Question Papers',
    'draft-papers': 'Draft Question Papers',
    'published-tests': 'Online Tests & Shareable CBT Links',
    'student-results': 'Student Results & Attempts',
    'answer-key': 'Answer Key & Solution Generator',
    templates: 'Editable Exam Templates & Custom Categories',
    analytics: 'Examination Analytics',
  };

  const filteredPapers = bootstrap.papers.filter((p) => {
    if (p.isPreviousYear) return false;
    if (view === 'draft-papers') return p.status === 'draft';
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Studio Dashboard</span>
          </button>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">{viewTitles[view]}</h2>
        </div>

        <button
          type="button"
          onClick={() => onOpenBuilder(null)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          <span>New Question Paper</span>
        </button>
      </div>

      {/* 1. QUESTION BANK & PYQS */}
      {(view === 'question-bank' || view === 'pyqs') && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={qbSearch}
                onChange={(e) => setQbSearch(e.target.value)}
                placeholder="Search question statement, topic, exam tag..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <input
              type="text"
              value={qbSubject}
              onChange={(e) => setQbSubject(e.target.value)}
              placeholder="Filter subject..."
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <select
              value={qbType}
              onChange={(e) => setQbType(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            >
              <option value="">All Question Types</option>
              {Object.entries(STUDIO_QUESTION_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            {qbSelected.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  const chosen = qbItems.filter((item) => qbSelected.has(item.bankId));
                  void onCreatePaperFromQuestions(
                    chosen,
                    view === 'pyqs' ? 'PYQ Practice Paper' : 'Selected Bank Question Paper',
                  );
                }}
                className="px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                Create Paper from {qbSelected.size} Selected
              </button>
            )}
          </div>

          {qbLoading ? (
            <div className="p-8 text-center text-xs text-slate-500">Loading questions...</div>
          ) : qbItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
              No questions matched your filters.
            </div>
          ) : (
            <div className="space-y-3">
              {qbItems.map((q) => {
                const checked = qbSelected.has(q.bankId);
                return (
                  <div
                    key={q.bankId}
                    className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setQbSelected((prev) => {
                              const next = new Set(prev);
                              if (next.has(q.bankId)) next.delete(q.bankId);
                              else next.add(q.bankId);
                              return next;
                            })
                          }
                          className="mt-1"
                        />
                        <div className="space-y-1 flex-1">
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {q.subject} · {STUDIO_QUESTION_TYPE_LABELS[q.questionType] || q.questionType} ·{' '}
                            {q.difficulty} {q.pyqExamTag ? `· ${q.pyqExamTag}` : ''}
                          </div>
                          <div className="text-sm font-medium text-slate-900 dark:text-white">
                            <MathText text={q.questionText} />
                          </div>
                        </div>
                      </label>
                    </div>
                    {q.options.length > 0 && (
                      <div className="pl-6 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                        {q.options.map((o) => (
                          <div
                            key={o.key}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40"
                          >
                            <strong>({o.key})</strong> <MathText text={o.text} />
                          </div>
                        ))}
                      </div>
                    )}
                    {q.correctAnswer && (
                      <div className="pl-6 text-xs font-bold text-slate-900 dark:text-white">
                        Answer: {formatAnswerBadge(q.correctAnswer)}
                      </div>
                    )}
                    {q.explanation && (
                      <div className="pl-6">
                        <ExplanationView text={q.explanation} label="Solution:" />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. SAVED & DRAFT PAPERS */}
      {(view === 'saved-papers' || view === 'draft-papers') && (
        <div className="space-y-3">
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Export Question Paper Type
              </label>
              <select
                value={exportLayout}
                onChange={(e) => setExportLayout(e.target.value as StudioPaperLayout)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                {STUDIO_PAPER_LAYOUTS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.columns})
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-[200px]">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Color Theme
              </label>
              <select
                value={exportTheme}
                onChange={(e) => setExportTheme(e.target.value as StudioPaperTheme)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                {STUDIO_PAPER_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            {filteredPapers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No {view === 'draft-papers' ? 'draft' : 'saved'} question papers found.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredPapers.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {p.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {p.paperCode} · {p.examName} ({p.boardOrClass}) · {p.questionCount} Qs ·{' '}
                        {p.totalMarks} Marks · {p.status}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenBuilder(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Open Studio</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void apiDownload(
                            `/api/studio/papers/${p.id}/export`,
                            {
                              format: 'pdf',
                              mode: 'paper_only',
                              paperLayout: exportLayout,
                              paperTheme: exportTheme,
                              includeWatermark: true,
                            },
                            `${p.paperCode}-${exportLayout}.pdf`,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void apiDownload(
                            `/api/studio/papers/${p.id}/export`,
                            {
                              format: 'docx',
                              mode: 'paper_only',
                              paperLayout: exportLayout,
                              paperTheme: exportTheme,
                              includeWatermark: true,
                            },
                            `${p.paperCode}-${exportLayout}.docx`,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>DOCX</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicatePaper(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Duplicate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePaper(p.id)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 cursor-pointer"
                        title="Delete paper"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. PUBLISHED ONLINE TESTS */}
      {view === 'published-tests' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateTestFromPaper}
            className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-semibold mb-1">Select Saved Paper</label>
              <select
                value={newTestPaperId}
                onChange={(e) => setNewTestPaperId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value={0}>Choose a paper...</option>
                {bootstrap.papers
                  .filter((p) => p.questionCount > 0)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.questionCount} Qs)
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Online Test Title</label>
              <input
                type="text"
                value={newTestTitle}
                onChange={(e) => setNewTestTitle(e.target.value)}
                placeholder="e.g. Sunday Mock Test #1"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Duration (Mins)</label>
              <input
                type="number"
                min={1}
                value={newTestDuration}
                onChange={(e) => setNewTestDuration(Number(e.target.value) || 60)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs tabular-nums"
              />
            </div>
            <button
              type="submit"
              className="py-2 px-4 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              Publish Online Test
            </button>
          </form>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800">
            {bootstrap.tests.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No online tests created yet. Select any saved paper above to publish a live student test link.
              </div>
            ) : (
              bootstrap.tests.map((t) => {
                const shareUrl = `${window.location.origin}/?test=${t.shareCode}`;
                return (
                  <div key={t.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {t.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        Code: <span className="font-mono font-bold">{t.shareCode}</span> · Status:{' '}
                        <strong>{t.status}</strong> · {t.durationMinutes} min · {t.attemptCount}{' '}
                        attempts · Avg {t.avgScorePercent}%
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(shareUrl);
                          onNotify('Student test link copied.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onLaunchTest(t.shareCode)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                      >
                        <MonitorPlay className="w-3.5 h-3.5" />
                        <span>Launch CBT</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleTestStatus(t)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        {t.status === 'published' ? 'Close Test' : 'Reopen'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTest(t.id)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 4. STUDENT RESULTS */}
      {view === 'student-results' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          {results.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No student test submissions recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Student</th>
                    <th className="px-4 py-3 font-semibold">Test</th>
                    <th className="px-4 py-3 font-semibold">Score</th>
                    <th className="px-4 py-3 font-semibold">%</th>
                    <th className="px-4 py-3 font-semibold">Correct / Wrong</th>
                    <th className="px-4 py-3 font-semibold">Result</th>
                    <th className="px-4 py-3 font-semibold text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {results.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {r.studentName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.studentRollNo || r.studentEmail || 'Candidate'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {r.testTitle || 'Online Test'}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {r.scoreObtained} / {r.maxScore}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold tabular-nums">{r.percentage}%</td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {r.correctCount} / {r.wrongCount}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`font-bold ${
                            r.passed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {r.passed ? 'Passed' : 'Not Passed'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedAttempt(r)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {selectedAttempt && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
            >
              <div className="w-full max-w-2xl max-h-[80vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      {selectedAttempt.studentName} — {selectedAttempt.testTitle}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      Score: {selectedAttempt.scoreObtained}/{selectedAttempt.maxScore} (
                      {selectedAttempt.percentage}%)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedAttempt(null)}
                    className="text-xs font-semibold text-slate-500 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {(selectedAttempt.questionResultsJson || []).map((qr, idx) => (
                  <div
                    key={qr.questionId}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between gap-2"
                  >
                    <div>
                      <strong>Q{idx + 1}</strong> · Given:{' '}
                      <strong>{qr.given ? formatAnswerBadge(qr.given) : 'Blank'}</strong> ·
                      Expected: <strong>{formatAnswerBadge(qr.expected)}</strong>
                    </div>
                    <span
                      className={`font-bold tabular-nums ${
                        qr.isCorrect ? 'text-emerald-600' : 'text-red-600'
                      }`}
                    >
                      {qr.marksAwarded >= 0 ? `+${qr.marksAwarded}` : qr.marksAwarded}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. ANSWER KEY GENERATOR */}
      {view === 'answer-key' && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-semibold mb-1">Select Question Paper</label>
              <select
                value={akPaperId}
                onChange={(e) => setAkPaperId(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                {bootstrap.papers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.questionCount} Qs)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Paper Style</label>
              <select
                value={exportLayout}
                onChange={(e) => setExportLayout(e.target.value as StudioPaperLayout)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                {STUDIO_PAPER_LAYOUTS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Theme</label>
              <select
                value={exportTheme}
                onChange={(e) => setExportTheme(e.target.value as StudioPaperTheme)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                {STUDIO_PAPER_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name.split(' (')[0]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Format</label>
              <select
                value={akFormat}
                onChange={(e) => setAkFormat(e.target.value as typeof akFormat)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value="pdf">PDF</option>
                <option value="docx">DOCX</option>
                <option value="html">HTML</option>
                <option value="txt">TXT</option>
              </select>
            </div>
            <button
              type="button"
              disabled={!akPaperId}
              onClick={() =>
                void apiDownload(
                  `/api/studio/papers/${akPaperId}/export`,
                  {
                    format: akFormat,
                    mode: 'answer_key_only',
                    paperLayout: exportLayout,
                    paperTheme: exportTheme,
                    includeWatermark: true,
                  },
                  `answer-key-${akPaperId}-${exportLayout}.${akFormat}`,
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Answer Key & Solutions</span>
            </button>
          </div>

          {akPaperDetail && (
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Answer Key Preview — {akPaperDetail.title}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {(akPaperDetail.questions || []).map((q, idx) => (
                  <div
                    key={idx}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-xs font-mono"
                  >
                    <span className="text-slate-500 mr-2">Q{idx + 1}.</span>
                    <strong className="text-slate-900 dark:text-white">
                      {formatAnswerBadge(q.correctAnswer)}
                    </strong>
                  </div>
                ))}
              </div>
              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                {(akPaperDetail.questions || []).map((q, idx) => (
                  <div key={idx} className="space-y-1.5 text-xs">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Q{idx + 1}. Answer: {formatAnswerBadge(q.correctAnswer)}
                    </div>
                    {q.explanation && <ExplanationView text={q.explanation} label="Solution:" />}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. EDITABLE EXAM TEMPLATES & CUSTOM CATEGORIES */}
      {view === 'templates' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {bootstrap.templates.map((t) => (
              <div
                key={t.id}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">{t.name}</div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {t.examName} · {t.durationMinutes} mins · {t.totalMarks} marks · Negative{' '}
                      {t.negativeMarking}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingTemplate(t)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  Sections: {t.sections.map((s) => `${s.name} (${s.questionCount} Qs)`).join(' · ')}
                </div>
              </div>
            ))}
          </div>

          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Custom Exam & Subject Categories
              </h3>
              <button
                type="button"
                onClick={() =>
                  setEditingTemplate({
                    name: 'New Custom Exam Template',
                    examCategory: 'custom',
                    examName: 'Custom Exam',
                    durationMinutes: 90,
                    totalMarks: 100,
                    negativeMarking: 0,
                    headerTitle: 'Assessment Paper',
                    instituteName: 'Earthpuls Academy',
                    instructions: ['Read all questions carefully.'],
                    sections: [
                      {
                        id: 'sec-1',
                        name: 'Section A',
                        questionType: 'single_mcq',
                        questionCount: 50,
                        marksPerQuestion: 2,
                        negativeMarks: 0,
                      },
                    ],
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Exam Template</span>
              </button>
            </div>

            <form onSubmit={handleAddCustomCategory} className="flex flex-wrap items-end gap-2">
              <select
                value={customKind}
                onChange={(e) => setCustomKind(e.target.value as 'exam' | 'subject')}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value="exam">Custom Exam / Board</option>
                <option value="subject">Custom Subject</option>
              </select>
              <select
                value={customGroup}
                onChange={(e) =>
                  setCustomGroup(e.target.value as 'school' | 'competitive' | 'custom')
                }
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                <option value="competitive">Competitive</option>
                <option value="school">School</option>
                <option value="custom">Custom</option>
              </select>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="e.g. JPSC Prelims or Robotics"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
              >
                Add Category
              </button>
            </form>

            {bootstrap.customCategories.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {bootstrap.customCategories.map((c) => (
                  <div
                    key={c.id}
                    className="inline-flex items-center gap-2 px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <span>
                      <strong>{c.kind}:</strong> {c.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void apiFetch(`/api/studio/categories/${c.id}`, { method: 'DELETE' }).then(
                          onRefresh,
                        )
                      }
                      className="text-red-500 cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {editingTemplate && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
            >
              <form
                onSubmit={handleSaveTemplate}
                className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Edit Exam Template
                </h3>
                <input
                  type="text"
                  required
                  value={editingTemplate.name}
                  onChange={(e) =>
                    setEditingTemplate({ ...editingTemplate, name: e.target.value })
                  }
                  placeholder="Template Name"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={editingTemplate.examName}
                    onChange={(e) =>
                      setEditingTemplate({ ...editingTemplate, examName: e.target.value })
                    }
                    placeholder="Exam Name"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                  <input
                    type="text"
                    value={editingTemplate.instituteName}
                    onChange={(e) =>
                      setEditingTemplate({ ...editingTemplate, instituteName: e.target.value })
                    }
                    placeholder="Institute Name"
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold">Duration (Min)</label>
                    <input
                      type="number"
                      value={editingTemplate.durationMinutes}
                      onChange={(e) =>
                        setEditingTemplate({
                          ...editingTemplate,
                          durationMinutes: Number(e.target.value) || 60,
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold">Total Marks</label>
                    <input
                      type="number"
                      value={editingTemplate.totalMarks}
                      onChange={(e) =>
                        setEditingTemplate({
                          ...editingTemplate,
                          totalMarks: Number(e.target.value) || 100,
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold">Negative Mark</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editingTemplate.negativeMarking}
                      onChange={(e) =>
                        setEditingTemplate({
                          ...editingTemplate,
                          negativeMarking: Number(e.target.value) || 0,
                        })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingTemplate(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                  >
                    Save Template
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* 7. EXAMINATION ANALYTICS */}
      {view === 'analytics' && (
        <div className="space-y-5">
          {analytics && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[
                  { label: 'Total Papers', value: analytics.summary.totalPapers },
                  { label: 'Studio Questions', value: analytics.summary.totalStudioQuestions },
                  { label: 'Total Attempts', value: analytics.summary.totalAttempts },
                  { label: 'Pass Rate', value: `${analytics.summary.passRate}%` },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <div className="text-xs text-slate-500">{stat.label}</div>
                    <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                    Subject Question Coverage
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.subjectBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#0D9488" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                    Student Score Distribution
                  </h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.scoreDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="range" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#0f766e" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

void Check;
void ExternalLink;
