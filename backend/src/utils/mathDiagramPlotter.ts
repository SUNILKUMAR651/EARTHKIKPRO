/**
 * Pure deterministic Matplotlib-style mathematical diagram SVG plotter.
 * Renders exact Cartesian graphs, geometric figures (triangles/circles/angles),
 * Venn diagrams, and comparison bar charts into clean textbook SVGs.
 *
 * Security: uses a pure recursive-descent math expression parser — NEVER eval() or new Function().
 */

import { sanitizeDiagramSvg } from './diagramHelper.ts';

export interface MathCurveSpec {
  label?: string;
  expr?: string; // e.g. "x^2 - 2*x - 3", "sin(x)", "0.5*x + 1"
  points?: Array<[number, number]>;
  color?: string;
  dashed?: boolean;
}

export interface MathPointSpec {
  x: number;
  y: number;
  label?: string;
  color?: string;
  dropLines?: boolean;
}

export interface MathGeometryShape {
  kind: 'polygon' | 'circle' | 'segment' | 'angle_arc';
  points?: Array<[number, number]>;
  center?: [number, number];
  radius?: number;
  from?: [number, number];
  to?: [number, number];
  vertexLabels?: string[];
  sideLabels?: string[];
  label?: string;
  color?: string;
  fill?: string;
  dashed?: boolean;
}

export interface MathVennCircle {
  label: string;
  onlyText?: string;
  color?: string;
}

export interface MathBarItem {
  label: string;
  value: number;
  color?: string;
}

export interface MathPlotSpec {
  plotType: 'cartesian' | 'geometry' | 'venn' | 'bar';
  title?: string;
  caption?: string;
  xLabel?: string;
  yLabel?: string;
  xRange?: [number, number];
  yRange?: [number, number];
  curves?: MathCurveSpec[];
  points?: MathPointSpec[];
  shapes?: MathGeometryShape[];
  vennCircles?: MathVennCircle[];
  vennIntersection?: string;
  vennUniversal?: string;
  bars?: MathBarItem[];
  footerNote?: string;
}

const PALETTE = ['#0D9488', '#0284C7', '#D97706', '#DC2626', '#7C3AED', '#059669'];

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeColor(color: string | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return fallback;
}

function fmtNum(v: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  if (Math.abs(v - Math.round(v)) < 1e-6) return String(Math.round(v));
  return Number(v.toFixed(2)).toString();
}

// ---------- Safe Recursive-Descent Math Expression Parser (Zero eval) ----------

type Token =
  | { type: 'num'; val: number }
  | { type: 'id'; val: string }
  | { type: 'op'; val: string }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenizeMathExpr(raw: string): Token[] {
  const cleaned = String(raw || '')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .replace(/^y\s*=\s*/i, '')
    .replace(/^f\s*\(\s*x\s*\)\s*=\s*/i, '')
    .trim();

  const rawTokens: Token[] = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < cleaned.length && /[0-9.]/.test(cleaned[i])) {
        numStr += cleaned[i++];
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) return [];
      rawTokens.push({ type: 'num', val });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < cleaned.length && /[a-zA-Z]/.test(cleaned[i])) {
        id += cleaned[i++];
      }
      rawTokens.push({ type: 'id', val: id.toLowerCase() });
      continue;
    }
    if (ch === '(') {
      rawTokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      rawTokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      rawTokens.push({ type: 'op', val: ch });
      i++;
      continue;
    }
    // Unsupported char -> abort safely
    return [];
  }

  // Insert implicit multiplication: 2x -> 2*x, 2(x+1) -> 2*(x+1), (x)(x+1) -> (x)*(x+1), x(x+1) -> x*(x+1)
  const FUNC_NAMES = new Set(['sin', 'cos', 'tan', 'sqrt', 'abs', 'ln', 'log', 'exp', 'floor', 'ceil']);
  const tokens: Token[] = [];
  for (let k = 0; k < rawTokens.length; k++) {
    const cur = rawTokens[k];
    tokens.push(cur);
    const next = rawTokens[k + 1];
    if (!next) continue;
    const curEndsFactor =
      cur.type === 'num' ||
      cur.type === 'rparen' ||
      (cur.type === 'id' && !FUNC_NAMES.has(cur.val));
    const nextStartsFactor = next.type === 'id' || next.type === 'lparen' || next.type === 'num';
    if (curEndsFactor && nextStartsFactor) {
      tokens.push({ type: 'op', val: '*' });
    }
  }
  return tokens;
}

