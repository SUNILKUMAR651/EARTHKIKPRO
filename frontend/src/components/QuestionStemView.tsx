import React from 'react';
import { MathText } from './MathText.tsx';
import { parseQuestionStemBlocks } from '../utils/explanationFormatter.ts';

interface QuestionStemViewProps {
  text: string;
  className?: string;
  compact?: boolean;
}

/**
 * Renders an MCQ question stem with KaTeX math support and automatic bordered tables
 * for Match-the-Following (सूची-I / सूची-II or List-I / List-II) and Markdown pipe tables.
 */
export const QuestionStemView: React.FC<QuestionStemViewProps> = ({
  text,
  className = '',
  compact = false,
}) => {
  const blocks = parseQuestionStemBlocks(text);

  if (blocks.length === 0) {
    return null;
  }

  const hasTable = blocks.some((b) => b.kind === 'table');

  if (!hasTable && blocks.length === 1 && blocks[0].kind === 'text') {
    return (
      <div className={className}>
        <MathText text={blocks[0].text} />
      </div>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {blocks.map((blk, idx) => {
        if (blk.kind === 'table') {
          return (
            <div
              key={`stem-tbl-${idx}`}
              className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-teal-50/90 dark:bg-teal-950/60 border-b border-slate-200 dark:border-slate-700">
                    {blk.headers.map((h, hi) => (
                      <th
                        key={hi}
                        className={`${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'} font-semibold text-slate-900 dark:text-slate-100 border-r last:border-r-0 border-slate-200 dark:border-slate-700`}
                      >
                        <MathText text={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {blk.rows.map((row, ri) => (
                    <tr
                      key={ri}
                      className="border-b last:border-b-0 border-slate-200/80 dark:border-slate-800 even:bg-slate-50/70 dark:even:bg-slate-800/40"
                    >
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className={`${compact ? 'px-2.5 py-1' : 'px-3 py-1.5'} text-slate-800 dark:text-slate-200 border-r last:border-r-0 border-slate-200/80 dark:border-slate-800 align-top font-normal`}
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

        const isCodeCue = /^(?:सही\s+)?(?:कूट|Codes?|Code)\s*[:：]?$/i.test(blk.text);
        return (
          <div
            key={`stem-txt-${idx}`}
            className={
              isCodeCue
                ? 'text-xs font-semibold text-teal-800 dark:text-teal-300 tracking-wide pt-0.5'
                : 'leading-relaxed'
            }
          >
            <MathText text={blk.text} />
          </div>
        );
      })}
    </div>
  );
};
