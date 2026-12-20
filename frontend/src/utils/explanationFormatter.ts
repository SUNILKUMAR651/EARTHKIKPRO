import {
  parseDiagramBlockBody,
  type ResolvedVisualKind,
  type SolutionDiagram,
} from './diagramHelper.ts';

export type ExplanationLineKind =
  | 'heading'
  | 'bullet'
  | 'numbered'
  | 'subpoint'
  | 'step'
  | 'table'
  | 'diagram'
  | 'text';

export interface ExplanationLine {
  kind: ExplanationLineKind;
  title?: string;
  marker?: string;
  text: string;
  headers?: string[];
  rows?: string[][];
  svg?: string;
  imageDataUrl?: string;
  visualKind?: ResolvedVisualKind;
  source?: string;
  caption?: string;
}

export interface ParsedExplanation {
  lead: string | null;
  items: ExplanationLine[];
}

const DIAGRAM_FENCE_RE = /```diagram\s*\n([\s\S]*?)```/gi;
const DIAGRAM_TOKEN_RE = /^__EARTHPULS_DIAGRAM_(\d+)__$/;

const BULLET_PREFIX_RE = /^(?:[•●▪◦‣➤➢→❖★]|[-*–—](?=\s))\s*/;
const NUMBERED_DOTTED_RE = /^(\d{1,2})[.)]\s+(.+)$/;
const NUMBERED_BARE_RE = /^(\d{1,2})\s+(.+)$/;
const SUBPOINT_PREFIX_RE = /^(\((?:[ivxlcdm]+|[a-z]|[0-9]{1,2})\)|(?:[ivxlcdm]+)\.)\s+/i;
const STEP_PREFIX_RE =
  /^(?:⇒|∴|∵|=>|Step\s*\d+\s*[:.)]?|प्रश्न\s*से\s*[:ः-]?|सूत्र\s*से\s*[:ः-]?|हल\s*[:ः-]?|अतः\s*[:ः-]?|Given\s*[:ः-]?|Formula\s*[:ः-]?|Hence\s*[,:-]?|Therefore\s*[,:-]?)/i;

const SECTION_HEADING_RE =
  /^(?:\*{1,2}|#{1,4}\s*)?(?:\d+\.\s*)?(मूल\s*अवधारणा|विस्तृत\s*स्पष्टीकरण|सही\s*उत्तर\s*का\s*विस्तृत\s*स्पष्टीकरण|महत्वपूर्ण\s*तथ्य(?:\s*\(बुलेट\s*पॉइंट\))?|परीक्षा\s*के\s*लिए\s*अतिरिक्त\s*उपयोगी\s*जानकारी|अतिरिक्त\s*उपयोगी\s*जानकारी|तालिका\s*\/\s*गणना|तालिका\s*या\s*गणना|तालिका\s*\/\s*चित्र\s*\/\s*गणना|गणना\s*\/\s*तालिका|तालिका|गणना|चित्र\s*\/\s*आरेख|सही\s*उत्तर|Core\s*Concept|Detailed\s*Explanation|Important\s*Facts|Extra\s*Exam(?:-Oriented)?\s*Information|Exam\s*Tips|Table\s*\/\s*Calculation|Calculation|Comparison\s*Table|Diagram\s*\/\s*Calculation)(?:\*{1,2})?\s*[:：-]\s*(.*)$/i;

function isPipeTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.split('|').length >= 4;
}

function isPipeSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitPipeRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.replace(/\*\*/g, '').trim());
}

function expandInlineBullets(raw: string): string {
  const normalized = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';
  return normalized
    .split('\n')
    .map((line) => {
      if (isPipeTableRow(line)) return line;
      return line.replace(/\s+([•●▪◦‣➤➢❖])\s+/g, '\n$1 ');
    })
    .join('\n');
}

