import React from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  BookMarked,
  ClipboardCheck,
  Database,
  FileCheck,
  FileEdit,
  FilePlus2,
  FileSpreadsheet,
  KeyRound,
  LayoutTemplate,
  MonitorPlay,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import type { StudioBootstrapResponse, StudioSubView } from '../../types/studio.ts';

interface StudioDashboardProps {
  data: StudioBootstrapResponse;
  onNavigateView: (
    view: StudioSubView,
    options?: { builderTab?: 'paste' | 'ai' | 'upload' | 'manual' | 'bank'; paperId?: number; shareCode?: string },
  ) => void;
}

export const StudioDashboard: React.FC<StudioDashboardProps> = ({ data, onNavigateView }) => {
  const { kpis, papers, tests } = data;

  const studioModules: Array<{
    id: string;
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    stat?: string;
    action: () => void;
  }> = [
    {
      id: 'create-paper',
      title: 'Create Question Paper',
      description: 'Open the full paper studio with blueprint, sections, marking scheme, and live export.',
      icon: FilePlus2,
      action: () => onNavigateView('builder', { builderTab: 'manual' }),
    },
    {
      id: 'ai-generator',
      title: 'AI Question Generator',
      description: 'Generate MCQs, numerical, assertion-reason, case study & descriptive sets from syllabus or notes.',
      icon: Sparkles,
      action: () => onNavigateView('builder', { builderTab: 'ai' }),
    },
    {
      id: 'paste-format',
      title: 'Paste and Format Questions',
      description: 'Paste large sets verbatim in Hindi, English, or Bilingual with chunked auto-structuring.',
      icon: ClipboardCheck,
      action: () => onNavigateView('builder', { builderTab: 'paste' }),
    },
    {
      id: 'question-bank',
      title: 'Question Bank',
      description: 'Search and pick verified questions from your institute pool and processed batches.',
      icon: Database,
      stat: `${kpis.totalQuestions} questions`,
      action: () => onNavigateView('question-bank'),
    },
    {
      id: 'create-online-test',
      title: 'Create Online Test',
      description: 'Turn any saved paper into a timed CBT exam with shuffle, negative marking & share link.',
      icon: MonitorPlay,
      action: () => onNavigateView('published-tests'),
    },
    {
      id: 'saved-papers',
      title: 'Saved Question Papers',
      description: 'Browse, edit, duplicate, or export finalized school and competitive papers.',
      icon: FileCheck,
      stat: `${kpis.totalPapers} papers`,
      action: () => onNavigateView('saved-papers'),
    },
    {
      id: 'draft-papers',
      title: 'Draft Papers',
      description: 'Resume papers currently in progress before publishing or exporting.',
      icon: FileEdit,
      stat: `${kpis.draftPapers} drafts`,
      action: () => onNavigateView('draft-papers'),
    },
    {
      id: 'published-tests',
      title: 'Published Tests',
      description: 'Manage live online tests, copy student test links, or preview CBT mode.',
      icon: UploadCloud,
      stat: `${kpis.publishedTests} live`,
      action: () => onNavigateView('published-tests'),
    },
    {
      id: 'student-results',
      title: 'Student Results',
      description: 'Inspect student attempts, accuracy, pass status, and per-question answer breakdown.',
      icon: Award,
      stat: `${kpis.attemptedTests} attempts`,
      action: () => onNavigateView('student-results'),
    },
    {
      id: 'answer-key-gen',
      title: 'Answer Key Generator',
      description: 'Generate clean Answer : A keys and detailed Solutions in PDF, DOCX, HTML, or TXT.',
      icon: KeyRound,
      action: () => onNavigateView('answer-key'),
    },
    {
      id: 'pyqs',
      title: 'Previous Year Questions',
      description: 'Explore BPSC, UPSC, SSC, NEET, JEE, CBSE & Bihar Board previous year archives.',
      icon: BookMarked,
      stat: `${kpis.pyqCount} PYQs`,
      action: () => onNavigateView('pyqs'),
    },
    {
      id: 'templates',
      title: 'Question Paper Templates',
      description: 'Customize exam blueprints, marking schemes, headers, and custom categories.',
      icon: LayoutTemplate,
      stat: `${data.templates.length} blueprints`,
      action: () => onNavigateView('templates'),
    },
    {
      id: 'exam-analytics',
      title: 'Examination Analytics',
      description: 'Track score distributions, subject coverage, pass rates, and test performance.',
      icon: BarChart3,
      action: () => onNavigateView('analytics'),
    },
  ];

  const nonPyqPapers = papers.filter((p) => !p.isPreviousYear).slice(0, 5);
  const recentTests = tests.slice(0, 5);

  return (
    <div className="space-y-6">
      {/* KPI Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Questions', value: kpis.totalQuestions.toLocaleString(), sub: `${kpis.pyqCount} curated PYQs` },
          { label: 'Total Papers', value: kpis.totalPapers.toLocaleString(), sub: `${kpis.draftPapers} active drafts` },
          { label: 'Published Tests', value: kpis.publishedTests.toLocaleString(), sub: 'Live student links' },
          { label: 'Attempted Tests', value: kpis.attemptedTests.toLocaleString(), sub: 'Graded submissions' },
          { label: 'Average Student Score', value: `${kpis.avgStudentScore}%`, sub: 'Across all attempts' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</div>
            <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums tracking-tight">
              {kpi.value}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* 13 Studio Modules Grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
            Studio Workspaces & Tools
          </h2>
          <button
            type="button"
            onClick={() => onNavigateView('builder', { builderTab: 'upload' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Upload PDF / DOCX / Image</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {studioModules.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={mod.action}
                className="group text-left p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0D9488]/60 dark:hover:border-teal-600/60 transition-colors flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-[#0D9488] dark:text-teal-400 flex items-center justify-center">
                      <Icon className="w-4 h-4" />
                    </div>
                    {mod.stat && (
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                        {mod.stat}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 text-sm font-bold text-slate-900 dark:text-white group-hover:text-[#0D9488] dark:group-hover:text-teal-400 transition-colors">
                    {mod.title}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {mod.description}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-xs font-semibold text-[#0D9488] dark:text-teal-400">
                  <span>Open</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Recent Papers & Published Tests Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Recent Question Papers</h3>
            <button
              type="button"
              onClick={() => onNavigateView('saved-papers')}
              className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>
          {nonPyqPapers.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No papers created yet. Click "Create Question Paper" or "AI Question Generator" to build your first paper.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {nonPyqPapers.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onNavigateView('builder', { paperId: p.id })}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {p.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {p.examName} · {p.boardOrClass} · {p.questionCount} Qs · {p.totalMarks} Marks · {p.status}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Online Tests & Attempts</h3>
            <button
              type="button"
              onClick={() => onNavigateView('published-tests')}
              className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
            >
              Manage tests
            </button>
          </div>
          {recentTests.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No online tests published yet. Save a paper and click "Publish Online Test" to create a shareable CBT link.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {recentTests.map((t) => (
                <div
                  key={t.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {t.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Code {t.shareCode} · {t.durationMinutes} min · {t.attemptCount} attempts · Avg {t.avgScorePercent}%
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateView('take-test', { shareCode: t.shareCode })}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    Launch Test
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
