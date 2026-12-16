import { normalizeBareLatexOutsideDelimiters } from './mathSanitizer.ts';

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
  correctOption?: string;
  explanation?: string;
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

// Match-the-Following (सूची-I / सूची-II or clipped ची-I / सूची-II or List-I / List-II) detectors
const MATCH_QUESTION_CUE_REGEX =
  /(?:सू)?ची\s*[-–—]?\s*(?:I|1|क)|List\s*[-–—]?\s*(?:I|1)|Column\s*[-–—]?\s*(?:A|I|1)|कॉलम\s*[-–—]?\s*(?:A|1|क)|सुमेलित\s+कीजिए|मिलान\s*कीजिए|Match\s+List|Match\s+the\s+following/i;

const STATEMENT_QUESTION_CUE_REGEX =
  /कथन(?:ों)?\s+पर\s+विचार|निम्नलिखित\s+कथन|Consider\s+the\s+following\s+statements?|Assertion\s*\(A\)|कथन\s*\(A\)|अभिकथन|दावा\s*\(/i;

// Forwarded Telegram/WhatsApp chat sender noise like "Bpsc book (naruto):" or "@channel"
const CHAT_NOISE_LINE_REGEX =
  /^(?:[A-Za-z0-9][A-Za-z0-9\s._-]{1,36}\([^)]{1,28}\)\s*[:：]\s*|@[A-Za-z0-9_]{3,})$/;

// Pre-annotated Answer line like "Answer (D)", "Answer: B", "Ans - (C)", "उत्तर: (A)"
const ANSWER_MARKER_LINE_REGEX =
  /^(?:Correct\s*Answer|Answer|Ans|उत्तर)\s*(?:[:：\-–—]\s*|\(\s*[A-Ea-eक-ङ]\s*\)|[A-Ea-eक-ङ]\s*$)/i;

// Pre-annotated Solution header line like "Solution:", "Explanation:", "व्याख्या:"
const SOLUTION_MARKER_LINE_REGEX =
  /^(?:Detailed\s+)?(?:Solution|Explanation|Solutions|व्याख्या|हल|स्पष्टीकरण)\s*[:：\-–—]\s*(.*)$|^(?:Detailed\s+)?(?:Solution|Explanation|Solutions|व्याख्या|हल|स्पष्टीकरण)\s*[:：\-–—]?\s*$/i;

function extractAnswerOptionKey(line: string): string | undefined {
  const m = line.match(
    /^(?:Correct\s*Answer|Answer|Ans|उत्तर)\s*(?:[:：\-–—]\s*)?\(?\s*([A-Ea-eक-ङ])\s*\)?(?:\b|[^A-Za-z]|$)/i,
  );
  if (!m) return undefined;
  return normalizeOptionKey(m[1]);
}

// Standalone or trailing "कूट" / "कोड" / "Code:" marker separating List-I/II from MCQ code options
const STANDALONE_CODE_MARKER_REGEX =
  /^\s*(?:सही\s+)?(?:कूट|कोड|Codes?|Code)\s*[:：\-–—]?\s*$/i;

const TRAILING_CODE_MARKER_REGEX =
  /\s+((?:सही\s+)?(?:कूट|कोड|Codes?|Code)\s*[:：\-–—]?)\s*$/i;

// Paired row like: "a. बहुत तेज थप्पड़ मारना 1. दिशा का जड़त्व" or tab-separated "a. एक मजबूत केंद्र\t1 जापान"
const PAIRED_LIST_ROW_REGEX =
  /^\s*((?:[a-eA-E]|[क-ङ])[.)]|\([a-eA-Eक-ङ]\))\s+(.+?)(?:(?:\t|\s{2,})((?:[1-5]|[iIvVxX]{1,4})[.)]?\s+.+)|\s+((?:[1-5]|[iIvVxX]{1,4})[.)]\s+.+))$/;

// Header row like: "सूची-I सूची-II", clipped "ची-I\tसूची-II", "List-I List-II", or "Column A\tColumn B"
const DUAL_LIST_HEADER_REGEX =
  /^\s*((?:(?:सू)?ची|List|Column|कॉलम)\s*[-–—]?\s*(?:I|1|क|A)(?:\s*\([^)]+\))?)\s+((?:(?:सू)?ची|List|Column|कॉलम)\s*[-–—]?\s*(?:II|2|ख|B)(?:\s*\([^)]+\))?)\s*$/i;

