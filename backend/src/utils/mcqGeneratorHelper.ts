import { normalizeBareLatexOutsideDelimiters } from './mathSanitizer.ts';

export interface GeneratedMCQItem {
  number: string;
  questionText: string;
  options: Array<{ key: string; text: string }>;
  correctOption: string;
  correctAnswerText: string;
  explanation: string;
  subject: string;
  topic: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  language: 'English' | 'Hindi' | 'Bilingual';
  needsDiagram?: boolean;
}

export function clampRequestedCount(rawCount: unknown): number {
  const n = Number(rawCount);
  if (!Number.isFinite(n)) return 10;
  return Math.min(Math.max(Math.round(n), 1), 60);
}

export function planGenerationBatches(totalCount: number, maxPerBatch = 15): number[] {
  const count = clampRequestedCount(totalCount);
  const batches: number[] = [];
  let remaining = count;
  while (remaining > 0) {
    const next = Math.min(remaining, maxPerBatch);
    batches.push(next);
    remaining -= next;
  }
  return batches;
}

/**
 * Removes trailing lines inside a question stem that merely duplicate the MCQ option texts
 * (e.g., when an LLM repeats "- a-2, b-1, c-4, d-3" below "कूट:" inside questionText).
 */
export function stripDuplicateOptionsFromStem(
  questionText: string,
  options: Array<{ key: string; text: string }>,
): string {
  if (!questionText || options.length === 0) return questionText;
  const optNormSet = new Set(
    options
      .map((o) => o.text.toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, ''))
      .filter((s) => s.length >= 4),
  );
  if (optNormSet.size === 0) return questionText;

  const lines = questionText.replace(/\r\n/g, '\n').split('\n');
  const filtered = lines.filter((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('|')) return true;
    const stripped = trimmed
      .replace(/^(?:[-•*–—]\s*|\(?[A-Ea-eक-ङ]\)[.):\s-]*|[A-Ea-eक-ङ][.):]\s*)/, '')
      .trim();
    const norm = stripped.toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, '');
    return !optNormSet.has(norm);
  });

  return filtered.join('\n').trim();
}

export function normalizeGeneratedMCQs(
  rawItems: unknown[],
  fallbackSubject: string,
  fallbackLanguage: string,
): GeneratedMCQItem[] {
  const normalized: GeneratedMCQItem[] = [];
  const seenStems = new Set<string>();

  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const rawQText = String(obj.question || obj.questionText || obj.formatted_question || '').trim();
    if (rawQText.length < 5) continue;

    const rawOpts = Array.isArray(obj.options) ? obj.options : [];
    const options: Array<{ key: string; text: string }> = rawOpts
      .slice(0, 5)
      .map((opt, idx) => {
        if (typeof opt === 'string') {
          const m = opt.match(/^\(?([A-Ea-e])\)?[.)\s:-]+([\s\S]+)$/);
          return {
            key: (m ? m[1] : String.fromCharCode(65 + idx)).toUpperCase(),
            text: (m ? m[2] : opt).trim(),
          };
        }
        const o = (opt ?? {}) as Record<string, unknown>;
        const key = String(o.key || String.fromCharCode(65 + idx))
          .replace(/[().\s]/g, '')
          .toUpperCase()
          .slice(0, 1);
        return {
          key: /^[A-E]$/.test(key) ? key : String.fromCharCode(65 + idx),
          text: String(o.text || '').trim(),
        };
      })
      .filter((o) => o.text.length > 0);

    if (options.length < 2) continue;

    const cleanedOptions = options.map((o) => ({
      key: o.key,
      text: normalizeBareLatexOutsideDelimiters(o.text).trim(),
    }));

    const qText = normalizeBareLatexOutsideDelimiters(
      stripDuplicateOptionsFromStem(rawQText, cleanedOptions),
    );
    const dedupeKey = qText.toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
    if (seenStems.has(dedupeKey)) continue;
    seenStems.add(dedupeKey);

    let correctKey = String(obj.correct_option || obj.correctOption || '')
      .replace(/[().\s]/g, '')
      .toUpperCase()
      .slice(0, 1);

    let matchedOpt = cleanedOptions.find((o) => o.key === correctKey);
    if (!matchedOpt) {
      matchedOpt = cleanedOptions[0];
      correctKey = matchedOpt.key;
    }

    const diffRaw = String(obj.difficulty || 'Medium');
    const difficulty: 'Easy' | 'Medium' | 'Hard' =
      diffRaw === 'Easy' || diffRaw === 'Hard' ? diffRaw : 'Medium';

    const langRaw = String(obj.language || fallbackLanguage || 'English');
    const language: 'English' | 'Hindi' | 'Bilingual' =
      langRaw.toLowerCase().includes('bilingual')
        ? 'Bilingual'
        : langRaw.toLowerCase().includes('hindi') || /[\u0900-\u097F]/.test(qText)
          ? 'Hindi'
          : 'English';

    normalized.push({
      number: String(normalized.length + 1),
      questionText: qText,
      options: cleanedOptions,
      correctOption: correctKey,
      correctAnswerText:
        matchedOpt.text || normalizeBareLatexOutsideDelimiters(String(obj.correct_answer || '').trim()),
      explanation: normalizeBareLatexOutsideDelimiters(String(obj.explanation || '').trim()),
      subject: String(obj.subject || fallbackSubject || 'General Studies').trim(),
      topic: String(obj.topic || 'Book / Topic Set').trim(),
      difficulty,
      language,
      ...(typeof obj.needs_diagram === 'boolean' || typeof obj.needsDiagram === 'boolean'
        ? { needsDiagram: Boolean(obj.needs_diagram ?? obj.needsDiagram) }
        : {}),
    });
  }

  return normalized;
}

export function slicePdfPagesByRange(pages: string[], pageRange?: string): string[] {
  if (!pageRange || !pageRange.trim() || pages.length === 0) return pages;
  const trimmed = pageRange.trim();
  const match = trimmed.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
  if (!match) return pages;
  const start = Math.max(1, parseInt(match[1], 10));
  const end = match[2] ? Math.max(start, parseInt(match[2], 10)) : start;
  const sliced = pages.slice(start - 1, end);
  return sliced.length > 0 ? sliced : pages;
}