export function parsePointWiseExplanation(raw: string): ParsedExplanation {
  const diagrams: SolutionDiagram[] = [];
  const withPlaceholders = String(raw ?? '').replace(DIAGRAM_FENCE_RE, (_, body: string) => {
    const parsed = parseDiagramBlockBody(body);
    if (!parsed) return '';
    const idx = diagrams.length;
    diagrams.push(parsed);
    return `\n__EARTHPULS_DIAGRAM_${idx}__\n`;
  });

  const expanded = expandInlineBullets(withPlaceholders);
  if (!expanded) {
    return { lead: null, items: [] };
  }

  const rawLines = expanded
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (rawLines.length === 0) {
    return { lead: null, items: [] };
  }

  let lead: string | null = null;
  const items: ExplanationLine[] = [];
  const hasNumberedSequence =
    rawLines.some((l) => /^1[.)]?\s+/.test(l)) &&
    rawLines.some((l) => /^2[.)]?\s+/.test(l));

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    const diagMatch = line.match(DIAGRAM_TOKEN_RE);
    if (diagMatch) {
      const diag = diagrams[Number(diagMatch[1])];
      if (diag) {
        items.push({
          kind: 'diagram',
          text: diag.caption,
          caption: diag.caption,
          svg: diag.svg,
          imageDataUrl: diag.imageDataUrl,
          visualKind: diag.visualKind,
          source: diag.source,
        });
      }
      continue;
    }

    if (isPipeTableRow(line)) {
      const tableLines: string[] = [line];
      let j = i + 1;
      while (j < rawLines.length && (isPipeTableRow(rawLines[j]) || isPipeSeparatorRow(rawLines[j]))) {
        tableLines.push(rawLines[j]);
        j++;
      }

      if (tableLines.length >= 2) {
        const headerCells = splitPipeRow(tableLines[0]);
        const dataRows: string[][] = [];
        for (let r = 1; r < tableLines.length; r++) {
          if (isPipeSeparatorRow(tableLines[r])) continue;
          const cells = splitPipeRow(tableLines[r]);
          const padded = headerCells.map((_, idx) => cells[idx] ?? '');
          dataRows.push(padded);
        }
        if (headerCells.length >= 2 && dataRows.length >= 1) {
          items.push({
            kind: 'table',
            text: '',
            headers: headerCells,
            rows: dataRows,
          });
          i = j - 1;
          continue;
        }
      }
    }

    const headingMatch = line.match(SECTION_HEADING_RE);
    if (headingMatch) {
      const title = headingMatch[1].replace(/\s+/g, ' ').trim();
      const body = headingMatch[2].replace(/^\*{1,2}\s*/, '').replace(/\s*\*{1,2}$/, '').trim();
      items.push({
        kind: 'heading',
        title,
        text: body,
      });
      continue;
    }

    if (BULLET_PREFIX_RE.test(line)) {
      const cleaned = line.replace(BULLET_PREFIX_RE, '').trim();
      if (cleaned) {
        items.push({ kind: 'bullet', text: cleaned });
      }
      continue;
    }

    const subMatch = line.match(SUBPOINT_PREFIX_RE);
    if (subMatch) {
      const marker = subMatch[1];
      const cleaned = line.slice(subMatch[0].length).trim();
      if (cleaned) {
        items.push({ kind: 'subpoint', marker, text: cleaned });
      }
      continue;
    }

    if (STEP_PREFIX_RE.test(line)) {
      items.push({ kind: 'step', text: line });
      continue;
    }

    const dottedNumMatch = line.match(NUMBERED_DOTTED_RE);
    if (dottedNumMatch) {
      const n = Number(dottedNumMatch[1]);
      if (n >= 1 && n <= 30) {
        items.push({
          kind: 'numbered',
          marker: dottedNumMatch[1],
          text: dottedNumMatch[2].trim(),
        });
        continue;
      }
    }

    if (hasNumberedSequence) {
      const bareNumMatch = line.match(NUMBERED_BARE_RE);
      if (bareNumMatch) {
        const n = Number(bareNumMatch[1]);
        if (n >= 1 && n <= 30) {
          items.push({
            kind: 'numbered',
            marker: bareNumMatch[1],
            text: bareNumMatch[2].trim(),
          });
          continue;
        }
      }
    }

    if (i === 0 && lead === null && items.length === 0) {
      lead = line;
    } else if (items.length > 0 && items[items.length - 1].kind === 'bullet') {
      items.push({ kind: 'bullet', text: line });
    } else {
      items.push({ kind: 'text', text: line });
    }
  }

  return { lead, items };
}

export type QuestionStemBlock =
  | { kind: 'text'; text: string }
  | { kind: 'table'; headers: string[]; rows: string[][] };

const STEM_PAIRED_ROW_RE =
  /^\s*((?:[a-eA-E]|[क-ङ])[.)]|\([a-eA-Eक-ङ]\))\s+(.+?)(?:(?:\t|\s{2,})((?:[1-5]|[iIvVxX]{1,4})[.)]?\s+.+)|\s+((?:[1-5]|[iIvVxX]{1,4})[.)]\s+.+))$/;
const STEM_DUAL_HEADER_RE =
  /^\s*((?:सूची|List|Column|कॉलम)\s*[-–—]?\s*(?:I|1|क|A)(?:\s*\([^)]+\))?)\s+((?:सूची|List|Column|कॉलम)\s*[-–—]?\s*(?:II|2|ख|B)(?:\s*\([^)]+\))?)\s*$/i;
const STEM_TRAILING_CODE_RE = /\s+((?:सही\s+)?(?:कूट|कोड|Codes?|Code)\s*[:：\-–—]?)\s*$/i;

export function formatQuestionNumberLabel(rawNum: string | number): string {
  const cleaned = String(rawNum ?? '')
    .trim()
    .replace(/^(?:Q(?:uestion)?|प्रश्न)\s*/i, '')
    .replace(/[.:)\s]+$/g, '')
    .trim();
  return `Q${cleaned || '1'}.`;
}

