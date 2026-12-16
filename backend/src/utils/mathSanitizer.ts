const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '−': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '−': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
};

function toSuperscript(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  let out = '';
  for (const ch of cleaned) {
    const mapped = SUPERSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

function toSubscript(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  let out = '';
  for (const ch of cleaned) {
    const mapped = SUBSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

/**
 * Replaces LaTeX commands, bare undelimited formulas (\text{kg}\cdot\text{m}^2, 30^\circ,
 * 11.2\text{ km/s}, \frac{a}{b}, \sqrt{x}, Greek letters, arrows) with crisp, universally
 * readable Unicode math so neither UI nor Word/PDF exports show raw \text{...} or square boxes.
 */
export function convertLatexToReadableUnicode(input: string): string {
  if (!input) return '';
  let text = String(input).replace(/\r\n/g, '\n');

  // Degrees: ^\circ, ^{\circ}, \circ, \degree
  text = text
    .replace(/\^\s*\{\s*\\circ\s*\}/g, '°')
    .replace(/\^\s*\\circ\b/g, '°')
    .replace(/\\degree\b/g, '°')
    .replace(/\\circ\b/g, '°');

  // Common LaTeX symbols, operators, Greek letters, and arrows (run BEFORE unwrapping \text{...}
  // so \text{kg}\cdot\text{m}^2 doesn't lose the boundary between \cdot and m!)
  const replacements: Array<[RegExp, string]> = [
    [/\\cdot\b/g, '·'],
    [/\\times\b/g, '×'],
    [/\\div\b/g, '÷'],
    [/\\pm\b/g, '±'],
    [/\\mp\b/g, '∓'],
    [/\\leq\b|\\le\b/g, '≤'],
    [/\\geq\b|\\ge\b/g, '≥'],
    [/\\neq\b|\\ne\b/g, '≠'],
    [/\\approx\b/g, '≈'],
    [/\\equiv\b/g, '≡'],
    [/\\propto\b/g, '∝'],
    [/\\infty\b/g, '∞'],
    [/\\Rightarrow\b/g, '⇒'],
    [/\\Leftarrow\b/g, '⇐'],
    [/\\Leftrightarrow\b/g, '⇔'],
    [/\\rightarrow\b|\\to\b/g, '→'],
    [/\\leftarrow\b/g, '←'],
    [/\\leftrightarrow\b/g, '↔'],
    [/\\therefore\b/g, '∴'],
    [/\\because\b/g, '∵'],
    [/\\angle\b/g, '∠'],
    [/\\triangle\b/g, '△'],
    [/\\perp\b/g, '⊥'],
    [/\\parallel\b/g, '∥'],
    [/\\pi\b/g, 'π'],
    [/\\alpha\b/g, 'α'],
    [/\\beta\b/g, 'β'],
    [/\\gamma\b/g, 'γ'],
    [/\\delta\b/g, 'δ'],
    [/\\Delta\b/g, 'Δ'],
    [/\\theta\b/g, 'θ'],
    [/\\lambda\b/g, 'λ'],
    [/\\mu\b/g, 'μ'],
    [/\\nu\b/g, 'ν'],
    [/\\rho\b/g, 'ρ'],
    [/\\sigma\b/g, 'σ'],
    [/\\Sigma\b/g, 'Σ'],
    [/\\omega\b/g, 'ω'],
    [/\\Omega\b/g, 'Ω'],
    [/\\phi\b|\\varphi\b/g, 'φ'],
    [/\\eta\b/g, 'η'],
    [/\\tau\b/g, 'τ'],
    [/\\epsilon\b|\\varepsilon\b/g, 'ε'],
    [/\\left\s*([(\[|{])/g, '$1'],
    [/\\right\s*([)\]|}])/g, '$1'],
    [/\\(?:left|right)\./g, ''],
    [/\\(?:quad|qquad)\b/g, '  '],
    [/\\[,;:!]/g, ' '],
    [/\\_/g, '_'],
    [/\\%/g, '%'],
  ];

  for (const [pattern, rep] of replacements) {
    text = text.replace(pattern, rep);
  }

  // Unwrap \text{...}, \mathrm{...}, \mathbf{...}, \textbf{...}, \textit{...}, \operatorname{...}, \unit{...}
  // Run up to 3 passes for nested wrappers
  for (let pass = 0; pass < 3; pass++) {
    const next = text.replace(
      /\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|textbf|textit|textrm|operatorname|unit|si)\s*\{([^{}]*)\}/gi,
      '$1',
    );
    if (next === text) break;
    text = next;
  }

  // Fractions: \frac{a}{b} or \dfrac{a}{b} or \tfrac{a}{b}
  for (let pass = 0; pass < 3; pass++) {
    const next = text.replace(
      /\\(?:d|t)?frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g,
      (_, num: string, den: string) => {
        const n = num.trim();
        const d = den.trim();
        const simpleN = /^[A-Za-z0-9\u0900-\u097F.\-]+$/.test(n);
        const simpleD = /^[A-Za-z0-9\u0900-\u097F.\-]+$/.test(d);
        return `${simpleN ? n : `(${n})`}/${simpleD ? d : `(${d})`}`;
      },
    );
    if (next === text) break;
    text = next;
  }

  // Roots: \sqrt[3]{x} and \sqrt{x}
  text = text.replace(/\\sqrt\s*\[3\]\s*\{([^{}]+)\}/g, '∛($1)');
  text = text.replace(/\\sqrt\s*\{([^{}]+)\}/g, (_, inner: string) => {
    const t = inner.trim();
    return /^[A-Za-z0-9]+$/.test(t) ? `√${t}` : `√(${t})`;
  });

  // Braced superscripts: ^{2}, ^{-1}, ^{-2}, ^{10}
  text = text.replace(/\^\{([^{}]+)\}/g, (full, exp: string) => {
    const sup = toSuperscript(exp);
    return sup ?? full;
  });

  // Bare single-token superscripts after variables/units/numbers: m^2, s^-2, 10^3, x^2, cm^3
  text = text.replace(/([A-Za-z0-9)\]])\^(-?\d{1,2})(?!\d)/g, (full, base: string, exp: string) => {
    const sup = toSuperscript(exp);
    return sup ? `${base}${sup}` : full;
  });

  // Braced subscripts: _{2}, _{0}, _{12}
  text = text.replace(/_\{([^{}]+)\}/g, (full, sub: string) => {
    const mapped = toSubscript(sub);
    return mapped ?? full;
  });

  // Bare chemical/physics numeric subscripts like H_2O, CO_2, v_0, g_1
  text = text.replace(/([A-Za-z])_(\d{1,2})(?!\d)/g, (full, base: string, sub: string) => {
    const mapped = toSubscript(sub);
    return mapped ? `${base}${mapped}` : full;
  });

  // Clean stray multiple spaces created by removing spacing commands (without touching newlines)
  text = text
    .replace(/([0-9A-Za-z\u0900-\u097F])\s*·\s*([0-9A-Za-z\u0900-\u097F])/g, '$1·$2')
    .replace(/[ \t]{2,}/g, ' ');

  return text;
}

const DIAGRAM_FENCE_PROTECT_RE = /```diagram\s*\n[\s\S]*?```/gi;

function mapOutsideDiagramBlocks(input: string, transform: (chunk: string) => string): string {
  if (!input || !input.includes('```diagram')) return transform(input);
  let out = '';
  let lastIndex = 0;
  DIAGRAM_FENCE_PROTECT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DIAGRAM_FENCE_PROTECT_RE.exec(input)) !== null) {
    if (match.index > lastIndex) {
      out += transform(input.slice(lastIndex, match.index));
    }
    out += match[0];
    lastIndex = DIAGRAM_FENCE_PROTECT_RE.lastIndex;
  }
  if (lastIndex < input.length) {
    out += transform(input.slice(lastIndex));
  }
  return out;
}

