import React, { useCallback, useEffect, useState } from 'react';
import { Copy, History, Plus, Search, Star, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { renderPromptTemplate } from '../utils/mcqParser.ts';
import type { PromptTemplateRecord } from '../types/app.ts';

interface PromptLibraryPageProps {
  canManage: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const VARIABLES = [
  '{{question}}',
  '{{options}}',
  '{{subject}}',
  '{{language}}',
  '{{solution_length}}',
  '{{output_format}}',
];

export const PromptLibraryPage: React.FC<PromptLibraryPageProps> = ({ canManage, onNotify }) => {
  const [prompts, setPrompts] = useState<PromptTemplateRecord[]>([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<number | 'new' | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('BPSC Examination');
  const [description, setDescription] = useState('');
  const [content, setContent] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [isShared, setIsShared] = useState(true);
  const [changeNote, setChangeNote] = useState('');
  const [versions, setVersions] = useState<Array<{ id: number; versionNumber: number; changeNote: string; createdAt: string }>>([]);
  const [saving, setSaving] = useState(false);

  const loadPrompts = useCallback(async () => {
    try {
      const res = await apiFetch<{ prompts: PromptTemplateRecord[] }>('/api/prompts');
      const list = res.prompts || [];
      setPrompts(list);
      if (list.length > 0 && selectedId === null) {
        selectPrompt(list[0]);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load prompts.', 'error');
    }
  }, [onNotify, selectedId]);

  useEffect(() => {
    void loadPrompts();
  }, [loadPrompts]);

  const selectPrompt = (p: PromptTemplateRecord) => {
    setSelectedId(p.id);
    setName(p.name);
    setCategory(p.category);
    setDescription(p.description);
    setContent(p.content);
    setIsDefault(p.isDefault);
    setIsShared(p.isShared);
    setChangeNote('');
    apiFetch<{ versions: Array<{ id: number; versionNumber: number; changeNote: string; createdAt: string }> }>(
      `/api/prompts/${p.id}/versions`,
    )
      .then((res) => setVersions(res.versions || []))
      .catch(() => setVersions([]));
  };

  const startNew = () => {
    setSelectedId('new');
    setName('');
    setCategory('Custom Formatting');
    setDescription('');
    setContent(
      'Format and solve this {{subject}} MCQ in {{language}} with {{solution_length}}.\n\nQuestion:\n{{question}}\n\nOptions:\n{{options}}',
    );
    setIsDefault(false);
    setIsShared(true);
    setChangeNote('Initial version');
    setVersions([]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (selectedId === 'new') {
        const res = await apiFetch<{ prompt: PromptTemplateRecord }>('/api/prompts', {
          method: 'POST',
          body: JSON.stringify({ name, category, description, content, isDefault, isShared, changeNote }),
        });
        onNotify(`Created "${res.prompt.name}".`, 'success');
        await loadPrompts();
        selectPrompt(res.prompt);
      } else if (typeof selectedId === 'number') {
        const res = await apiFetch<{ prompt: PromptTemplateRecord }>(`/api/prompts/${selectedId}`, {
          method: 'PATCH',
          body: JSON.stringify({ name, category, description, content, isDefault, isShared, changeNote }),
        });
        onNotify(`Updated "${res.prompt.name}" (v${res.prompt.currentVersion}).`, 'success');
        await loadPrompts();
        selectPrompt(res.prompt);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save prompt.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (id: number) => {
    try {
      const res = await apiFetch<{ prompt: PromptTemplateRecord }>(`/api/prompts/${id}/duplicate`, {
        method: 'POST',
      });
      onNotify('Prompt duplicated.', 'success');
      await loadPrompts();
      selectPrompt(res.prompt);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Duplicate failed.', 'error');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/prompts/${id}`, { method: 'DELETE' });
      onNotify('Prompt deleted.', 'success');
      setSelectedId(null);
      await loadPrompts();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const filtered = prompts.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.category.toLowerCase().includes(search.toLowerCase()),
  );

  const previewRendered = renderPromptTemplate(content, {
    question: 'Which planet is known as the Red Planet?',
    options: '(A) Earth\n(B) Mars\n(C) Jupiter\n(D) Venus',
    subject: 'General Science',
    language: 'English',
    solution_length: 'Exam-Oriented Explanation',
    output_format: '(A) (B) (C) (D)',
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Custom Prompt Library
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Exam-tuned templates for BPSC, Bihar Police, Daroga, SSC, Railway, UPSC, Math, and Bilingual publishing with version tracking.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-sm font-semibold cursor-pointer self-start"
          >
            <Plus className="w-4 h-4" />
            <span>New Prompt Template</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search exam templates..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
            {filtered.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectPrompt(p)}
                className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                  selectedId === p.id
                    ? 'bg-teal-50/70 dark:bg-teal-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {p.name}
                  </span>
                  {p.isDefault && <Star className="w-3.5 h-3.5 text-amber-500 shrink-0 fill-amber-500" />}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {p.category} · v{p.currentVersion} · {p.isShared ? 'Team Shared' : 'Private'}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="xl:col-span-8 space-y-6">
          <form
            onSubmit={handleSave}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {selectedId === 'new' ? 'Create Prompt Template' : 'Edit Prompt Template'}
              </h2>
              {typeof selectedId === 'number' && canManage && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDuplicate(selectedId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(selectedId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-medium text-red-600 dark:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="tpl-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Template Name
                </label>
                <input
                  id="tpl-name"
                  type="text"
                  required
                  disabled={!canManage}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="tpl-cat" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Exam Category
                </label>
                <input
                  id="tpl-cat"
                  type="text"
                  required
                  disabled={!canManage}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor="tpl-desc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Description
              </label>
              <input
                id="tpl-desc"
                type="text"
                disabled={!canManage}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="tpl-content" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Prompt Instructions
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {VARIABLES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setContent((prev) => `${prev}${prev.endsWith(' ') ? '' : ' '}${v}`)}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px] text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                id="tpl-content"
                rows={7}
                required
                disabled={!canManage}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs text-slate-900 dark:text-slate-100 leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={isDefault}
                  onChange={(e) => setIsDefault(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                <span>Set as organization default</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={isShared}
                  onChange={(e) => setIsShared(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                <span>Share with all team members</span>
              </label>
            </div>

            {canManage && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2">
                <input
                  type="text"
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                  placeholder="Optional version change note..."
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Prompt Template'}
                </button>
              </div>
            )}
          </form>

          {/* Live Preview & Version History */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Rendered Sample Preview
              </h3>
              <pre className="text-xs font-mono text-slate-600 dark:text-slate-300 whitespace-pre-wrap bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                {previewRendered}
              </pre>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                <History className="w-3.5 h-3.5" />
                <span>Version History</span>
              </div>
              {versions.length === 0 ? (
                <p className="text-xs text-slate-500">Save the prompt to record version checkpoints.</p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {versions.map((v) => (
                    <div key={v.id} className="text-xs text-slate-600 dark:text-slate-300 pb-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                      <span className="font-mono font-semibold text-slate-900 dark:text-white">
                        v{v.versionNumber}
                      </span>{' '}
                      · {v.changeNote}
                      <div className="text-[11px] text-slate-400">
                        {new Date(v.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
