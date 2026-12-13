import React, { useState } from 'react';
import { BookOpen, ExternalLink, KeyRound, LogOut, Palette, Save } from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import type { Organization, UserProfile } from '../types/app.ts';
import { hasPermission } from '../utils/permissions.ts';

interface SettingsPageProps {
  profile: UserProfile;
  organization: Organization;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onOrganizationUpdated: (org: Organization) => void;
  onSignedOut: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  profile,
  organization,
  darkMode,
  onToggleDarkMode,
  onProfileUpdated,
  onOrganizationUpdated,
  onSignedOut,
  onNotify,
}) => {
  const [fullName, setFullName] = useState(profile.fullName);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [defaultSubject, setDefaultSubject] = useState(
    profile.preferencesJson?.defaultSubject || 'General Knowledge',
  );
  const [defaultSolutionLength, setDefaultSolutionLength] = useState(
    profile.preferencesJson?.defaultSolutionLength || 'Normal Explanation',
  );
  const [defaultExportFormat, setDefaultExportFormat] = useState(
    profile.preferencesJson?.defaultExportFormat || 'docx',
  );
  const [notifPrefs, setNotifPrefs] = useState({
    batchCompletion: profile.notificationPrefsJson?.batchCompletion ?? true,
    batchFailure: profile.notificationPrefsJson?.batchFailure ?? true,
    usageLimitWarning: profile.notificationPrefsJson?.usageLimitWarning ?? true,
    teamInvitations: profile.notificationPrefsJson?.teamInvitations ?? true,
    apiBudgetAlerts: profile.notificationPrefsJson?.apiBudgetAlerts ?? true,
  });

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Admin organization branding
  const [orgName, setOrgName] = useState(organization.name);
  const [orgTagline, setOrgTagline] = useState(organization.tagline);
  const [orgWatermark, setOrgWatermark] = useState(organization.watermarkText);

  const canManageBranding = hasPermission(profile.role, 'manage_branding');

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ profile: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          displayName,
          preferencesJson: {
            defaultSubject,
            defaultSolutionLength,
            defaultExportFormat,
            theme: darkMode ? 'dark' : 'light',
          },
          notificationPrefsJson: notifPrefs,
        }),
      });
      onProfileUpdated(res.profile);
      onNotify('Account settings saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ token: string; profile: UserProfile; message: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        },
      );
      setSessionToken(res.token);
      onProfileUpdated(res.profile);
      setCurrentPassword('');
      setNewPassword('');
      onNotify(res.message, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Password change failed.', 'error');
    }
  };

  const logoutAllDevices = async () => {
    try {
      await apiFetch('/api/auth/logout-all', { method: 'POST' });
      onNotify('All active sessions revoked.', 'success');
      onSignedOut();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to revoke sessions.', 'error');
    }
  };

  const saveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ organization: Organization }>('/api/admin/organization', {
        method: 'PATCH',
        body: JSON.stringify({
          name: orgName,
          tagline: orgTagline,
          watermarkText: orgWatermark,
        }),
      });
      onOrganizationUpdated(res.organization);
      onNotify('Workspace branding updated.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save branding.', 'error');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Account & Workspace Settings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Manage your profile, processing defaults, notification alerts, password security, and organization branding.
        </p>
      </div>

      {/* Profile & Preferences */}
      <form
        onSubmit={saveProfile}
        className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Profile & Preferences
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-full" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Full Name
            </label>
            <input
              id="set-full"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="set-display" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Display Name
            </label>
            <input
              id="set-display"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Subject
            </label>
            <input
              type="text"
              value={defaultSubject}
              onChange={(e) => setDefaultSubject(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Solution Length
            </label>
            <select
              value={defaultSolutionLength}
              onChange={(e) => setDefaultSolutionLength(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="Answer Only">Answer Only</option>
              <option value="Short Explanation">Short Explanation</option>
              <option value="Normal Explanation">Normal Explanation</option>
              <option value="Detailed Explanation">Detailed Explanation</option>
              <option value="Exam-Oriented Explanation">Exam-Oriented Explanation</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Export Format
            </label>
            <select
              value={defaultExportFormat}
              onChange={(e) => setDefaultExportFormat(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="docx">DOCX</option>
              <option value="pdf">PDF</option>
              <option value="xlsx">XLSX</option>
              <option value="json">JSON</option>
            </select>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
            Notification Alerts
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-slate-700 dark:text-slate-300">
            {[
              { key: 'batchCompletion', label: 'Batch completion' },
              { key: 'batchFailure', label: 'Batch failures' },
              { key: 'usageLimitWarning', label: 'Usage limit warnings' },
              { key: 'teamInvitations', label: 'Team invitations' },
              { key: 'apiBudgetAlerts', label: 'API budget alerts' },
            ].map((item) => (
              <label key={item.key} className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs[item.key as keyof typeof notifPrefs]}
                  onChange={(e) =>
                    setNotifPrefs((prev) => ({ ...prev, [item.key]: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            onClick={onToggleDarkMode}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Theme: {darkMode ? 'Dark Mode' : 'Light Mode'} (Switch)
          </button>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Preferences</span>
          </button>
        </div>
      </form>

      {/* Security & Sessions */}
      <form
        onSubmit={changePassword}
        className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#0D9488]" />
          <span>Password & Active Sessions</span>
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="sec-cur" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Current Password
            </label>
            <input
              id="sec-cur"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="sec-new" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              New Password (min 8 chars)
            </label>
            <input
              id="sec-new"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
          >
            Update Password
          </button>

          <button
            type="button"
            onClick={() => void logoutAllDevices()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out From All Devices</span>
          </button>
        </div>
      </form>

      {/* Admin Branding */}
      {canManageBranding && (
        <form
          onSubmit={saveBranding}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#0D9488]" />
            <span>Organization Branding (Admin)</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="brand-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Platform Name
              </label>
              <input
                id="brand-name"
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="brand-tag" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tagline
              </label>
              <input
                id="brand-tag"
                type="text"
                value={orgTagline}
                onChange={(e) => setOrgTagline(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="brand-wm" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Default Export Watermark
              </label>
              <input
                id="brand-wm"
                type="text"
                value={orgWatermark}
                onChange={(e) => setOrgWatermark(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            Save Branding
          </button>
        </form>
      )}
    </div>
  );
};

export const HelpSupportPage: React.FC = () => (
  <div className="space-y-6 max-w-4xl">
    <div>
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
        Help, MCQ Formatting Guide & API Reference
      </h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
        Quick reference for supported MCQ input patterns, LaTeX math notation, and REST API endpoints.
      </p>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#0D9488]" />
          <span>Supported MCQ Numbering & Options</span>
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          The parser preserves your original numbers without renumbering or deleting questions:
        </p>
        <ul className="text-xs font-mono text-slate-700 dark:text-slate-300 space-y-1">
          <li>Numbering: 1. · 1) · Q1. · Question 1 · प्रश्न 1 · 374.</li>
          <li>Options: A. B. C. D. · (A) (B) (C) (D) · (a) (b) · क. ख. ग. घ.</li>
          <li>Math: Inline $x^2 + y^2 = r^2$ and Display $$\frac&#123;a&#125;&#123;b&#125;$$</li>
        </ul>
      </div>

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          REST OpenAPI Specification
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Inspect the live OpenAPI 3.0.3 schema for all authentication, batch processing, extraction, review, and export endpoints.
        </p>
        <a
          href="/api/docs.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
        >
          <span>View /api/docs.json</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  </div>
);
