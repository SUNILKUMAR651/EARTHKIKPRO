import React, { useState } from 'react';
import { Download, Image as ImageIcon, Maximize2, X } from 'lucide-react';
import { parsePointWiseExplanation } from '../utils/explanationFormatter.ts';
import {
  sanitizeDiagramSvg,
  sanitizeRasterImageDataUrl,
  type ResolvedVisualKind,
} from '../utils/diagramHelper.ts';
import { MathText } from './MathText.tsx';

interface ExplanationViewProps {
  text: string;
  label?: string;
}

function buildSvgDataUrl(rawSvg: string): string | null {
  const clean = sanitizeDiagramSvg(rawSvg);
  if (!clean) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
}

function visualKindBadgeText(kind?: ResolvedVisualKind, source?: string): string {
  if (source) return source;
  switch (kind) {
    case 'python_fast_svg':
      return 'Python Fast SVG';
    case 'ai_image':
      return 'AI Picture · FLUX';
    case 'math_plot':
      return 'Math Graph · Python';
    case 'flowchart_mermaid':
      return 'Flowchart · Python';
    default:
      return 'Scientific SVG';
  }
}

function sanitizeDownloadName(caption: string): string {
  return (
    (caption || 'solution-diagram')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'solution-diagram'
  );
}

function downloadVisualFile(params: {
  caption: string;
  svg?: string;
  imageDataUrl?: string;
}) {
  const safeName = sanitizeDownloadName(params.caption);

  if (params.imageDataUrl) {
    const cleanImg = sanitizeRasterImageDataUrl(params.imageDataUrl);
    if (!cleanImg) return;
    const ext = cleanImg.startsWith('data:image/jpeg')
      ? 'jpg'
      : cleanImg.startsWith('data:image/webp')
        ? 'webp'
        : 'png';
    const a = document.createElement('a');
    a.href = cleanImg;
    a.download = `${safeName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  if (params.svg) {
    const clean = sanitizeDiagramSvg(params.svg);
    if (!clean) return;
    const blob = new Blob([clean], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.svg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}

export const ExplanationView: React.FC<ExplanationViewProps> = ({
  text,
  label = 'Solution:',
}) => {
  const [zoomedDiagram, setZoomedDiagram] = useState<{
    src: string;
    caption: string;
    svg?: string;
    imageDataUrl?: string;
    badge: string;
  } | null>(null);

  const parsed = parsePointWiseExplanation(text);
  if (!parsed.lead && parsed.items.length === 0) {
    return null;
  }

  return (
    <>
      <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 border-l-[3px] border-l-[#0D9488] text-xs text-slate-700 dark:text-slate-300 leading-relaxed space-y-2">
        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs tracking-wide">
          {label.endsWith(':') ? label : `${label}:`}
        </div>

        {parsed.lead && (
          <p className="text-slate-800 dark:text-slate-200 font-medium">
            <MathText text={parsed.lead} />
          </p>
        )}

        {parsed.items.length > 0 && (
          <div className="space-y-1.5">
            {parsed.items.map((item, idx) => {
              if (item.kind === 'heading') {
                return (
                  <div key={idx} className={idx > 0 ? 'pt-1.5' : ''}>
                    <span className="font-bold text-teal-800 dark:text-teal-300">
                      {item.title}:
                    </span>
                    {item.text && (
                      <span className="ml-1.5 text-slate-800 dark:text-slate-200">
                        <MathText text={item.text} />
                      </span>
                    )}
                  </div>
                );
              }

              if (item.kind === 'table' && item.headers && item.rows) {
                return (
                  <div
                    key={idx}
                    className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700 my-1.5"
                  >
                    <table className="w-full text-left border-collapse text-[11.5px]">
                      <thead>
                        <tr className="bg-teal-50/90 dark:bg-teal-950/60 border-b border-slate-200 dark:border-slate-700">
                          {item.headers.map((h, hIdx) => (
                            <th
                              key={hIdx}
                              className="px-2.5 py-1.5 font-semibold text-slate-900 dark:text-slate-100 border-r last:border-r-0 border-slate-200 dark:border-slate-700"
                            >
                              <MathText text={h} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {item.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx % 2 === 1
                                ? 'bg-slate-50/70 dark:bg-slate-800/40'
                                : 'bg-white dark:bg-slate-900/40'
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-2.5 py-1.5 text-slate-700 dark:text-slate-300 border-r last:border-r-0 border-slate-200 dark:border-slate-700"
                              >
                                <MathText text={cell} />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }

              if (item.kind === 'diagram' && (item.imageDataUrl || item.svg)) {
                const safeRaster = item.imageDataUrl
                  ? sanitizeRasterImageDataUrl(item.imageDataUrl)
                  : null;
                const src = safeRaster || (item.svg ? buildSvgDataUrl(item.svg) : null);
                if (!src) return null;
                const caption = item.caption || item.text || 'चित्र / Solution Diagram';
                const badge = visualKindBadgeText(item.visualKind, item.source);
                const dlExt = safeRaster
                  ? safeRaster.startsWith('data:image/jpeg')
                    ? 'JPG'
                    : 'PNG'
                  : 'SVG';
                return (
                  <figure
                    key={idx}
                    className="my-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white overflow-hidden shadow-xs"
                  >
                    <div className="px-3 py-1.5 bg-teal-50/80 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-[11px] font-semibold text-teal-800 dark:text-teal-300 min-w-0">
                        <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">चित्र / Figure</span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/90 dark:bg-slate-900 border border-teal-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                          {badge}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            downloadVisualFile({
                              caption,
                              svg: item.svg,
                              imageDataUrl: safeRaster ?? undefined,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          title={`Download ${dlExt} image`}
                        >
                          <Download className="w-3 h-3" />
                          <span>{dlExt}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setZoomedDiagram({
                              src,
                              caption,
                              svg: item.svg,
                              imageDataUrl: safeRaster ?? undefined,
                              badge,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[10.5px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                          title="Enlarge diagram"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Zoom</span>
                        </button>
                      </div>
                    </div>
                    <div className="p-2.5 bg-white flex justify-center">
                      <img
                        src={src}
                        alt={caption}
                        referrerPolicy="no-referrer"
                        className="w-full max-w-[620px] h-auto max-h-[400px] object-contain rounded"
                      />
                    </div>
                    <figcaption className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200 dark:border-slate-700 text-[11px] text-center italic text-slate-600 dark:text-slate-300">
                      <MathText text={caption} />
                    </figcaption>
                  </figure>
                );
              }

              if (item.kind === 'bullet') {
                return (
                  <div key={idx} className="flex items-start gap-2 pl-1">
                    <span className="text-[#0D9488] font-bold select-none leading-relaxed">•</span>
                    <span className="flex-1">
                      <MathText text={item.text} />
                    </span>
                  </div>
                );
              }

              if (item.kind === 'numbered') {
                return (
                  <div key={idx} className="flex items-start gap-2.5 pl-4">
                    <span className="min-w-[1.15rem] text-right font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                      {item.marker}
                    </span>
                    <span className="flex-1 text-slate-800 dark:text-slate-200">
                      <MathText text={item.text} />
                    </span>
                  </div>
                );
              }

              if (item.kind === 'subpoint') {
                return (
                  <div key={idx} className="flex items-start gap-1.5 pl-6">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                      {item.marker || '–'}
                    </span>
                    <span className="flex-1">
                      <MathText text={item.text} />
                    </span>
                  </div>
                );
              }

              if (item.kind === 'step') {
                return (
                  <div key={idx} className="pl-2 font-medium text-slate-800 dark:text-slate-200">
                    <MathText text={item.text} />
                  </div>
                );
              }

              return (
                <p key={idx} className="text-slate-700 dark:text-slate-300">
                  <MathText text={item.text} />
                </p>
              );
            })}
          </div>
        )}
      </div>

      {zoomedDiagram && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Enlarged solution diagram"
          onClick={() => setZoomedDiagram(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {zoomedDiagram.caption}
                </span>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 shrink-0">
                  {zoomedDiagram.badge}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    downloadVisualFile({
                      caption: zoomedDiagram.caption,
                      svg: zoomedDiagram.svg,
                      imageDataUrl: zoomedDiagram.imageDataUrl,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{zoomedDiagram.imageDataUrl ? 'Download Image' : 'Download SVG'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Close diagram preview"
                  onClick={() => setZoomedDiagram(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-5 bg-white flex items-center justify-center">
              <img
                src={zoomedDiagram.src}
                alt={zoomedDiagram.caption}
                referrerPolicy="no-referrer"
                className="w-full max-h-[75vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