const SINGLE_LIST_I_HEADER_REGEX = /^\s*(?:(?:सू)?ची|List|Column|कॉलम)\s*[-–—]?\s*(?:I|1|क|A)(?:\s*\([^)]+\))?\s*[:：\-]?\s*$/i;
const SINGLE_LIST_II_HEADER_REGEX = /^\s*(?:(?:सू)?ची|List|Column|कॉलम)\s*[-–—]?\s*(?:II|2|ख|B)(?:\s*\([^)]+\))?\s*[:：\-]?\s*$/i;

function normalizeListHeaderLabel(raw: string): string {
  const trimmed = raw.trim();
  if (/^ची\s*[-–—]?/i.test(trimmed)) {
    return `सू${trimmed}`;
  }
  return trimmed;
}

// Detects code-style MCQ option values like "a-2, b-1, c-4, d-3", "A-2, B-1, C-4, D-3", "2 1 4 3", "1, 2, 3, 4"
function looksLikeMatchCodeOptionText(text: string): boolean {
  const cleaned = text.trim();
  // Pattern 1: a-2, b-1, c-4, d-3 (or ए-2, बी-4, सी-1, डी-3 / a:2 / 1-a)
  const pairMatches = cleaned.match(
    /(?:(?:[a-eA-Eक-ङ]|ए|बी|सी|डी|ई)\s*[-–—:=]\s*[1-5iIvVxX]+|[1-5]\s*[-–—:=]\s*(?:[a-eA-Eक-ङ]|ए|बी|सी|डी|ई))/g,
  );
  if (pairMatches && pairMatches.length >= 2) return true;
  // Pattern 2: numeric permutation like "2 1 4 3" or "2, 1, 4, 3" or "(2) (1) (4) (3)"
  if (/^(?:\(?[1-5iIvV]+\)?[\s,;|/-]+){2,4}\(?[1-5iIvV]+\)?$/.test(cleaned)) return true;
  // Pattern 3: Hindi/English standard code phrase ("केवल 1", "1 और 2 दोनों", "Only 1")
  if (/^(?:केवल\s+[1-5]|[1-5]\s*(?:और|,)\s*[1-5]|न\s+तो\s+1|उपर्युक्त\s+सभी|Only\s+[1-5]|Both\s+1\s+and\s+2|Neither\s+1)/i.test(cleaned)) {
    return true;
  }
  return false;
}

function isMatchCodeOptionLine(line: string): boolean {
  const inlineOpts = extractInlineOptions(line);
  if (inlineOpts && inlineOpts.length >= 2 && inlineOpts.every((o) => looksLikeMatchCodeOptionText(o.text))) {
    return true;
  }
  const m = line.match(OPTION_LINE_REGEX);
  if (!m) return false;
  return looksLikeMatchCodeOptionText(m[2]);
}

