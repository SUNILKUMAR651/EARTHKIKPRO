import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Download, FileText, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

interface ExtractedPage {
  pageNumber: number;
  text: string;
  method: 'embedded_text' | 'ai_vision_ocr';
  confidence: number;
  warnings: string[];
}

interface UploadedDocRecord {
  id: number;
  fileName: string;
  pageCount: number;
  extractionMode: string;
  rawText: string;
  extractedPagesJson: ExtractedPage[];
  lowConfidenceCount: number;
  createdAt: string;
}

interface PdfExtractionPageProps {
  onSendToNewBatch: (rawText: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PdfExtractionPage: React.FC<PdfExtractionPageProps> = ({
  onSendToNewBatch,
  onNotify,
}) => {
  const [mode, setMode] = useState<'auto' | 'text' | 'vision_ocr'>('auto');
  const [pageRange, setPageRange] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [activeDoc, setActiveDoc] = useState<UploadedDocRecord | null>(null);
  const [editableText, setEditableText] = useState('');
  const [history, setHistory] = useState<UploadedDocRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiFetch<{ documents: UploadedDocRecord[] }>('/api/documents')
      .then((res) => setHistory(res.documents || []))
      .catch(() => {});
  }, []);

  const handleExtract = async (file: File) => {
    setExtracting(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('mode', mode);
      if (pageRange.trim()) formData.append('pageRange', pageRange.trim());

      const res = await apiFetch<{ document: UploadedDocRecord; detectedQuestionsCount: number }>(
        '/api/documents/extract',
        { method: 'POST', body: formData },
      );
      setActiveDoc(res.document);
      setEditableText(res.document.rawText);
      setHistory((prev) => [res.document, ...prev]);
      onNotify(
        `Extracted ${res.document.pageCount} page(s) · ${res.detectedQuestionsCount} MCQs detected.`,
        'success',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Extraction failed.');
    } finally {
      setExtracting(false);
    }
  };

  const downloadExtractedTxt = () => {
    if (!editableText) return;
    const blob = new Blob([editableText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDoc?.fileName.replace(/\.[^.]+$/, '') || 'extracted'}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          PDF & Scanned Paper Extraction
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Extract text-based or scanned Hindi, English, bilingual, and math exam papers with page references and OCR review.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Upload & Options Bar */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="pdf-mode" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Extraction Strategy
            </label>
            <select
              id="pdf-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'auto' | 'text' | 'vision_ocr')}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="auto">Auto (Embedded Text → Vision OCR fallback)</option>
              <option value="text">Embedded Text Only (Fastest)</option>
              <option value="vision_ocr">Gemini Vision OCR (Scanned / Hindi / Math)</option>
            </select>
          </div>

          <div>
            <label htmlFor="pdf-pages" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Page Range (Optional)
            </label>
            <input
              id="pdf-pages"
              type="text"
              value={pageRange}
              onChange={(e) => setPageRange(e.target.value)}
              placeholder="e.g., 1-5 or 2"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-end">
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleExtract(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={extracting}
              onClick={() => inputRef.current?.click()}
              className="w-full py-2.5 px-4 rounded-lg bg-[#0D9488] hover:bg-teal-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>{extracting ? 'Extracting Document...' : 'Select PDF or Image'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Side-by-side Page Diagnostics & Editable Output */}
      {activeDoc && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Page Breakdown — {activeDoc.fileName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeDoc.pageCount} page(s) · {activeDoc.lowConfidenceCount} flagged low-confidence
              </p>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
              {(activeDoc.extractedPagesJson || []).map((p) => (
                <div key={p.pageNumber} className="p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Page {p.pageNumber}
                    </span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">
                      {p.method === 'ai_vision_ocr' ? 'Vision OCR' : 'Embedded Text'} ·{' '}
                      {Math.round(p.confidence * 100)}%
                    </span>
                  </div>
                  {p.warnings.length > 0 && (
                    <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{p.warnings.join('; ')}</span>
                    </div>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-4 whitespace-pre-wrap">
                    {p.text || '[No text extracted on this page]'}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Editable Extracted Content
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={downloadExtractedTxt}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download TXT</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSendToNewBatch(editableText, activeDoc.fileName.replace(/\.[^.]+$/, ''))
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Convert to New Batch</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <textarea
              rows={18}
              value={editableText}
              onChange={(e) => setEditableText(e.target.value)}
              className="w-full flex-1 px-3.5 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 font-mono text-xs text-slate-900 dark:text-slate-100 leading-relaxed"
            />
          </div>
        </div>
      )}

      {/* Extraction History */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Recent Extracted Documents
          </h2>
        </div>
        {history.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No documents extracted yet. Upload an exam PDF or scanned page image above.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {history.map((doc) => (
              <div
                key={doc.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-[#0D9488] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {doc.fileName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {doc.pageCount} page(s) · {doc.extractionMode} ·{' '}
                      {new Date(doc.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDoc(doc);
                      setEditableText(doc.rawText);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Inspect
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendToNewBatch(doc.rawText, doc.fileName.replace(/\.[^.]+$/, ''))}
                    className="px-3 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold hover:bg-teal-700 cursor-pointer"
                  >
                    Create Batch
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