function cleanMathPreserveWhitespace(input: string): string {
  if (!input) return '';
  return mapOutsideDiagramBlocks(String(input), (chunk) => {
    const stripped = chunk
      .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
      .replace(/\$([^$\n]+)\$/g, '$1');
    return convertLatexToReadableUnicode(stripped);
  });
}

/**
 * Strips $...$ and $$...$$ delimiters AND converts both delimited and bare LaTeX to clean Unicode.
 * Ideal for PDF, Word, Excel, CSV, TXT, and HTML outputs (while keeping ```diagram SVG blocks intact).
 */
export function cleanMathForDocumentExport(input: string): string {
  return cleanMathPreserveWhitespace(input).trim();
}

/**
 * Normalizes bare undelimited LaTeX (outside $...$) while preserving valid $...$ / $$...$$ blocks
 * and ```diagram blocks intact so KaTeX renders delimited formulas AND bare commands like
 * \text{kg}\cdot\text{m}^2 or 30^\circ render cleanly as kg·m² and 30° without showing raw backslashes.
 */
export function normalizeBareLatexOutsideDelimiters(input: string): string {
  if (!input) return '';
  const str = String(input);
  // Fast exit if no backslash, caret, or subscript outside math
  if (!/[\\^_]/.test(str)) return str;

  return mapOutsideDiagramBlocks(str, (chunk) => {
    const regex = /\$\$[\s\S]+?\$\$|\$[^\n$]+?\$/g;
    let out = '';
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(chunk)) !== null) {
      if (match.index > lastIndex) {
        out += convertLatexToReadableUnicode(chunk.slice(lastIndex, match.index));
      }
      out += match[0];
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < chunk.length) {
      out += convertLatexToReadableUnicode(chunk.slice(lastIndex));
    }
    return out;
  });
}