/**
 * Safely evaluates a single-variable mathematical expression f(x) without eval/Function.
 */
export function evaluateSafeMathExpr(expr: string, x: number): number {
  const tokens = tokenizeMathExpr(expr);
  if (tokens.length === 0) return Number.NaN;
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as { val: string }).val.match(/^[+-]$/)) {
      const op = (consume() as { val: string }).val;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek() as { val: string }).val.match(/^[*/]$/)) {
      const op = (consume() as { val: string }).val;
      const right = parseUnary();
      left = op === '*' ? left * right : right === 0 ? Number.NaN : left / right;
    }
    return left;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && (peek() as { val: string }).val === '-') {
      consume();
      return -parseUnary();
    }
    if (peek()?.type === 'op' && (peek() as { val: string }).val === '+') {
      consume();
      return parseUnary();
    }
    return parsePower();
  }

  function parsePower(): number {
    const base = parsePrimary();
    if (peek()?.type === 'op' && (peek() as { val: string }).val === '^') {
      consume();
      const exp = parseUnary();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) return Number.NaN;
    if (tok.type === 'num') {
      consume();
      return tok.val;
    }
    if (tok.type === 'lparen') {
      consume();
      const val = parseExpression();
      if (peek()?.type === 'rparen') consume();
      return val;
    }
    if (tok.type === 'id') {
      consume();
      const name = tok.val;
      if (name === 'x' || name === 't') return x;
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      // Function call
      let arg: number;
      if (peek()?.type === 'lparen') {
        consume();
        arg = parseExpression();
        if (peek()?.type === 'rparen') consume();
      } else {
        arg = parseUnary();
      }
      switch (name) {
        case 'sin':
          return Math.sin(arg);
        case 'cos':
          return Math.cos(arg);
        case 'tan':
          return Math.tan(arg);
        case 'sqrt':
          return arg < 0 ? Number.NaN : Math.sqrt(arg);
        case 'abs':
          return Math.abs(arg);
        case 'ln':
          return arg <= 0 ? Number.NaN : Math.log(arg);
        case 'log':
          return arg <= 0 ? Number.NaN : Math.log10(arg);
        case 'exp':
          return Math.exp(arg);
        case 'floor':
          return Math.floor(arg);
        case 'ceil':
          return Math.ceil(arg);
        default:
          return Number.NaN;
      }
    }
    return Number.NaN;
  }

  const result = parseExpression();
  if (pos !== tokens.length) return Number.NaN;
  return Number.isFinite(result) ? result : Number.NaN;
}

function niceStep(span: number, targetTicks = 6): number {
  const raw = Math.abs(span) / Math.max(targetTicks, 2);
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const frac = raw / pow;
  if (frac <= 1.2) return 1 * pow;
  if (frac <= 2.5) return 2 * pow;
  if (frac <= 5.5) return 5 * pow;
  return 10 * pow;
}

// ---------- 1. Cartesian Plotter ----------

