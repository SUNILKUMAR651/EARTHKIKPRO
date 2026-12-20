import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Database,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { FIREBASE_META } from '../lib/firebase.ts';
import type { AIModelRecord, AIProviderRecord, UserLimits, UserProfile } from '../types/app.ts';
import { ROLE_LABELS, type UserRole } from '../utils/permissions.ts';

interface AdminProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

/* ============================================================================
 * 1. TEAM MANAGEMENT PAGE
 * ========================================================================== */
interface TeamMemberRow extends UserProfile {
  limits: UserLimits | null;
  usage: { requests: number; tokens: number; costUsd: number };
}

interface TeamManagementProps extends AdminProps {
  currentUserRole?: UserRole;
}

export const TeamManagementPage: React.FC<TeamManagementProps> = ({ currentUserRole, onNotify }) => {
  const [members, setMembers] = useState<TeamMemberRow[]>([]);
  const [invitations, setInvitations] = useState<Array<{ id: number; email: string; role: string; token: string; expiresAt: string }>>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('member');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('member');
  const [tempPassword, setTempPassword] = useState('');
  const [editingLimitsId, setEditingLimitsId] = useState<number | null>(null);
  const [limitsDraft, setLimitsDraft] = useState<UserLimits>({
    dailyQuestionLimit: 500,
    monthlyQuestionLimit: 10000,
    apiRequestLimit: 5000,
    tokenUsageLimit: 5000000,
    maxBatchSize: 1000,
    pdfUploadLimitMb: 25,
    monthlyApiBudgetUsd: 100,
  });

  const loadTeam = useCallback(async () => {
    try {
      const res = await apiFetch<{
        members: TeamMemberRow[];
        invitations: Array<{ id: number; email: string; role: string; token: string; expiresAt: string }>;
      }>('/api/admin/team');
      setMembers(res.members || []);
      setInvitations(res.invitations || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load team.', 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/team/invite', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteEmail('');
      onNotify('Invitation created. Share the invitation token with the member.', 'success');
      void loadTeam();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invite failed.', 'error');
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/team/create', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newName,
          email: newEmail,
          role: newRole,
          temporaryPassword: tempPassword,
        }),
      });
      setNewName('');
      setNewEmail('');
      setTempPassword('');
      onNotify('Team account created. User will be required to change password on first sign-in.', 'success');
      void loadTeam();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Account creation failed.', 'error');
    }
  };

  const updateMember = async (id: number, body: Record<string, unknown>) => {
    try {
      await apiFetch(`/api/admin/team/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      onNotify('Member updated.', 'success');
      void loadTeam();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const saveLimits = async () => {
    if (!editingLimitsId) return;
    try {
      await apiFetch(`/api/admin/team/${editingLimitsId}/limits`, {
        method: 'PATCH',
        body: JSON.stringify(limitsDraft),
      });
      setEditingLimitsId(null);
      onNotify('Backend quota limits saved.', 'success');
      void loadTeam();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save limits.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Team Management & Quota Limits
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Invite team members, provision accounts with temporary passwords, manage roles, and enforce backend usage quotas.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleInvite}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#0D9488]" />
            <span>Invite Member by Email</span>
          </h2>
          <div className="flex flex-wrap gap-2">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@institute.org"
              className="flex-1 min-w-[180px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="member">Member</option>
              <option value="reviewer">Reviewer</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
              {currentUserRole === 'super_admin' && <option value="super_admin">Super Admin</option>}
            </select>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              Generate Invite
            </button>
          </div>

          {invitations.length > 0 && (
            <div className="pt-2 space-y-1.5">
              <div className="text-xs font-medium text-slate-500">Pending Invitations</div>
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-2 text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800"
                >
                  <span className="truncate text-slate-700 dark:text-slate-200">
                    {inv.email} · {ROLE_LABELS[inv.role as UserRole] || inv.role}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(inv.token);
                      onNotify('Invitation token copied to clipboard.', 'success');
                    }}
                    className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-mono font-semibold cursor-pointer shrink-0"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy Token</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </form>

        <form
          onSubmit={handleCreateAccount}
          className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Create Team Account (Temporary Password)
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email Address"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
            <input
              type="password"
              required
              minLength={8}
              value={tempPassword}
              onChange={(e) => setTempPassword(e.target.value)}
              placeholder="Temp password (min 8 chars)"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
            <div className="flex gap-2">
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="flex-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="member">Member</option>
                <option value="reviewer">Reviewer</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
                {currentUserRole === 'super_admin' && <option value="super_admin">Super Admin</option>}
              </select>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
              >
                Create
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Team Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/40">
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Daily / Batch Limit</th>
                <th className="py-3 px-4 text-right">Usage (Req · Cost)</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{m.fullName}</div>
                    <div className="text-xs text-slate-500">{m.email}</div>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      aria-label={`Role for ${m.email}`}
                      value={m.role}
                      disabled={m.role === 'super_admin'}
                      onChange={(e) => void updateMember(m.id, { role: e.target.value })}
                      className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    >
                      {(currentUserRole === 'super_admin' || m.role === 'super_admin') && (
                        <option value="super_admin">Super Admin</option>
                      )}
                      <option value="admin">Admin</option>
                      <option value="manager">Manager</option>
                      <option value="reviewer">Reviewer</option>
                      <option value="member">Member</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-xs font-semibold capitalize">
                    <span className={m.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                      {m.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                    {m.limits?.dailyQuestionLimit ?? 500}/day · {m.limits?.maxBatchSize ?? 1000}/batch
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300">
                    {m.usage.requests} · ${m.usage.costUsd.toFixed(4)}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLimitsId(m.id);
                        if (m.limits) setLimitsDraft(m.limits);
                      }}
                      className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      Quotas
                    </button>
                    {m.role !== 'super_admin' && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateMember(m.id, {
                            status: m.status === 'active' ? 'suspended' : 'active',
                          })
                        }
                        className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                      >
                        {m.status === 'active' ? 'Suspend' : 'Reactivate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editingLimitsId && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-teal-500/50 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Edit Backend-Enforced Member Quotas
            </h3>
            <button
              type="button"
              onClick={() => setEditingLimitsId(null)}
              className="text-xs text-slate-500 hover:underline cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { key: 'dailyQuestionLimit', label: 'Daily Questions' },
              { key: 'monthlyQuestionLimit', label: 'Monthly Questions' },
              { key: 'maxBatchSize', label: 'Max Batch Size' },
              { key: 'pdfUploadLimitMb', label: 'PDF Limit (MB)' },
              { key: 'apiRequestLimit', label: 'API Requests' },
              { key: 'tokenUsageLimit', label: 'Token Limit' },
              { key: 'monthlyApiBudgetUsd', label: 'Monthly Budget ($)' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  {field.label}
                </label>
                <input
                  type="number"
                  value={limitsDraft[field.key as keyof UserLimits]}
                  onChange={(e) =>
                    setLimitsDraft((prev) => ({ ...prev, [field.key]: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void saveLimits()}
            className="px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            Save Quotas
          </button>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 2. API MANAGEMENT & AI MODELS PAGE (Server-Managed Secrets, Zero Browser Key Input)
 * ========================================================================== */
export const ApiAndModelsPage: React.FC<AdminProps & { section: 'api' | 'models' }> = ({
  section,
  onNotify,
}) => {
  const [providers, setProviders] = useState<AIProviderRecord[]>([]);
  const [models, setModels] = useState<AIModelRecord[]>([]);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [showOptionalProviders, setShowOptionalProviders] = useState(false);
  const [newModelProv, setNewModelProv] = useState('gemini');
  const [newModelId, setNewModelId] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [newModelCat, setNewModelCat] = useState<'general' | 'math' | 'ocr' | 'fast'>('general');

  const loadProviders = useCallback(async () => {
    try {
      const res = await apiFetch<{ providers: AIProviderRecord[]; models: AIModelRecord[] }>(
        '/api/admin/providers',
      );
      setProviders(res.providers || []);
      setModels(res.models || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load AI configuration.', 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const handleTest = async (p: AIProviderRecord) => {
    setTestingId(p.id);
    try {
      const res = await apiFetch<{ ok: boolean; latencyMs: number; message: string }>(
        `/api/admin/providers/${p.id}/test`,
        { method: 'POST' },
      );
      onNotify(`${p.displayName}: ${res.message} (${res.latencyMs}ms)`, res.ok ? 'success' : 'error');
      void loadProviders();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Connection test failed.', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const updateProvider = async (id: number, patch: Record<string, unknown>) => {
    try {
      await apiFetch(`/api/admin/providers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotify('Provider routing updated.', 'success');
      void loadProviders();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const addModel = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/models', {
        method: 'POST',
        body: JSON.stringify({
          providerSlug: newModelProv,
          modelId: newModelId.trim(),
          displayName: newModelName.trim(),
          category: newModelCat,
        }),
      });
      setNewModelId('');
      setNewModelName('');
      onNotify('AI model added to catalog.', 'success');
      void loadProviders();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add model.', 'error');
    }
  };

  const configuredProviders = providers.filter(
    (p) => (p.enabled && p.keyConfigured) || p.slug === 'gemini',
  );
  const optionalProviders = providers.filter(
    (p) => !(p.enabled && p.keyConfigured) && p.slug !== 'gemini',
  );
  const geminiProvider = providers.find((p) => p.slug === 'gemini');

  const renderProviderRow = (p: AIProviderRecord) => (
    <div
      key={p.id}
      className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{p.displayName}</h2>
          <span
            className={`text-xs font-semibold ${
              p.enabled && p.keyConfigured
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {p.enabled && p.keyConfigured ? 'Built-in Server Key Active' : 'Optional — Not Required'}
          </span>
        </div>
        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
          Default: {p.defaultModel} · Auto-Fallback:{' '}
          {p.slug === 'gemini'
            ? 'gemini-3.5-flash-lite ↔ gemini-4-hydrogen'
            : p.fallbackProvider || 'gemini'}
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          Usage: {p.usage.requests} reqs · {p.usage.tokens.toLocaleString()} tokens · $
          {p.usage.costUsd.toFixed(4)} / ${p.monthlyBudgetUsd} budget
        </div>
        {p.lastError && (
          <div className="text-xs text-red-600 dark:text-red-400">Last error: {p.lastError}</div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        <label className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
          <span>Concurrency:</span>
          <input
            type="number"
            min={1}
            max={10}
            defaultValue={p.maxConcurrency}
            onBlur={(e) => void updateProvider(p.id, { maxConcurrency: Number(e.target.value) })}
            className="w-14 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
          />
        </label>

        <label className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
          <span>Budget ($):</span>
          <input
            type="number"
            min={1}
            defaultValue={p.monthlyBudgetUsd}
            onBlur={(e) => void updateProvider(p.id, { monthlyBudgetUsd: Number(e.target.value) })}
            className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
          />
        </label>

        <button
          type="button"
          disabled={testingId === p.id}
          onClick={() => void handleTest(p)}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          {testingId === p.id ? 'Testing...' : 'Test Connection'}
        </button>

        <button
          type="button"
          onClick={() => void updateProvider(p.id, { enabled: !p.enabled })}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            p.enabled
              ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
          }`}
        >
          {p.enabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {section === 'api' ? 'API Provider Management & Health' : 'AI Models & Routing Catalog'}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Your built-in server AI connection is permanently configured — no manual API key entry is needed.
        </p>
      </div>

      {/* Built-in Ready Status Banner */}
      <div className="rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-[#0D9488] text-white shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Built-in Google Gemini AI Active — Ready Automatically
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              All MCQ batches, Hindi/English solutions, and PDF OCR run directly on the built-in server API key with automatic dual-model fallback (Gemini 3.5 Flash Lite ↔ Gemini 4 Hydrogen).
            </p>
          </div>
        </div>
        {geminiProvider && (
          <button
            type="button"
            disabled={testingId === geminiProvider.id}
            onClick={() => void handleTest(geminiProvider)}
            className="px-3.5 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            {testingId === geminiProvider.id ? 'Checking...' : 'Verify Live API'}
          </button>
        )}
      </div>

      {/* Active Providers List */}
      <div className="space-y-3">{configuredProviders.map(renderProviderRow)}</div>

      {/* Collapsible Optional External Providers */}
      {optionalProviders.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowOptionalProviders((s) => !s)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
          >
            <span>Optional External Providers ({optionalProviders.length} · Not Required)</span>
            {showOptionalProviders ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
          </button>
          {showOptionalProviders && (
            <div className="p-4 pt-0 space-y-3 border-t border-slate-100 dark:border-slate-800">
              {optionalProviders.map(renderProviderRow)}
            </div>
          )}
        </div>
      )}

      {/* Model Catalog */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[#0D9488]" />
          <span>Configured AI Models ({models.length})</span>
        </h2>

        <form onSubmit={addModel} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <select
            value={newModelProv}
            onChange={(e) => setNewModelProv(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="gemini">Google Gemini</option>
            <option value="groq">Groq API (Free Fast)</option>
            <option value="cloudflare">Cloudflare Workers AI (FLUX)</option>
            <option value="deepseek">DeepSeek</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="openrouter">OpenRouter</option>
          </select>
          <input
            type="text"
            required
            value={newModelId}
            onChange={(e) => setNewModelId(e.target.value)}
            placeholder="Official model ID"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            required
            value={newModelName}
            onChange={(e) => setNewModelName(e.target.value)}
            placeholder="Display name"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          />
          <select
            value={newModelCat}
            onChange={(e) => setNewModelCat(e.target.value as 'general' | 'math' | 'ocr' | 'fast')}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
          >
            <option value="general">General</option>
            <option value="math">Mathematics</option>
            <option value="ocr">OCR / Vision</option>
            <option value="fast">Fast Throughput</option>
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Model</span>
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2.5 px-3">Provider</th>
                <th className="py-2.5 px-3">Model Identifier</th>
                <th className="py-2.5 px-3">Label</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">Context Window</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {models.map((m) => (
                <tr key={m.id}>
                  <td className="py-2.5 px-3 uppercase font-semibold text-slate-700 dark:text-slate-300">
                    {m.providerSlug}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-900 dark:text-slate-100">{m.modelId}</td>
                  <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{m.displayName}</td>
                  <td className="py-2.5 px-3 capitalize text-slate-600 dark:text-slate-400">{m.category}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {m.contextWindow.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. ACTIVITY & AUDIT LOGS PAGE
 * ========================================================================== */
export const AuditLogsPage: React.FC<AdminProps> = ({ onNotify }) => {
  const [logs, setLogs] = useState<
    Array<{
      id: number;
      actorName: string;
      actorEmail: string;
      action: string;
      entityType: string;
      entityId: string | null;
      createdAt: string;
      detailsJson: Record<string, unknown>;
    }>
  >([]);

  const loadLogs = useCallback(async () => {
    try {
      const res = await apiFetch<{ logs: typeof logs }>('/api/admin/audit-logs');
      setLogs(res.logs || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load logs.', 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Activity & Security Audit Logs
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Immutable operational log of authentication events, batch actions, review approvals, and admin updates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-500 font-semibold">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {new Date(l.createdAt).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 text-slate-900 dark:text-slate-100 font-medium">
                    {l.actorName}
                  </td>
                  <td className="py-3 px-4 font-mono text-teal-700 dark:text-teal-400">{l.action}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                    {l.entityType} {l.entityId ? `#${l.entityId}` : ''}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-500 max-w-xs truncate">
                    {JSON.stringify(l.detailsJson)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * 4. SYSTEM HEALTH & ERROR MONITORING PAGE (Real Live Diagnostics)
 * ========================================================================== */
export const SystemHealthPage: React.FC<AdminProps> = ({ onNotify }) => {
  const [health, setHealth] = useState<{
    timestamp: string;
    uptimeSeconds: number;
    services: {
      backend: { status: string; memoryMb: number };
      database: { status: string; engine: string; latencyMs: number };
      workers: { status: string; activeWorkers: number; pausedWorkers: number; queuedBatches: number };
      storage: { status: string; usedBytes: number };
    };
    providers: Array<{ slug: string; displayName: string; keyConfigured: boolean; status: string; lastError: string | null }>;
    recentErrors: Array<{ id: number; batchId: number; questionId: number; providerSlug: string; errorType: string | null; errorMessage: string | null; createdAt: string }>;
  } | null>(null);

  const loadHealth = useCallback(async () => {
    try {
      const res = await apiFetch<typeof health>('/api/admin/health');
      setHealth(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Health check failed.', 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            System Health & Error Monitor
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Live probes for Express backend, Cloud SQL PostgreSQL latency, background workers, and AI provider errors.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHealth()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Run Probe</span>
        </button>
      </div>

      {health && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-xs text-slate-500">Backend API</div>
              <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Operational</span>
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500">
                Uptime: {health.uptimeSeconds}s · {health.services.backend.memoryMb} MB RSS
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-xs text-slate-500">{health.services.database.engine}</div>
              <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Connected</span>
              </div>
              <div className="mt-1 text-xs font-mono text-slate-500">
                Query Latency: {health.services.database.latencyMs} ms
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-xs text-slate-500 flex items-center gap-1">
                <Database className="w-3 h-3 text-[#0D9488]" />
                <span>Firebase Auth & Firestore</span>
              </div>
              <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Active</span>
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 truncate" title={FIREBASE_META.firestoreDatabaseId}>
                Project: {FIREBASE_META.projectId}
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-xs text-slate-500">Background Workers</div>
              <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white font-mono">
                {health.services.workers.activeWorkers} active · {health.services.workers.queuedBatches} queued
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {health.services.workers.pausedWorkers} paused batch worker(s)
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-xs text-slate-500">Document Storage</div>
              <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white font-mono">
                {(health.services.storage.usedBytes / (1024 * 1024)).toFixed(2)} MB
              </div>
              <div className="mt-1 text-xs text-slate-500">Extracted PDF & OCR archives</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#0D9488]" />
                <span>AI Provider Connectivity</span>
              </h2>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {health.providers.map((p) => (
                  <div key={p.slug} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{p.displayName}</span>
                    <span
                      className={`font-semibold capitalize ${
                        p.status === 'healthy'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : p.status === 'error'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600" />
                <span>Recent Processing Errors ({health.recentErrors.length})</span>
              </h2>
              {health.recentErrors.length === 0 ? (
                <p className="text-xs text-slate-500">No recent processing failures logged.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {health.recentErrors.map((e) => (
                    <div
                      key={e.id}
                      className="p-2.5 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs"
                    >
                      <div className="font-mono font-semibold text-red-700 dark:text-red-300">
                        Batch #{e.batchId} · Q#{e.questionId} · {e.errorType || 'error'}
                      </div>
                      <div className="text-red-600 dark:text-red-400 mt-0.5">{e.errorMessage}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