export interface WordRichSegment {
  text: string;
  script: 'deva' | 'latin';
  superScript?: boolean;
  subScript?: boolean;
}

const SUPER_TO_ASCII: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  '⁼': '=',
  '⁽': '(',
  '⁾': ')',
  'ⁿ': 'n',
  'ⁱ': 'i',
};

const SUB_TO_ASCII: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '-',
  '₌': '=',
  '₍': '(',
  '₎': ')',
};

const DEVA_CHAR_RE = /[\u0900-\u097F\u200C\u200D]/;

/**
 * Splits a cleaned Unicode string into script-homogeneous runs for Word (.docx) with
 * native superScript/subScript flags so superscripts (², ³, ⁻¹) and subscripts (₂, ₀)
 * NEVER render as missing-glyph square boxes in Microsoft Word, Google Docs, or LibreOffice.
 */
export function splitTextForWordRuns(input: string): WordRichSegment[] {
  const text = cleanMathPreserveWhitespace(input);
  if (!text) return [];

  const segments: WordRichSegment[] = [];
  const push = (ch: string, script: 'deva' | 'latin', superScript = false, subScript = false) => {
    const prev = segments[segments.length - 1];
    if (
      prev &&
      prev.script === script &&
      Boolean(prev.superScript) === superScript &&
      Boolean(prev.subScript) === subScript
    ) {
      prev.text += ch;
    } else {
      segments.push({
        text: ch,
        script,
        ...(superScript ? { superScript: true } : {}),
        ...(subScript ? { subScript: true } : {}),
      });
    }
  };

  for (const ch of text) {
    if (SUPER_TO_ASCII[ch]) {
      push(SUPER_TO_ASCII[ch], 'latin', true, false);
    } else if (SUB_TO_ASCII[ch]) {
      push(SUB_TO_ASCII[ch], 'latin', false, true);
    } else if (DEVA_CHAR_RE.test(ch)) {
      push(ch, 'deva');
    } else if (ch === ' ' && segments.length > 0 && segments[segments.length - 1].script === 'deva' && !segments[segments.length - 1].superScript && !segments[segments.length - 1].subScript) {
      push(ch, 'deva');
    } else {
      push(ch, 'latin');
    }
  }

  return segments;
}

export interface PdfFontRun {
  text: string;
  fontRole: 'deva' | 'math';
}

// Characters that NotoSansDevanagari.ttf lacks or renders inconsistently — route to DejaVuSans (100% math/symbol coverage)
const MATH_OR_SYMBOL_NEEDING_DEJAVU_RE =
  /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎°·×÷±∓≤≥≠≈≡∝∞⇒⇐⇔→←↔∴∵√∛∠△⊥∥παβγδΔθλμνρσΣωΩφητε]/;

/**
 * Splits text into Devanagari vs Math/Symbol runs for PDFKit so EVERY character uses a font
 * guaranteed to contain its glyph (zero square tofu boxes □ in Hindi + Physics/Math PDFs).
 */
export function splitTextForPdfRuns(input: string): PdfFontRun[] {
  const text = cleanMathPreserveWhitespace(input);
  if (!text) return [];

  // Fast path: pure ASCII/Latin/Math with no Devanagari uses DejaVuSans everywhere
  if (!DEVA_CHAR_RE.test(text)) {
    return [{ text, fontRole: 'math' }];
  }

  // Fast path: Hindi text with NO special math/superscript/Greek symbols uses NotoDeva cleanly
  if (!MATH_OR_SYMBOL_NEEDING_DEJAVU_RE.test(text)) {
    return [{ text, fontRole: 'deva' }];
  }

  // Mixed Hindi + special math symbols: switch cleanly only around math/symbol tokens
  const runs: PdfFontRun[] = [];
  const push = (ch: string, fontRole: 'deva' | 'math') => {
    const prev = runs[runs.length - 1];
    if (prev && prev.fontRole === fontRole) {
      prev.text += ch;
    } else {
      runs.push({ text: ch, fontRole });
    }
  };

  for (const ch of text) {
    if (MATH_OR_SYMBOL_NEEDING_DEJAVU_RE.test(ch)) {
      push(ch, 'math');
    } else {
      push(ch, 'deva');
    }
  }
  return runs;
}