function renderCartesianSvg(spec: MathPlotSpec): string {
  const W = 640;
  const H = 350;
  const padL = 62;
  const padR = 30;
  const padT = 44;
  const padB = spec.footerNote ? 58 : 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xMin = spec.xRange && spec.xRange[0] < spec.xRange[1] ? spec.xRange[0] : -6;
  const xMax = spec.xRange && spec.xRange[0] < spec.xRange[1] ? spec.xRange[1] : 6;

  // Sample curves first so we can auto-compute yRange if omitted
  const sampledCurves: Array<{
    segments: Array<Array<[number, number]>>;
    label?: string;
    color: string;
    dashed?: boolean;
  }> = [];

  let autoYMin = Number.POSITIVE_INFINITY;
  let autoYMax = Number.NEGATIVE_INFINITY;

  const curves = spec.curves || [];
  curves.forEach((curve, idx) => {
    const color = safeColor(curve.color, PALETTE[idx % PALETTE.length]);
    const segments: Array<Array<[number, number]>> = [];
    if (Array.isArray(curve.points) && curve.points.length >= 2) {
      const cleanPts: Array<[number, number]> = curve.points.filter(
        (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]),
      );
      if (cleanPts.length >= 2) {
        segments.push(cleanPts);
        for (const [, y] of cleanPts) {
          autoYMin = Math.min(autoYMin, y);
          autoYMax = Math.max(autoYMax, y);
        }
      }
    } else if (curve.expr) {
      const steps = 160;
      let curSeg: Array<[number, number]> = [];
      let prevY: number | null = null;
      for (let i = 0; i <= steps; i++) {
        const x = xMin + ((xMax - xMin) * i) / steps;
        const y = evaluateSafeMathExpr(curve.expr, x);
        if (!Number.isFinite(y) || Math.abs(y) > 1e5) {
          if (curSeg.length >= 2) segments.push(curSeg);
          curSeg = [];
          prevY = null;
          continue;
        }
        // Break vertical asymptotes cleanly
        if (prevY !== null && Math.abs(y - prevY) > 50) {
          if (curSeg.length >= 2) segments.push(curSeg);
          curSeg = [];
        }
        curSeg.push([x, y]);
        prevY = y;
        autoYMin = Math.min(autoYMin, y);
        autoYMax = Math.max(autoYMax, y);
      }
      if (curSeg.length >= 2) segments.push(curSeg);
    }
    if (segments.length > 0) {
      sampledCurves.push({ segments, label: curve.label || curve.expr, color, dashed: curve.dashed });
    }
  });

  for (const pt of spec.points || []) {
    if (Number.isFinite(pt.y)) {
      autoYMin = Math.min(autoYMin, pt.y);
      autoYMax = Math.max(autoYMax, pt.y);
    }
  }

  let yMin = spec.yRange && spec.yRange[0] < spec.yRange[1] ? spec.yRange[0] : -6;
  let yMax = spec.yRange && spec.yRange[0] < spec.yRange[1] ? spec.yRange[1] : 6;
  if (!spec.yRange && Number.isFinite(autoYMin) && Number.isFinite(autoYMax)) {
    const span = Math.max(autoYMax - autoYMin, 2);
    yMin = Math.floor(autoYMin - span * 0.15);
    yMax = Math.ceil(autoYMax + span * 0.15);
    if (yMin === yMax) {
      yMin -= 2;
      yMax += 2;
    }
  }

  const mapX = (x: number) => padL + ((x - xMin) / (xMax - xMin)) * plotW;
  const mapY = (y: number) => padT + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  parts.push(
    `<defs><clipPath id="plotClip"><rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}"/></clipPath><marker id="axisArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#334155"/></marker></defs>`,
  );

  // Title
  if (spec.title) {
    parts.push(
      `<text x="${W / 2}" y="24" text-anchor="middle" font-size="14" font-weight="700" fill="#0F172A">${escapeXml(spec.title)}</text>`,
    );
  }

  // Plot frame background
  parts.push(
    `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>`,
  );

  // Grid & ticks
  const xStep = niceStep(xMax - xMin, 7);
  const xStart = Math.ceil(xMin / xStep) * xStep;
  for (let x = xStart; x <= xMax + 1e-6; x += xStep) {
    const px = mapX(x);
    parts.push(
      `<line x1="${px.toFixed(1)}" y1="${padT}" x2="${px.toFixed(1)}" y2="${padT + plotH}" stroke="#E2E8F0" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${px.toFixed(1)}" y="${padT + plotH + 15}" text-anchor="middle" font-size="10.5" fill="#475569">${escapeXml(fmtNum(x))}</text>`,
    );
  }

  const yStep = niceStep(yMax - yMin, 6);
  const yStart = Math.ceil(yMin / yStep) * yStep;
  for (let y = yStart; y <= yMax + 1e-6; y += yStep) {
    const py = mapY(y);
    parts.push(
      `<line x1="${padL}" y1="${py.toFixed(1)}" x2="${padL + plotW}" y2="${py.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${padL - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#475569">${escapeXml(fmtNum(y))}</text>`,
    );
  }

  // Main X & Y Axes (at 0 if in range, else on edges)
  const axisY = yMin <= 0 && yMax >= 0 ? mapY(0) : padT + plotH;
  const axisX = xMin <= 0 && xMax >= 0 ? mapX(0) : padL;

  parts.push(
    `<line x1="${padL}" y1="${axisY.toFixed(1)}" x2="${padL + plotW + 6}" y2="${axisY.toFixed(1)}" stroke="#334155" stroke-width="1.6" marker-end="url(#axisArrow)"/>`,
  );
  parts.push(
    `<line x1="${axisX.toFixed(1)}" y1="${padT + plotH}" x2="${axisX.toFixed(1)}" y2="${padT - 6}" stroke="#334155" stroke-width="1.6" marker-end="url(#axisArrow)"/>`,
  );

  // Axis labels
  parts.push(
    `<text x="${padL + plotW / 2}" y="${padT + plotH + 31}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1E293B">${escapeXml(spec.xLabel || 'x')}</text>`,
  );
  parts.push(
    `<text x="18" y="${padT + plotH / 2}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1E293B" transform="rotate(-90 18 ${padT + plotH / 2})">${escapeXml(spec.yLabel || 'y')}</text>`,
  );

  // Curves (clipped to plot area)
  parts.push('<g clip-path="url(#plotClip)">');
  for (const curve of sampledCurves) {
    for (const seg of curve.segments) {
      const d = seg
        .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${mapX(x).toFixed(1)} ${mapY(y).toFixed(1)}`)
        .join(' ');
      parts.push(
        `<path d="${d}" fill="none" stroke="${curve.color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"${curve.dashed ? ' stroke-dasharray="6 4"' : ''}/>`,
      );
    }
  }

  // Highlighted Points
  for (const pt of spec.points || []) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const px = mapX(pt.x);
    const py = mapY(pt.y);
    const col = safeColor(pt.color, '#DC2626');
    if (pt.dropLines) {
      parts.push(
        `<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${px.toFixed(1)}" y2="${axisY.toFixed(1)}" stroke="${col}" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.7"/>`,
      );
      parts.push(
        `<line x1="${px.toFixed(1)}" y1="${py.toFixed(1)}" x2="${axisX.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${col}" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.7"/>`,
      );
    }
    parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4.5" fill="${col}" stroke="#FFFFFF" stroke-width="1.5"/>`);
  }
  parts.push('</g>');

  // Point labels outside clip so they aren't cut off
  for (const pt of spec.points || []) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const px = Math.min(Math.max(mapX(pt.x) + 8, padL + 6), padL + plotW - 90);
    const py = Math.min(Math.max(mapY(pt.y) - 8, padT + 14), padT + plotH - 6);
    const lbl = pt.label || `(${fmtNum(pt.x)}, ${fmtNum(pt.y)})`;
    parts.push(
      `<text x="${px.toFixed(1)}" y="${py.toFixed(1)}" font-size="11" font-weight="600" fill="#0F172A">${escapeXml(lbl)}</text>`,
    );
  }

  // Legend box (top-right inside plot)
  const legendItems = sampledCurves.filter((c) => c.label);
  if (legendItems.length > 0) {
    const legW = Math.min(210, Math.max(...legendItems.map((l) => (l.label?.length || 6) * 7.2 + 38)));
    const legH = legendItems.length * 18 + 10;
    const legX = padL + plotW - legW - 8;
    const legY = padT + 8;
    parts.push(
      `<rect x="${legX}" y="${legY}" width="${legW}" height="${legH}" rx="5" fill="#FFFFFF" fill-opacity="0.93" stroke="#CBD5E1" stroke-width="1"/>`,
    );
    legendItems.forEach((item, idx) => {
      const ly = legY + 16 + idx * 18;
      parts.push(
        `<line x1="${legX + 10}" y1="${ly - 4}" x2="${legX + 28}" y2="${ly - 4}" stroke="${item.color}" stroke-width="2.5"${item.dashed ? ' stroke-dasharray="4 3"' : ''}/>`,
      );
      parts.push(
        `<text x="${legX + 34}" y="${ly}" font-size="10.5" font-weight="600" fill="#1E293B">${escapeXml((item.label || '').slice(0, 26))}</text>`,
      );
    });
  }

  if (spec.footerNote) {
    parts.push(
      `<text x="${W / 2}" y="${H - 10}" text-anchor="middle" font-size="11" fill="#475569">${escapeXml(spec.footerNote)}</text>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif">${parts.join('')}</svg>`;
}

// ---------- 2. Geometry Figure Plotter ----------

function renderGeometrySvg(spec: MathPlotSpec): string {
  const W = 640;
  const H = 340;
  const padX = 76;
  const padT = 48;
  const padB = 48;
  const shapes = spec.shapes || [];

  // Compute bounding box of all coordinates
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const includePt = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };

  for (const s of shapes) {
    if (s.points) s.points.forEach(([x, y]) => includePt(x, y));
    if (s.center && s.radius) {
      includePt(s.center[0] - s.radius, s.center[1] - s.radius);
      includePt(s.center[0] + s.radius, s.center[1] + s.radius);
    }
    if (s.from) includePt(s.from[0], s.from[1]);
    if (s.to) includePt(s.to[0], s.to[1]);
  }
  for (const p of spec.points || []) includePt(p.x, p.y);

  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 10;
    minY = 0;
    maxY = 6;
  }

  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const availW = W - padX * 2;
  const availH = H - padT - padB;
  const scale = Math.min(availW / spanX, availH / spanY);
  const offsetX = padX + (availW - spanX * scale) / 2;
  const offsetY = padT + (availH - spanY * scale) / 2;

  const mapX = (x: number) => offsetX + (x - minX) * scale;
  const mapY = (y: number) => offsetY + (maxY - y) * scale; // Y grows upward like math!

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);

  if (spec.title) {
    parts.push(
      `<text x="${W / 2}" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="#0F172A">${escapeXml(spec.title)}</text>`,
    );
  }

  shapes.forEach((shape, idx) => {
    const stroke = safeColor(shape.color, PALETTE[idx % PALETTE.length]);
    if (shape.kind === 'polygon' && shape.points && shape.points.length >= 3) {
      const pts = shape.points.map(([x, y]) => [mapX(x), mapY(y)] as [number, number]);
      const ptsStr = pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
      const fill = safeColor(shape.fill, '#E6F4F1');
      parts.push(
        `<polygon points="${ptsStr}" fill="${fill}" fill-opacity="0.45" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/>`,
      );
      // Centroid for pushing vertex & side labels outward cleanly
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
      const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;

      pts.forEach(([px, py], vIdx) => {
        parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5" fill="${stroke}"/>`);
        const vLabel = shape.vertexLabels?.[vIdx];
        if (vLabel) {
          const dx = px - cx;
          const dy = py - cy;
          const len = Math.hypot(dx, dy) || 1;
          const lx = px + (dx / len) * 18;
          const ly = py + (dy / len) * 18 + 4;
          parts.push(
            `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#0F172A">${escapeXml(vLabel)}</text>`,
          );
        }
        const sLabel = shape.sideLabels?.[vIdx];
        if (sLabel) {
          const [nx, ny] = pts[(vIdx + 1) % pts.length];
          const mx = (px + nx) / 2;
          const my = (py + ny) / 2;
          const dx = mx - cx;
          const dy = my - cy;
          const len = Math.hypot(dx, dy) || 1;
          const lx = mx + (dx / len) * 16;
          const ly = my + (dy / len) * 16 + 4;
          parts.push(
            `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1E293B">${escapeXml(sLabel)}</text>`,
          );
        }
      });
    } else if (shape.kind === 'circle' && shape.center && shape.radius && shape.radius > 0) {
      const cx = mapX(shape.center[0]);
      const cy = mapY(shape.center[1]);
      const r = shape.radius * scale;
      const fill = safeColor(shape.fill, '#EFF6FF');
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}" fill-opacity="0.4" stroke="${stroke}" stroke-width="2.4"/>`,
      );
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5" fill="${stroke}"/>`);
      if (shape.label) {
        parts.push(
          `<text x="${cx.toFixed(1)}" y="${(cy - 8).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#0F172A">${escapeXml(shape.label)}</text>`,
        );
      }
    } else if (shape.kind === 'segment' && shape.from && shape.to) {
      const x1 = mapX(shape.from[0]);
      const y1 = mapY(shape.from[1]);
      const x2 = mapX(shape.to[0]);
      const y2 = mapY(shape.to[1]);
      parts.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${stroke}" stroke-width="2"${shape.dashed ? ' stroke-dasharray="5 4"' : ''}/>`,
      );
      if (shape.label) {
        const mx = (x1 + x2) / 2 + 8;
        const my = (y1 + y2) / 2 - 6;
        parts.push(
          `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" font-size="11.5" font-weight="600" fill="${stroke}">${escapeXml(shape.label)}</text>`,
        );
      }
    }
  });

  for (const pt of spec.points || []) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const px = mapX(pt.x);
    const py = mapY(pt.y);
    const col = safeColor(pt.color, '#DC2626');
    parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="${col}"/>`);
    if (pt.label) {
      parts.push(
        `<text x="${(px + 8).toFixed(1)}" y="${(py - 6).toFixed(1)}" font-size="11.5" font-weight="600" fill="#0F172A">${escapeXml(pt.label)}</text>`,
      );
    }
  }

  if (spec.footerNote) {
    parts.push(
      `<text x="${W / 2}" y="${H - 12}" text-anchor="middle" font-size="11.5" fill="#475569">${escapeXml(spec.footerNote)}</text>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif">${parts.join('')}</svg>`;
}

