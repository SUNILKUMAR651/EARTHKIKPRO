/**
 * Pure TypeScript Mermaid-syntax Flowchart-to-SVG Renderer.
 * Parses standard Mermaid `flowchart TD` / `flowchart LR` / `graph TD` / `graph LR` syntax
 * into crisp, publication-grade NCERT/exam textbook SVG flowcharts with zero browser dependency,
 * so React UI, HTML, Word (.docx), and PDF exports render identical Devanagari + English flowcharts.
 */

import { sanitizeDiagramSvg } from './diagramHelper.ts';

export type MermaidNodeShape = 'rect' | 'rounded' | 'stadium' | 'diamond';

export interface MermaidNode {
  id: string;
  label: string;
  shape: MermaidNodeShape;
}

export interface MermaidEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
}

export interface ParsedMermaidFlowchart {
  direction: 'TD' | 'LR';
  nodes: MermaidNode[];
  edges: MermaidEdge[];
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanLabel(raw: string): string {
  return raw
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/<br\s*\/?>/gi, ' / ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNodeToken(token: string, nodeMap: Map<string, MermaidNode>): string | null {
  const t = token.trim();
  if (!t) return null;

  // Match shapes: ID([label]), ID{label}, ID(label), ID[label], or bare ID
  const patterns: Array<{ re: RegExp; shape: MermaidNodeShape }> = [
    { re: /^([A-Za-z0-9_]+)\s*\(\[([\s\S]+?)\]\)$/, shape: 'stadium' },
    { re: /^([A-Za-z0-9_]+)\s*\{\{?([\s\S]+?)\}?\}$/, shape: 'diamond' },
    { re: /^([A-Za-z0-9_]+)\s*\(\(?([\s\S]+?)\)?\)$/, shape: 'rounded' },
    { re: /^([A-Za-z0-9_]+)\s*\[([\s\S]+?)\]$/, shape: 'rect' },
  ];

  for (const { re, shape } of patterns) {
    const m = t.match(re);
    if (m) {
      const id = m[1];
      const label = cleanLabel(m[2]) || id;
      nodeMap.set(id, { id, label, shape });
      return id;
    }
  }

  const bare = t.match(/^([A-Za-z0-9_]+)$/);
  if (bare) {
    const id = bare[1];
    if (!nodeMap.has(id)) {
      nodeMap.set(id, { id, label: id, shape: 'rect' });
    }
    return id;
  }

  return null;
}

/**
 * Parses Mermaid flowchart/graph code into a clean node+edge graph.
 */
export function parseMermaidFlowchart(rawCode: string): ParsedMermaidFlowchart | null {
  const cleaned = String(rawCode || '')
    .replace(/```mermaid/gi, '')
    .replace(/```/g, '')
    .replace(/\r\n/g, '\n')
    .trim();

  if (!cleaned) return null;

  const lines = cleaned
    .split('\n')
    .map((l) => l.replace(/%%.*$/, '').trim())
    .filter((l) => l.length > 0);

  let direction: 'TD' | 'LR' = 'TD';
  const nodeMap = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];

