export type SupportedUploadKind =
  | 'pdf'
  | 'docx'
  | 'doc_html'
  | 'doc_text'
  | 'doc_legacy'
  | 'xlsx'
  | 'csv'
  | 'txt'
  | 'image';

const SUP_DIGIT_MAP: Record<string, string> = {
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
};

const SUB_DIGIT_MAP: Record<string, string> = {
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
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (raw, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : raw;
    })
    .replace(/&#x([0-9a-f]+);/gi, (raw, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : raw;
    });
}

function inlineHtmlToText(fragment: string): string {
  const withScripts = fragment
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUP_DIGIT_MAP[c])
        ? [...plain].map((c) => SUP_DIGIT_MAP[c]).join('')
        : `^${plain}`;
    })
    .replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUB_DIGIT_MAP[c])
        ? [...plain].map((c) => SUB_DIGIT_MAP[c]).join('')
        : plain;
    })
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withScripts).replace(/\s+/g, ' ').trim();
}

export function convertHtmlToStructuredText(html: string): string {
  // Strip script/style/head blocks before extracting visible exam content
  let transformed = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '');

  // Convert <table> rows into tab-separated lines
  transformed = transformed.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableInner: string) => {
    const rowLines: string[] = [];
    const trMatches = tableInner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const tr of trMatches) {
      const cells: string[] = [];
      const cellMatches = tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi);
      for (const cell of cellMatches) {
        cells.push(inlineHtmlToText(cell[1]));
      }
      if (cells.some(Boolean)) {
        rowLines.push(cells.join('\t'));
      }
    }
    return `\n${rowLines.join('\n')}\n`;
  });

  // Preserve Word ordered list (<ol>) numbers (e.g. 1 ..., 2 ..., 3 ...)
  transformed = transformed.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, olInner: string) => {
    let idx = 1;
    const itemLines: string[] = [];
    const liMatches = olInner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
    for (const li of liMatches) {
      const txt = inlineHtmlToText(li[1]);
      if (txt) {
        itemLines.push(`${idx} ${txt}`);
        idx++;
      }
    }
    return `\n${itemLines.join('\n')}\n`;
  });

  transformed = transformed.replace(/<ul[^>]*>([\s\S]*?)<\/ul>/gi, (_, ulInner: string) => {
    const itemLines: string[] = [];
    const liMatches = ulInner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi);
    for (const li of liMatches) {
      const txt = inlineHtmlToText(li[1]);
      if (txt) itemLines.push(`• ${txt}`);
    }
    return `\n${itemLines.join('\n')}\n`;
  });

  // Convert remaining paragraphs/headings/breaks to newlines
  transformed = transformed
    .replace(/<\/?(?:p|h[1-6]|div|blockquote)[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUP_DIGIT_MAP[c])
        ? [...plain].map((c) => SUP_DIGIT_MAP[c]).join('')
        : `^${plain}`;
    })
    .replace(/<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner: string) => {
      const plain = inner.replace(/<[^>]+>/g, '').trim();
      return [...plain].every((c) => SUB_DIGIT_MAP[c])
        ? [...plain].map((c) => SUB_DIGIT_MAP[c]).join('')
        : plain;
    })
    .replace(/<[^>]+>/g, '');

  const lines = decodeHtmlEntities(transformed)
    .split('\n')
    .map((l) => l.replace(/[ ]{2,}/g, ' ').trimEnd())
    .filter((l, idx, arr) => l.trim().length > 0 || (idx > 0 && arr[idx - 1].trim().length > 0));

  return lines.join('\n').trim();
}

function looksMostlyPrintableText(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 2048));
  if (sample.length === 0) return false;
  let nulCount = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0x00) nulCount++;
  }
  return nulCount / sample.length < 0.02;
}

export function validateFileSignature(buffer: Buffer, fileName: string): SupportedUploadKind | null {
  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF') return 'pdf';

  // OOXML ZIP (.docx / .xlsx)
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    if (ext === 'docx' || ext === 'doc') return 'docx';
    if (ext === 'xlsx') return 'xlsx';
  }

  // Legacy binary Word 97-2003 OLE2 Compound File (.doc)
  if (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1 &&
    buffer[6] === 0x1a &&
    buffer[7] === 0xe1
  ) {
    return 'doc_legacy';
  }

  if (
    (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) ||
    (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP')
  ) {
    return 'image';
  }

  if (ext === 'doc') {
    if (!looksMostlyPrintableText(buffer)) return 'doc_legacy';
    const preview = buffer.subarray(0, Math.min(buffer.length, 4096)).toString('utf8');
    if (/^\s*<\s*(?:!doctype\s+html|html|head|body|table|p|div|meta|xml)/i.test(preview) || /<\/(?:p|div|table|body|html)>/i.test(preview)) {
      return 'doc_html';
    }
    if (/^\s*\{\\rtf/i.test(preview)) {
      return 'doc_legacy';
    }
    return 'doc_text';
  }

  if (ext === 'csv') return 'csv';
  if (ext === 'txt' || ext === 'md') return 'txt';
  return null;
}

export function shouldUseVisionOcrForPdf(
  pages: string[],
  parsedQuestions: Array<{ options?: Array<{ text?: string }> }>,
): boolean {
  if (pages.length === 0) return true;
  const joined = pages.join('\n').replace(/\s+/g, '');
  const avgCharsPerPage = joined.length / pages.length;

  // Scanned PDF or watermark-only embedded text
  if (avgCharsPerPage < 80) return true;

  // Broken legacy Hindi font / unreadable replacement characters
  if (/\uFFFD|[\x00-\x08\x0E-\x1F]/.test(pages.join('\n'))) return true;

  // Non-empty PDF produced zero MCQs
  if (parsedQuestions.length === 0) return true;

  // Most detected questions are missing options (common with 2-column / garbled PDF text extraction)
  if (parsedQuestions.length >= 2) {
    const lowOptCount = parsedQuestions.filter(
      (q) => (q.options || []).filter((o) => String(o?.text || '').trim().length > 0).length < 2,
    ).length;
    if (lowOptCount / parsedQuestions.length > 0.4) return true;
  }

  return false;
}

