import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, Menu, Moon, PlusCircle, RefreshCw, Sun, X } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOutFirebase } from './lib/firebase.ts';
import {
  loadUserPreferencesFromFirestore,
  syncUserPreferencesToFirestore,
} from './lib/firestoreSync.ts';
import { ApiError, apiFetch, setSessionToken } from './lib/api.ts';
import { Sidebar } from './components/Sidebar.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { OverviewPage } from './components/OverviewPage.tsx';
import { NewBatchPage } from './components/NewBatchPage.tsx';
import { PyqSolverPage } from './components/PyqSolverPage.tsx';
import { BookMcqGeneratorPage } from './components/BookMcqGeneratorPage.tsx';
import { BatchMonitorPage } from './components/BatchMonitorPage.tsx';
import { BatchesPage } from './components/BatchesPage.tsx';
import { PdfExtractionPage } from './components/PdfExtractionPage.tsx';
import { ReviewAndBankPage } from './components/ReviewAndBankPage.tsx';
import { PromptLibraryPage } from './components/PromptLibraryPage.tsx';
import { ExportTemplatesPage } from './components/ExportTemplatesPage.tsx';
import {
  ApiAndModelsPage,
  AuditLogsPage,
  SystemHealthPage,
  TeamManagementPage,
} from './components/AdminConsolePages.tsx';
import { HelpSupportPage, SettingsPage } from './components/SettingsAndHelpPage.tsx';
import { QuestionPaperStudioPage } from './components/studio/QuestionPaperStudioPage.tsx';
import { OnlineTestPlayer } from './components/studio/OnlineTestPlayer.tsx';
import type { Organization, PageId, UserProfile } from './types/app.ts';
import { hasPermission } from './utils/permissions.ts';