// ---------- 3. Venn Diagram Plotter ----------

function renderVennSvg(spec: MathPlotSpec): string {
  const W = 640;
  const H = 320;
  const circles = (spec.vennCircles || []).slice(0, 3);
  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  parts.push(
    `<rect x="44" y="42" width="${W - 88}" height="${H - 76}" rx="10" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>`,
  );

  if (spec.title) {
    parts.push(
      `<text x="${W / 2}" y="26" text-anchor="middle" font-size="14" font-weight="700" fill="#0F172A">${escapeXml(spec.title)}</text>`,
    );
  }
  if (spec.vennUniversal) {
    parts.push(
      `<text x="${W - 58}" y="62" text-anchor="end" font-size="11.5" font-weight="700" fill="#475569">${escapeXml(spec.vennUniversal)}</text>`,
    );
  }

  if (circles.length === 2) {
    const c1 = safeColor(circles[0].color, '#0D9488');
    const c2 = safeColor(circles[1].color, '#0284C7');
    parts.push(`<circle cx="255" cy="168" r="88" fill="${c1}" fill-opacity="0.16" stroke="${c1}" stroke-width="2.4"/>`);
    parts.push(`<circle cx="385" cy="168" r="88" fill="${c2}" fill-opacity="0.16" stroke="${c2}" stroke-width="2.4"/>`);
    parts.push(`<text x="215" y="102" text-anchor="middle" font-size="12.5" font-weight="700" fill="${c1}">${escapeXml(circles[0].label)}</text>`);
    parts.push(`<text x="425" y="102" text-anchor="middle" font-size="12.5" font-weight="700" fill="${c2}">${escapeXml(circles[1].label)}</text>`);
    if (circles[0].onlyText) {
      parts.push(`<text x="220" y="173" text-anchor="middle" font-size="13" font-weight="600" fill="#0F172A">${escapeXml(circles[0].onlyText)}</text>`);
    }
    if (circles[1].onlyText) {
      parts.push(`<text x="420" y="173" text-anchor="middle" font-size="13" font-weight="600" fill="#0F172A">${escapeXml(circles[1].onlyText)}</text>`);
    }
    if (spec.vennIntersection) {
      parts.push(`<text x="320" y="173" text-anchor="middle" font-size="13" font-weight="700" fill="#0F172A">${escapeXml(spec.vennIntersection)}</text>`);
    }
  } else {
    const coords: Array<[number, number, number, number]> = [
      [270, 145, 220, 128],
      [370, 145, 420, 128],
      [320, 212, 320, 248],
    ];
    circles.forEach((c, idx) => {
      const col = safeColor(c.color, PALETTE[idx % PALETTE.length]);
      const [cx, cy, lx, ly] = coords[idx];
      parts.push(`<circle cx="${cx}" cy="${cy}" r="68" fill="${col}" fill-opacity="0.15" stroke="${col}" stroke-width="2.2"/>`);
      parts.push(`<text x="${lx}" y="${ly}" text-anchor="middle" font-size="12" font-weight="700" fill="${col}">${escapeXml(c.label)}</text>`);
      if (c.onlyText) {
        parts.push(`<text x="${lx}" y="${ly + 18}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#0F172A">${escapeXml(c.onlyText)}</text>`);
      }
    });
    if (spec.vennIntersection) {
      parts.push(`<text x="320" y="168" text-anchor="middle" font-size="12.5" font-weight="700" fill="#0F172A">${escapeXml(spec.vennIntersection)}</text>`);
    }
  }

  if (spec.footerNote) {
    parts.push(`<text x="${W / 2}" y="${H - 12}" text-anchor="middle" font-size="11" fill="#475569">${escapeXml(spec.footerNote)}</text>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif">${parts.join('')}</svg>`;
}

// ---------- 4. Comparison Bar Chart Plotter ----------

function renderBarSvg(spec: MathPlotSpec): string {
  const W = 640;
  const H = 330;
  const bars = (spec.bars || []).slice(0, 8);
  const padL = 62;
  const padR = 30;
  const padT = 46;
  const padB = 56;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(...bars.map((b) => Math.abs(b.value || 0)), 1) * 1.15;

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);
  if (spec.title) {
    parts.push(`<text x="${W / 2}" y="25" text-anchor="middle" font-size="14" font-weight="700" fill="#0F172A">${escapeXml(spec.title)}</text>`);
  }
  parts.push(`<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1"/>`);

  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const val = (maxVal * i) / ticks;
    const py = padT + plotH - (plotH * i) / ticks;
    parts.push(`<line x1="${padL}" y1="${py.toFixed(1)}" x2="${padL + plotW}" y2="${py.toFixed(1)}" stroke="#E2E8F0" stroke-width="1"/>`);
    parts.push(`<text x="${padL - 8}" y="${(py + 4).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#475569">${escapeXml(fmtNum(val))}</text>`);
  }

  const slotW = plotW / Math.max(bars.length, 1);
  const barW = Math.min(54, slotW * 0.58);

  bars.forEach((b, idx) => {
    const col = safeColor(b.color, PALETTE[idx % PALETTE.length]);
    const h = Math.max(2, (Math.max(0, b.value) / maxVal) * plotH);
    const x = padL + idx * slotW + (slotW - barW) / 2;
    const y = padT + plotH - h;
    parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${col}" fill-opacity="0.88"/>`);
    parts.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0F172A">${escapeXml(fmtNum(b.value))}</text>`);
    parts.push(`<text x="${(x + barW / 2).toFixed(1)}" y="${padT + plotH + 17}" text-anchor="middle" font-size="10.5" font-weight="600" fill="#334155">${escapeXml(b.label.slice(0, 16))}</text>`);
  });

  if (spec.yLabel) {
    parts.push(`<text x="18" y="${padT + plotH / 2}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B" transform="rotate(-90 18 ${padT + plotH / 2})">${escapeXml(spec.yLabel)}</text>`);
  }
  if (spec.footerNote) {
    parts.push(`<text x="${W / 2}" y="${H - 12}" text-anchor="middle" font-size="11" fill="#475569">${escapeXml(spec.footerNote)}</text>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif">${parts.join('')}</svg>`;
}

/**
 * Renders a structured MathPlotSpec into a sanitized, print-ready textbook SVG.
 */
export function renderMathPlotSpecToSvg(spec: MathPlotSpec): string | null {
  if (!spec || typeof spec !== 'object') return null;
  let rawSvg = '';
  if (spec.plotType === 'geometry' && Array.isArray(spec.shapes) && spec.shapes.length > 0) {
    rawSvg = renderGeometrySvg(spec);
  } else if (spec.plotType === 'venn' && Array.isArray(spec.vennCircles) && spec.vennCircles.length >= 2) {
    rawSvg = renderVennSvg(spec);
  } else if (spec.plotType === 'bar' && Array.isArray(spec.bars) && spec.bars.length >= 2) {
    rawSvg = renderBarSvg(spec);
  } else if (
    (Array.isArray(spec.curves) && spec.curves.length > 0) ||
    (Array.isArray(spec.points) && spec.points.length > 0)
  ) {
    rawSvg = renderCartesianSvg(spec);
  } else {
    return null;
  }
  return sanitizeDiagramSvg(rawSvg);
}
