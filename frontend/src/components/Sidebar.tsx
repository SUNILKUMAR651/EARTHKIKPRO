import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  KeyRound,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PlusCircle,
  ScrollText,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { PageId, UserProfile } from '../types/app.ts';
import { hasPermission, ROLE_LABELS, type Permission, type UserRole } from '../utils/permissions.ts';

interface SidebarProps {
  orgName: string;
  profile: UserProfile;
  activePage: PageId;
  collapsed: boolean;
  mobileOpen: boolean;
  onSelectPage: (page: PageId) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSignOut: () => void;
}

interface NavItem {
  id: PageId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: Permission;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Workspace',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard, permission: 'view_workspace' },
      { id: 'new-batch', label: 'Create New Batch', icon: PlusCircle, permission: 'create_batch' },
      { id: 'question-paper-studio', label: 'Question Paper Studio', icon: FileSpreadsheet, permission: 'view_workspace' },
      { id: 'mcq-generator', label: 'Book / Topic Generator', icon: Sparkles, permission: 'create_batch' },
      { id: 'batches', label: 'All Batches', icon: ListChecks, permission: 'view_workspace' },
      { id: 'pdf-extraction', label: 'PDF Extraction', icon: FileText, permission: 'create_batch' },
      { id: 'question-bank', label: 'Question Bank', icon: Database, permission: 'view_workspace' },
      { id: 'review-center', label: 'Review Center', icon: CheckSquare, permission: 'review_questions' },
    ],
  },
  {
    title: 'Configuration',
    items: [
      { id: 'prompt-library', label: 'Prompt Library', icon: BookOpen, permission: 'view_workspace' },
      { id: 'export-templates', label: 'Export Templates', icon: Download, permission: 'manage_exports' },
      { id: 'ai-models', label: 'AI Models', icon: Cpu, permission: 'manage_ai_models' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { id: 'team', label: 'Team Management', icon: Users, permission: 'manage_team' },
      { id: 'api-management', label: 'API Management', icon: KeyRound, permission: 'manage_api' },
      { id: 'analytics', label: 'Usage Analytics', icon: BarChart3, permission: 'view_analytics' },
      { id: 'audit-logs', label: 'Activity Logs', icon: ScrollText, permission: 'view_audit_logs' },
      { id: 'system-health', label: 'System Health', icon: Activity, permission: 'view_system_health' },
    ],
  },
  {
    title: 'Account',
    items: [
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'help', label: 'Help and Support', icon: HelpCircle },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  orgName,
  profile,
  activePage,
  collapsed,
  mobileOpen,
  onSelectPage,
  onToggleCollapse,
  onCloseMobile,
  onSignOut,
}) => {
  const renderContent = () => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectPage('overview');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-[#0D9488] flex items-center justify-center text-white shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          {!collapsed && (
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {orgName}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex items-center justify-center w-7 h-7 rounded-md text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Groups */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-3.5">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter(
            (item) => !item.permission || hasPermission(profile.role, item.permission),
          );
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.title}>
              {!collapsed && (
                <div className="px-2.5 mb-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {group.title}
                </div>
              )}
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    activePage === item.id ||
                    (item.id === 'batches' && activePage === 'batch-monitor');

                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={collapsed ? item.label : undefined}
                      onClick={() => {
                        onSelectPage(item.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#0D9488] dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 shrink-0">
        {!collapsed && (
          <div className="px-2.5 py-1.5 mb-0.5">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {profile.displayName}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {ROLE_LABELS[profile.role as UserRole] || profile.role} · {profile.email}
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={onSignOut}
          title={collapsed ? 'Sign Out' : undefined}
          className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderContent()}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-64 max-w-[82vw] h-full z-10">{renderContent()}</div>
        </div>
      )}
    </>
  );
};