function formatStructuredStem(rawLines: string[]): string {
  const lines = rawLines.map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return '';

  // Already contains Markdown pipe table rows — keep line breaks verbatim
  if (lines.some((l) => l.startsWith('|') && l.endsWith('|'))) {
    return lines.join('\n');
  }

  // Case 1: Paired Match-the-Following rows (e.g. "a. ... 1. ...")
  const pairedIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (PAIRED_LIST_ROW_REGEX.test(lines[i])) {
      pairedIndices.push(i);
    }
  }

  if (pairedIndices.length >= 2) {
    const firstPairIdx = pairedIndices[0];
    const lastPairIdx = pairedIndices[pairedIndices.length - 1];
    const isHindi = DEVANAGARI_REGEX.test(lines.join(' '));
    let leftHeader = isHindi ? 'सूची-I' : 'List-I';
    let rightHeader = isHindi ? 'सूची-II' : 'List-II';

    const beforeLines: string[] = [];
    for (let i = 0; i < firstPairIdx; i++) {
      const dualMatch = lines[i].match(DUAL_LIST_HEADER_REGEX);
      if (dualMatch) {
        leftHeader = normalizeListHeaderLabel(dualMatch[1]);
        rightHeader = normalizeListHeaderLabel(dualMatch[2]);
        continue;
      }
      if (SINGLE_LIST_I_HEADER_REGEX.test(lines[i]) || SINGLE_LIST_II_HEADER_REGEX.test(lines[i])) {
        continue;
      }
      beforeLines.push(lines[i]);
    }

    const tableRows: string[] = [
      `| ${leftHeader} | ${rightHeader} |`,
      '|---|---|',
    ];
    for (let i = firstPairIdx; i <= lastPairIdx; i++) {
      const m = lines[i].match(PAIRED_LIST_ROW_REGEX);
      if (m) {
        const leftCell = `${m[1]} ${m[2].trim()}`.replace(/\|/g, '/');
        const rightCell = (m[3] || m[4] || '').trim().replace(/\|/g, '/');
        tableRows.push(`| ${leftCell} | ${rightCell} |`);
      } else if (lines[i]) {
        tableRows.push(`| ${lines[i].replace(/\|/g, '/')} |  |`);
      }
    }

    const afterLines = lines.slice(lastPairIdx + 1);
    const out: string[] = [];
    if (beforeLines.length > 0) out.push(beforeLines.join(' '));
    out.push(...tableRows);
    if (afterLines.length > 0) out.push(...afterLines);
    return out.join('\n').trim();
  }

  // Case 2: Vertical split List-I (a..d or A..D) followed by List-II (1..4)
  const listIIIdx = lines.findIndex((l) => SINGLE_LIST_II_HEADER_REGEX.test(l));
  if (listIIIdx > 0) {
    const listIIdx = lines.findIndex((l) => SINGLE_LIST_I_HEADER_REGEX.test(l));
    const leftStart = listIIdx >= 0 ? listIIdx + 1 : 1;
    const beforeLines = lines.slice(0, listIIdx >= 0 ? listIIdx : 1);
    const leftItems = lines.slice(leftStart, listIIIdx).filter((l) => !SINGLE_LIST_I_HEADER_REGEX.test(l));
    const rightItems: string[] = [];
    const afterLines: string[] = [];
    let afterStarted = false;
    for (let i = listIIIdx + 1; i < lines.length; i++) {
      if (!afterStarted && STANDALONE_CODE_MARKER_REGEX.test(lines[i])) {
        afterStarted = true;
        afterLines.push(lines[i]);
      } else if (afterStarted) {
        afterLines.push(lines[i]);
      } else {
        rightItems.push(lines[i]);
      }
    }
    if (leftItems.length >= 2 && rightItems.length >= 2) {
      const isHindi = DEVANAGARI_REGEX.test(lines.join(' '));
      const leftHeader = listIIdx >= 0 ? lines[listIIdx].replace(/[:：\-]\s*$/, '').trim() : isHindi ? 'सूची-I' : 'List-I';
      const rightHeader = lines[listIIIdx].replace(/[:：\-]\s*$/, '').trim() || (isHindi ? 'सूची-II' : 'List-II');
      const maxLen = Math.max(leftItems.length, rightItems.length);
      const tableRows = [`| ${leftHeader} | ${rightHeader} |`, '|---|---|'];
      for (let i = 0; i < maxLen; i++) {
        const lCell = (leftItems[i] || '').replace(/\|/g, '/');
        const rCell = (rightItems[i] || '').replace(/\|/g, '/');
        tableRows.push(`| ${lCell} | ${rCell} |`);
      }
      const out: string[] = [];
      if (beforeLines.length > 0) out.push(beforeLines.join(' '));
      out.push(...tableRows);
      if (afterLines.length > 0) out.push(...afterLines);
      return out.join('\n').trim();
    }
  }

  // Case 3: Multi-line structured statements (1. ... / 1 ... 2 ...), Assertion/Reason, or explicit Match/Code lines
  const hasStructuredLines = lines.some(
    (l) =>
      /^(?:[1-6][.)]?[\s]+|(?:I|II|III|IV)[.)]\s+|कथन|दावा|कारण|Assertion|Reason|कूट|कोड|Codes?)/i.test(l) ||
      MATCH_QUESTION_CUE_REGEX.test(l) ||
      STATEMENT_QUESTION_CUE_REGEX.test(l),
  );
  if (hasStructuredLines && lines.length > 1) {
    return lines
      .map((l) => l.replace(/^([1-6])\s+(?=[\u0900-\u097FA-Za-z])/, '$1. '))
      .join('\n')
      .trim();
  }

  return lines.join(' ').trim();
}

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
    correctOption?: string;
    solutionLines: string[];
    inSolutionSection: boolean;
    sourcePage?: number;
    inListSection: boolean;
    codeSectionStarted: boolean;
    isStatementQuestion: boolean;
  }

  const drafts: DraftQuestion[] = [];
  let current: DraftQuestion | null = null;
  let currentPage = defaultPage;
  let sawAnswerLineForCurrent = false;

  const lookaheadLooksLikeMCQ = (startIdx: number): boolean => {
    const limit = Math.min(lines.length, startIdx + 20);
    for (let k = startIdx + 1; k < limit; k++) {
      const t = lines[k].trim();
      if (!t) continue;
      if (OPTION_LINE_REGEX.test(lines[k]) || (extractInlineOptions(t)?.length ?? 0) >= 2) {
        return true;
      }
      if (SOLUTION_MARKER_LINE_REGEX.test(t) || QUESTION_START_REGEX.test(lines[k])) {
        return false;
      }
    }
    return false;
  };

  const startFreshDraft = (qNum: string, firstLine: string): DraftQuestion => {
    if (current) {
      drafts.push(current);
    }
    sawAnswerLineForCurrent = false;
    return {
      originalNumber: qNum,
      textLines: firstLine ? [firstLine] : [],
      options: [],
      solutionLines: [],
      inSolutionSection: false,
      sourcePage: currentPage,
      inListSection: MATCH_QUESTION_CUE_REGEX.test(firstLine) || DUAL_LIST_HEADER_REGEX.test(firstLine),
      codeSectionStarted: false,
      isStatementQuestion: STATEMENT_QUESTION_CUE_REGEX.test(firstLine),
    };
  };

  const pushStemLineWithCodeCheck = (draft: DraftQuestion, line: string) => {
    if (STANDALONE_CODE_MARKER_REGEX.test(line)) {
      const normalizedMarker = DEVANAGARI_REGEX.test(line) ? 'कूट:' : 'Codes:';
      draft.textLines.push(normalizedMarker);
      draft.codeSectionStarted = true;
      return;
    }

    const trailingCode = line.match(TRAILING_CODE_MARKER_REGEX);
    if (trailingCode && (draft.inListSection || PAIRED_LIST_ROW_REGEX.test(line))) {
      const before = line.slice(0, trailingCode.index).trim();
      if (before) draft.textLines.push(before);
      const normalizedMarker = DEVANAGARI_REGEX.test(trailingCode[1]) ? 'कूट:' : 'Codes:';
      draft.textLines.push(normalizedMarker);
      draft.codeSectionStarted = true;
      return;
    }

    draft.textLines.push(line);
  };

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const pageMarker = rawLine.match(/^\s*---\s*Page\s+(\d+)\s*---\s*$/i);
    if (pageMarker) {
      currentPage = parseInt(pageMarker[1], 10);
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Skip forwarded Telegram/WhatsApp chat sender tags like "Bpsc book (naruto):"
    if (CHAT_NOISE_LINE_REGEX.test(trimmed)) {
      continue;
    }

    // Extract explicit answer line if user pasted/uploaded pre-annotated material ("Answer: A", "Answer (D)")
    if (ANSWER_MARKER_LINE_REGEX.test(trimmed)) {
      sawAnswerLineForCurrent = true;
      if (current) {
        const key = extractAnswerOptionKey(trimmed);
        if (key) current.correctOption = key;
        current.inSolutionSection = false;
      }
      continue;
    }

    // Capture "Solution:" / "Explanation:" / "व्याख्या:" block cleanly without creating fake questions
    const solMatch = trimmed.match(SOLUTION_MARKER_LINE_REGEX);
    if (solMatch && current && (current.options.length > 0 || sawAnswerLineForCurrent)) {
      current.inSolutionSection = true;
      const inlineBody = (solMatch[1] || '').trim();
      if (inlineBody) current.solutionLines.push(inlineBody);
      continue;
    }

    const qMatch = rawLine.match(QUESTION_START_REGEX);
    if (qMatch) {
      const explicitPrefixedNum = qMatch[1];
      const bareNum = qMatch[2];
      const qNum = explicitPrefixedNum || bareNum;
      const qRest = (qMatch[3] || '').trim().replace(/^0_\s+/, '');

      // Guard: inside an active Solution: block, only switch to a new question if it's genuinely the next MCQ
      if (current && current.inSolutionSection) {
        const currInt = parseInt(qNum, 10);
        const prevInt = parseInt(current.originalNumber, 10);
        const isDottedSolutionLine =
          !explicitPrefixedNum &&
          Boolean(bareNum) &&
          !Number.isNaN(currInt) &&
          currInt <= 30 &&
          ((current.solutionLines.length === 0 && currInt === 1) ||
            (currInt !== prevInt + 1 && !lookaheadLooksLikeMCQ(lineIdx)));
        if (isDottedSolutionLine) {
          current.solutionLines.push(trimmed);
          continue;
        }
      }

      // Guard: inside an open Match-the-Following or Statement-based question with no options yet,
      // bare numbered items like "1. ...", "2. ...", "3. ...", "4. ..." are List-II items or statements—NOT new questions!
      let treatAsStemLine = false;
      if (current && !explicitPrefixedNum && bareNum && current.options.length === 0 && !current.inSolutionSection) {
        const currInt = parseInt(bareNum, 10);
        const prevInt = parseInt(current.originalNumber, 10);
        const isSmallNumberedItem = !Number.isNaN(currInt) && currInt >= 1 && currInt <= 6;
        if (
          current.inListSection ||
          current.isStatementQuestion ||
          (isSmallNumberedItem && !Number.isNaN(prevInt) && (prevInt > 6 || currInt < prevInt))
        ) {
          treatAsStemLine = true;
        }
      }

      if (treatAsStemLine && current) {
        pushStemLineWithCodeCheck(current, trimmed);
        continue;
      }

      current = startFreshDraft(qNum, qRest);
      continue;
    }

    if (!current) {
      // Unnumbered first question fallback
      current = startFreshDraft('1', trimmed);
      continue;
    }

    if (current.inSolutionSection) {
      current.solutionLines.push(trimmed);
      continue;
    }

    // Activate list/statement cues if seen on subsequent stem lines
    if (current.options.length === 0) {
      if (
        MATCH_QUESTION_CUE_REGEX.test(trimmed) ||
        DUAL_LIST_HEADER_REGEX.test(trimmed) ||
        SINGLE_LIST_I_HEADER_REGEX.test(trimmed) ||
        PAIRED_LIST_ROW_REGEX.test(trimmed)
      ) {
        current.inListSection = true;
      }
      if (STATEMENT_QUESTION_CUE_REGEX.test(trimmed)) {
        current.isStatementQuestion = true;
      }
    }

    // Preserve explicit Markdown pipe table lines inside the question stem
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && current.options.length === 0) {
      current.textLines.push(trimmed);
      continue;
    }

    // Standalone "कूट:" / "Code:" / "Codes:" line marks the end of List-I/II and start of real MCQ options
    if (STANDALONE_CODE_MARKER_REGEX.test(trimmed) && current.options.length === 0) {
      pushStemLineWithCodeCheck(current, trimmed);
      continue;
    }

    // While inside List-I / List-II (before "कूट:" / "Codes:"), keep list rows in the question stem
    // UNLESS the line itself is clearly a match-code option like "A. a-2, b-1, c-4, d-3"
    if (current.inListSection && !current.codeSectionStarted) {
      if (isMatchCodeOptionLine(trimmed)) {
        current.codeSectionStarted = true;
      } else {
        pushStemLineWithCodeCheck(current, trimmed);
        continue;
      }
    }

    // Even if inListSection wasn't set by a header, a paired row like "a. ... 1. ..." belongs to the stem!
    if (current.options.length === 0 && PAIRED_LIST_ROW_REGEX.test(trimmed)) {
      current.inListSection = true;
      pushStemLineWithCodeCheck(current, trimmed);
      continue;
    }

    // Check inline options first (e.g., "(A) Earth   (B) Mars   (C) Jupiter   (D) Venus")
    const inlineOpts = extractInlineOptions(trimmed);
    if (inlineOpts && inlineOpts.length >= 2) {
      // If text precedes the first option on the same line, attach to question stem
      const firstLabelIdx = trimmed.indexOf(inlineOpts[0].rawLabel);
      if (firstLabelIdx > 0 && current.options.length === 0) {
        const prefix = trimmed.slice(0, firstLabelIdx).trim();
        if (prefix) pushStemLineWithCodeCheck(current, prefix);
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

    // Continuation line: if previous question already finished (Answer line seen or >=4 options
    // and this looks like a fresh question prompt), start a new unnumbered question cleanly!
    if (current.options.length > 0) {
      const looksLikeNewUnnumberedQuestion =
        sawAnswerLineForCurrent ||
        (current.options.length >= 4 &&
          (/[?:؟]\s*$/.test(trimmed) ||
            MATCH_QUESTION_CUE_REGEX.test(trimmed) ||
            DUAL_LIST_HEADER_REGEX.test(trimmed) ||
            STATEMENT_QUESTION_CUE_REGEX.test(trimmed) ||
            trimmed.length >= 45));

      if (looksLikeNewUnnumberedQuestion) {
        const nextNum = String(drafts.length + 2);
        current = startFreshDraft(nextNum, trimmed);
      } else {
        current.options[current.options.length - 1].text += ` ${trimmed}`;
      }
    } else {
      pushStemLineWithCodeCheck(current, trimmed);
    }
  }

  if (current) {
    drafts.push(current);
  }

  // Retroactive rescue pass: if a Match-the-Following question without an explicit "सूची-I" header
  // had its a..d rows parsed as options followed by real A..D code options, move a..d back into stem.
  for (const draft of drafts) {
    if (draft.options.length >= 4) {
      const secondAIdx = draft.options.findIndex((o, idx) => idx >= 2 && o.key === 'A');
      if (secondAIdx >= 2) {
        const earlier = draft.options.slice(0, secondAIdx);
        const later = draft.options.slice(secondAIdx);
        const laterLooksLikeCodes = later.some((o) => looksLikeMatchCodeOptionText(o.text));
        const earlierLooksLikeList = earlier.some(
          (o) =>
            PAIRED_LIST_ROW_REGEX.test(`${o.rawLabel} ${o.text}`) ||
            TRAILING_CODE_MARKER_REGEX.test(o.text) ||
            /^[a-e][.)]$/.test(o.rawLabel.trim()),
        );
        if (laterLooksLikeCodes && earlierLooksLikeList) {
          draft.inListSection = true;
          for (const item of earlier) {
            pushStemLineWithCodeCheck(draft, `${item.rawLabel} ${item.text}`);
          }
          draft.options = later;
        }
      }
    }
  }

  // Finalize & validate without deleting, merging, or reordering
  const seenHashes = new Map<string, number>();
  const results: ParsedMCQ[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    const originalText = normalizeBareLatexOutsideDelimiters(formatStructuredStem(draft.textLines));
    const cleanedOptions = draft.options.map((o) => ({
      ...o,
      text: normalizeBareLatexOutsideDelimiters(o.text).trim(),
    }));
    const fullText = `${originalText} ${cleanedOptions.map((o) => o.text).join(' ')}`;
    const warnings: string[] = [];

    if (!originalText || originalText.length < 8) {
      warnings.push('Incomplete question text');
    }
    if (cleanedOptions.length === 0) {
      warnings.push('Missing options');
    } else if (cleanedOptions.length < 4) {
      warnings.push(`Only ${cleanedOptions.length} options detected (expected 4)`);
    }

    // Check duplicate option keys within the same question
    const optionKeys = new Set<string>();
    for (const opt of cleanedOptions) {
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

    const contentHash = computeContentHash(originalText, cleanedOptions);
    if (seenHashes.has(contentHash)) {
      warnings.push(`Duplicate of question #${seenHashes.get(contentHash)}`);
    } else {
      seenHashes.set(contentHash, i + 1);
    }

    const explanation =
      draft.solutionLines.length > 0
        ? normalizeBareLatexOutsideDelimiters(draft.solutionLines.join('\n')).trim()
        : undefined;

    results.push({
      originalNumber: draft.originalNumber,
      sequenceIndex: i,
      originalText,
      options: cleanedOptions,
      ...(draft.correctOption ? { correctOption: draft.correctOption } : {}),
      ...(explanation ? { explanation } : {}),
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