const PAGE_TITLES: Record<PageId, string> = {
  overview: 'Overview',
  'new-batch': 'Create New Batch',
  'pyq-solver': 'PYQ Paper Solver',
  'question-paper-studio': 'Question Paper Studio',
  'mcq-generator': 'Book & Topic MCQ Generator',
  batches: 'All Batches',
  'batch-monitor': 'Batch Monitor',
  'pdf-extraction': 'PDF Extraction',
  'question-bank': 'Question Bank',
  'review-center': 'Review Center',
  'prompt-library': 'Prompt Library',
  'export-templates': 'Export Templates',
  'ai-models': 'AI Models',
  team: 'Team Management',
  'api-management': 'API Management',
  analytics: 'Usage Analytics',
  'audit-logs': 'Activity Logs',
  'system-health': 'System Health',
  settings: 'Settings',
  help: 'Help and Support',
};

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<{ message: string; code?: string } | null>(null);
  const [organization, setOrganization] = useState<Organization>({
    id: 1,
    name: 'Earthpuls',
    slug: 'earthpuls',
    tagline: 'AI MCQ Processing & Exam Publishing Platform',
    primaryColor: '#0D9488',
    watermarkText: 'Earthpuls',
  });
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [authInitialError, setAuthInitialError] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<PageId>('overview');
  const [activeBatchId, setActiveBatchId] = useState<number | null>(null);
  const [draftRawText, setDraftRawText] = useState('');
  const [draftTitle, setDraftTitle] = useState('');

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return typeof window !== 'undefined' && window.localStorage.getItem('earthpuls_theme') === 'dark';
  });

  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifItems, setNotifItems] = useState<
    Array<{ id: number; title: string; message: string; link?: string | null; isRead: boolean; createdAt: string }>
  >([]);

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [forcedNewPassword, setForcedNewPassword] = useState('');
  const [forcedCurPassword, setForcedCurPassword] = useState('');

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      window.localStorage.setItem('earthpuls_theme', 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem('earthpuls_theme', 'light');
    }
  }, [darkMode]);

  const authGenRef = useRef(0);

  const hydrateSession = useCallback(async () => {
    const gen = ++authGenRef.current;
    setBootError(null);
    try {
      const status = await apiFetch<{
        needsBootstrap: boolean;
        authenticated: boolean;
        organization?: { name: string; tagline?: string; primaryColor?: string };
      }>('/api/auth/status');
      if (gen !== authGenRef.current) return;

      setNeedsBootstrap(Boolean(status.needsBootstrap));
      if (status.organization) {
        setOrganization((prev) => ({
          ...prev,
          name: status.organization?.name || prev.name,
          tagline: status.organization?.tagline || prev.tagline,
          primaryColor: status.organization?.primaryColor || prev.primaryColor,
        }));
      }

      if (!status.authenticated) {
        setSessionToken(null);
        setProfile(null);
        setUnreadCount(0);
        return;
      }

      const me = await apiFetch<{
        profile: UserProfile;
        organization: Organization;
        unreadNotifications: number;
      }>('/api/auth/me');
      if (gen !== authGenRef.current) return;
      setProfile(me.profile);
      if (me.organization) setOrganization(me.organization);
      setUnreadCount(me.unreadNotifications || 0);
      setAuthInitialError(null);
    } catch (err) {
      if (gen !== authGenRef.current) return;
      if (err instanceof ApiError && err.status === 401) {
        setSessionToken(null);
        setProfile(null);
        setUnreadCount(0);
        setBootError(null);
        return;
      }
      setProfile(null);
      setBootError({
        message:
          err instanceof Error
            ? err.message
            : 'Unable to initialize workspace. Please verify server and PostgreSQL availability.',
        code: err instanceof ApiError ? err.code : undefined,
      });
    } finally {
      if (gen === authGenRef.current) {
        setBootLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void hydrateSession();
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser?.emailVerified || fbUser?.phoneNumber) {
        void loadUserPreferencesFromFirestore().then((prefs) => {
          if (prefs) {
            setDarkMode(prefs.theme === 'dark');
          }
        });
      }
    });
    return () => unsub();
  }, [hydrateSession]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      void syncUserPreferencesToFirestore({ theme: next ? 'dark' : 'light' });
      return next;
    });
  }, []);

  const handleAuthenticated = useCallback(
    (nextProfile: UserProfile, nextOrg?: Organization) => {
      setProfile(nextProfile);
      if (nextOrg) setOrganization(nextOrg);
      setNeedsBootstrap(false);
      setAuthInitialError(null);
      setBootError(null);
      setBootLoading(false);
      void apiFetch<{ unreadNotifications: number }>('/api/auth/me')
        .then((me) => setUnreadCount(me.unreadNotifications || 0))
        .catch(() => {
          // Non-blocking badge refresh
        });
    },
    [],
  );

  const handleSignOut = async () => {
    setSessionToken(null);
    setProfile(null);
    setUnreadCount(0);
    setBootError(null);
    setAuthInitialError(null);
    setActivePage('overview');
    setActiveBatchId(null);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network errors
    }
    try {
      await logOutFirebase();
    } catch {
      // Ignore
    }
    void hydrateSession();
  };

  const navigate = (page: PageId, batchId?: number) => {
    if (batchId !== undefined) {
      setActiveBatchId(batchId);
    } else if (page === 'review-center') {
      setActiveBatchId(null);
    }
    if (page !== 'new-batch') {
      setDraftRawText('');
      setDraftTitle('');
    }
    setActivePage(page);
  };

  const openNotifications = async () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next) {
      try {
        const res = await apiFetch<{ notifications: typeof notifItems }>('/api/notifications');
        setNotifItems(res.notifications || []);
        if (unreadCount > 0) {
          await apiFetch('/api/notifications/mark-read', { method: 'POST' });
          setUnreadCount(0);
        }
      } catch {
        // Non-blocking
      }
    }
  };

  const handleForcedPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ token: string; profile: UserProfile }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: forcedCurPassword,
          newPassword: forcedNewPassword,
        }),
      });
      setSessionToken(res.token);
      setProfile(res.profile);
      setForcedCurPassword('');
      setForcedNewPassword('');
      notify('Password updated. Welcome to the workspace.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Password change failed.', 'error');
    }
  };

  const publicTestCode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('test')?.trim().toUpperCase() || ''
      : '';

  if (publicTestCode) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 p-4 lg:p-8">
        <OnlineTestPlayer shareCode={publicTestCode} />
      </div>
    );
  }

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600 dark:text-slate-400">
          Loading {organization.name}...
        </div>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                Unable to initialize workspace
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                {bootError.message || 'Unable to connect to workspace API.'}
              </p>
              {bootError.code && (
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-2">
                  Error code: {bootError.code}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setBootLoading(true);
                void hydrateSession();
              }}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry Connection</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <AuthGate
        needsBootstrap={needsBootstrap}
        orgName={organization.name}
        orgTagline={organization.tagline}
        initialError={authInitialError}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  // Enforce mandatory password rotation only when explicitly flagged
  if (profile.mustChangePassword) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex items-center justify-center p-6">
        <form
          onSubmit={handleForcedPasswordReset}
          className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
        >
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Update Temporary Password
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Your administrator provisioned this account with temporary credentials. Choose a personal password to continue.
          </p>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Temporary Password
            </label>
            <input
              type="password"
              required
              value={forcedCurPassword}
              onChange={(e) => setForcedCurPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              New Password (minimum 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={forcedNewPassword}
              onChange={(e) => setForcedNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-semibold cursor-pointer"
          >
            Save New Password
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100">
      <Sidebar
        orgName={organization.name}
        profile={profile}
        activePage={activePage}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onSelectPage={(p) => navigate(p)}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileNavOpen(false)}
        onSignOut={() => void handleSignOut()}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline">{organization.name}</span>
              <span className="hidden sm:inline mx-2">/</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {PAGE_TITLES[activePage]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={toggleDarkMode}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => void openNotifications()}
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors relative cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#0D9488] text-white text-[10px] font-bold flex items-center justify-center font-mono">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg z-40 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-semibold">
                    <span>Notifications</span>
                    <button
                      type="button"
                      aria-label="Close notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto">
                    {notifItems.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-500">
                        No notifications yet.
                      </div>
                    ) : (
                      notifItems.map((n) => {
                        const batchMatch = n.link?.match(/^batch:(\d+)$/);
                        const linkedBatchId = batchMatch ? Number(batchMatch[1]) : null;
                        return (
                          <div
                            key={n.id}
                            onClick={() => {
                              if (linkedBatchId) {
                                setNotifOpen(false);
                                navigate('batch-monitor', linkedBatchId);
                              }
                            }}
                            className={`p-3 text-xs ${linkedBatchId ? 'hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer' : ''}`}
                          >
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {n.title}
                            </div>
                            <div className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {hasPermission(profile.role, 'create_batch') && activePage !== 'new-batch' && (
              <button
                type="button"
                onClick={() => navigate('new-batch')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>New Batch</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activePage === 'overview' && <OverviewPage mode="overview" onNavigate={navigate} />}
          {activePage === 'analytics' && <OverviewPage mode="analytics" onNavigate={navigate} />}
          {activePage === 'new-batch' && (
            <NewBatchPage
              initialRawText={draftRawText}
              initialTitle={draftTitle}
              onBatchCreated={(id) => navigate('batch-monitor', id)}
              onNotify={notify}
            />
          )}
          {activePage === 'pyq-solver' && (
            <PyqSolverPage
              onBatchCreated={(id) => navigate('batch-monitor', id)}
              onNotify={notify}
            />
          )}
          {activePage === 'question-paper-studio' && (
            <QuestionPaperStudioPage orgName={organization.name} onNotify={notify} />
          )}
          {activePage === 'mcq-generator' && (
            <BookMcqGeneratorPage
              orgName={organization.name}
              onOpenBatch={(id) => navigate('batch-monitor', id)}
              onNotify={notify}
            />
          )}
          {activePage === 'batches' && <BatchesPage onNavigate={navigate} onNotify={notify} />}
          {activePage === 'batch-monitor' &&
            (activeBatchId ? (
              <BatchMonitorPage batchId={activeBatchId} onNavigate={navigate} onNotify={notify} />
            ) : (
              <BatchesPage onNavigate={navigate} onNotify={notify} />
            ))}
          {activePage === 'pdf-extraction' && (
            <PdfExtractionPage
              onSendToNewBatch={(raw, title) => {
                setDraftRawText(raw);
                setDraftTitle(title);
                setActivePage('new-batch');
              }}
              onNotify={notify}
            />
          )}
          {activePage === 'question-bank' && (
            <ReviewAndBankPage
              mode="bank"
              canReview={hasPermission(profile.role, 'review_questions')}
              onNotify={notify}
            />
          )}
          {activePage === 'review-center' && (
            <ReviewAndBankPage
              mode="review"
              initialBatchId={activeBatchId}
              canReview={hasPermission(profile.role, 'review_questions')}
              onNotify={notify}
            />
          )}
          {activePage === 'prompt-library' && (
            <PromptLibraryPage
              canManage={hasPermission(profile.role, 'manage_prompts')}
              onNotify={notify}
            />
          )}
          {activePage === 'export-templates' && (
            <ExportTemplatesPage orgName={organization.name} onNotify={notify} />
          )}
          {activePage === 'ai-models' && <ApiAndModelsPage section="models" onNotify={notify} />}
          {activePage === 'api-management' && <ApiAndModelsPage section="api" onNotify={notify} />}
          {activePage === 'team' && <TeamManagementPage currentUserRole={profile.role} onNotify={notify} />}
          {activePage === 'audit-logs' && <AuditLogsPage onNotify={notify} />}
          {activePage === 'system-health' && <SystemHealthPage onNotify={notify} />}
          {activePage === 'settings' && (
            <SettingsPage
              profile={profile}
              organization={organization}
              darkMode={darkMode}
              onToggleDarkMode={toggleDarkMode}
              onProfileUpdated={setProfile}
              onOrganizationUpdated={setOrganization}
              onSignedOut={() => void handleSignOut()}
              onNotify={notify}
            />
          )}
          {activePage === 'help' && <HelpSupportPage />}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl border shadow-lg text-sm font-medium flex items-center gap-3 ${
            toast.type === 'error'
              ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
              : 'bg-slate-900 dark:bg-slate-100 border-slate-800 dark:border-slate-200 text-white dark:text-slate-900'
          }`}
        >
          <span className="flex-1">{toast.msg}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
