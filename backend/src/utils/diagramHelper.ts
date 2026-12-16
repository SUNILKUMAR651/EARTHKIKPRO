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

/**
 * Strictly validates a base64 raster data URL (PNG, JPEG, or WebP) and rejects any non-image
 * or oversized payloads so stored AI images remain safe and fast for Word/PDF export.
 */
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
  // Strip invalid XML 1.0 control characters (keep tab, LF, CR)
  // eslint-disable-next-line no-control-regex
  let out = svg.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  // Convert HTML named entities (unsupported in strict XML parsers like resvg) into Unicode / numeric entities
  out = out.replace(/&([A-Za-z][A-Za-z0-9]+);/g, (full, name: string) => {
    if (name === 'amp' || name === 'lt' || name === 'gt' || name === 'quot' || name === 'apos') {
      return full;
    }
    return HTML_ENTITY_TO_UNICODE[name] ?? HTML_ENTITY_TO_UNICODE[name.toLowerCase()] ?? `&amp;${name};`;
  });
  // Escape any remaining bare & that is not a valid XML 1.0 entity reference
  out = out.replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;');
  // Escape stray unescaped '<' in math text like 'x < 5' or 'x <= 10'
  out = out.replace(/<(?=\s|\d|=)/g, '&lt;');
  return out;
}

/**
 * Sanitizes an AI-generated SVG diagram so it is 100% safe for inline rendering,
 * has a valid viewBox, crisp white background, and Devanagari + DejaVu math font stack.
 */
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

  // Ensure xmlns and valid viewBox on root <svg> tag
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

  // Remove hardcoded width/height so SVG scales cleanly in responsive cards while resvg uses fitTo width
  attrs = attrs
    .replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');

  if (!/\bfont-family\s*=/i.test(attrs)) {
    attrs += ' font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif"';
  }

  const inner = svg.slice(openTagMatch[0].length, -6).trim();
  if (!inner || inner.length < 20) return null;

  // Ensure a clean white background rect so dark-mode UI and PDF/Word exports look like a textbook figure
  const hasWhiteBg =
    /<rect[^>]+(?:width\s*=\s*["']100%["']|fill\s*=\s*["'](?:#fff|#ffffff|white|#f8fafc)["'])/i.test(
      inner.slice(0, 260),
    );
  const bgRect = hasWhiteBg
    ? ''
    : '<rect x="0" y="0" width="100%" height="100%" fill="#FFFFFF"/>';

  // Collapse excess whitespace/newlines inside SVG so it stays compact inside explanation blocks
  const compactInner = inner
    .replace(/\r\n/g, '\n')
    .replace(/\n+/g, ' ')
    .replace(/>\s+</g, '><')
    .trim();

  return `<svg${attrs}>${bgRect}${compactInner}</svg>`;
}

/**
 * Formats a sanitized diagram or raster AI image into the canonical fenced block stored inside explanation text.
 */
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

/**
 * Parses a single fenced ```diagram block body into a sanitized SolutionDiagram.
 */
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

/**
 * Extracts all fenced ```diagram blocks from an explanation string, returning both the clean text
 * (without raw SVG/base64 markup) and the parsed sanitized diagram objects.
 */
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

/**
 * Inserts, replaces, or removes the fenced ```diagram block in an explanation string cleanly.
 */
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

/**
 * Heuristic advisor for whether an MCQ genuinely benefits from a textbook diagram/picture in its solution.
 * Intentionally avoids triggering on pure factual Polity/History/Vocabulary/Match-the-Following recall.
 */
