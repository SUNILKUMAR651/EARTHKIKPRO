export type SolutionVisualMode =
  | 'auto'
  | 'python_fast_svg'
  | 'ai_image'
  | 'scientific_svg'
  | 'math_plot'
  | 'flowchart_mermaid';

export type ResolvedVisualKind = Exclude<SolutionVisualMode, 'auto'>;

export interface SolutionDiagram {
  caption: string;
  svg?: string;
  imageDataUrl?: string;
  visualKind?: ResolvedVisualKind;
  source?: string;
}

const DIAGRAM_BLOCK_RE = /```diagram\s*\n([\s\S]*?)```/gi;

const DANGEROUS_TAG_RE =
  /<\s*(?:script|foreignObject|iframe|object|embed|audio|video|link|meta|applet)\b[^>]*>[\s\S]*?<\s*\/\s*(?:script|foreignObject|iframe|object|embed|audio|video|link|meta|applet)\s*>|<\s*(?:script|foreignObject|iframe|object|embed|audio|video|link|meta|applet)\b[^>]*\/?>/gi;

const EVENT_ATTR_RE = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const EXTERNAL_HREF_RE =
  /\s+(?:xlink:)?href\s*=\s*(?:"(?:https?:|javascript:|data:(?!image\/(?:png|jpeg)))[^"]*"|'(?:https?:|javascript:|data:(?!image\/(?:png|jpeg)))[^']*')/gi;
