import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../../lib/api.ts';
import type {
  QuestionPaperRecord,
  StudioBootstrapResponse,
  StudioQuestionItem,
  StudioSubView,
} from '../../types/studio.ts';
import { StudioDashboard } from './StudioDashboard.tsx';
import { type BuilderModeTab, PaperBuilderWorkspace } from './PaperBuilderWorkspace.tsx';
import { OnlineTestPlayer } from './OnlineTestPlayer.tsx';
import { TestsResultsAnalyticsView } from './TestsResultsAnalyticsView.tsx';

interface QuestionPaperStudioPageProps {
  orgName: string;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const QuestionPaperStudioPage: React.FC<QuestionPaperStudioPageProps> = ({
  orgName,
  onNotify,
}) => {
  const [subView, setSubView] = useState<StudioSubView>('dashboard');
  const [builderTab, setBuilderTab] = useState<BuilderModeTab>('paste');
  const [editingPaperId, setEditingPaperId] = useState<number | null>(null);
  const [activeTestCode, setActiveTestCode] = useState<string>('');

  const [bootstrap, setBootstrap] = useState<StudioBootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<StudioBootstrapResponse>('/api/studio/bootstrap');
      setBootstrap(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Question Paper Studio.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const handleNavigateView = (
    view: StudioSubView,
    options?: { builderTab?: BuilderModeTab; paperId?: number; shareCode?: string },
  ) => {
    if (options?.builderTab) setBuilderTab(options.builderTab);
    setEditingPaperId(options?.paperId ?? null);
    if (options?.shareCode) setActiveTestCode(options.shareCode);
    setSubView(view);
  };

  const handleCreatePaperFromQuestions = async (
    selectedQuestions: StudioQuestionItem[],
    paperTitle: string,
  ) => {
    try {
      const subjects = Array.from(
        new Set(selectedQuestions.map((q) => q.subject).filter(Boolean)),
      );
      const res = await apiFetch<{ paper: QuestionPaperRecord }>('/api/studio/papers', {
        method: 'POST',
        body: JSON.stringify({
          title: paperTitle,
          status: 'draft',
          examCategory: 'competitive',
          examName: 'Custom Selection',
          boardOrClass: 'Combined Set',
          subjects: subjects.length ? subjects : ['General Studies'],
          durationMinutes: Math.max(15, selectedQuestions.length * 2),
          instituteName: orgName,
          questions: selectedQuestions.map((q, idx) => ({
            ...q,
            sequenceIndex: idx,
            questionNumber: String(idx + 1),
          })),
        }),
      });
      await loadBootstrap();
      setEditingPaperId(res.paper.id);
      setBuilderTab('manual');
      setSubView('builder');
      onNotify(`Created draft paper with ${selectedQuestions.length} selected question(s).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create paper.', 'error');
    }
  };

  if (loading && !bootstrap) {
    return (
      <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
        Loading AI Question Paper Studio...
      </div>
    );
  }

  if (error && !bootstrap) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="text-sm font-semibold text-red-600 dark:text-red-400">{error}</div>
        <button
          type="button"
          onClick={() => void loadBootstrap()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  if (!bootstrap) return null;

  return (
    <div className="space-y-5">
      {subView === 'dashboard' && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                AI Question Paper Studio
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
                Build board & competitive exam papers, preserve pasted questions verbatim, generate
                answer keys, and run online CBT tests.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadBootstrap()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
          <StudioDashboard data={bootstrap} onNavigateView={handleNavigateView} />
        </>
      )}

      {subView === 'builder' && (
        <PaperBuilderWorkspace
          initialTab={builderTab}
          initialPaperId={editingPaperId}
          templates={bootstrap.templates}
          customCategories={bootstrap.customCategories}
          orgName={orgName}
          onBack={() => {
            void loadBootstrap();
            setSubView('dashboard');
          }}
          onPaperSaved={() => void loadBootstrap()}
          onCustomCategoriesChanged={() => void loadBootstrap()}
          onTestPublished={(shareCode) => {
            void loadBootstrap();
            setActiveTestCode(shareCode);
            setSubView('published-tests');
          }}
          onNotify={onNotify}
        />
      )}

      {subView === 'take-test' && activeTestCode && (
        <OnlineTestPlayer
          shareCode={activeTestCode}
          onExit={() => {
            void loadBootstrap();
            setSubView('published-tests');
          }}
          onAttemptSaved={() => void loadBootstrap()}
        />
      )}

      {subView !== 'dashboard' && subView !== 'builder' && subView !== 'take-test' && (
        <TestsResultsAnalyticsView
          view={subView}
          bootstrap={bootstrap}
          onBack={() => setSubView('dashboard')}
          onOpenBuilder={(id) => handleNavigateView('builder', { paperId: id ?? undefined })}
          onCreatePaperFromQuestions={handleCreatePaperFromQuestions}
          onLaunchTest={(code) => {
            setActiveTestCode(code);
            setSubView('take-test');
          }}
          onRefresh={() => void loadBootstrap()}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
