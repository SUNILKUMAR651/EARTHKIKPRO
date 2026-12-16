import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

interface SearchableComboboxProps {
  label: string;
  value: string;
  options: string[];
  placeholder?: string;
  allowCustom?: boolean;
  customActionLabel?: string;
  onChange: (val: string) => void;
  onAddCustom?: (name: string) => void | Promise<void>;
}

export const SearchableCombobox: React.FC<SearchableComboboxProps> = ({
  label,
  value,
  options,
  placeholder = 'Select or search...',
  allowCustom = false,
  customActionLabel = 'Add custom entry',
  onChange,
  onAddCustom,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const unique = Array.from(new Set(options));
    if (!q) return unique;
    return unique.filter((opt) => opt.toLowerCase().includes(q));
  }, [options, query]);

  const handleSaveCustom = async () => {
    const trimmed = customInput.trim();
    if (!trimmed) return;
    if (onAddCustom) {
      await onAddCustom(trimmed);
    }
    onChange(trimmed);
    setCustomInput('');
    setAdding(false);
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
        {label}
      </label>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-left text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2 hover:border-slate-400 dark:hover:border-slate-600 cursor-pointer"
      >
        <span className="truncate">{value || placeholder}</span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
          <div className="p-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${label.toLowerCase()}...`}
              className="w-full text-xs bg-transparent text-slate-900 dark:text-slate-100 outline-none placeholder:text-slate-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-xs text-slate-500">No matches found.</div>
            ) : (
              filtered.map((opt) => {
                const selected = opt === value;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      onChange(opt);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full px-3 py-2 text-xs text-left flex items-center justify-between gap-2 cursor-pointer ${
                      selected
                        ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="truncate">{opt}</span>
                    {selected && <Check className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {allowCustom && (
            <div className="p-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
              {!adding ? (
                <button
                  type="button"
                  onClick={() => {
                    setAdding(true);
                    setCustomInput(query);
                  }}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-semibold text-[#0D9488] hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{customActionLabel}</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSaveCustom();
                      }
                    }}
                    placeholder="Enter custom name..."
                    className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveCustom()}
                    className="px-2.5 py-1.5 rounded-md bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface MultiSubjectComboboxProps {
  label: string;
  selected: string[];
  options: string[];
  onChange: (next: string[]) => void;
  onAddCustom?: (name: string) => void | Promise<void>;
}

export const MultiSubjectCombobox: React.FC<MultiSubjectComboboxProps> = ({
  label,
  selected,
  options,
  onChange,
  onAddCustom,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [customName, setCustomName] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const unique = Array.from(new Set([...selected, ...options]));
    if (!q) return unique;
    return unique.filter((opt) => opt.toLowerCase().includes(q));
  }, [options, selected, query]);

  const toggle = (subject: string) => {
    if (selected.includes(subject)) {
      if (selected.length === 1) return; // keep at least 1 subject
      onChange(selected.filter((s) => s !== subject));
    } else {
      onChange([...selected, subject]);
    }
  };

  const addCustom = async () => {
    const trimmed = customName.trim();
    if (!trimmed) return;
    if (onAddCustom) await onAddCustom(trimmed);
    if (!selected.includes(trimmed)) onChange([...selected, trimmed]);
    setCustomName('');
  };

  return (
    <div ref={wrapRef} className="relative">
      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
        {label}
      </label>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-left text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2 hover:border-slate-400 dark:hover:border-slate-600 cursor-pointer"
      >
        <span className="truncate">
          {selected.length > 0 ? selected.join(', ') : 'Select one or more subjects'}
        </span>
        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden">
          <div className="p-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search subjects (multi-select)..."
              className="w-full text-xs bg-transparent text-slate-900 dark:text-slate-100 outline-none placeholder:text-slate-400"
            />
          </div>

          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
            {filtered.map((subj) => {
              const checked = selected.includes(subj);
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => toggle(subj)}
                  className={`w-full px-3 py-2 text-xs text-left flex items-center justify-between gap-2 cursor-pointer ${
                    checked
                      ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">{subj}</span>
                  {checked && <Check className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="p-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center gap-1.5">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addCustom();
                }
              }}
              placeholder="Add custom subject..."
              className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => void addCustom()}
              className="px-2.5 py-1.5 rounded-md bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
            >
              Add
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
