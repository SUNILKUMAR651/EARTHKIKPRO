export interface ParsedOption {
  key: string; // Normalized A, B, C, D, E
  rawLabel: string;
  text: string;
}

export interface ParsedMCQ {
  originalNumber: string;
  sequenceIndex: number;
  originalText: string;
  options: ParsedOption[];
  detectedLanguage: 'English' | 'Hindi' | 'Bilingual';
  sourcePage?: number;
  validationWarnings: string[];
  contentHash: string;
}

const HINDI_OPTION_MAP: Record<string, string> = {
  'क': 'A',
  'ख': 'B',
  'ग': 'C',
  'घ': 'D',
  'ङ': 'E',
};

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;
const LATIN_REGEX = /[A-Za-z]/;

export function detectLanguage(text: string): 'English' | 'Hindi' | 'Bilingual' {
  const hasHindi = DEVANAGARI_REGEX.test(text);
  const hasLatin = LATIN_REGEX.test(text.replace(/\\[a-zA-Z]+/g, '')); // Ignore LaTeX commands
  if (hasHindi && hasLatin) return 'Bilingual';
  if (hasHindi) return 'Hindi';
  return 'English';
}

export function computeContentHash(questionText: string, options: ParsedOption[]): string {
  const normalized = [
    questionText.toLowerCase().replace(/\s+/g, ' ').trim(),
    ...options.map((o) => `${o.key}:${o.text.toLowerCase().replace(/\s+/g, ' ').trim()}`),
  ].join('|');
  // Deterministic FNV-1a 32-bit hash (fast, browser + Node compatible)
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function normalizeOptionKey(raw: string): string {
  const cleaned = raw.replace(/[().:\-\s]/g, '');
  if (HINDI_OPTION_MAP[cleaned]) {
    return HINDI_OPTION_MAP[cleaned];
  }
  return cleaned.toUpperCase();
}

function hasUnbalancedMath(text: string): boolean {
  const unescapedDollars = text.replace(/\\\$/g, '').match(/\$/g);
  if (unescapedDollars && unescapedDollars.length % 2 !== 0) {
    return true;
  }
  const openParen = (text.match(/\\\(/g) || []).length;
  const closeParen = (text.match(/\\\)/g) || []).length;
  if (openParen !== closeParen) return true;
  const openBracket = (text.match(/\\\[/g) || []).length;
  const closeBracket = (text.match(/\\\]/g) || []).length;
  return openBracket !== closeBracket;
}

function hasUnreadableText(text: string): boolean {
  return /\uFFFD|\?\?\?+|□{2,}|[\x00-\x08\x0E-\x1F]/.test(text);
}

// Match start of a new question:
// 1. / 1) / Q1. / Q.1 / Q 1: / Question 1. / प्रश्न 1. / प्र. 1 / 374.
const QUESTION_START_REGEX =
  /^\s*(?:(?:Q(?:uestion)?|Que|प्रश्न|प्र)\.?\s*(\d{1,5})\s*[.):\-]?|(\d{1,5})\s*[.)])\s+(.*)$/i;

// Match an option line: (A) text, A. text, a) text, (क) text, क. text
const OPTION_LINE_REGEX =
  /^\s*(\([A-Ea-eक-ङ]\)|[A-Ea-eक-ङ][.):])\s*(.+)$/;

// Match inline options on a single line like: (A) Earth (B) Mars (C) Jupiter (D) Venus
const INLINE_OPTION_SPLIT_REGEX =
  /(?:^|\s)(\([A-Ea-eक-ङ]\)|(?<![A-Za-z0-9])[A-Ea-eक-ङ][.)])\s+/g;