  for (const rawLine of lines) {
    const dirMatch = rawLine.match(/^(?:flowchart|graph)\s+(TD|TB|LR|RL)\b/i);
    if (dirMatch) {
      const d = dirMatch[1].toUpperCase();
      direction = d === 'LR' || d === 'RL' ? 'LR' : 'TD';
      continue;
    }
    if (/^(?:subgraph|end|style|classDef|class|linkStyle|click)\b/i.test(rawLine)) {
      continue;
    }

    // Split semicolon-separated statements on the same line
    const stmts = rawLine
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const stmt of stmts) {
      // Split chained edges: A --> B -->|yes| C
      const edgeRe = /\s*(-->|-\.->|==>|---)\s*(?:\|([^|]+)\|)?\s*/g;
      const parts: string[] = [];
      const connectors: Array<{ op: string; label?: string }> = [];

      let lastIdx = 0;
      let match: RegExpExecArray | null;
      while ((match = edgeRe.exec(stmt)) !== null) {
        parts.push(stmt.slice(lastIdx, match.index).trim());
        connectors.push({
          op: match[1],
          label: match[2] ? cleanLabel(match[2]) : undefined,
        });
        lastIdx = match.index + match[0].length;
      }
      parts.push(stmt.slice(lastIdx).trim());

      if (connectors.length === 0) {
        parseNodeToken(stmt, nodeMap);
        continue;
      }

      for (let i = 0; i < connectors.length; i++) {
        // Handle multi-target `A & B --> C`
        const leftItems = parts[i].split(/\s*&\s*/).filter(Boolean);
        const rightItems = parts[i + 1].split(/\s*&\s*/).filter(Boolean);
        for (const lTok of leftItems) {
          const fromId = parseNodeToken(lTok, nodeMap);
          for (const rTok of rightItems) {
            const toId = parseNodeToken(rTok, nodeMap);
            if (fromId && toId) {
              edges.push({
                from: fromId,
                to: toId,
                label: connectors[i].label,
                dashed: connectors[i].op === '-.->',
              });
            }
          }
        }
      }
    }
  }

  const nodes = Array.from(nodeMap.values());
  if (nodes.length < 2) return null;
  return { direction, nodes, edges };
}

