import React, { useEffect, useState } from 'react';
import { Download, Save, Trash2 } from 'lucide-react';
import { apiDownload, apiFetch } from '../lib/api.ts';
import { recordExportToFirestore } from '../lib/firestoreSync.ts';
import type { BatchRecord, ExportTemplateRecord } from '../types/app.ts';

interface ExportTemplatesPageProps {
  orgName: string;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const FORMATS: Array<{ id: ExportTemplateRecord['format']; label: string }> = [
  { id: 'pdf', label: 'PDF Document (.pdf)' },
  { id: 'docx', label: 'Microsoft Word (.docx)' },
  { id: 'xlsx', label: 'Excel Workbook (.xlsx)' },
  { id: 'csv', label: 'CSV Spreadsheet (.csv)' },
  { id: 'json', label: 'Structured JSON (.json)' },
  { id: 'txt', label: 'Plain Text (.txt)' },
  { id: 'md', label: 'Markdown (.md)' },
  { id: 'html', label: 'Printable HTML (.html)' },
];

export const ExportTemplatesPage: React.FC<ExportTemplatesPageProps> = ({ orgName, onNotify }) => {
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [templates, setTemplates] = useState<ExportTemplateRecord[]>([]);
  const [history, setHistory] = useState<Array<{ id: number; format: string; fileName: string; questionCount: number; createdAt: string }>>([]);

  const [selectedBatchId, setSelectedBatchId] = useState<number | ''>('');
  const [onlyApproved, setOnlyApproved] = useState(false);
  const [format, setFormat] = useState<ExportTemplateRecord['format']>('pdf');
  const [title, setTitle] = useState(`${orgName} Practice Set`);
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [includeExplanations, setIncludeExplanations] = useState(true);
  const [separateAnswerKey, setSeparateAnswerKey] = useState(false);
  const [numberingMode, setNumberingMode] = useState<'original' | 'sequential'>('original');
  const [headerText, setHeaderText] = useState(`${orgName} — Official Practice Set`);
  const [footerText, setFooterText] = useState(`Prepared with ${orgName}`);
  const [watermarkText, setWatermarkText] = useState(orgName);
  const [showPageNumbers, setShowPageNumbers] = useState(true);
  const [templateName, setTemplateName] = useState('');
  const [exporting, setExporting] = useState(false);

  const loadData = () => {
    Promise.all([
      apiFetch<{ batches: BatchRecord[] }>('/api/batches?pageSize=50'),
      apiFetch<{
        templates: ExportTemplateRecord[];
        history: Array<{ id: number; format: string; fileName: string; questionCount: number; createdAt: string }>;
      }>('/api/exports/templates'),
    ])
      .then(([bRes, eRes]) => {
        setBatches(bRes.batches || []);
        if (bRes.batches?.length && selectedBatchId === '') {
          setSelectedBatchId(bRes.batches[0].id);
          setTitle(bRes.batches[0].title);
        }
        setTemplates(eRes.templates || []);
        setHistory(eRes.history || []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, []);

  const applyTemplate = (tpl: ExportTemplateRecord) => {
    setFormat(tpl.format);
    setIncludeAnswers(tpl.configJson.includeAnswers);
    setIncludeExplanations(tpl.configJson.includeExplanations);
    setSeparateAnswerKey(tpl.configJson.separateAnswerKey);
    setNumberingMode(tpl.configJson.numberingMode);
    setHeaderText(tpl.configJson.headerText);
    setFooterText(tpl.configJson.footerText);
    setWatermarkText(tpl.configJson.watermarkText);
    setShowPageNumbers(tpl.configJson.showPageNumbers);
    onNotify(`Applied template "${tpl.name}".`, 'success');
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await apiDownload(
        '/api/exports/generate',
        {
          batchId: selectedBatchId === '' ? null : Number(selectedBatchId),
          onlyApproved,
          format,
          title,
          includeAnswers,
          includeExplanations,
          separateAnswerKey,
          numberingMode,
          headerText,
          footerText,
          watermarkText,
          showPageNumbers,
        },
        `export.${format}`,
      );
      const selectedBatch = batches.find((b) => b.id === Number(selectedBatchId));
      void recordExportToFirestore({
        batchId: selectedBatchId === '' ? 0 : Number(selectedBatchId),
        title,
        format,
        questionCount: selectedBatch?.completedQuestions || selectedBatch?.totalQuestions || 0,
      });
      onNotify(`Exported ${format.toUpperCase()} document successfully.`, 'success');
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export generation failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateName.trim()) {
      onNotify('Enter a template name first.', 'error');
      return;
    }
    try {
      await apiFetch('/api/exports/templates', {
        method: 'POST',
        body: JSON.stringify({
          name: templateName.trim(),
          format,
          configJson: {
            includeAnswers,
            includeExplanations,
            separateAnswerKey,
            bilingualLayout: false,
            numberingMode,
            headerText,
            footerText,
            watermarkText,
            showPageNumbers,
            fontFamily: 'Plus Jakarta Sans',
          },
        }),
      });
      setTemplateName('');
      onNotify('Export template saved.', 'success');
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save template.', 'error');
    }
  };

  const handleDeleteTemplate = async (id: number) => {
    try {
      await apiFetch(`/api/exports/templates/${id}`, { method: 'DELETE' });
      onNotify('Template deleted.', 'success');
      loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          Export Center & Templates
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Generate publication-ready PDF, Word DOCX, Excel XLSX, CSV, JSON, TXT, Markdown, and HTML files.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Export Builder */}
        <div className="xl:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Export Configuration
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="exp-source" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Source Batch
              </label>
              <select
                id="exp-source"
                value={selectedBatchId}
                onChange={(e) => {
                  const val = e.target.value ? Number(e.target.value) : '';
                  setSelectedBatchId(val);
                  const found = batches.find((b) => b.id === val);
                  if (found) setTitle(found.title);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">All Organization Questions</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.totalQuestions} Qs)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="exp-format" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Output Format
              </label>
              <select
                id="exp-format"
                value={format}
                onChange={(e) => setFormat(e.target.value as ExportTemplateRecord['format'])}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {FORMATS.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="exp-title" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Document Title
              </label>
              <input
                id="exp-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="exp-numbering" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Question Numbering
              </label>
              <select
                id="exp-numbering"
                value={numberingMode}
                onChange={(e) => setNumberingMode(e.target.value as 'original' | 'sequential')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="original">Preserve Original Numbers</option>
                <option value="sequential">Renumber Sequentially (1, 2, 3...)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="exp-header" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Header Text
              </label>
              <input
                id="exp-header"
                type="text"
                value={headerText}
                onChange={(e) => setHeaderText(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="exp-footer" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Footer Text
              </label>
              <input
                id="exp-footer"
                type="text"
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="exp-watermark" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Watermark
              </label>
              <input
                id="exp-watermark"
                type="text"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2 text-xs text-slate-700 dark:text-slate-300">
            {[
              { label: 'Include Answers', checked: includeAnswers, onChange: setIncludeAnswers },
              { label: 'Include Point-wise Discussion', checked: includeExplanations, onChange: setIncludeExplanations },
              {
                label: 'Separate Answer Key + Discussion (Exam Book)',
                checked: separateAnswerKey,
                onChange: setSeparateAnswerKey,
              },
              { label: 'Approved Questions Only', checked: onlyApproved, onChange: setOnlyApproved },
              { label: 'Show Page Numbers', checked: showPageNumbers, onChange: setShowPageNumbers },
            ].map((opt) => (
              <label key={opt.label} className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={opt.checked}
                  onChange={(e) => opt.onChange(e.target.checked)}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{exporting ? 'Generating File...' : `Download ${format.toUpperCase()}`}</span>
            </button>

            <div className="flex-1 flex items-center gap-2 min-w-[220px]">
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Save preset as template..."
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleSaveTemplate()}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Saved Templates & Recent Export Jobs */}
        <div className="xl:col-span-5 space-y-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-white">
              Saved Export Templates ({templates.length})
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {templates.map((tpl) => (
                <div key={tpl.id} className="p-3.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {tpl.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {tpl.format.toUpperCase()} · {tpl.configJson.separateAnswerKey ? 'Separate Key' : 'Inline Answers'}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${tpl.name}`}
                    onClick={() => void handleDeleteTemplate(tpl.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-white">
              Recent Exports
            </div>
            {history.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Exported files will be logged here.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {history.map((h) => (
                  <div key={h.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                    <div className="truncate">
                      <span className="font-medium text-slate-900 dark:text-slate-100">{h.fileName}</span>
                      <div className="text-slate-500">
                        {h.questionCount} questions · {new Date(h.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span className="font-mono uppercase text-teal-700 dark:text-teal-400 font-semibold">
                      {h.format}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
