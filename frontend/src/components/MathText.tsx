import React, { useMemo } from 'react';
import katex from 'katex';
import { normalizeBareLatexOutsideDelimiters } from '../utils/mathSanitizer.ts';

interface MathTextProps {
  text: string | null | undefined;
  className?: string;
}

interface Segment {
  kind: 'text' | 'inline-math' | 'block-math';
  value: string;
}

function splitMathSegments(input: string): Segment[] {
  const segments: Segment[] = [];
  const regex = /\$\$([\s\S]+?)\$\$|\$([^\n$]+?)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', value: input.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined) {
      segments.push({ kind: 'block-math', value: match[1] });
    } else if (match[2] !== undefined) {
      segments.push({ kind: 'inline-math', value: match[2] });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({ kind: 'text', value: input.slice(lastIndex) });
  }
  return segments;
}

export const MathText: React.FC<MathTextProps> = ({ text, className = '' }) => {
  const segments = useMemo(
    () => splitMathSegments(normalizeBareLatexOutsideDelimiters(text || '')),
    [text],
  );

  if (!text) return null;

  return (
    <span className={`whitespace-pre-wrap leading-relaxed ${className}`}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }
        try {
          const html = katex.renderToString(seg.value, {
            displayMode: seg.kind === 'block-math',
            throwOnError: false,
            strict: false,
            trust: false,
          });
          return (
            <span
              key={idx}
              className={seg.kind === 'block-math' ? 'block my-2 overflow-x-auto' : 'inline-block align-baseline mx-0.5'}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <code key={idx} className="font-mono text-xs">{seg.value}</code>;
        }
      })}
    </span>
  );
};
