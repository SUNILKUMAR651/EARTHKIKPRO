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
 * Replaces LaTeX commands and bare undelimited formulas (\text{kg}\cdot\text{m}^2, 30^\circ,
 * 11.2\text{ km/s}, \frac{a}{b}, \sqrt{x}, Greek letters, arrows) with clean Unicode math.
 */
export function convertLatexToReadableUnicode(input: string): string {
  if (!input) return '';
  let text = String(input).replace(/\r\n/g, '\n');

  text = text
    .replace(/\^\s*\{\s*\\circ\s*\}/g, '°')
    .replace(/\^\s*\\circ\b/g, '°')
    .replace(/\\degree\b/g, '°')
    .replace(/\\circ\b/g, '°');

  // Run symbol/operator replacements BEFORE unwrapping \text{...} so \text{kg}\cdot\text{m}^2 -> kg·m² cleanly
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

  for (let pass = 0; pass < 3; pass++) {
    const next = text.replace(
      /\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|textbf|textit|textrm|operatorname|unit|si)\s*\{([^{}]*)\}/gi,
      '$1',
    );
    if (next === text) break;
    text = next;
  }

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

  text = text.replace(/\\sqrt\s*\[3\]\s*\{([^{}]+)\}/g, '∛($1)');
  text = text.replace(/\\sqrt\s*\{([^{}]+)\}/g, (_, inner: string) => {
    const t = inner.trim();
    return /^[A-Za-z0-9]+$/.test(t) ? `√${t}` : `√(${t})`;
  });

  text = text.replace(/\^\{([^{}]+)\}/g, (full, exp: string) => {
    const sup = toSuperscript(exp);
    return sup ?? full;
  });

  text = text.replace(/([A-Za-z0-9)\]])\^(-?\d{1,2})(?!\d)/g, (full, base: string, exp: string) => {
    const sup = toSuperscript(exp);
    return sup ? `${base}${sup}` : full;
  });

  text = text.replace(/_\{([^{}]+)\}/g, (full, sub: string) => {
    const mapped = toSubscript(sub);
    return mapped ?? full;
  });

  text = text.replace(/([A-Za-z])_(\d{1,2})(?!\d)/g, (full, base: string, sub: string) => {
    const mapped = toSubscript(sub);
    return mapped ? `${base}${mapped}` : full;
  });

  text = text
    .replace(/([0-9A-Za-z\u0900-\u097F])\s*·\s*([0-9A-Za-z\u0900-\u097F])/g, '$1·$2')
    .replace(/[ \t]{2,}/g, ' ');

  return text;
}

function mapOutsideDiagramBlocks(input: string, transform: (chunk: string) => string): string {
  if (!input || !input.includes('```diagram')) {
    return transform(input);
  }
  const blockRe = /```diagram\s*\n[\s\S]*?```/gi;
  let out = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(input)) !== null) {
    if (match.index > lastIndex) {
      out += transform(input.slice(lastIndex, match.index));
    }
    out += match[0];
    lastIndex = blockRe.lastIndex;
  }
  if (lastIndex < input.length) {
    out += transform(input.slice(lastIndex));
  }
  return out;
}

/**
 * Normalizes bare undelimited LaTeX (outside $...$) while keeping valid $...$ / $$...$$ blocks intact
 * for KaTeX rendering in the UI. Preserves fenced ```diagram blocks verbatim.
 */
export function normalizeBareLatexOutsideDelimiters(input: string): string {
  if (!input) return '';
  return mapOutsideDiagramBlocks(String(input), (str) => {
    if (!/[\\^_]/.test(str)) return str;

    const regex = /\$\$[\s\S]+?\$\$|\$[^\n$]+?\$/g;
    let out = '';
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(str)) !== null) {
      if (match.index > lastIndex) {
        out += convertLatexToReadableUnicode(str.slice(lastIndex, match.index));
      }
      out += match[0];
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < str.length) {
      out += convertLatexToReadableUnicode(str.slice(lastIndex));
    }
    return out;
  });
}