export function questionBenefitsFromDiagram(input: {
  questionText: string;
  subject?: string;
  topic?: string;
}): boolean {
  const combined = `${input.questionText || ''} ${input.subject || ''} ${input.topic || ''}`.toLowerCase();

  const visualKeywordRe =
    /पलायन\s*वेग|escape\s*velocity|प्रक्षेप्य|projectile|नत\s*समतल|inclined\s*plane|समतल\s*दर्पण|अवतल\s*दर्पण|उत्तल\s*दर्पण|गोलीय\s*दर्पण|दर्पण|लेंस|mirror|lens|अपवर्तन|परावर्तन|अभिलम्ब|आपतित\s*किरण|परावर्तित\s*किरण|आपतन\s*कोण|परावर्तन\s*कोण|क्रांतिक\s*कोण|snell|refraction|reflection|प्रिज्म|वर्ण\s*विक्षेपण|prism|dispersion|परिपथ|circuit|व्हीटस्टोन|wheatstone|प्रतिरोध|resistor|ओम\s*का\s*नियम|ohm|विद्युत\s*धारा|संधारित्र|capacitor|श्रेणीक्रम|समानांतर\s*क्रम|चुंबक|चुम्बक|सोलनॉइड|परिनालिका|magnetic|solenoid|बल\s*आघूर्ण|torque|जड़त्व\s*आघूर्ण|pulley|घिरनी|lever|उत्तोलक|तरंग|wave|doppler|डॉपलर|कोशिका|cell|हृदय|heart|आलिंद|निलय|महाधमनी|फेफड़े|lungs|वृक्क|नेफ्रॉन|nephron|पाचन|digestive|तंत्रिका|न्यूरॉन|neuron|प्रकाश\s*संश्लेषण|photosynthesis|क्लोरोफिल|पुष्प|पुंकेसर|स्त्रीकेसर|वर्तिकाग्र|flower|डीएनए|dna|मेंडल|mendel|पनेट|punnett|संकरण|hybridization|vsepr|बेंजीन|benzene|ph\s*स्केल|ph\s*मान|ph\s*scale|विद्युत\s*अपघटन|electrolysis|खाद्य\s*श्रृंखला|food\s*chain|ऊर्जा\s*पिरामिड|पारिस्थितिक\s*पिरामिड|energy\s*pyramid|trophic\s*level|पृथ्वी\s*की\s*परत|पृथ्वी\s*की\s*आंतरिक|भूपर्पटी|layers\s*of\s*earth|वायुमंडल|क्षोभमंडल|समतापमंडल|ओजोन\s*परत|atmosphere|सूर्य\s*ग्रहण|चंद्र\s*ग्रहण|ग्रहण|eclipse|ज्वार|tide|मानसून|चक्रवात|monsoon|cyclone|ज्वालामुखी|मैग्मा|क्रेटर|volcano|सौर\s*मंडल|सौरमंडल|क्षुद्रग्रह|solar\s*system|अक्षांश|देशांतर|latitude|longitude|त्रिभुज|triangle|वृत्त|circle|शंकु|cone|बेलन|cylinder|वेन\s*आरेख|venn|दिशा\s*परीक्षण|घड़ी\s*का\s*कोण|ग्राफ|graph|परवलय|parabola|त्रिकोणमिति|trigonometry|ऊँचाई\s*और\s*दूरी|परमाणु|प्रोटॉन|न्यूट्रॉन|इलेक्ट्रॉन|atom|मांग\s*और\s*पूर्ति|demand\s*and\s*supply|नाइट्रोजन\s*चक्र|कार्बन\s*चक्र|जल\s*चक्र|nitrogen\s*cycle|carbon\s*cycle|water\s*cycle|फ्लोचार्ट|flowchart|आरेख|रेखाचित्र|diagram|ray\s*diagram/i;

  return visualKeywordRe.test(combined);
}

/**
 * Selects the most appropriate Python-powered visual rendering engine for a given question when mode is 'auto':
 * - Math / Coordinate / Geometry / Venn / Equations / Graphs -> 'math_plot' (Python Matplotlib)
 * - Process / Hierarchy / Cycles -> 'flowchart_mermaid' (Python Flowchart / Graphviz)
 * - Physics optics/circuits/escape velocity, Chemistry apparatus/pH/VSEPR, Biology anatomy/Mendel/ecology, Geography layers/volcano/solar system -> 'scientific_svg' (Python Science SVG / Schemdraw / Vector Scene)
 * - Realistic raster scenes -> 'ai_image' ONLY when preferAiImage=true (Cloudflare FLUX explicitly enabled)
 */
export function detectBestVisualKind(
  input: {
    questionText: string;
    subject?: string;
    topic?: string;
  },
  options?: { preferAiImage?: boolean },
): ResolvedVisualKind {
  const combined = `${input.questionText || ''} ${input.subject || ''} ${input.topic || ''}`.toLowerCase();

  if (
    /त्रिभुज|triangle|वृत्त|circle|ज्यामिति|geometry|त्रिकोणमिति|trigonometry|sin\s*\(|cos\s*\(|parabola|परवलय|ग्राफ|graph|coordinate|निर्देशांक|वेन\s*आरेख|venn|मांग\s*और\s*पूर्ति|demand\s*and\s*supply|रेखीय\s*समीकरण|quadratic|द्विघात|bar\s*chart|हिस्टोग्राम|pythagoras|पाइथागोरस|क्षेत्रफल|परिमाप|mathematics|गणित/i.test(
      combined,
    )
  ) {
    return 'math_plot';
  }

  if (
    /फ्लोचार्ट|flowchart|संसद\s*की\s*संरचना|पंचायती\s*राज\s*संरचना|वर्गीकरण|classification|पदानुक्रम|hierarchy|nitrogen\s*cycle|carbon\s*cycle|जल\s*चक्र|नाइट्रोजन\s*चक्र|कार्बन\s*चक्र|water\s*cycle|विधेयक\s*पारित|bill\s*passing|रक्त\s*संबंध|blood\s*relation/i.test(
      combined,
    )
  ) {
    return 'flowchart_mermaid';
  }

  if (
    /सूची-i|सूची-1|list-i|सुमेलित|si\s*प्रतीक|मात्रक|औसत\s*चाल|match\s*the\s*following/i.test(
      combined,
    )
  ) {
    return 'python_fast_svg';
  }

  if (
    options?.preferAiImage &&
    /स्मारक|monument|ताज\s*महल|स्तूप|stupa|मंदिर|temple|हड़प्पा|harappa|सिंधु\s*घाटी|indus\s*valley|glacier|हिमनद|मरुस्थल|desert|वन्यजीव|wildlife|national\s*park|राष्ट्रीय\s*उद्यान/i.test(
      combined,
    )
  ) {
    return 'ai_image';
  }

  return 'scientific_svg';
}