function wrapLines(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

const LAYER_STYLES = [
  { fill: '#E6F4F1', stroke: '#0D9488', text: '#0F172A' },
  { fill: '#EFF6FF', stroke: '#0284C7', text: '#0F172A' },
  { fill: '#FEF3C7', stroke: '#D97706', text: '#0F172A' },
  { fill: '#F3E8FF', stroke: '#7C3AED', text: '#0F172A' },
  { fill: '#ECFDF5', stroke: '#059669', text: '#0F172A' },
];

/**
 * Renders Mermaid flowchart code into a clean, print-ready layered SVG diagram.
 */
export function renderMermaidFlowchartToSvg(mermaidCode: string, title?: string): string | null {
  const parsed = parseMermaidFlowchart(mermaidCode);
  if (!parsed) return null;

  const { direction, nodes, edges } = parsed;

  // Assign topological layers via BFS (cycle-safe)
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  nodes.forEach((n) => {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  });
  edges.forEach((e) => {
    if (e.from !== e.to) {
      outgoing.get(e.from)?.push(e.to);
      inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
    }
  });

  const layerOf = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) {
      layerOf.set(n.id, 0);
      queue.push(n.id);
    }
  }
  if (queue.length === 0) {
    layerOf.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  let guard = 0;
  while (queue.length > 0 && guard < nodes.length * 6) {
    guard++;
    const cur = queue.shift()!;
    const curLayer = layerOf.get(cur) ?? 0;
    for (const nxt of outgoing.get(cur) || []) {
      const existing = layerOf.get(nxt);
      if (existing === undefined || (curLayer + 1 > existing && curLayer + 1 < nodes.length)) {
        layerOf.set(nxt, curLayer + 1);
        queue.push(nxt);
      }
    }
  }
  // Ensure disconnected nodes get placed cleanly
  for (const n of nodes) {
    if (!layerOf.has(n.id)) layerOf.set(n.id, 0);
  }

  const layers: MermaidNode[][] = [];
  for (const n of nodes) {
    const l = layerOf.get(n.id) ?? 0;
    if (!layers[l]) layers[l] = [];
    layers[l].push(n);
  }
  const compactLayers = layers.filter((arr) => arr && arr.length > 0);

  // Compute layout coordinates
  const nodeBox = new Map<
    string,
    {
      x: number;
      y: number;
      w: number;
      h: number;
      lines: string[];
      layer: number;
      shape: MermaidNodeShape;
      serpentineRow?: number;
      serpentineCol?: number;
    }
  >();

  const titleOffset = title ? 40 : 18;
  const padX = 28;
  const padY = 24;
  let totalW = 640;
  let totalH = 320;

  const maxColsInLayers = Math.max(...compactLayers.map((l) => l.length), 1);
  // Convert tall skinny vertical chains (5+ steps, narrow width) into a 2-row landscape serpentine flow
  const useSerpentine =
    direction === 'TD' && compactLayers.length >= 5 && maxColsInLayers <= 2;

  if (useSerpentine) {
    const row1Count = Math.ceil(compactLayers.length / 2);
    const cols = row1Count;
    const gapX = 44;
    const gapY = 58;
    const subGapY = 12;
    const boxW = Math.min(182, Math.max(146, Math.floor((760 - (cols - 1) * gapX) / cols)));
    totalW = Math.max(660, cols * boxW + (cols - 1) * gapX + padX * 2);

    const measuredLayers = compactLayers.map((layerNodes, lIdx) => {
      const items = layerNodes.map((n) => {
        const lines = wrapLines(n.label, Math.max(13, Math.floor(boxW / 8.2)));
        const h = Math.max(46, lines.length * 17 + (n.shape === 'diamond' ? 24 : 18));
        return { n, lines, h };
      });
      const stackH = items.reduce((sum, it) => sum + it.h, 0) + (items.length - 1) * subGapY;
      return { lIdx, items, stackH };
    });

    const row1Layers = measuredLayers.slice(0, row1Count);
    const row2Layers = measuredLayers.slice(row1Count);
    const row1H = Math.max(...row1Layers.map((m) => m.stackH), 56);
    const row2H = Math.max(...row2Layers.map((m) => m.stackH), 56);

    const gridW = cols * boxW + (cols - 1) * gapX;
    const startX = (totalW - gridW) / 2;
    const row1Y = titleOffset + padY;
    const row2Y = row1Y + row1H + gapY;

    // Row 1: left-to-right (col 0 -> cols - 1)
    row1Layers.forEach((m, colIdx) => {
      const x = startX + colIdx * (boxW + gapX);
      let y = row1Y + (row1H - m.stackH) / 2;
      m.items.forEach((it) => {
        nodeBox.set(it.n.id, {
          x,
          y,
          w: boxW,
          h: it.h,
          lines: it.lines,
          layer: m.lIdx,
          shape: it.n.shape,
          serpentineRow: 0,
          serpentineCol: colIdx,
        });
        y += it.h + subGapY;
      });
    });

    // Row 2: right-to-left (col cols - 1 -> 0) so the turn down from Row 1 end has zero crossings
    row2Layers.forEach((m, idx) => {
      const colIdx = cols - 1 - idx;
      const x = startX + colIdx * (boxW + gapX);
      let y = row2Y + (row2H - m.stackH) / 2;
      m.items.forEach((it) => {
        nodeBox.set(it.n.id, {
          x,
          y,
          w: boxW,
          h: it.h,
          lines: it.lines,
          layer: m.lIdx,
          shape: it.n.shape,
          serpentineRow: 1,
          serpentineCol: colIdx,
        });
        y += it.h + subGapY;
      });
    });

    totalH = Math.max(290, row2Y + row2H + padY);
  } else if (direction === 'TD') {
    const maxCols = maxColsInLayers;
    const gapX = 24;
    const gapY = 40;
    const boxW =
      maxCols === 1
        ? 230
        : Math.min(195, Math.max(132, Math.floor((600 - (maxCols - 1) * gapX) / maxCols)));
    totalW = Math.max(480, maxCols * boxW + (maxCols - 1) * gapX + padX * 2);

    let curY = titleOffset + padY;
    compactLayers.forEach((layerNodes, lIdx) => {
      const measured = layerNodes.map((n) => {
        const lines = wrapLines(n.label, Math.max(13, Math.floor(boxW / 8.2)));
        const h = Math.max(44, lines.length * 17 + (n.shape === 'diamond' ? 24 : 18));
        return { n, lines, h };
      });
      const rowH = Math.max(...measured.map((m) => m.h));
      const rowTotalW = layerNodes.length * boxW + (layerNodes.length - 1) * gapX;
      const startX = (totalW - rowTotalW) / 2;

      measured.forEach((m, idx) => {
        const x = startX + idx * (boxW + gapX);
        const y = curY + (rowH - m.h) / 2;
        nodeBox.set(m.n.id, { x, y, w: boxW, h: m.h, lines: m.lines, layer: lIdx, shape: m.n.shape });
      });

      curY += rowH + gapY;
    });

    totalH = Math.max(250, curY - gapY + padY);
  } else {
    // Left-to-Right layout
    const gapX = 48;
    const gapY = 22;
    const boxW = 156;
    const colCount = compactLayers.length;
    totalW = Math.max(640, colCount * boxW + (colCount - 1) * gapX + padX * 2);

    const maxRows = maxColsInLayers;
    const boxH = 56;
    totalH = Math.max(260, titleOffset + maxRows * boxH + (maxRows - 1) * gapY + padY * 2);

    const startX = (totalW - (colCount * boxW + (colCount - 1) * gapX)) / 2;
    compactLayers.forEach((layerNodes, lIdx) => {
      const colH = layerNodes.length * boxH + (layerNodes.length - 1) * gapY;
      const startY = titleOffset + (totalH - titleOffset - colH) / 2;
      layerNodes.forEach((n, rIdx) => {
        const lines = wrapLines(n.label, 16);
        const x = startX + lIdx * (boxW + gapX);
        const y = startY + rIdx * (boxH + gapY);
        nodeBox.set(n.id, { x, y, w: boxW, h: boxH, lines, layer: lIdx, shape: n.shape });
      });
    });
  }

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${totalW}" height="${totalH}" fill="#FFFFFF"/>`);
  parts.push(
    `<defs><marker id="flowArrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/></marker></defs>`,
  );

  if (title) {
    parts.push(
      `<text x="${totalW / 2}" y="27" text-anchor="middle" font-size="14.5" font-weight="700" fill="#0F172A">${escapeXml(title)}</text>`,
    );
  }

  // Draw edges first (behind nodes), collect edge labels to draw on top of nodes
  const edgeLabelParts: string[] = [];
  for (const edge of edges) {
    const a = nodeBox.get(edge.from);
    const b = nodeBox.get(edge.to);
    if (!a || !b) continue;

    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    let d: string;
    let isHorizontalEdge = false;

    if (useSerpentine) {
      const sameRow = a.serpentineRow === b.serpentineRow;
      if (sameRow && b.x > a.x) {
        // Left-to-Right arrow on Row 1
        isHorizontalEdge = true;
        x1 = a.x + a.w;
        y1 = a.y + a.h / 2;
        x2 = b.x;
        y2 = b.y + b.h / 2;
        const midX = (x1 + x2) / 2;
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${(x2 - 2).toFixed(1)} ${y2.toFixed(1)}`;
      } else if (sameRow && b.x < a.x) {
        // Right-to-Left arrow on Row 2
        isHorizontalEdge = true;
        x1 = a.x;
        y1 = a.y + a.h / 2;
        x2 = b.x + b.w;
        y2 = b.y + b.h / 2;
        const midX = (x1 + x2) / 2;
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${(x2 + 2).toFixed(1)} ${y2.toFixed(1)}`;
      } else if (b.y > a.y) {
        // Vertical turn from Row 1 down to Row 2
        x1 = a.x + a.w / 2;
        y1 = a.y + a.h;
        x2 = b.x + b.w / 2;
        y2 = b.y;
        const midY = (y1 + y2) / 2;
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${(y2 - 2).toFixed(1)}`;
      } else {
        // Back-edge from Row 2 up to Row 1
        x1 = a.x + a.w / 2;
        y1 = a.y;
        x2 = b.x + b.w / 2;
        y2 = b.y + b.h;
        const midY = (y1 + y2) / 2;
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${(y2 + 2).toFixed(1)}`;
      }
    } else if (direction === 'TD') {
      x1 = a.x + a.w / 2;
      y1 = a.y + a.h;
      x2 = b.x + b.w / 2;
      y2 = b.y;
      if (y2 < y1) {
        // Back-edge curve around the side
        const sideX = Math.max(a.x + a.w, b.x + b.w) + 26;
        d = `M ${(a.x + a.w).toFixed(1)} ${(a.y + a.h / 2).toFixed(1)} C ${sideX.toFixed(1)} ${(a.y + a.h / 2).toFixed(1)}, ${sideX.toFixed(1)} ${(b.y + b.h / 2).toFixed(1)}, ${(b.x + b.w).toFixed(1)} ${(b.y + b.h / 2).toFixed(1)}`;
      } else {
        const midY = (y1 + y2) / 2;
        d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${midY.toFixed(1)}, ${x2.toFixed(1)} ${(y2 - 2).toFixed(1)}`;
      }
    } else {
      isHorizontalEdge = true;
      x1 = a.x + a.w;
      y1 = a.y + a.h / 2;
      x2 = b.x;
      y2 = b.y + b.h / 2;
      const midX = (x1 + x2) / 2;
      d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${(x2 - 2).toFixed(1)} ${y2.toFixed(1)}`;
    }

    parts.push(
      `<path d="${d}" fill="none" stroke="#475569" stroke-width="1.9"${edge.dashed ? ' stroke-dasharray="5 4"' : ''} marker-end="url(#flowArrow)"/>`,
    );

    if (edge.label) {
      const shortLabel = edge.label.slice(0, 18);
      const mx = (x1 + x2) / 2;
      // Lift horizontal edge labels slightly above the connector line so adjacent boxes never crowd them
      const my = (y1 + y2) / 2 - (isHorizontalEdge ? 14 : 0);
      const lblW = Math.max(36, shortLabel.length * 6.8 + 12);
      edgeLabelParts.push(
        `<rect x="${(mx - lblW / 2).toFixed(1)}" y="${(my - 9).toFixed(1)}" width="${lblW.toFixed(1)}" height="18" rx="4" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1"/>`,
      );
      edgeLabelParts.push(
        `<text x="${mx.toFixed(1)}" y="${(my + 3.5).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="#334155">${escapeXml(shortLabel)}</text>`,
      );
    }
  }

  // Draw nodes
  for (const n of nodes) {
    const box = nodeBox.get(n.id);
    if (!box) continue;
    const style = LAYER_STYLES[box.layer % LAYER_STYLES.length];
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;

    if (box.shape === 'diamond') {
      const pts = `${cx.toFixed(1)},${box.y.toFixed(1)} ${(box.x + box.w).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(box.y + box.h).toFixed(1)} ${box.x.toFixed(1)},${cy.toFixed(1)}`;
      parts.push(`<polygon points="${pts}" fill="#FEF3C7" stroke="#D97706" stroke-width="2"/>`);
    } else if (box.shape === 'stadium') {
      const rx = Math.round(box.h / 2);
      parts.push(
        `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="${rx}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="2"/>`,
      );
    } else if (box.shape === 'rounded') {
      parts.push(
        `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="12" fill="${style.fill}" stroke="${style.stroke}" stroke-width="2"/>`,
      );
    } else {
      parts.push(
        `<rect x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.w.toFixed(1)}" height="${box.h.toFixed(1)}" rx="6" fill="${style.fill}" stroke="${style.stroke}" stroke-width="2"/>`,
      );
    }

    const lineH = 16;
    const startY = cy - ((box.lines.length - 1) * lineH) / 2 + 4.5;
    box.lines.forEach((line, idx) => {
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${(startY + idx * lineH).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" fill="${style.text}">${escapeXml(line)}</text>`,
      );
    });
  }

  // Draw edge labels on top so they are never obscured by boxes or diamonds
  parts.push(...edgeLabelParts);

  return sanitizeDiagramSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${Math.round(totalW)} ${Math.round(totalH)}" font-family="Noto Sans Devanagari, DejaVu Sans, sans-serif">${parts.join('')}</svg>`,
  );
}