const STYLE_IMPORT_RE = /@import[^;]+;|url\(\s*['"]?(?:https?:|javascript:)[^)]*\)/gi;

const VALID_VISUAL_KINDS = new Set<ResolvedVisualKind>([
  'python_fast_svg',
  'ai_image',
  'scientific_svg',
  'math_plot',
  'flowchart_mermaid',
]);

const MAX_RASTER_DATA_URL_CHARS = 750_000;

export function sanitizeRasterImageDataUrl(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (trimmed.length < 40 || trimmed.length > MAX_RASTER_DATA_URL_CHARS) return null;
  const match = trimmed.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
  const cleanB64 = match[2].replace(/\s+/g, '');
  if (cleanB64.length < 24) return null;
  return `data:image/${mime};base64,${cleanB64}`;
}

const HTML_ENTITY_TO_UNICODE: Record<string, string> = {
  nbsp: '&#160;',
  deg: '°',
  mdash: '—',
  ndash: '–',
  times: '×',
  divide: '÷',
  plusmn: '±',
  minus: '−',
  rarr: '→',
  larr: '←',
  harr: '↔',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  micro: 'µ',
  pi: 'π',
  sigma: 'σ',
  omega: 'ω',
  Omega: 'Ω',
  approx: '≈',
  ne: '≠',
  le: '≤',
  ge: '≥',
  infin: '∞',
  radic: '√',
  sqrt: '√',
  bull: '•',
  middot: '·',
  sup2: '²',
  sup3: '³',
  copy: '©',
  reg: '®',
  trade: '™',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

function normalizeSvgXmlEntities(svg: string): string {
  // eslint-disable-next-line no-control-regex
  let out = svg.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  out = out.replace(/&([A-Za-z][A-Za-z0-9]+);/g, (full, name: string) => {
    if (name === 'amp' || name === 'lt' || name === 'gt' || name === 'quot' || name === 'apos') {
      return full;
    }
    return HTML_ENTITY_TO_UNICODE[name] ?? HTML_ENTITY_TO_UNICODE[name.toLowerCase()] ?? `&amp;${name};`;
  });
  out = out.replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;');
  out = out.replace(/<(?=\s|\d|=)/g, '&lt;');
  return out;
}

export function sanitizeDiagramSvg(rawSvg: string): string | null {
  if (!rawSvg) return null;
  const trimmed = String(rawSvg).trim();
  const startIdx = trimmed.search(/<svg[\s>]/i);
  const endIdx = trimmed.toLowerCase().lastIndexOf('</svg>');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return null;
  }

  let svg = trimmed.slice(startIdx, endIdx + 6);
  svg = svg
    .replace(DANGEROUS_TAG_RE, '')
    .replace(EVENT_ATTR_RE, '')
    .replace(EXTERNAL_HREF_RE, '')
    .replace(STYLE_IMPORT_RE, '');

  svg = normalizeSvgXmlEntities(svg);

  const openTagMatch = svg.match(/^<svg([^>]*)>/i);
  if (!openTagMatch) return null;
  let attrs = openTagMatch[1];

  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  if (!/\bviewBox\s*=/i.test(attrs)) {
    const wMatch = attrs.match(/\bwidth\s*=\s*["'](\d+(?:\.\d+)?)/i);
    const hMatch = attrs.match(/\bheight\s*=\s*["'](\d+(?:\.\d+)?)/i);
    const w = wMatch ? Math.min(Math.max(Math.round(Number(wMatch[1])), 320), 900) : 640;
    const h = hMatch ? Math.min(Math.max(Math.round(Number(hMatch[1])), 200), 600) : 340;
    attrs += ` viewBox="0 0 ${w} ${h}"`;
  }

  attrs = attrs
    .replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');

  if (!/\bfont-family\s*=/i.test(attrs)) {
    attrs += ' font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif"';
  }

  const inner = svg.slice(openTagMatch[0].length, -6).trim();
  if (!inner || inner.length < 20) return null;

  const hasWhiteBg =
    /<rect[^>]+(?:width\s*=\s*["']100%["']|fill\s*=\s*["'](?:#fff|#ffffff|white|#f8fafc)["'])/i.test(
      inner.slice(0, 260),
    );
  const bgRect = hasWhiteBg
    ? ''
    : '<rect x="0" y="0" width="100%" height="100%" fill="#FFFFFF"/>';

  const compactInner = inner
    .replace(/\r\n/g, '\n')
    .replace(/\n+/g, ' ')
    .replace(/>\s+</g, '><')
    .trim();

  return `<svg${attrs}>${bgRect}${compactInner}</svg>`;
}

export function serializeDiagramBlock(diagram: SolutionDiagram): string {
  const cleanCaption = String(diagram.caption || 'चित्र / Diagram')
    .replace(/[\r\n]+/g, ' ')
    .replace(/^caption\s*:\s*/i, '')
    .trim();

  const headerLines: string[] = [`caption: ${cleanCaption}`];
  if (diagram.visualKind && VALID_VISUAL_KINDS.has(diagram.visualKind)) {
    headerLines.push(`kind: ${diagram.visualKind}`);
  }
  if (diagram.source) {
    const cleanSource = String(diagram.source).replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
    if (cleanSource) headerLines.push(`source: ${cleanSource}`);
  }

  if (diagram.imageDataUrl) {
    const cleanImg = sanitizeRasterImageDataUrl(diagram.imageDataUrl);
    if (cleanImg) {
      return `\`\`\`diagram\n${headerLines.join('\n')}\nimage: ${cleanImg}\n\`\`\``;
    }
  }

  if (diagram.svg) {
    const cleanSvg = sanitizeDiagramSvg(diagram.svg);
    if (cleanSvg) {
      return `\`\`\`diagram\n${headerLines.join('\n')}\n${cleanSvg}\n\`\`\``;
    }
  }

  return '';
}

export function parseDiagramBlockBody(body: string): SolutionDiagram | null {
  const lines = String(body || '').replace(/\r\n/g, '\n').split('\n');
  let caption = 'चित्र / Diagram';
  let visualKind: ResolvedVisualKind | undefined;
  let source: string | undefined;
  let imageDataUrl: string | null = null;
  const svgParts: string[] = [];

  for (const line of lines) {
    if (svgParts.length === 0 && !imageDataUrl) {
      const capMatch = line.match(/^\s*caption\s*:\s*(.+)$/i);
      if (capMatch) {
        caption = capMatch[1].trim();
        continue;
      }
      const kindMatch = line.match(/^\s*kind\s*:\s*([a-z_]+)\s*$/i);
      if (kindMatch) {
        const candidate = kindMatch[1].toLowerCase() as ResolvedVisualKind;
        if (VALID_VISUAL_KINDS.has(candidate)) {
          visualKind = candidate;
        }
        continue;
      }
      const sourceMatch = line.match(/^\s*source\s*:\s*(.+)$/i);
      if (sourceMatch) {
        source = sourceMatch[1].trim().slice(0, 80);
        continue;
      }
      const imgMatch = line.match(/^\s*image\s*:\s*(data:image\/.+)$/i);
      if (imgMatch) {
        imageDataUrl = sanitizeRasterImageDataUrl(imgMatch[1]);
        continue;
      }
    }
    svgParts.push(line);
  }

  if (imageDataUrl) {
    return {
      caption,
      imageDataUrl,
      visualKind: visualKind ?? 'ai_image',
      source: source ?? 'Cloudflare FLUX',
    };
  }

  const cleanSvg = sanitizeDiagramSvg(svgParts.join('\n'));
  if (cleanSvg) {
    return {
      caption,
      svg: cleanSvg,
      visualKind: visualKind ?? 'scientific_svg',
      source: source ?? 'Scientific SVG',
    };
  }

  return null;
}

export function extractDiagramsFromExplanation(explanation: string): {
  textOnly: string;
  diagrams: SolutionDiagram[];
} {
  if (!explanation) return { textOnly: '', diagrams: [] };
  const diagrams: SolutionDiagram[] = [];
  const textOnly = String(explanation)
    .replace(DIAGRAM_BLOCK_RE, (_, body: string) => {
      const parsed = parseDiagramBlockBody(body);
      if (parsed) {
        diagrams.push(parsed);
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { textOnly, diagrams };
}

export function upsertDiagramInExplanation(
  explanation: string,
  diagram: SolutionDiagram | null,
): string {
  const { textOnly } = extractDiagramsFromExplanation(explanation || '');
  if (!diagram) {
    return textOnly;
  }
  const block = serializeDiagramBlock(diagram);
  if (!block) return textOnly;
  return textOnly ? `${textOnly}\n\n${block}` : block;
}

export const VISUAL_MODE_OPTIONS: Array<{
  value: SolutionVisualMode;
  label: string;
  shortLabel: string;
}> = [
  { value: 'auto', label: 'Auto (Python SVG & Diagrams)', shortLabel: 'Auto (Python)' },
  { value: 'python_fast_svg', label: 'Python Fast SVG (Instant)', shortLabel: 'Python Fast' },
  { value: 'scientific_svg', label: 'Scientific Diagram (Python SVG)', shortLabel: 'Science SVG' },
  { value: 'math_plot', label: 'Math Graph / Geometry (Matplotlib)', shortLabel: 'Math Plot' },
  { value: 'flowchart_mermaid', label: 'Flowchart (Mermaid · Python)', shortLabel: 'Flowchart' },
  { value: 'ai_image', label: 'AI Picture (Cloudflare FLUX)', shortLabel: 'AI Pic (FLUX)' },
];