const INLINE_STMT_SPLIT_RE = /\s+(?=(?:[1-9]|1[0-5])[.)]\s+)/g;
const STMT_LINE_RE = /^(?:\(([1-9]|1[0-5])\)|([1-9]|1[0-5])[.)])\s+(.+)$/;
const STMT_BARE_LINE_RE = /^([1-9]|1[0-5])\s+(.+)$/;

function expandStemStatementLines(lines: string[]): string[] {
  const expanded: string[] = [];
  for (const line of lines) {
    if (isPipeTableRow(line) || isPipeSeparatorRow(line) || STEM_PAIRED_ROW_RE.test(line)) {
      expanded.push(line);
      continue;
    }
    const hasSeq1 = /(?:^|\s)1[.)]\s+/.test(line);
    const hasSeq2 = /\s+2[.)]\s+/.test(line);
    if (hasSeq1 && hasSeq2) {
      const parts = line
        .split(INLINE_STMT_SPLIT_RE)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
      if (parts.length >= 2) {
        expanded.push(...parts);
        continue;
      }
    }
    expanded.push(line);
  }

  const hasStmt1 = expanded.some(
    (l) => /^(?:\(1\)|1[.)]?)\s+/.test(l) && !isPipeTableRow(l) && !STEM_PAIRED_ROW_RE.test(l),
  );
  const hasStmt2 = expanded.some(
    (l) => /^(?:\(2\)|2[.)]?)\s+/.test(l) && !isPipeTableRow(l) && !STEM_PAIRED_ROW_RE.test(l),
  );
  if (!hasStmt1 || !hasStmt2) {
    return expanded;
  }

  return expanded.map((line) => {
    if (isPipeTableRow(line) || isPipeSeparatorRow(line) || STEM_PAIRED_ROW_RE.test(line)) {
      return line;
    }
    const m = line.match(STMT_LINE_RE);
    if (m) {
      const num = m[1] || m[2];
      return `${num} ${m[3].trim()}`;
    }
    const mb = line.match(STMT_BARE_LINE_RE);
    if (mb) {
      return `${mb[1]} ${mb[2].trim()}`;
    }
    return line;
  });
}

export function parseQuestionStemBlocks(raw: string): QuestionStemBlock[] {
  const normalized = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const lines = expandStemStatementLines(rawLines);

  const blocks: QuestionStemBlock[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (isPipeTableRow(line)) {
      const tableLines: string[] = [line];
      let j = i + 1;
      while (j < lines.length && (isPipeTableRow(lines[j]) || isPipeSeparatorRow(lines[j]))) {
        tableLines.push(lines[j]);
        j++;
      }
      if (tableLines.length >= 2) {
        const headerCells = splitPipeRow(tableLines[0]);
        const dataRows: string[][] = [];
        for (let r = 1; r < tableLines.length; r++) {
          if (isPipeSeparatorRow(tableLines[r])) continue;
          const cells = splitPipeRow(tableLines[r]);
          dataRows.push(headerCells.map((_, idx) => cells[idx] ?? ''));
        }
        if (headerCells.length >= 2 && dataRows.length >= 1) {
          blocks.push({ kind: 'table', headers: headerCells, rows: dataRows });
          i = j - 1;
          continue;
        }
      }
    }

    if (STEM_PAIRED_ROW_RE.test(line)) {
      const rows: string[][] = [];
      let trailingCodeLabel: string | null = null;
      let j = i;
      while (j < lines.length && STEM_PAIRED_ROW_RE.test(lines[j])) {
        let candidate = lines[j];
        const codeMatch = candidate.match(STEM_TRAILING_CODE_RE);
        if (codeMatch) {
          candidate = candidate.slice(0, codeMatch.index).trim();
          trailingCodeLabel = /[\u0900-\u097F]/.test(codeMatch[1]) ? 'कूट:' : 'Codes:';
        }
        const m = candidate.match(STEM_PAIRED_ROW_RE);
        if (m) {
          const rightVal = (m[3] || m[4] || '').trim();
          rows.push([`${m[1]} ${m[2].trim()}`, rightVal]);
        }
        j++;
      }
      if (rows.length >= 2) {
        const isHindi = /[\u0900-\u097F]/.test(normalized);
        let headers: string[] = isHindi ? ['सूची-I', 'सूची-II'] : ['List-I', 'List-II'];
        const prev = blocks[blocks.length - 1];
        if (prev && prev.kind === 'text') {
          const dual = prev.text.match(STEM_DUAL_HEADER_RE);
          if (dual) {
            headers = [dual[1].trim(), dual[2].trim()];
            blocks.pop();
          }
        }
        blocks.push({ kind: 'table', headers, rows });
        if (trailingCodeLabel) {
          blocks.push({ kind: 'text', text: trailingCodeLabel });
        }
        i = j - 1;
        continue;
      }
    }

    blocks.push({ kind: 'text', text: line });
  }

  return blocks;
}

