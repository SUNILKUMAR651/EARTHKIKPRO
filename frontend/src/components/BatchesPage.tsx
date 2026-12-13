import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Copy, PlusCircle, RotateCcw, Search, Trash2, Edit3, Eye } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { BatchRecord, PageId } from '../types/app.ts';

interface BatchesPageProps {
  onNavigate: (page: PageId, batchId?: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const BatchesPage: React.FC<BatchesPageProps> = ({ onNavigate, onNotify }) => {
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState('');

  const loadBatches = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: '12',
        archived: String(archived),
      });
      if (search.trim()) qs.set('search', search.trim());
      if (status !== 'all') qs.set('status', status);
      const res = await apiFetch<{
        batches: BatchRecord[];
        pagination: { totalPages: number };
      }>(`/api/batches?${qs.toString()}`);
      setBatches(res.batches || []);
      setTotalPages(res.pagination?.totalPages ?? 1);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load batches.', 'error');
    } finally {
      setLoading(false);
    }
  }, [page, archived, search, status, onNotify]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  const handleRename = async (id: number) => {
    if (!renameText.trim()) return;
    try {
      await apiFetch(`/api/batches/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: renameText.trim() }),
      });
      setRenamingId(null);
      onNotify('Batch renamed.', 'success');
      void loadBatches();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rename failed.', 'error');
    }
  };

  const handleArchiveToggle = async (batch: BatchRecord) => {
    try {
      await apiFetch(`/api/batches/${batch.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: !batch.isArchived }),
      });
      onNotify(batch.isArchived ? 'Batch restored.' : 'Batch archived.', 'success');
      void loadBatches();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleDuplicate = async (id: number) => {
    try {
      await apiFetch(`/api/batches/${id}/duplicate`, { method: 'POST' });
      onNotify('Batch duplicated.', 'success');
      void loadBatches();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Duplicate failed.', 'error');
    }
  };

  const handleDelete = async (batch: BatchRecord) => {
    try {
      await apiFetch(`/api/batches/${batch.id}`, { method: 'DELETE' });
      onNotify(`Deleted "${batch.title}".`, 'success');
      void loadBatches();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleRetryFailed = async (id: number) => {
    try {
      await apiFetch(`/api/batches/${id}/retry-failed`, { method: 'POST' });
      onNotify('Retrying failed questions.', 'success');
      onNavigate('batch-monitor', id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Retry failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            All Batches
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Search, filter, monitor, duplicate, archive, or retry MCQ processing batches.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('new-batch')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-semibold cursor-pointer self-start"
        >
          <PlusCircle className="w-4 h-4" />
          <span>Create New Batch</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search batches by title..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>

        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
        >
          <option value="all">All Statuses</option>
          <option value="processing">Processing</option>
          <option value="completed">Completed</option>
          <option value="partial">Partial</option>
          <option value="failed">Failed</option>
          <option value="paused">Paused</option>
          <option value="pending">Draft / Pending</option>
        </select>

        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => {
              setArchived(false);
              setPage(1);
            }}
            className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
              !archived
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => {
              setArchived(true);
              setPage(1);
            }}
            className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
              archived
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Archived
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading batches...</div>
        ) : batches.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No {archived ? 'archived' : ''} batches match your filters.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                  <th className="py-3 px-4">Batch Name</th>
                  <th className="py-3 px-4">Created By</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Done / Failed / Review</th>
                  <th className="py-3 px-4">AI Model</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      {renamingId === b.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            className="px-2 py-1 text-xs rounded border border-teal-500 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRename(b.id)}
                            className="px-2 py-1 text-xs rounded bg-[#0D9488] text-white cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div>
                          <button
                            type="button"
                            onClick={() => onNavigate('batch-monitor', b.id)}
                            className="font-semibold text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 text-left cursor-pointer"
                          >
                            {b.title}
                          </button>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {b.subject} · {new Date(b.createdAt).toLocaleString()}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                      {b.createdByName || 'Member'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {b.totalQuestions}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                      <span className="text-emerald-700 dark:text-emerald-400">{b.completedQuestions}</span> /{' '}
                      <span className="text-red-600 dark:text-red-400">{b.failedQuestions}</span> /{' '}
                      <span className="text-amber-600 dark:text-amber-400">{b.reviewQuestions}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">
                      {b.aiModel}
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-xs font-semibold capitalize text-slate-800 dark:text-slate-200">
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title="Open Monitor"
                          aria-label={`Open monitor for ${b.title}`}
                          onClick={() => onNavigate('batch-monitor', b.id)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-teal-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {b.failedQuestions > 0 && (
                          <button
                            type="button"
                            title="Retry Failed"
                            aria-label={`Retry failed for ${b.title}`}
                            onClick={() => void handleRetryFailed(b.id)}
                            className="p-1.5 rounded-md text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Rename"
                          aria-label={`Rename ${b.title}`}
                          onClick={() => {
                            setRenamingId(b.id);
                            setRenameText(b.title);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Duplicate"
                          aria-label={`Duplicate ${b.title}`}
                          onClick={() => void handleDuplicate(b.id)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title={b.isArchived ? 'Restore' : 'Archive'}
                          aria-label={b.isArchived ? `Restore ${b.title}` : `Archive ${b.title}`}
                          onClick={() => void handleArchiveToggle(b)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Archive className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Delete"
                          aria-label={`Delete ${b.title}`}
                          onClick={() => void handleDelete(b)}
                          className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