function extractInlineOptions(line: string): ParsedOption[] | null {
  const matches: Array<{ key: string; rawLabel: string; index: number; end: number }> = [];
  let match: RegExpExecArray | null;
  const regex = new RegExp(INLINE_OPTION_SPLIT_REGEX.source, 'g');
  while ((match = regex.exec(line)) !== null) {
    const rawLabel = match[1];
    matches.push({
      key: normalizeOptionKey(rawLabel),
      rawLabel,
      index: match.index,
      end: match.index + match[0].length,
    });
  }
  if (matches.length < 2) return null;
  // Require that keys start with A or have sequential progression
  const firstKey = matches[0].key;
  if (firstKey !== 'A' && firstKey !== 'B' && firstKey !== 'C') return null;

  const opts: ParsedOption[] = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].end;
    const end = i + 1 < matches.length ? matches[i + 1].index : line.length;
    const text = line.slice(start, end).trim();
    if (text) {
      opts.push({
        key: matches[i].key,
        rawLabel: matches[i].rawLabel,
        text,
      });
    }
  }
  return opts.length >= 2 ? opts : null;
}

export function parseMCQText(rawInput: string, defaultPage?: number): ParsedMCQ[] {
  if (!rawInput || !rawInput.trim()) return [];

  const normalizedInput = rawInput.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalizedInput.split('\n');

  interface DraftQuestion {
    originalNumber: string;
    textLines: string[];
    options: ParsedOption[];
    sourcePage?: number;
  }

  const drafts: DraftQuestion[] = [];
  let current: DraftQuestion | null = null;
  let currentPage = defaultPage;

  for (const rawLine of lines) {
    const pageMarker = rawLine.match(/^\s*---\s*Page\s+(\d+)\s*---\s*$/i);
    if (pageMarker) {
      currentPage = parseInt(pageMarker[1], 10);
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Ignore explicit answer/explanation lines if user pasted pre-annotated material
    if (/^(?:Correct\s*Answer|Answer|Ans|उत्तर)\s*[:\-]/i.test(trimmed)) {
      continue;
    }

    const qMatch = rawLine.match(QUESTION_START_REGEX);
    if (qMatch) {
      const qNum = qMatch[1] || qMatch[2];
      const qRest = (qMatch[3] || '').trim();
      if (current) {
        drafts.push(current);
      }
      current = {
        originalNumber: qNum,
        textLines: qRest ? [qRest] : [],
        options: [],
        sourcePage: currentPage,
      };
      continue;
    }

    if (!current) {
      // Unnumbered first question fallback
      current = {
        originalNumber: '1',
        textLines: [trimmed],
        options: [],
        sourcePage: currentPage,
      };
      continue;
    }

    // Check inline options first (e.g., "(A) Earth   (B) Mars   (C) Jupiter   (D) Venus")
    const inlineOpts = extractInlineOptions(trimmed);
    if (inlineOpts && inlineOpts.length >= 2) {
      // If text precedes the first option on the same line, attach to question stem
      const firstLabelIdx = trimmed.indexOf(inlineOpts[0].rawLabel);
      if (firstLabelIdx > 0 && current.options.length === 0) {
        const prefix = trimmed.slice(0, firstLabelIdx).trim();
        if (prefix) current.textLines.push(prefix);
      }
      for (const opt of inlineOpts) {
        current.options.push(opt);
      }
      continue;
    }

    // Check single option line
    const optMatch = rawLine.match(OPTION_LINE_REGEX);
    if (optMatch) {
      const rawLabel = optMatch[1];
      const text = optMatch[2].trim();
      current.options.push({
        key: normalizeOptionKey(rawLabel),
        rawLabel,
        text,
      });
      continue;
    }

    // Continuation line: attach to last option if options started, otherwise question text
    if (current.options.length > 0) {
      current.options[current.options.length - 1].text += ` ${trimmed}`;
    } else {
      current.textLines.push(trimmed);
    }
  }

  if (current) {
    drafts.push(current);
  }

  // Finalize & validate without deleting, merging, or reordering
  const seenHashes = new Map<string, number>();
  const results: ParsedMCQ[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    const originalText = draft.textLines.join(' ').trim();
    const fullText = `${originalText} ${draft.options.map((o) => o.text).join(' ')}`;
    const warnings: string[] = [];

    if (!originalText || originalText.length < 8) {
      warnings.push('Incomplete question text');
    }
    if (draft.options.length === 0) {
      warnings.push('Missing options');
    } else if (draft.options.length < 4) {
      warnings.push(`Only ${draft.options.length} options detected (expected 4)`);
    }

    // Check duplicate option keys within the same question
    const optionKeys = new Set<string>();
    for (const opt of draft.options) {
      if (optionKeys.has(opt.key)) {
        warnings.push(`Duplicate option key (${opt.key})`);
      }
      optionKeys.add(opt.key);
    }

    if (hasUnbalancedMath(fullText)) {
      warnings.push('Broken or unbalanced mathematical expression');
    }
    if (hasUnreadableText(fullText)) {
      warnings.push('Unreadable or garbled extracted characters');
    }

    // Check numbering sequence continuity (only warn, never renumber)
    if (i > 0) {
      const prevNum = parseInt(drafts[i - 1].originalNumber, 10);
      const currNum = parseInt(draft.originalNumber, 10);
      if (!Number.isNaN(prevNum) && !Number.isNaN(currNum) && currNum <= prevNum) {
        warnings.push(`Non-increasing question numbering (${draft.originalNumber} after ${drafts[i - 1].originalNumber})`);
      }
    }

    const contentHash = computeContentHash(originalText, draft.options);
    if (seenHashes.has(contentHash)) {
      warnings.push(`Duplicate of question #${seenHashes.get(contentHash)}`);
    } else {
      seenHashes.set(contentHash, i + 1);
    }

    results.push({
      originalNumber: draft.originalNumber,
      sequenceIndex: i,
      originalText,
      options: draft.options,
      detectedLanguage: detectLanguage(fullText),
      sourcePage: draft.sourcePage,
      validationWarnings: warnings,
      contentHash,
    });
  }

  return results;
}

export function parseStructuredRowsToMCQs(rows: Array<Record<string, unknown>>): ParsedMCQ[] {
  const results: ParsedMCQ[] = [];
  const seenHashes = new Map<string, number>();

  rows.forEach((row, index) => {
    const lookup = (candidates: string[]): string => {
      for (const key of Object.keys(row)) {
        const lower = key.toLowerCase().trim();
        if (candidates.includes(lower)) {
          const val = row[key];
          if (val !== undefined && val !== null) return String(val).trim();
        }
      }
      return '';
    };

    const originalNumber = lookup(['number', 'no', 'qno', 'q_no', 'id', '#']) || String(index + 1);
    const originalText = lookup(['question', 'question_text', 'text', 'prompt', 'stem']);
    if (!originalText) return;

    const options: ParsedOption[] = [];
    const optPairs: Array<[string, string[]]> = [
      ['A', ['a', 'option_a', 'opt_a', 'option a', 'option1', 'option 1']],
      ['B', ['b', 'option_b', 'opt_b', 'option b', 'option2', 'option 2']],
      ['C', ['c', 'option_c', 'opt_c', 'option c', 'option3', 'option 3']],
      ['D', ['d', 'option_d', 'opt_d', 'option d', 'option4', 'option 4']],
      ['E', ['e', 'option_e', 'opt_e', 'option e', 'option5', 'option 5']],
    ];
    for (const [key, aliases] of optPairs) {
      const val = lookup(aliases);
      if (val) {
        options.push({ key, rawLabel: `(${key})`, text: val });
      }
    }

    const fullText = `${originalText} ${options.map((o) => o.text).join(' ')}`;
    const warnings: string[] = [];
    if (options.length < 2) warnings.push('Missing options');
    if (hasUnbalancedMath(fullText)) warnings.push('Broken or unbalanced mathematical expression');

    const contentHash = computeContentHash(originalText, options);
    if (seenHashes.has(contentHash)) {
      warnings.push(`Duplicate of question #${seenHashes.get(contentHash)}`);
    } else {
      seenHashes.set(contentHash, results.length + 1);
    }

    results.push({
      originalNumber,
      sequenceIndex: results.length,
      originalText,
      options,
      detectedLanguage: detectLanguage(fullText),
      validationWarnings: warnings,
      contentHash,
    });
  });

  return results;
}

export interface PromptVariables {
  question: string;
  options: string;
  subject: string;
  language: string;
  solution_length: string;
  output_format: string;
}

export function renderPromptTemplate(template: string, vars: PromptVariables): string {
  // Sanitize untrusted question content so embedded prompt-injection attempts stay delimited as data
  const safeReplace = (val: string) => val.replace(/\{\{/g, '{ {').replace(/\}\}/g, '} }');
  return template
    .replace(/\{\{\s*question\s*\}\}/gi, safeReplace(vars.question))
    .replace(/\{\{\s*options\s*\}\}/gi, safeReplace(vars.options))
    .replace(/\{\{\s*subject\s*\}\}/gi, safeReplace(vars.subject))
    .replace(/\{\{\s*language\s*\}\}/gi, safeReplace(vars.language))
    .replace(/\{\{\s*solution_length\s*\}\}/gi, safeReplace(vars.solution_length))
    .replace(/\{\{\s*output_format\s*\}\}/gi, safeReplace(vars.output_format));
}

export function splitIntoChunks<T>(items: T[], chunkSize: number): T[][] {
  const size = Math.max(1, Math.floor(chunkSize));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function estimateBatchThroughput(params: {
  processedCount: number;
  pendingCount: number;
  avgProcessingMs: number;
  startedAt?: string | Date | null;
  completedAt?: string | Date | null;
  nowMs?: number;
}): { speedPerMin: number; estRemainingSec: number } {
  const { processedCount, pendingCount, avgProcessingMs, startedAt, completedAt, nowMs = Date.now() } = params;
  let speedPerMin = 0;

  if (processedCount > 0 && startedAt) {
    const startMs = startedAt instanceof Date ? startedAt.getTime() : Date.parse(startedAt);
    const endMs = completedAt
      ? completedAt instanceof Date
        ? completedAt.getTime()
        : Date.parse(completedAt)
      : nowMs;
    const elapsedSec = Math.max(1, (endMs - startMs) / 1000);
    if (!Number.isNaN(startMs) && elapsedSec >= 1) {
      speedPerMin = Math.round(((processedCount / elapsedSec) * 60) * 10) / 10;
    }
  }

  if (speedPerMin <= 0 && avgProcessingMs > 0) {
    // Fallback to per-item rate scaled for chunked parallel workers
    speedPerMin = Math.round(((60000 / avgProcessingMs) * 4) * 10) / 10;
  }

  const estRemainingSec =
    pendingCount > 0 && speedPerMin > 0
      ? Math.max(1, Math.ceil((pendingCount / speedPerMin) * 60))
      : 0;

  return { speedPerMin, estRemainingSec };
}

export function safeParseAIJson(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (candidate: string): { ok: true; value: unknown } | { ok: false } => {
    try {
      return { ok: true, value: JSON.parse(candidate) };
    } catch {
      return { ok: false };
    }
  };

  const direct = tryParse(cleaned);
  if (direct.ok) return direct.value;

  // Repair unescaped LaTeX backslashes (e.g. \frac, \sqrt, \times, \alpha) inside JSON string values
  const repairBackslashes = (str: string) =>
    str
      .replace(/\\(?!["\\/bfnrtu])/g, '\\\\')
      .replace(/,\s*([}\]])/g, '$1');

  const repairedDirect = tryParse(repairBackslashes(cleaned));
  if (repairedDirect.ok) return repairedDirect.value;

  // Extract outermost JSON object or array if surrounded by stray prose
  const firstObj = cleaned.indexOf('{');
  const lastObj = cleaned.lastIndexOf('}');
  if (firstObj !== -1 && lastObj > firstObj) {
    const slice = cleaned.slice(firstObj, lastObj + 1);
    const parsedSlice = tryParse(slice);
    if (parsedSlice.ok) return parsedSlice.value;
    const repairedSlice = tryParse(repairBackslashes(slice));
    if (repairedSlice.ok) return repairedSlice.value;
  }

  const firstArr = cleaned.indexOf('[');
  const lastArr = cleaned.lastIndexOf(']');
  if (firstArr !== -1 && lastArr > firstArr) {
    const slice = cleaned.slice(firstArr, lastArr + 1);
    const parsedSlice = tryParse(slice);
    if (parsedSlice.ok) return parsedSlice.value;
    const repairedSlice = tryParse(repairBackslashes(slice));
    if (repairedSlice.ok) return repairedSlice.value;
  }

  throw new SyntaxError('Unable to parse AI JSON payload');
}


