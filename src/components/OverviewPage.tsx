import React, { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, PlusCircle, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AnalyticsResponse, PageId } from '../types/app.ts';

interface OverviewPageProps {
  mode?: 'overview' | 'analytics';
  onNavigate: (page: PageId, batchId?: number) => void;
}

const DATE_RANGES = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
  { id: 'custom', label: 'Custom' },
] as const;

export const OverviewPage: React.FC<OverviewPageProps> = ({ mode = 'overview', onNavigate }) => {
  const [range, setRange] = useState<string>('30d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom' && customFrom) qs.set('from', customFrom);
      if (range === 'custom' && customTo) qs.set('to', customTo);
      const res = await apiFetch<AnalyticsResponse>(`/api/dashboard/analytics?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [range, customFrom, customTo]);

  useEffect(() => {
    if (range !== 'custom' || customFrom) {
      void loadAnalytics();
    }
  }, [loadAnalytics, range, customFrom]);

  const kpis = data?.kpis;

  return (
    <div className="space-y-6">
      {/* Header & Date Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            {mode === 'analytics' ? 'Usage & Performance Analytics' : 'Workspace Overview'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Live database-backed processing throughput, accuracy, and API consumption.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <div className="flex flex-wrap items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 max-w-full">
            {DATE_RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRange(item.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  range === item.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            aria-label="Refresh analytics"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {range === 'custom' && (
        <div className="flex flex-wrap items-end gap-3 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div>
            <label htmlFor="analytics-from" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              From Date
            </label>
            <input
              id="analytics-from"
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="analytics-to" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              To Date
            </label>
            <input
              id="analytics-to"
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            Apply Range
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Primary KPI Grid — Flat single-elevation hairline surfaces */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {loading && !kpis
          ? Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 animate-pulse"
              >
                <div className="h-3 w-24 bg-slate-200 dark:bg-slate-800 rounded mb-3" />
                <div className="h-7 w-16 bg-slate-200 dark:bg-slate-800 rounded" />
              </div>
            ))
          : [
              {
                label: 'Questions Processed',
                value: (kpis?.totalQuestions ?? 0).toLocaleString(),
                sub: `${(kpis?.completedQuestions ?? 0).toLocaleString()} completed · ${kpis?.failedQuestions ?? 0} failed`,
              },
              {
                label: 'Awaiting Review',
                value: (kpis?.awaitingReview ?? 0).toLocaleString(),
                sub: `${kpis?.successRate ?? 0}% completion accuracy`,
              },
              {
                label: 'Total Batches',
                value: (kpis?.totalBatches ?? 0).toLocaleString(),
                sub: `${kpis?.activeBatches ?? 0} active in queue`,
              },
              {
                label: 'Avg Processing Time',
                value: kpis?.avgProcessingMs ? `${(kpis.avgProcessingMs / 1000).toFixed(2)}s` : '—',
                sub: 'Per question AI turnaround',
              },
              {
                label: 'API Requests',
                value: (kpis?.totalApiRequests ?? 0).toLocaleString(),
                sub: `${(kpis?.totalTokens ?? 0).toLocaleString()} tokens consumed`,
              },
              {
                label: 'Estimated API Cost',
                value: `$${(kpis?.estimatedApiCost ?? 0).toFixed(4)}`,
                sub: 'Calculated from actual token logs',
              },
              {
                label: 'Success Rate',
                value: `${kpis?.successRate ?? 0}%`,
                sub: 'Completed vs total attempted',
              },
              {
                label: 'Active Team Members',
                value: String(kpis?.activeTeamMembers ?? 0),
                sub: 'Verified workspace accounts',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4"
              >
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {stat.label}
                </div>
                <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                  {stat.value}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                  {stat.sub}
                </div>
              </div>
            ))}
      </div>

      {/* Interactive Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Questions Processed Over Time
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily completed versus failed volume from database records
              </p>
            </div>
          </div>

          {!data || data.timeline.length === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No processed questions in this date range yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-3">
                Submit your first MCQ batch to populate live throughput charts.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('new-batch')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Create First Batch</span>
              </button>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.timeline} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 8,
                      color: '#f8fafc',
                      fontSize: 12,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    name="Completed"
                    stroke="#0D9488"
                    fill="#0D9488"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="failed"
                    name="Failed"
                    stroke="#DC2626"
                    fill="#DC2626"
                    fillOpacity={0.12}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                AI Provider & Team Throughput
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                API request distribution and member batch output
              </p>
            </div>
          </div>

          {!data || (data.providerUsage.length === 0 && data.teamProductivity.length === 0) ? (
            <div className="h-56 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No provider requests recorded yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Token consumption and provider expenditure appear here automatically as batches run.
              </p>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    data.providerUsage.length > 0
                      ? data.providerUsage.map((p) => ({
                          name: p.provider.toUpperCase(),
                          requests: p.requests,
                          tokensK: Number((p.tokens / 1000).toFixed(2)),
                        }))
                      : data.teamProductivity.map((t) => ({
                          name: t.name,
                          requests: t.questions,
                          tokensK: t.batches,
                        }))
                  }
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(13, 148, 136, 0.08)' }}
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#334155',
                      borderRadius: 8,
                      color: '#f8fafc',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="requests" name="API Requests" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={44} />
                  <Bar dataKey="tokensK" name="Tokens (k)" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Recent Batches Table */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Recent Batches
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Live progress across recent question sets
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('batches')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            <span>View all batches</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {!data || data.recentBatches.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No batches created yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
              Upload a PDF, CSV, Excel, DOCX, or paste MCQs to launch your first AI batch.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('new-batch')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-medium cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Create New Batch</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                  <th className="py-3 px-4">Batch Title</th>
                  <th className="py-3 px-4">Subject · Model</th>
                  <th className="py-3 px-4 text-right">Progress</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {data.recentBatches.map((batch) => {
                  const pct =
                    batch.totalQuestions > 0
                      ? Math.round(
                          ((batch.completedQuestions + batch.failedQuestions) / batch.totalQuestions) * 100,
                        )
                      : 0;
                  return (
                    <tr
                      key={batch.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {batch.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {batch.createdByName} · {new Date(batch.createdAt).toLocaleDateString()}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {batch.subject} · <span className="font-mono">{batch.aiModel}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                        <div className="text-slate-800 dark:text-slate-200">
                          {batch.completedQuestions}/{batch.totalQuestions} ({pct}%)
                        </div>
                        <div className="w-28 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden ml-auto mt-1">
                          <div
                            className="h-full bg-[#0D9488] rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold capitalize ${
                            batch.status === 'completed'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : batch.status === 'failed'
                                ? 'text-red-600 dark:text-red-400'
                                : batch.status === 'processing' || batch.status === 'queued'
                                  ? 'text-teal-700 dark:text-teal-400'
                                  : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {batch.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onNavigate('batch-monitor', batch.id)}
                          className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Open Monitor
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
