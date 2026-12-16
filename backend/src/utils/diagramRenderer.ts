import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { sanitizeDiagramSvg, sanitizeRasterImageDataUrl } from './diagramHelper.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedFontFiles: string[] | null = null;

function resolveBundledFontFiles(): string[] {
  if (cachedFontFiles) return cachedFontFiles;
  const candidateDirs = [
    path.resolve(__dirname, '../assets/fonts'),
    path.resolve(process.cwd(), 'backend/src/assets/fonts'),
    path.resolve(process.cwd(), 'src/assets/fonts'),
  ];
  const desired = [
    'NotoSansDevanagari.ttf',
    'DejaVuSans.ttf',
    'DejaVuSans-Bold.ttf',
    'NotoSans.ttf',
  ];
  const found: string[] = [];
  for (const dir of candidateDirs) {
    for (const file of desired) {
      const full = path.join(dir, file);
      if (fs.existsSync(full) && !found.includes(full)) {
        found.push(full);
      }
    }
    if (found.length > 0) break;
  }
  cachedFontFiles = found;
  return found;
}

export interface RenderedDiagramPng {
  png: Buffer;
  width: number;
  height: number;
}

export interface RenderedVisualRaster {
  buffer: Buffer;
  docType: 'png' | 'jpg';
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

/**
 * Pure-JS image dimension reader for PNG (IHDR) and JPEG (SOF0/SOF1/SOF2).
 */
export function probeRasterDimensions(buf: Buffer): {
  docType: 'png' | 'jpg';
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
} | null {
  if (!buf || buf.length < 24) return null;

  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0 && width <= 8192 && height <= 8192) {
      return { docType: 'png', mimeType: 'image/png', width, height };
    }
    return null;
  }

  // JPEG magic bytes: FF D8
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buf[offset + 1];
      offset += 2;
      if (marker === 0xd8 || marker === 0x01) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;
      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        if (width > 0 && height > 0 && width <= 8192 && height <= 8192) {
          return { docType: 'jpg', mimeType: 'image/jpeg', width, height };
        }
        break;
      }
      offset += segLen;
    }
    // Valid JPEG header even if SOF wasn't parsed -> fallback square 768x512
    return { docType: 'jpg', mimeType: 'image/jpeg', width: 768, height: 512 };
  }

  return null;
}

/**
 * Rasterizes a sanitized SVG diagram into a crisp high-DPI PNG buffer using our bundled
 * NotoSansDevanagari + DejaVuSans fonts so Hindi, English, and Math labels embed cleanly
 * inside Word (.docx) and PDF exports without missing glyph boxes.
 */
export function renderDiagramSvgToPng(
  rawSvg: string,
  targetWidthPx = 960,
): RenderedDiagramPng | null {
  const sanitized = sanitizeDiagramSvg(rawSvg);
  if (!sanitized) return null;

  try {
    const fontFiles = resolveBundledFontFiles();
    const resvg = new Resvg(sanitized, {
      background: '#FFFFFF',
      fitTo: {
        mode: 'width',
        value: Math.min(Math.max(targetWidthPx, 400), 1600),
      },
      font: {
        fontFiles,
        loadSystemFonts: fontFiles.length === 0,
        defaultFontFamily: 'Noto Sans Devanagari',
        sansSerifFamily: 'DejaVu Sans',
      },
    });
    const rendered = resvg.render();
    const png = Buffer.from(rendered.asPng());
    if (png.length < 32) return null;
    return {
      png,
      width: rendered.width,
      height: rendered.height,
    };
  } catch (err) {
    console.warn('SVG diagram rasterization failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Unified rasterizer for Word (.docx) and PDF exports:
 * - Decodes validated raster AI images (Cloudflare FLUX PNG/JPEG) directly with true dimensions.
 * - Rasterizes SVG diagrams (Scientific SVG, Math Plot, Mermaid Flowchart) via @resvg/resvg-js.
 */
export function renderVisualToRaster(
  visual: { svg?: string; imageDataUrl?: string },
  targetWidthPx = 960,
): RenderedVisualRaster | null {
  if (visual.imageDataUrl) {
    const cleanUrl = sanitizeRasterImageDataUrl(visual.imageDataUrl);
    if (cleanUrl) {
      const commaIdx = cleanUrl.indexOf(',');
      if (commaIdx > 0) {
        try {
          const buf = Buffer.from(cleanUrl.slice(commaIdx + 1), 'base64');
          const probed = probeRasterDimensions(buf);
          if (probed) {
            return {
              buffer: buf,
              docType: probed.docType,
              mimeType: probed.mimeType,
              width: probed.width,
              height: probed.height,
            };
          }
        } catch {
          // Fall through to SVG if available
        }
      }
    }
  }

  if (visual.svg) {
    const rendered = renderDiagramSvgToPng(visual.svg, targetWidthPx);
    if (rendered) {
      return {
        buffer: rendered.png,
        docType: 'png',
        mimeType: 'image/png',
        width: rendered.width,
        height: rendered.height,
      };
    }
  }

  return null;
}
