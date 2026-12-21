import { normalizeBareLatexOutsideDelimiters } from './mathSanitizer.ts';

export interface McqOptionItem {
  key: string;
  text: string;
}

/**
 * Keeps the uploaded PYQ's exact option keys and wording verbatim whenever the source
 * already provides >= 2 non-empty options. Only falls back to AI-formatted options when
 * options were missing/incomplete in the source input (e.g., < 2 options parsed).
 */
export function preserveVerbatimOptions(
  inputOptions: McqOptionItem[],
  aiOptions: McqOptionItem[],
): McqOptionItem[] {
  const cleanInput = inputOptions
    .map((opt, idx) => ({
      key: normalizeOptionKey(opt.key || String.fromCharCode(65 + idx)),
      text: normalizeBareLatexOutsideDelimiters(String(opt.text || '')).trim(),
    }))
    .filter((opt) => opt.key.length > 0 && opt.text.length > 0);

  const cleanAi = aiOptions
    .map((opt, idx) => ({
      key: normalizeOptionKey(opt.key || String.fromCharCode(65 + idx)),
      text: normalizeBareLatexOutsideDelimiters(String(opt.text || '')).trim(),
    }))
    .filter((opt) => opt.key.length > 0 && opt.text.length > 0);

  if (cleanInput.length >= 2) {
    // Preserve every original option verbatim; only append missing trailing options if the source was clearly cut short and AI supplied extra keys
    if (cleanInput.length < 4 && cleanAi.length >= 4) {
      const merged = [...cleanInput];
      const existingKeys = new Set(merged.map((o) => o.key));
      for (const aiOpt of cleanAi) {
        if (!existingKeys.has(aiOpt.key)) {
          merged.push(aiOpt);
          existingKeys.add(aiOpt.key);
        }
      }
      return merged;
    }
    return cleanInput;
  }

  return cleanAi.length > 0 ? cleanAi : cleanInput;
}

export function normalizeOptionKey(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/^(?:option|विकल्प|ans(?:wer)?)\s*[:\-]?\s*/i, '')
    .replace(/[().:\-\s]/g, '')
    .toUpperCase();
  const hindiMap: Record<string, string> = {
    'क': 'A',
    'ख': 'B',
    'ग': 'C',
    'घ': 'D',
    'ङ': 'E',
  };
  return hindiMap[cleaned] || cleaned;
}

/**
 * Resolves the authoritative option key returned by AI.
 * Handles "Option B", "(B)", "क", or when the model mistakenly outputs the option's text instead of its letter key.
 */
export function resolveCorrectOptionKey(
  rawCorrectOption: string,
  rawCorrectAnswer: string,
  options: McqOptionItem[],
): string {
  const direct = normalizeOptionKey(rawCorrectOption);
  if (direct && options.some((o) => o.key === direct)) {
    return direct;
  }

  // Fallback: single leading option letter like "B. Mars" or "(C) 1947"
  const leadingMatch = String(rawCorrectOption || '').match(/^\s*\(?([A-Ea-eक-ङ])\)?[.):\s]/);
  if (leadingMatch) {
    const mapped = normalizeOptionKey(leadingMatch[1]);
    if (options.some((o) => o.key === mapped)) return mapped;
  }

  // Fallback: exact case-insensitive text match against options
  const answerNorm = String(rawCorrectAnswer || rawCorrectOption || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (answerNorm) {
    const textHit = options.find(
      (o) => o.text.replace(/\s+/g, ' ').trim().toLowerCase() === answerNorm,
    );
    if (textHit) return textHit.key;
  }

  return direct;
}

export function matchChunkItemToQuestionId<T extends { questionId: number; originalNumber: string }>(
  rawItem: Record<string, unknown>,
  rawIndex: number,
  items: T[],
  totalReturned: number,
): number | null {
  const itemById = new Map(items.map((it) => [it.questionId, it]));

  const numericId = Number(rawItem.question_id);
  if (Number.isFinite(numericId) && itemById.has(numericId)) {
    return numericId;
  }

  // Fallback: match by question number string (e.g. "Q12", "12.")
  const numCandidate = String(rawItem.question_id ?? rawItem.original_number ?? rawItem.number ?? '')
    .replace(/^(?:q(?:uestion)?|प्रश्न|प्र)\.?\s*/i, '')
    .replace(/[.):\s]+$/g, '')
    .trim();
  if (numCandidate) {
    const matched = items.find((it) => {
      const cleanOrig = String(it.originalNumber || '')
        .replace(/^(?:q(?:uestion)?|प्रश्न|प्र)\.?\s*/i, '')
        .replace(/[.):\s]+$/g, '')
        .trim();
      return cleanOrig === numCandidate;
    });
    if (matched) return matched.questionId;
  }

  // Positional fallback ONLY when the AI returned the exact same count of items as requested
  if (totalReturned === items.length && items[rawIndex]) {
    return items[rawIndex].questionId;
  }

  return null;
}

export function isRetryableRateLimitCode(code: string | undefined | null): boolean {
  return code === 'quota_exceeded' || code === 'rate_limited';
}

export function scoreParsedQuestionSet(
  list: Array<{ options?: Array<{ text?: string }> }>,
): number {
  let score = 0;
  for (const q of list) {
    const optCount = (q.options || []).filter((o) => String(o?.text || '').trim().length > 0).length;
    if (optCount >= 4) score += 10;
    else if (optCount >= 2) score += 4;
    else score += 1;
  }
  return score;
}
