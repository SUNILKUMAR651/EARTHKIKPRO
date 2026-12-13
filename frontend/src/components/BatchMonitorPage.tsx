import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  Download,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Zap,
} from 'lucide-react';
import { apiDownload, apiFetch, buildApiUrl, getActiveBearerToken } from '../lib/api.ts';
import { recordExportToFirestore, syncBatchSummaryToFirestore } from '../lib/firestoreSync.ts';
import { estimateBatchThroughput } from '../utils/mcqParser.ts';
import { MathText } from './MathText.tsx';
import type { BatchRecord, PageId, QuestionRecord } from '../types/app.ts';

interface BatchMonitorPageProps {
  batchId: number;
  onNavigate: (page: PageId, batchId?: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const BatchMonitorPage: React.FC<BatchMonitorPageProps> = ({
  batchId,
  onNavigate,
  onNotify,
}) => {
  const [batch, setBatch] = useState<BatchRecord | null>(null);
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastSyncedKeyRef = useRef<string>('');

  const loadBatch = useCallback(async () => {
    try {
      const res = await apiFetch<{ batch: BatchRecord; questions: QuestionRecord[] }>(
        `/api/batches/${batchId}`,
      );
      setBatch(res.batch);
      setQuestions(res.questions || []);
      setError(null);
      if (res.batch) {
        const syncKey = `${res.batch.id}:${res.batch.status}:${res.batch.completedQuestions}:${res.batch.failedQuestions}`;
        if (syncKey !== lastSyncedKeyRef.current) {
          lastSyncedKeyRef.current = syncKey;
          void syncBatchSummaryToFirestore(res.batch);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load batch details.');
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    void loadBatch();
  }, [loadBatch]);

  // Real-time updates via SSE + polling fallback while active
  useEffect(() => {
    let eventSource: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    const connect = async () => {
      const token = await getActiveBearerToken();
      if (cancelled) return;
      try {
        const streamUrl = buildApiUrl(
          token
            ? `/api/batches/${batchId}/stream?token=${encodeURIComponent(token)}`
            : `/api/batches/${batchId}/stream`,
        );
        eventSource = new EventSource(streamUrl, { withCredentials: true });
        eventSource.onmessage = () => {
          void loadBatch();
        };
      } catch {
        // Polling fallback handles updates reliably
      }
    };

    void connect();
    pollTimer = setInterval(() => {
      if (batch && ['queued', 'processing', 'paused'].includes(batch.status)) {
        void loadBatch();
      }
    }, 1500);

    return () => {
      cancelled = true;
      eventSource?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [batchId, batch?.status, loadBatch]);

  const runAction = async (action: 'start' | 'pause' | 'resume' | 'cancel' | 'retry-failed' | 'turbo') => {
    setBusyAction(action);
    try {
      await apiFetch(`/api/batches/${batchId}/${action}`, { method: 'POST' });
      onNotify(
        action === 'turbo'
          ? 'Turbo Mode enabled — switched to fast 10-question parallel chunks.'
          : `Batch action "${action}" applied.`,
        'success',
      );
      await loadBatch();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const quickExport = async (format: 'pdf' | 'docx' | 'xlsx' | 'json') => {
    if (!batch) return;
    setBusyAction(`export-${format}`);
    try {
      await apiDownload(
        '/api/exports/generate',
        {
          batchId: batch.id,
          format,
          title: batch.title,
          includeAnswers: true,
          includeExplanations: true,
          separateAnswerKey: false,
          numberingMode: 'original',
          headerText: batch.title,
          footerText: 'Exported from Earthpuls',
          watermarkText: 'Earthpuls',
          showPageNumbers: true,
        },
        `batch-${batch.id}.${format}`,
      );
      void recordExportToFirestore({
        batchId: batch.id,
        title: batch.title,
        format,
        questionCount: batch.completedQuestions || batch.totalQuestions,
      });
      onNotify(`Downloaded ${format.toUpperCase()} export.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !batch) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 w-64 bg-slate-200 dark:bg-slate-800 rounded" />
        <div className="h-32 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !batch) {
    return (
      <div className="p-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
        {error || 'Batch not found.'}
      </div>
    );
  }

  const pendingCount = questions.filter((q) =>
    ['pending', 'queued', 'processing', 'retrying'].includes(q.processingStatus),
  ).length;
  const processedCount = batch.completedQuestions + batch.failedQuestions;
  const progressPct =
    batch.totalQuestions > 0 ? Math.round((processedCount / batch.totalQuestions) * 100) : 0;

  const { speedPerMin, estRemainingSec } = estimateBatchThroughput({
    processedCount,
    pendingCount,
    avgProcessingMs: batch.avgProcessingMs,
    startedAt: batch.startedAt,
    completedAt: batch.completedAt,
  });

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col xl:flex-row xl:items-end xl:justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('batches')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to All Batches</span>
          </button>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {batch.title}
          </h1>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-2">
            <span>{batch.subject}</span>
            <span aria-hidden="true">·</span>
            <span>{batch.solutionLength}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{batch.aiProvider}/{batch.aiModel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold capitalize text-teal-700 dark:text-teal-400">
              Status: {batch.status}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {pendingCount > 0 && batch.aiModel !== 'gemini-3.5-flash-lite' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('turbo')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{busyAction === 'turbo' ? 'Boosting...' : 'Turbo Boost'}</span>
            </button>
          )}
          {batch.status === 'pending' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('start')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Processing</span>
            </button>
          )}
          {batch.status === 'processing' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('pause')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold cursor-pointer"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
          )}
          {batch.status === 'paused' && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('resume')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>
          )}
          {['queued', 'processing', 'paused'].includes(batch.status) && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('cancel')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          )}
          {batch.failedQuestions > 0 && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void runAction('retry-failed')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry Failed ({batch.failedQuestions})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('review-center', batch.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Review Results</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || batch.completedQuestions === 0}
            onClick={() => void quickExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{busyAction === 'export-pdf' ? 'Generating PDF...' : 'Export PDF'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || batch.completedQuestions === 0}
            onClick={() => void quickExport('docx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>DOCX</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || batch.completedQuestions === 0}
            onClick={() => void quickExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Live Progress Summary Panel */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        <div>
          <div className="flex items-center justify-between text-sm mb-2">
            <span className="font-semibold text-slate-900 dark:text-white">
              Overall Progress
            </span>
            <span className="font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400">
              {progressPct}% ({processedCount}/{batch.totalQuestions})
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#0D9488] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {[
            { label: 'Completed', value: String(batch.completedQuestions), tone: 'text-emerald-700 dark:text-emerald-400' },
            { label: 'Failed', value: String(batch.failedQuestions), tone: batch.failedQuestions > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-white' },
            { label: 'Pending', value: String(pendingCount), tone: 'text-slate-900 dark:text-white' },
            { label: 'Needs Review', value: String(batch.reviewQuestions), tone: batch.reviewQuestions > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white' },
            { label: 'Speed', value: speedPerMin > 0 ? `${speedPerMin}/min` : '—', tone: 'text-slate-900 dark:text-white' },
            { label: 'Est. Remaining', value: estRemainingSec > 0 ? `~${estRemainingSec}s` : '—', tone: 'text-slate-900 dark:text-white' },
            { label: 'Est. Cost / Retries', value: `$${batch.estimatedCostUsd.toFixed(4)} · ${batch.retryCount}r`, tone: 'text-slate-900 dark:text-white' },
          ].map((m) => (
            <div key={m.label}>
              <div className="text-xs text-slate-500 dark:text-slate-400">{m.label}</div>
              <div className={`mt-0.5 text-base font-bold font-mono tabular-nums ${m.tone}`}>
                {m.value}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Per-Question Live Status List */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Question Processing Queue ({questions.length})
          </h2>
          <button
            type="button"
            onClick={() => void loadBatch()}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sync</span>
          </button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {questions.map((q) => {
            const isOpen = expandedId === q.id;
            return (
              <div key={q.id} className="p-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : q.id)}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        #{q.originalNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{q.detectedLanguage}</span>
                      <span aria-hidden="true">·</span>
                      <span>{q.difficulty}</span>
                      {q.processingTimeMs > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {(q.processingTimeMs / 1000).toFixed(2)}s
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      <MathText text={q.formattedText || q.originalText} />
                    </div>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    {q.correctOption && (
                      <span className="text-xs font-mono font-semibold text-teal-700 dark:text-teal-400">
                        Ans: ({q.correctOption})
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold capitalize ${
                        q.processingStatus === 'completed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : q.processingStatus === 'failed'
                            ? 'text-red-600 dark:text-red-400'
                            : q.processingStatus === 'needs_review'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-teal-700 dark:text-teal-400'
                      }`}
                    >
                      {q.processingStatus === 'completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {q.processingStatus === 'failed' && <AlertCircle className="w-3.5 h-3.5" />}
                      <span>{q.processingStatus.replace('_', ' ')}</span>
                    </span>
                  </div>
                </div>

                {q.lastError && (
                  <div className="mt-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    Error: {q.lastError}
                  </div>
                )}

                {isOpen && (
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-sm">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(q.formattedOptionsJson?.length ? q.formattedOptionsJson : q.originalOptionsJson).map(
                        (opt) => (
                          <div
                            key={opt.key}
                            className={`px-3 py-2 rounded-lg border text-xs ${
                              opt.key === q.correctOption
                                ? 'border-teal-500/60 bg-teal-50/70 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200 font-medium'
                                : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span className="font-mono font-semibold mr-1.5">({opt.key})</span>
                            <MathText text={opt.text} />
                          </div>
                        ),
                      )}
                    </div>

                    {q.explanation && (
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                          Explanation
                        </div>
                        <MathText text={q.explanation} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
