import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import PDFDocument from 'pdfkit';
import {
  formatExplanationPlainLines,
  formatQuestionNumberLabel,
  parsePointWiseExplanation,
  parseQuestionStemBlocks,
} from '../utils/explanationFormatter.ts';
import {
  cleanMathForDocumentExport,
  splitTextForPdfRuns,
  splitTextForWordRuns,
} from '../utils/mathSanitizer.ts';
import { extractDiagramsFromExplanation } from '../utils/diagramHelper.ts';
import { renderVisualToRaster } from '../utils/diagramRenderer.ts';
import { renderRasterViaPython } from './pythonSvgClient.ts';
import type {
  QuestionPaperRecord,
  StudioPaperLayout,
  StudioPaperTheme,
  StudioQuestionItem,
} from '../utils/studioTypes.ts';
import { STUDIO_QUESTION_TYPE_LABELS } from '../utils/studioTypes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedDevaFont: Buffer | null = null;
let cachedLatinFont: Buffer | null = null;
let cachedMathFont: Buffer | null = null;
let cachedMathBoldFont: Buffer | null = null;

function loadFonts() {
  if (cachedDevaFont && cachedLatinFont && cachedMathFont && cachedMathBoldFont) {
    return {
      deva: cachedDevaFont,
      latin: cachedLatinFont,
      math: cachedMathFont,
      mathBold: cachedMathBoldFont,
    };
  }
  const candidates = [
    path.resolve(__dirname, '../assets/fonts'),
    path.resolve(process.cwd(), 'backend/src/assets/fonts'),
    path.resolve(process.cwd(), 'src/assets/fonts'),
  ];
  for (const dir of candidates) {
    const devaPath = path.join(dir, 'NotoSansDevanagari.ttf');
    const latinPath = path.join(dir, 'NotoSans.ttf');
    const mathPath = path.join(dir, 'DejaVuSans.ttf');
    const mathBoldPath = path.join(dir, 'DejaVuSans-Bold.ttf');
    if (!cachedDevaFont && fs.existsSync(devaPath)) cachedDevaFont = fs.readFileSync(devaPath);
    if (!cachedLatinFont && fs.existsSync(latinPath)) cachedLatinFont = fs.readFileSync(latinPath);
    if (!cachedMathFont && fs.existsSync(mathPath)) cachedMathFont = fs.readFileSync(mathPath);
    if (!cachedMathBoldFont && fs.existsSync(mathBoldPath)) cachedMathBoldFont = fs.readFileSync(mathBoldPath);
  }
  return {
    deva: cachedDevaFont,
    latin: cachedLatinFont,
    math: cachedMathFont,
    mathBold: cachedMathBoldFont,
  };
}

export type StudioExportMode =
  | 'paper_only'
  | 'paper_with_key'
  | 'paper_with_solutions'
  | 'answer_key_only';

export type StudioExportFormat = 'pdf' | 'docx' | 'html' | 'txt';

export interface StudioExportOptions {
  format: StudioExportFormat;
  mode: StudioExportMode;
  paperLayout?: StudioPaperLayout;
  paperTheme?: StudioPaperTheme;
  includeStudentInfoBox?: boolean;
  watermarkText?: string;
}

interface ThemePalette {
  primary: string;
  accent: string;
  badge: string;
  border: string;
  softBg: string;
  textDark: string;
}

function getThemePalette(theme: StudioPaperTheme = 'navy_crimson'): ThemePalette {
  switch (theme) {
    case 'teal_slate':
      return {
        primary: '#0D9488',
        accent: '#0F172A',
        badge: '#0369A1',
        border: '#99F6E4',
        softBg: '#F0FDFA',
        textDark: '#0F172A',
      };
    case 'royal_indigo':
      return {
        primary: '#312E81',
        accent: '#991B1B',
        badge: '#047857',
        border: '#C7D2FE',
        softBg: '#EEF2FF',
        textDark: '#1E1B4B',
      };
    case 'classic_bw':
      return {
        primary: '#111827',
        accent: '#111827',
        badge: '#374151',
        border: '#9CA3AF',
        softBg: '#F9FAFB',
        textDark: '#111827',
      };
    case 'navy_crimson':
    default:
      return {
        primary: '#0B2A6F',
        accent: '#C81E1E',
        badge: '#15803D',
        border: '#93C5FD',
        softBg: '#EFF6FF',
        textDark: '#0F172A',
      };
  }
}

function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanAnswerLetter(raw: string | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '-';
  const m = s.match(/^\(([A-Ea-e])\)$/);
  return m ? m[1].toUpperCase() : s;
}

function buildTextRuns(text: string, opts?: { bold?: boolean; size?: number; color?: string }): TextRun[] {
  const cleaned = cleanMathForDocumentExport(text);
  const runs = splitTextForWordRuns(cleaned);
  return runs.map(
    (r) =>
      new TextRun({
        text: r.text,
        font: r.script === 'deva' ? 'Noto Sans Devanagari' : 'DejaVu Sans',
        bold: opts?.bold,
        size: opts?.size ?? 21,
        color: opts?.color,
        superScript: r.superScript,
        subScript: r.subScript,
      }),
  );
}

async function renderQuestionDiagramPng(q: StudioQuestionItem): Promise<Buffer | null> {
  if (q.diagramSvg && q.diagramSvg.trim().startsWith('<svg')) {
    const res = renderVisualToRaster({
      svg: q.diagramSvg,
    });
    if (res?.buffer) return res.buffer;
    const pyRes = await renderRasterViaPython({ svg: q.diagramSvg, format: 'png', width: 960 });
    return pyRes?.base64 ? Buffer.from(pyRes.base64, 'base64') : null;
  }
  const { diagrams } = extractDiagramsFromExplanation(q.explanation || '');
  if (diagrams.length > 0) {
    const res = renderVisualToRaster(diagrams[0]);
    if (res?.buffer) return res.buffer;
    if (diagrams[0].svg) {
      const pyRes = await renderRasterViaPython({ svg: diagrams[0].svg, format: 'png', width: 960 });
      return pyRes?.base64 ? Buffer.from(pyRes.base64, 'base64') : null;
    }
  }
  return null;
}

async function generateStudioPdf(
  paper: QuestionPaperRecord,
  questions: StudioQuestionItem[],
  options: StudioExportOptions,
): Promise<Buffer> {
  const fonts = loadFonts();
  const layout: StudioPaperLayout = options.paperLayout || paper.paperLayout || 'classic_single';
  const palette = getThemePalette(options.paperTheme || paper.paperTheme || 'navy_crimson');
  const isTwoCol =
    (layout === 'coaching_2col_banner' || layout === 'competitive_2col_dense') &&
    options.mode !== 'answer_key_only';

  const diagramBuffers = new Map<number, Buffer>();
  if (options.mode !== 'answer_key_only') {
    for (let i = 0; i < questions.length; i++) {
      const buf = await renderQuestionDiagramPng(questions[i]);
      if (buf) diagramBuffers.set(i, buf);
    }
  }

  return new Promise<Buffer>((resolve, reject) => {
    const marginVal = isTwoCol ? 28 : 44;
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: marginVal, bottom: 38, left: marginVal, right: marginVal },
      bufferPages: true,
      compress: true,
      info: {
        Title: paper.title,
        Author: paper.instituteName || 'Earthpuls',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (fonts.deva) doc.registerFont('NotoDeva', fonts.deva);
    if (fonts.latin) doc.registerFont('NotoLatin', fonts.latin);
    if (fonts.math) doc.registerFont('DejaVuMath', fonts.math);
    if (fonts.mathBold) doc.registerFont('DejaVuMathBold', fonts.mathBold);

    const resolveFont = (role: 'deva' | 'math', bold = false) => {
      if (role === 'deva' && fonts.deva) return 'NotoDeva';
      if (bold) return fonts.mathBold ? 'DejaVuMathBold' : fonts.math ? 'DejaVuMath' : 'Helvetica-Bold';
      return fonts.math ? 'DejaVuMath' : fonts.latin ? 'NotoLatin' : 'Helvetica';
    };

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const leftX = doc.page.margins.left;
    const bottomLimit = doc.page.height - doc.page.margins.bottom - 10;
    const totalMarks = questions.reduce((acc, q) => acc + (q.marks || 0), 0) || paper.totalMarks;

    const pickFontForLine = (line: string, bold = false) => {
      const runs = splitTextForPdfRuns(line);
      return resolveFont(runs.some((r) => r.fontRole === 'deva') ? 'deva' : 'math', bold);
    };

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > bottomLimit) {
        doc.addPage();
      }
    };

    const drawText = (
      text: string,
      x: number,
      width: number,
      opts?: { fontSize?: number; color?: string; bold?: boolean; align?: 'left' | 'center' | 'right'; lineGap?: number },
    ) => {
      const cleaned = cleanMathForDocumentExport(text);
      if (!cleaned) return;
      const fontSize = opts?.fontSize ?? 10.5;
      const color = opts?.color ?? '#0F172A';
      const lineGap = opts?.lineGap ?? 2;
      const lines = cleaned.split('\n');
      doc.fontSize(fontSize).fillColor(color);
      for (const line of lines) {
        if (!line.trim()) {
          doc.y += fontSize * 0.6;
          continue;
        }
        doc.font(pickFontForLine(line, opts?.bold)).text(line, x, doc.y, {
          width,
          align: opts?.align ?? 'left',
          lineGap,
        });
      }
    };

    // =========================================================================
    // HEADER RENDERING BY LAYOUT STYLE
    // =========================================================================
    if (layout === 'coaching_2col_banner' && options.mode !== 'answer_key_only') {
      // 1. Rounded Institute Banner Pill
      const bannerW = Math.min(340, pageWidth * 0.72);
      const bannerX = leftX + (pageWidth - bannerW) / 2;
      const bannerY = doc.y;
      doc.roundedRect(bannerX, bannerY, bannerW, 24, 12).fill(palette.primary);
      const instText = cleanMathForDocumentExport(paper.instituteName || 'Earthpuls Academy');
      doc.font(pickFontForLine(instText, true)).fontSize(12.5).fillColor('#FFFFFF').text(instText, bannerX + 8, bannerY + 5, {
        width: bannerW - 16,
        align: 'center',
      });
      doc.y = bannerY + 29;

      // 2. Exam Heading in Accent Crimson
      drawText(paper.title, leftX, pageWidth, {
        fontSize: 16,
        bold: true,
        align: 'center',
        color: palette.accent,
        lineGap: 1,
      });

      // 3. Class & Subject Pill
      const subText = cleanMathForDocumentExport(
        `${paper.boardOrClass}  |  ${paper.subjects.join(', ') || paper.examName}`,
      );
      const pillW = Math.min(310, pageWidth * 0.65);
      const pillX = leftX + (pageWidth - pillW) / 2;
      const pillY = doc.y + 2;
      doc.roundedRect(pillX, pillY, pillW, 20, 10).fill(palette.primary);
      doc.font(pickFontForLine(subText, true)).fontSize(10.5).fillColor('#FFFFFF').text(subText, pillX + 8, pillY + 4, {
        width: pillW - 16,
        align: 'center',
      });
      doc.y = pillY + 25;

      // 4. Three Metadata Pills Row (Code / Marks / Duration)
      const gap = 10;
      const boxW = (pageWidth - gap * 2) / 3;
      const metaRowY = doc.y;
      const pill1 = cleanMathForDocumentExport(`${paper.examName} · ${paper.paperCode}`);
      const pill2 = cleanMathForDocumentExport(`Max Marks – ${totalMarks}`);
      const pill3 = cleanMathForDocumentExport(`Time – ${paper.durationMinutes} Mins`);

      doc.roundedRect(leftX, metaRowY, boxW, 20, 10).fill(palette.badge);
      doc.font(pickFontForLine(pill1, true)).fontSize(9.5).fillColor('#FFFFFF').text(pill1, leftX + 4, metaRowY + 4.5, { width: boxW - 8, align: 'center' });

      doc.roundedRect(leftX + boxW + gap, metaRowY, boxW, 20, 10).fillAndStroke('#FFFFFF', palette.accent);
      doc.font(pickFontForLine(pill2, true)).fontSize(9.5).fillColor(palette.accent).text(pill2, leftX + boxW + gap + 4, metaRowY + 4.5, { width: boxW - 8, align: 'center' });

      doc.roundedRect(leftX + (boxW + gap) * 2, metaRowY, boxW, 20, 10).fill(palette.primary);
      doc.font(pickFontForLine(pill3, true)).fontSize(9.5).fillColor('#FFFFFF').text(pill3, leftX + (boxW + gap) * 2 + 4, metaRowY + 4.5, { width: boxW - 8, align: 'center' });
      doc.y = metaRowY + 26;

      // 5. Bordered Instructions Box (2-col bullet feel)
      if (paper.instructions.length > 0) {
        const instStartY = doc.y;
        const instBody = paper.instructions.map((ins) => `• ${cleanMathForDocumentExport(ins)}`).join('\n');
        doc.font(pickFontForLine(instBody, false)).fontSize(8.5);
        const instH = Math.max(24, doc.heightOfString(instBody, { width: pageWidth - 18 }) + 10);
        doc.roundedRect(leftX, instStartY, pageWidth, instH, 6).strokeColor(palette.primary).lineWidth(1).stroke();
        doc.fillColor('#0F172A').text(instBody, leftX + 9, instStartY + 5, { width: pageWidth - 18, lineGap: 1.5 });
        doc.y = instStartY + instH + 6;
      }

      // 6. Full-width Section Bar
      const firstSecTitle = cleanMathForDocumentExport(
        paper.sections[0]?.title || `Section A : Objective & Assessment Questions`,
      );
      const secBarY = doc.y;
      doc.rect(leftX, secBarY, pageWidth, 19).fill(palette.primary);
      doc.font(pickFontForLine(firstSecTitle, true)).fontSize(10.5).fillColor('#FFFFFF').text(firstSecTitle, leftX + 6, secBarY + 3.5, {
        width: pageWidth - 12,
        align: 'center',
      });
      doc.y = secBarY + 22;
      if (paper.headerSubtitle) {
        drawText(paper.headerSubtitle, leftX, pageWidth, {
          fontSize: 8.5,
          bold: true,
          align: 'center',
          color: '#334155',
        });
      }
      doc.rect(leftX, doc.y + 2, pageWidth, 0.8).fill('#CBD5E1');
      doc.y += 6;
    } else if (layout === 'competitive_2col_dense' && options.mode !== 'answer_key_only') {
      const headY = doc.y;
      doc.roundedRect(leftX, headY, pageWidth, 56, 4).strokeColor(palette.primary).lineWidth(1.2).stroke();
      doc.y = headY + 6;
      drawText(paper.instituteName || 'Earthpuls Academy', leftX + 8, pageWidth - 16, {
        fontSize: 11,
        bold: true,
        align: 'center',
        color: palette.primary,
      });
      drawText(paper.title, leftX + 8, pageWidth - 16, {
        fontSize: 13.5,
        bold: true,
        align: 'center',
        color: '#0F172A',
      });
      const negNote = paper.negativeMarksDefault > 0 ? `Negative: -${paper.negativeMarksDefault}` : 'No Negative Marking';
      drawText(
        `${paper.examName} (${paper.boardOrClass})  |  Set: ${paper.paperCode}  |  Max Marks: ${totalMarks}  |  ${paper.durationMinutes} Mins  |  ${negNote}`,
        leftX + 8,
        pageWidth - 16,
        { fontSize: 8.5, bold: true, align: 'center', color: '#334155' },
      );
      doc.y = headY + 62;
    } else if (layout === 'board_formal' && options.mode !== 'answer_key_only') {
      const boxY = doc.y;
      doc.rect(leftX, boxY, pageWidth, 68).strokeColor(palette.primary).lineWidth(1.5).stroke();
      doc.rect(leftX + 3, boxY + 3, pageWidth - 6, 62).strokeColor(palette.primary).lineWidth(0.5).stroke();
      doc.y = boxY + 9;
      drawText(paper.instituteName || 'Official Board Examination', leftX + 10, pageWidth - 20, {
        fontSize: 12,
        bold: true,
        align: 'center',
        color: palette.primary,
      });
      drawText(paper.title, leftX + 10, pageWidth - 20, {
        fontSize: 14,
        bold: true,
        align: 'center',
        color: '#0F172A',
      });
      drawText(
        `Class / Stage: ${paper.boardOrClass}   |   Subject: ${paper.subjects.join(', ')}   |   Time: ${paper.durationMinutes} Mins   |   Max. Marks: ${totalMarks}`,
        leftX + 10,
        pageWidth - 20,
        { fontSize: 9.5, bold: true, align: 'center', color: '#1E293B' },
      );
      doc.y = boxY + 74;
      // Candidate Roll No Strip
      const rollY = doc.y;
      doc.rect(leftX, rollY, pageWidth, 24).strokeColor('#94A3B8').lineWidth(0.7).stroke();
      doc.font(resolveFont('math', false)).fontSize(9).fillColor('#334155').text(
        'Roll No.: _____________________   Candidate Name: _______________________________   Code: ' + paper.paperCode,
        leftX + 8,
        rollY + 7,
        { width: pageWidth - 16 },
      );
      doc.y = rollY + 32;
    } else if (layout === 'minimal_worksheet' && options.mode !== 'answer_key_only') {
      drawText(`${paper.title} — Practice Worksheet`, leftX, pageWidth, {
        fontSize: 14,
        bold: true,
        color: '#111827',
      });
      drawText(
        `${paper.examName} (${paper.boardOrClass}) · Subjects: ${paper.subjects.join(', ')} · Marks: ${totalMarks}`,
        leftX,
        pageWidth,
        { fontSize: 9.5, color: '#4B5563' },
      );
      doc.moveDown(0.2);
      const lineY = doc.y;
      doc.font(resolveFont('math', false)).fontSize(9.5).fillColor('#374151').text(
        'Name: __________________________    Date: ____________    Score: ______ / ' + totalMarks,
        leftX,
        lineY,
      );
      doc.y = lineY + 18;
      doc.rect(leftX, doc.y, pageWidth, 1).fill('#111827');
      doc.moveDown(0.5);
    } else {
      // Classic Single / Bilingual Split / Answer Key Only
      doc.rect(leftX, doc.y, pageWidth, 2.5).fill(palette.primary);
      doc.moveDown(0.35);
      drawText(paper.instituteName || 'Earthpuls Academy', leftX, pageWidth, {
        fontSize: 12.5,
        bold: true,
        align: 'center',
        color: palette.primary,
      });
      drawText(paper.title, leftX, pageWidth, {
        fontSize: 15,
        bold: true,
        align: 'center',
        color: '#0F172A',
      });
      if (paper.headerSubtitle) {
        drawText(paper.headerSubtitle, leftX, pageWidth, {
          fontSize: 9.5,
          align: 'center',
          color: '#475569',
        });
      }
      const metaLine = `${paper.examName} (${paper.boardOrClass})   |   Code: ${paper.paperCode}   |   Time: ${paper.durationMinutes} Mins   |   Max Marks: ${totalMarks}`;
      doc.moveDown(0.2);
      drawText(metaLine, leftX, pageWidth, {
        fontSize: 9.5,
        bold: true,
        align: 'center',
        color: '#1E293B',
      });
      doc.moveDown(0.25);
      doc.rect(leftX, doc.y, pageWidth, 1).fill('#94A3B8');
      doc.moveDown(0.5);
    }

    // General instructions for non-banner single-col modes
    if (
      !isTwoCol &&
      options.mode !== 'answer_key_only' &&
      paper.instructions.length > 0
    ) {
      drawText('General Instructions:', leftX, pageWidth, { fontSize: 10, bold: true, color: palette.primary });
      paper.instructions.forEach((inst, i) => {
        drawText(`${i + 1}. ${inst}`, leftX + 8, pageWidth - 8, { fontSize: 9, color: '#334155' });
      });
      doc.moveDown(0.35);
      doc.rect(leftX, doc.y, pageWidth, 0.75).fill('#E2E8F0');
      doc.moveDown(0.55);
    }

    // =========================================================================
    // QUESTIONS RENDERING (2-COLUMN COMPACT vs 1-COLUMN)
    // =========================================================================
    const twoColPageBounds: Array<{ pageIndex: number; topY: number; bottomY: number }> = [];

    if (options.mode !== 'answer_key_only' && isTwoCol) {
      const colGap = 16;
      const colWidth = (pageWidth - colGap) / 2;
      let colIdx = 0; // 0 = left, 1 = right
      let currentPageIdx = 0;
      let colTopY = doc.y;
      twoColPageBounds.push({ pageIndex: currentPageIdx, topY: colTopY, bottomY: colTopY });

      const updatePageBottom = () => {
        const entry = twoColPageBounds.find((b) => b.pageIndex === currentPageIdx);
        if (entry && doc.y > entry.bottomY) entry.bottomY = doc.y;
      };

      const switchToNextColumnOrPage = () => {
        updatePageBottom();
        if (colIdx === 0) {
          colIdx = 1;
          doc.y = colTopY;
        } else {
          doc.addPage();
          currentPageIdx += 1;
          colIdx = 0;
          colTopY = doc.page.margins.top + 6;
          doc.y = colTopY;
          twoColPageBounds.push({ pageIndex: currentPageIdx, topY: colTopY, bottomY: colTopY });
        }
      };

      const measureQuestionHeight = (q: StudioQuestionItem, hasDiag: boolean): number => {
        const stem = cleanMathForDocumentExport(`${q.questionNumber || '1'}. ${q.questionText}`);
        doc.font(pickFontForLine(stem, true)).fontSize(8.8);
        let h = doc.heightOfString(stem, { width: colWidth, lineGap: 1 }) + 3;
        if (q.passageText?.trim()) {
          const pTxt = cleanMathForDocumentExport(q.passageText);
          doc.font(pickFontForLine(pTxt, false)).fontSize(8);
          h += doc.heightOfString(pTxt, { width: colWidth - 6 }) + 6;
        }
        if (q.options.length > 0) {
          const allShort = q.options.length <= 4 && q.options.every((o) => cleanMathForDocumentExport(o.text).length <= 10);
          const pairFit = q.options.length <= 4 && q.options.every((o) => cleanMathForDocumentExport(o.text).length <= 24);
          if (allShort) {
            h += 14;
          } else if (pairFit) {
            h += Math.ceil(q.options.length / 2) * 14 + 2;
          } else {
            for (const o of q.options) {
              const oTxt = cleanMathForDocumentExport(`(${o.key}) ${o.text}`);
              doc.font(pickFontForLine(oTxt, false)).fontSize(8.3);
              h += doc.heightOfString(oTxt, { width: colWidth - 8, lineGap: 1 }) + 1.5;
            }
          }
        }
        if (hasDiag) h += 110;
        if (options.mode === 'paper_with_solutions') {
          h += 24;
          if (q.explanation?.trim()) {
            const { textOnly } = extractDiagramsFromExplanation(q.explanation);
            const cleanSol = formatExplanationPlainLines(textOnly || q.explanation).join('\n');
            doc.font(pickFontForLine(cleanSol, false)).fontSize(8);
            h += doc.heightOfString(cleanSol, { width: colWidth - 8 }) + 8;
          }
        }
        return h + 6;
      };

      questions.forEach((q, idx) => {
        const diagBuf = diagramBuffers.get(idx);
        const estH = measureQuestionHeight(q, Boolean(diagBuf));
        const remainingCol = bottomLimit - doc.y;
        const canFit = doc.y + estH <= bottomLimit;
        if (!canFit && doc.y > colTopY + 10 && (estH <= 185 || remainingCol < 64)) {
          switchToNextColumnOrPage();
        }

        const colX = colIdx === 0 ? leftX : leftX + colWidth + colGap;
        const qNum = q.questionNumber || String(idx + 1);
        const qLabel = formatQuestionNumberLabel(qNum);

        if (q.passageText?.trim()) {
          drawText(`Passage: ${q.passageText}`, colX, colWidth, { fontSize: 8, color: '#334155', lineGap: 1 });
        }

        const stemLines = parseQuestionStemBlocks(q.questionText);
        const leadStem =
          stemLines[0]?.kind === 'text' ? `${qLabel} ${stemLines[0].text}` : qLabel;
        drawText(leadStem, colX, colWidth, {
          fontSize: 8.8,
          bold: true,
          color: '#0F172A',
          lineGap: 1.2,
        });
        for (let sIdx = stemLines[0]?.kind === 'text' ? 1 : 0; sIdx < stemLines.length; sIdx++) {
          const blk = stemLines[sIdx];
          if (blk.kind === 'text') {
            drawText(blk.text, colX + 4, colWidth - 4, {
              fontSize: 8.5,
              bold: true,
              color: '#0F172A',
              lineGap: 1.2,
            });
          } else {
            drawText(`| ${blk.headers.join(' | ')} |`, colX + 4, colWidth - 4, {
              fontSize: 8,
              bold: true,
              color: '#0F172A',
              lineGap: 1,
            });
            for (const row of blk.rows) {
              drawText(`| ${row.join(' | ')} |`, colX + 4, colWidth - 4, {
                fontSize: 8,
                color: '#1E293B',
                lineGap: 1,
              });
            }
          }
        }

        if (q.options.length > 0) {
          q.options.forEach((o) => {
            drawText(`${o.key}. ${cleanMathForDocumentExport(o.text)}`, colX + 6, colWidth - 6, {
              fontSize: 8.3,
              color: '#1E293B',
              lineGap: 1,
            });
          });
        }

        if (diagBuf) {
          try {
            doc.moveDown(0.15);
            doc.image(diagBuf, colX + 8, doc.y, { fit: [colWidth - 16, 100] });
            doc.y += 104;
          } catch {
            // Skip malformed diagram raster cleanly without failing PDF export
          }
        }

        if (options.mode === 'paper_with_solutions') {
          drawText(`Answer : ${cleanAnswerLetter(q.correctAnswer)}`, colX + 4, colWidth - 4, {
            fontSize: 8.3,
            bold: true,
            color: '#047857',
          });
          if (q.explanation?.trim()) {
            const { textOnly } = extractDiagramsFromExplanation(q.explanation);
            const cleanSol = formatExplanationPlainLines(textOnly || q.explanation).join('\n');
            if (cleanSol) {
              drawText(`Solution:\n${cleanSol}`, colX + 6, colWidth - 6, {
                fontSize: 8,
                color: '#334155',
                lineGap: 1,
              });
            }
          }
        }

        doc.y += 4;
        updatePageBottom();
      });

      const finalBottom = Math.max(...twoColPageBounds.filter((b) => b.pageIndex === currentPageIdx).map((b) => b.bottomY));
      doc.y = finalBottom + 8;
    } else if (options.mode !== 'answer_key_only') {
      // Single-column rendering (classic_single, board_formal, bilingual_split, minimal_worksheet)
      const sectionMap = new Map((paper.sections || []).map((s) => [s.id, s]));
      let lastSectionId = '';
      const qFontSize = layout === 'bilingual_split' ? 10.5 : 10.5;
      const lineSpacing = layout === 'bilingual_split' ? 3 : 2;

      questions.forEach((q, idx) => {
        ensureSpace(46);
        if (q.sectionId && q.sectionId !== lastSectionId) {
          lastSectionId = q.sectionId;
          const sec = sectionMap.get(q.sectionId);
          if (sec) {
            doc.moveDown(0.3);
            if (layout === 'board_formal') {
              const sY = doc.y;
              doc.rect(leftX, sY, pageWidth, 20).fill(palette.softBg);
              doc.font(pickFontForLine(sec.title, true)).fontSize(11).fillColor(palette.primary).text(cleanMathForDocumentExport(sec.title), leftX + 8, sY + 4, {
                width: pageWidth - 16,
              });
              doc.y = sY + 24;
            } else {
              drawText(sec.title, leftX, pageWidth, { fontSize: 11.5, bold: true, color: palette.primary });
            }
            if (sec.instructions) {
              drawText(sec.instructions, leftX, pageWidth, { fontSize: 9, color: '#475569' });
            }
            doc.moveDown(0.2);
          }
        }

        const qNum = q.questionNumber || String(idx + 1);
        const typeTag = q.questionType !== 'single_mcq' ? ` (${STUDIO_QUESTION_TYPE_LABELS[q.questionType] || q.questionType})` : '';
        const marksTag = `[${q.marks} ${q.marks === 1 ? 'Mark' : 'Marks'}${q.negativeMarks > 0 ? ` | -${q.negativeMarks}` : ''}]`;

        if (q.passageText?.trim()) {
          ensureSpace(48);
          drawText('Passage / Case Study:', leftX, pageWidth, { fontSize: 9.5, bold: true, color: '#334155' });
          drawText(q.passageText, leftX + 10, pageWidth - 10, { fontSize: 9.5, color: '#1E293B' });
          doc.moveDown(0.2);
        }

        const qLabel = formatQuestionNumberLabel(qNum);
        const stemBlocks = parseQuestionStemBlocks(q.questionText);
        const firstStemText = stemBlocks[0]?.kind === 'text' ? stemBlocks[0].text : '';
        drawText(`${qLabel}${firstStemText ? ` ${firstStemText}` : ''}${typeTag}   ${marksTag}`, leftX, pageWidth, {
          fontSize: qFontSize,
          bold: true,
          color: '#0F172A',
          lineGap: lineSpacing,
        });
        for (let sIdx = stemBlocks[0]?.kind === 'text' ? 1 : 0; sIdx < stemBlocks.length; sIdx++) {
          const blk = stemBlocks[sIdx];
          if (blk.kind === 'text') {
            ensureSpace(16);
            drawText(blk.text, leftX + 10, pageWidth - 10, {
              fontSize: 10,
              bold: true,
              color: '#0F172A',
              lineGap: lineSpacing,
            });
          } else {
            ensureSpace(24);
            drawText(`| ${blk.headers.join(' | ')} |`, leftX + 10, pageWidth - 10, {
              fontSize: 9,
              bold: true,
              color: '#0F172A',
              lineGap: 1.5,
            });
            for (const row of blk.rows) {
              drawText(`| ${row.join(' | ')} |`, leftX + 10, pageWidth - 10, {
                fontSize: 9,
                color: '#1E293B',
                lineGap: 1.5,
              });
            }
          }
        }

        if (q.options.length > 0) {
          doc.moveDown(0.15);
          q.options.forEach((opt) => {
            ensureSpace(18);
            drawText(`${opt.key}. ${opt.text}`, leftX + 16, pageWidth - 16, {
              fontSize: 10,
              color: '#1E293B',
              lineGap: lineSpacing,
            });
          });
        } else if (layout === 'minimal_worksheet') {
          ensureSpace(28);
          doc.moveDown(0.3);
          doc.rect(leftX + 14, doc.y, pageWidth - 28, 0.5).fill('#9CA3AF');
          doc.moveDown(0.8);
          doc.rect(leftX + 14, doc.y, pageWidth - 28, 0.5).fill('#9CA3AF');
          doc.moveDown(0.4);
        }

        const diagBuf = diagramBuffers.get(idx);
        if (diagBuf) {
          try {
            const remaining = bottomLimit - doc.y;
            let fitH = 140;
            if (remaining < 148 && remaining >= 88) {
              fitH = Math.max(76, remaining - 10);
            } else if (remaining < 88) {
              ensureSpace(148);
            }
            doc.moveDown(0.2);
            doc.image(diagBuf, leftX + 20, doc.y, { fit: [260, fitH] });
            doc.y += fitH + 4;
          } catch {
            // Skip malformed diagram raster cleanly without failing PDF export
          }
        }

        if (options.mode === 'paper_with_solutions') {
          doc.moveDown(0.2);
          drawText(`Answer : ${cleanAnswerLetter(q.correctAnswer)}`, leftX + 12, pageWidth - 12, {
            fontSize: 10,
            bold: true,
            color: '#047857',
          });
          if (q.explanation?.trim()) {
            const { textOnly } = extractDiagramsFromExplanation(q.explanation);
            const cleanSol = formatExplanationPlainLines(textOnly || q.explanation).join('\n');
            if (cleanSol) {
              drawText('Solution:', leftX + 12, pageWidth - 12, { fontSize: 9.5, bold: true, color: '#0F172A' });
              drawText(cleanSol, leftX + 20, pageWidth - 20, { fontSize: 9.5, color: '#334155' });
            }
          }
        }

        doc.moveDown(0.5);
      });
    }

    // Answer Key & Detailed Solutions pages
    if (options.mode === 'paper_with_key' || options.mode === 'answer_key_only') {
      if (options.mode === 'paper_with_key') doc.addPage();
      drawText('Answer Key', leftX, pageWidth, { fontSize: 14, bold: true, color: palette.primary });
      doc.moveDown(0.3);

      const cols = 4;
      const cellW = pageWidth / cols;
      questions.forEach((q, idx) => {
        const col = idx % cols;
        if (col === 0) ensureSpace(20);
        const y = doc.y;
        const x = leftX + col * cellW;
        const label = `${q.questionNumber || idx + 1}. ${cleanAnswerLetter(q.correctAnswer)}`;
        doc.font(resolveFont('math', true)).fontSize(10).fillColor('#0F172A').text(cleanMathForDocumentExport(label), x, y, {
          width: cellW - 6,
          lineBreak: false,
        });
        if (col === cols - 1 || idx === questions.length - 1) {
          doc.y = y + 18;
        }
      });

      doc.moveDown(0.6);
      drawText('Detailed Solutions', leftX, pageWidth, { fontSize: 13, bold: true, color: palette.primary });
      doc.moveDown(0.3);

      questions.forEach((q, idx) => {
        ensureSpace(40);
        const qNum = q.questionNumber || String(idx + 1);
        drawText(`${formatQuestionNumberLabel(qNum)} Answer : ${cleanAnswerLetter(q.correctAnswer)}`, leftX, pageWidth, {
          fontSize: 10.5,
          bold: true,
          color: '#047857',
        });
        if (q.explanation?.trim()) {
          const { textOnly } = extractDiagramsFromExplanation(q.explanation);
          const cleanSol = formatExplanationPlainLines(textOnly || q.explanation).join('\n');
          if (cleanSol) {
            drawText('Solution:', leftX + 8, pageWidth - 8, { fontSize: 9.5, bold: true, color: '#0F172A' });
            drawText(cleanSol, leftX + 16, pageWidth - 16, { fontSize: 9.5, color: '#334155' });
          }
        }
        doc.moveDown(0.35);
      });
    }

    // Post-pass: draw vertical column dividers (for 2-col pages), watermarks & footer pills
    const pages = doc.bufferedPageRange();
    const dividerX = leftX + (pageWidth - 16) / 2 + 8;
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      const colRange = twoColPageBounds.find((b) => b.pageIndex === i);
      if (colRange && colRange.bottomY > colRange.topY + 12) {
        doc.save();
        doc.moveTo(dividerX, colRange.topY)
          .lineTo(dividerX, Math.min(bottomLimit, colRange.bottomY))
          .strokeColor('#CBD5E1')
          .lineWidth(0.8)
          .stroke();
        doc.restore();
      }
      if (options.watermarkText) {
        doc.save();
        doc.opacity(0.07);
        doc.font(resolveFont('math', true)).fontSize(40).fillColor('#64748B').rotate(-32, { origin: [298, 421] }).text(options.watermarkText, 80, 390, {
          align: 'center',
          width: 440,
        });
        doc.restore();
      }
      if (layout === 'coaching_2col_banner' && colRange) {
        const footW = 210;
        const footX = leftX + (pageWidth - footW) / 2;
        const footY = doc.page.height - 30;
        doc.roundedRect(footX, footY, footW, 16, 8).fill(palette.primary);
        const footTxt =
          i < pages.count - 1
            ? `— Continued on next page (${i + 1}/${pages.count}) —`
            : `${paper.paperCode} · Page ${i + 1} of ${pages.count}`;
        doc.font(resolveFont('math', true)).fontSize(8).fillColor('#FFFFFF').text(footTxt, footX + 6, footY + 3.5, {
          width: footW - 12,
          align: 'center',
        });
      } else {
        doc.font(resolveFont('math', false)).fontSize(8.5).fillColor('#64748B').text(
          `${paper.paperCode} · Page ${i + 1} of ${pages.count}`,
          leftX,
          doc.page.height - 28,
          { width: pageWidth, align: 'center' },
        );
      }
    }

    doc.end();
  });
}

async function generateStudioDocx(
  paper: QuestionPaperRecord,
  questions: StudioQuestionItem[],
  options: StudioExportOptions,
): Promise<Buffer> {
  const layout: StudioPaperLayout = options.paperLayout || paper.paperLayout || 'classic_single';
  const palette = getThemePalette(options.paperTheme || paper.paperTheme || 'navy_crimson');
  const primaryHex = palette.primary.replace('#', '');
  const accentHex = palette.accent.replace('#', '');
  const isTwoCol =
    (layout === 'coaching_2col_banner' || layout === 'competitive_2col_dense') &&
    options.mode !== 'answer_key_only';

  const headerChildren: Array<Paragraph | Table> = [];
  const bodyChildren: Array<Paragraph | Table> = [];
  const totalMarks = questions.reduce((acc, q) => acc + (q.marks || 0), 0) || paper.totalMarks;

  headerChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      shading:
        layout === 'coaching_2col_banner'
          ? { type: ShadingType.CLEAR, fill: primaryHex }
          : undefined,
      children: buildTextRuns(paper.instituteName || 'Earthpuls Academy', {
        bold: true,
        size: 26,
        color: layout === 'coaching_2col_banner' ? 'FFFFFF' : primaryHex,
      }),
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 60, after: 60 },
      children: buildTextRuns(paper.title, {
        bold: true,
        size: 32,
        color: layout === 'coaching_2col_banner' ? accentHex : '0F172A',
      }),
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 140 },
      children: buildTextRuns(
        `${paper.examName} (${paper.boardOrClass}) | Code: ${paper.paperCode} | Time: ${paper.durationMinutes} Mins | Max Marks: ${totalMarks}`,
        { bold: true, size: 19, color: '334155' },
      ),
    }),
  );

  if (options.mode !== 'answer_key_only' && paper.instructions.length > 0) {
    headerChildren.push(
      new Paragraph({
        spacing: { before: 60, after: 40 },
        children: buildTextRuns('General Instructions:', { bold: true, size: 21, color: primaryHex }),
      }),
    );
    paper.instructions.forEach((inst, i) => {
      headerChildren.push(
        new Paragraph({
          indent: { left: 240 },
          spacing: { after: 30 },
          children: buildTextRuns(`${i + 1}. ${inst}`, { size: 18, color: '334155' }),
        }),
      );
    });
  }

  if (options.mode !== 'answer_key_only') {
    const sectionMap = new Map((paper.sections || []).map((s) => [s.id, s]));
    let lastSectionId = '';

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (q.sectionId && q.sectionId !== lastSectionId) {
        lastSectionId = q.sectionId;
        const sec = sectionMap.get(q.sectionId);
        if (sec) {
          bodyChildren.push(
            new Paragraph({
              spacing: { before: 140, after: 60 },
              shading: { type: ShadingType.CLEAR, fill: isTwoCol ? primaryHex : 'F1F5F9' },
              children: buildTextRuns(sec.title, {
                bold: true,
                size: 22,
                color: isTwoCol ? 'FFFFFF' : primaryHex,
              }),
            }),
          );
        }
      }

      const qNum = q.questionNumber || String(i + 1);
      if (q.passageText?.trim()) {
        bodyChildren.push(
          new Paragraph({
            indent: { left: 120 },
            spacing: { before: 60, after: 40 },
            children: buildTextRuns(`Passage / Case Study:\n${q.passageText}`, { size: 19, color: '334155' }),
          }),
        );
      }

      const qLabel = formatQuestionNumberLabel(qNum);
      const docxStemBlocks = parseQuestionStemBlocks(q.questionText);
      const firstDocxText = docxStemBlocks[0]?.kind === 'text' ? docxStemBlocks[0].text : '';
      bodyChildren.push(
        new Paragraph({
          spacing: { before: isTwoCol ? 80 : 120, after: docxStemBlocks.length > 1 ? 25 : 40 },
          children: buildTextRuns(
            isTwoCol
              ? `${qLabel}${firstDocxText ? ` ${firstDocxText}` : ''}`
              : `${qLabel}${firstDocxText ? ` ${firstDocxText}` : ''}  [${q.marks} ${q.marks === 1 ? 'Mark' : 'Marks'}]`,
            { bold: true, size: isTwoCol ? 19 : 22, color: '0F172A' },
          ),
        }),
      );
      for (let sIdx = docxStemBlocks[0]?.kind === 'text' ? 1 : 0; sIdx < docxStemBlocks.length; sIdx++) {
        const blk = docxStemBlocks[sIdx];
        if (blk.kind === 'text') {
          bodyChildren.push(
            new Paragraph({
              indent: { left: isTwoCol ? 140 : 220 },
              spacing: { after: 25 },
              children: buildTextRuns(blk.text, { bold: true, size: isTwoCol ? 18 : 21, color: '0F172A' }),
            }),
          );
        }
      }

      for (const opt of q.options) {
        bodyChildren.push(
          new Paragraph({
            indent: { left: isTwoCol ? 180 : 320 },
            spacing: { after: 35 },
            children: buildTextRuns(`${opt.key}. ${opt.text}`, {
              size: isTwoCol ? 18 : 21,
              color: '1E293B',
            }),
          }),
        );
      }

      const diagBuf = await renderQuestionDiagramPng(q);
      if (diagBuf) {
        bodyChildren.push(
          new Paragraph({
            indent: { left: 180 },
            spacing: { before: 60, after: 60 },
            children: [
              new ImageRun({
                data: diagBuf,
                transformation: { width: isTwoCol ? 190 : 260, height: isTwoCol ? 110 : 150 },
                type: 'png',
              }),
            ],
          }),
        );
      }

      if (options.mode === 'paper_with_solutions') {
        bodyChildren.push(
          new Paragraph({
            indent: { left: 180 },
            spacing: { before: 50, after: 30 },
            children: buildTextRuns(`Answer : ${cleanAnswerLetter(q.correctAnswer)}`, {
              bold: true,
              size: 19,
              color: '047857',
            }),
          }),
        );
        if (q.explanation?.trim()) {
          bodyChildren.push(
            new Paragraph({
              indent: { left: 180 },
              spacing: { after: 30 },
              children: buildTextRuns('Solution:', { bold: true, size: 19, color: '0F172A' }),
            }),
          );
          const parsed = parsePointWiseExplanation(
            extractDiagramsFromExplanation(q.explanation).textOnly || q.explanation,
          );
          if (parsed.lead) {
            bodyChildren.push(
              new Paragraph({
                indent: { left: 320 },
                spacing: { after: 25 },
                children: buildTextRuns(parsed.lead, { size: 18 }),
              }),
            );
          }
          for (const line of parsed.items) {
            if (line.kind === 'numbered') {
              bodyChildren.push(
                new Paragraph({
                  indent: { left: 320 },
                  spacing: { after: 25 },
                  children: [
                    ...buildTextRuns(`${line.marker || ''} `, { bold: true, size: 18 }),
                    ...buildTextRuns(line.text, { size: 18 }),
                  ],
                }),
              );
            } else if (
              line.kind === 'text' ||
              line.kind === 'bullet' ||
              line.kind === 'step' ||
              line.kind === 'subpoint'
            ) {
              bodyChildren.push(
                new Paragraph({
                  indent: { left: 320 },
                  spacing: { after: 25 },
                  children: buildTextRuns(line.text, { size: 18 }),
                }),
              );
            }
          }
        }
      }
    }
  }

  const keyChildren: Array<Paragraph | Table> = [];
  if (options.mode === 'paper_with_key' || options.mode === 'answer_key_only') {
    if (options.mode === 'paper_with_key') {
      keyChildren.push(new Paragraph({ children: [new PageBreak()] }));
    }
    keyChildren.push(
      new Paragraph({
        spacing: { before: 120, after: 100 },
        children: buildTextRuns('Answer Key', { bold: true, size: 28, color: primaryHex }),
      }),
    );

    const rows: TableRow[] = [];
    for (let r = 0; r < questions.length; r += 4) {
      const cells: TableCell[] = [];
      for (let c = 0; c < 4; c++) {
        const q = questions[r + c];
        cells.push(
          new TableCell({
            width: { size: 25, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            },
            children: [
              new Paragraph({
                spacing: { before: 60, after: 60 },
                children: buildTextRuns(
                  q ? `${q.questionNumber || r + c + 1}. ${cleanAnswerLetter(q.correctAnswer)}` : '',
                  { bold: true, size: 20 },
                ),
              }),
            ],
          }),
        );
      }
      rows.push(new TableRow({ children: cells }));
    }
    if (rows.length > 0) {
      keyChildren.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
    }

    keyChildren.push(
      new Paragraph({
        spacing: { before: 200, after: 80 },
        children: buildTextRuns('Detailed Solutions', { bold: true, size: 26, color: primaryHex }),
      }),
    );

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const qNum = q.questionNumber || String(i + 1);
      keyChildren.push(
        new Paragraph({
          spacing: { before: 100, after: 40 },
          children: buildTextRuns(`${formatQuestionNumberLabel(qNum)} Answer : ${cleanAnswerLetter(q.correctAnswer)}`, {
            bold: true,
            size: 21,
            color: '047857',
          }),
        }),
      );
      if (q.explanation?.trim()) {
        keyChildren.push(
          new Paragraph({
            indent: { left: 220 },
            spacing: { after: 30 },
            children: buildTextRuns('Solution:', { bold: true, size: 20 }),
          }),
        );
        const plain = formatExplanationPlainLines(
          extractDiagramsFromExplanation(q.explanation).textOnly || q.explanation,
        );
        for (const ln of plain) {
          keyChildren.push(
            new Paragraph({
              indent: { left: 360 },
              spacing: { after: 30 },
              children: buildTextRuns(ln, { size: 20 }),
            }),
          );
        }
      }
    }
  }

  const wordDoc = new Document({
    sections: isTwoCol
      ? [
          { children: headerChildren },
          {
            properties: {
              column: { count: 2, space: 480, separate: true },
            },
            children: bodyChildren,
          },
          ...(keyChildren.length > 0 ? [{ children: keyChildren }] : []),
        ]
      : [{ children: [...headerChildren, ...bodyChildren, ...keyChildren] }],
  });
  return Packer.toBuffer(wordDoc);
}

function generateStudioHtml(
  paper: QuestionPaperRecord,
  questions: StudioQuestionItem[],
  options: StudioExportOptions,
): string {
  const layout: StudioPaperLayout = options.paperLayout || paper.paperLayout || 'classic_single';
  const palette = getThemePalette(options.paperTheme || paper.paperTheme || 'navy_crimson');
  const isTwoCol =
    (layout === 'coaching_2col_banner' || layout === 'competitive_2col_dense') &&
    options.mode !== 'answer_key_only';

  const totalMarks = questions.reduce((acc, q) => acc + (q.marks || 0), 0) || paper.totalMarks;
  const showQuestions = options.mode !== 'answer_key_only';
  const showInlineSol = options.mode === 'paper_with_solutions';
  const showKey = options.mode === 'paper_with_key' || options.mode === 'answer_key_only';

  const qHtml = showQuestions
    ? questions
        .map((q, idx) => {
          const num = q.questionNumber || String(idx + 1);
          const qLabel = formatQuestionNumberLabel(num);
          const stemBlocks = parseQuestionStemBlocks(q.questionText);
          const firstText = stemBlocks[0]?.kind === 'text' ? stemBlocks[0].text : '';
          const extraStemHtml = stemBlocks
            .slice(stemBlocks[0]?.kind === 'text' ? 1 : 0)
            .map((blk) =>
              blk.kind === 'text'
                ? `<div class="stem-line">${escapeHtml(blk.text)}</div>`
                : `<table class="stem-table"><thead><tr>${blk.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${blk.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
            )
            .join('');
          const optsHtml = q.options.length
            ? `<div class="opts">${q.options
                .map((o) => `<span><strong>${escapeHtml(o.key)}.</strong> ${escapeHtml(o.text)}</span>`)
                .join('')}</div>`
            : '';
          const diagHtml = q.diagramSvg?.trim().startsWith('<svg')
            ? `<div class="diagram">${q.diagramSvg}</div>`
            : '';
          const solHtml = showInlineSol
            ? `<div class="answer">Answer : ${escapeHtml(cleanAnswerLetter(q.correctAnswer))}</div>${
                q.explanation
                  ? `<div class="solution"><strong>Solution:</strong><pre>${escapeHtml(
                      formatExplanationPlainLines(
                        extractDiagramsFromExplanation(q.explanation).textOnly || q.explanation,
                      ).join('\n'),
                    )}</pre></div>`
                  : ''
              }`
            : '';
          return `<div class="q-card">
            ${q.passageText ? `<div class="passage"><strong>Passage / Case Study:</strong><br/>${escapeHtml(q.passageText)}</div>` : ''}
            <div class="q-head"><strong>${escapeHtml(qLabel)}${firstText ? ` ${escapeHtml(firstText)}` : ''}</strong> ${
              isTwoCol ? '' : `<span class="marks">[${q.marks} Marks]</span>`
            }</div>
            ${extraStemHtml}
            ${optsHtml}
            ${diagHtml}
            ${solHtml}
          </div>`;
        })
        .join('')
    : '';

  const keyHtml = showKey
    ? `<section class="key-section">
        <h2>Answer Key</h2>
        <div class="key-grid">${questions
          .map(
            (q, idx) =>
              `<div><strong>${escapeHtml(q.questionNumber || String(idx + 1))}.</strong> ${escapeHtml(
                cleanAnswerLetter(q.correctAnswer),
              )}</div>`,
          )
          .join('')}</div>
        <h2>Detailed Solutions</h2>
        ${questions
          .map((q, idx) => {
            const num = q.questionNumber || String(idx + 1);
            const sol = formatExplanationPlainLines(
              extractDiagramsFromExplanation(q.explanation).textOnly || q.explanation,
            ).join('\n');
            return `<div class="q-card"><div class="answer">${escapeHtml(formatQuestionNumberLabel(num))} Answer : ${escapeHtml(
              cleanAnswerLetter(q.correctAnswer),
            )}</div>${
              sol ? `<div class="solution"><strong>Solution:</strong><pre>${escapeHtml(sol)}</pre></div>` : ''
            }</div>`;
          })
          .join('')}
      </section>`
    : '';

  const headerHtml =
    layout === 'coaching_2col_banner'
      ? `<header class="banner-head">
          <div class="inst-pill">${escapeHtml(paper.instituteName)}</div>
          <h1 class="crimson-title">${escapeHtml(paper.title)}</h1>
          <div class="sub-pill">${escapeHtml(paper.boardOrClass)} | ${escapeHtml(paper.subjects.join(', ') || paper.examName)}</div>
          <div class="badge-row">
            <span class="b-green">${escapeHtml(paper.examName)} · ${escapeHtml(paper.paperCode)}</span>
            <span class="b-outline">Max Marks – ${totalMarks}</span>
            <span class="b-navy">Time – ${paper.durationMinutes} Mins</span>
          </div>
          ${
            paper.instructions.length
              ? `<div class="inst-box">${paper.instructions
                  .map((ins) => `<div>• ${escapeHtml(ins)}</div>`)
                  .join('')}</div>`
              : ''
          }
          <div class="sec-bar">${escapeHtml(paper.sections[0]?.title || 'Section A : Objective Questions')}</div>
        </header>`
      : layout === 'board_formal'
        ? `<header class="formal-head">
            <div><strong>${escapeHtml(paper.instituteName)}</strong></div>
            <h1>${escapeHtml(paper.title)}</h1>
            <div class="meta">${escapeHtml(paper.examName)} (${escapeHtml(paper.boardOrClass)}) · Code: ${escapeHtml(
              paper.paperCode,
            )} · Time: ${paper.durationMinutes} Mins · Max Marks: ${totalMarks}</div>
            <div class="roll-strip">Candidate Name: ______________________ &nbsp;&nbsp; Roll No.: ______________</div>
          </header>`
        : `<header>
            <div><strong>${escapeHtml(paper.instituteName)}</strong></div>
            <h1>${escapeHtml(paper.title)}</h1>
            <div class="meta">${escapeHtml(paper.examName)} (${escapeHtml(paper.boardOrClass)}) · Code: ${escapeHtml(
              paper.paperCode,
            )} · Time: ${paper.durationMinutes} Mins · Max Marks: ${totalMarks}</div>
          </header>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(paper.title)}</title>
<style>
  body { font-family: 'Plus Jakarta Sans', 'Noto Sans Devanagari', system-ui, sans-serif; color: #0f172a; max-width: ${
    isTwoCol ? '980px' : '860px'
  }; margin: 20px auto; padding: 0 18px; line-height: 1.45; }
  header { text-align: center; border-bottom: 2px solid ${palette.primary}; padding-bottom: 10px; margin-bottom: 14px; }
  header h1 { margin: 4px 0; font-size: 20px; }
  .banner-head { border-bottom: none; }
  .inst-pill { display: inline-block; background: ${palette.primary}; color: #fff; font-weight: 800; padding: 5px 26px; border-radius: 999px; font-size: 16px; }
  .crimson-title { color: ${palette.accent}; font-size: 22px; margin: 6px 0; font-weight: 800; }
  .sub-pill { display: inline-block; background: ${palette.primary}; color: #fff; font-weight: 700; padding: 3px 22px; border-radius: 999px; font-size: 13px; margin-bottom: 8px; }
  .badge-row { display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; margin: 6px 0 10px; }
  .badge-row span { padding: 3px 16px; border-radius: 999px; font-size: 12px; font-weight: 700; }
  .b-green { background: ${palette.badge}; color: #fff; }
  .b-outline { border: 1.5px solid ${palette.accent}; color: ${palette.accent}; background: #fff; }
  .b-navy { background: ${palette.primary}; color: #fff; }
  .inst-box { border: 1.5px solid ${palette.primary}; border-radius: 8px; padding: 6px 12px; text-align: left; font-size: 11.5px; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; margin-bottom: 8px; }
  .sec-bar { background: ${palette.primary}; color: #fff; font-weight: 700; font-size: 13px; padding: 4px 12px; border-radius: 3px; }
  .formal-head { border: 2px solid ${palette.primary}; padding: 12px; }
  .roll-strip { margin-top: 8px; padding-top: 6px; border-top: 1px solid #cbd5e1; font-size: 12px; }
  .meta { font-size: 12.5px; font-weight: 600; color: #334155; margin-top: 4px; }
  .q-wrap { ${isTwoCol ? 'column-count: 2; column-gap: 24px; column-rule: 1px solid #cbd5e1; font-size: 12.5px;' : ''} }
  .q-card { break-inside: avoid; margin-bottom: ${isTwoCol ? '8px' : '14px'}; padding-bottom: ${
    isTwoCol ? '6px' : '10px'
  }; border-bottom: ${isTwoCol ? 'none' : '1px solid #e2e8f0'}; }
  .marks { float: right; font-size: 11.5px; color: #475569; font-weight: 600; }
  .opts { margin: 4px 0 0 14px; display: flex; flex-direction: column; gap: 2px; }
  .opts-inline { margin: 3px 0 0 12px; display: flex; flex-wrap: wrap; gap: 12px; }
  .passage { background: #f8fafc; border: 1px solid #cbd5e1; padding: 8px 10px; border-radius: 6px; margin-bottom: 6px; font-size: 12px; }
  .answer { margin-top: 5px; font-weight: 700; color: #047857; }
  .solution pre { white-space: pre-wrap; font-family: inherit; margin: 3px 0 0 10px; font-size: 12.5px; }
  .key-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 18px; padding: 10px; border: 1px solid #cbd5e1; border-radius: 6px; }
  .diagram svg { max-width: ${isTwoCol ? '220px' : '320px'}; height: auto; margin: 6px 0; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>
  ${headerHtml}
  <div class="q-wrap">${qHtml}</div>
  ${keyHtml}
</body>
</html>`;
}

function generateStudioTxt(
  paper: QuestionPaperRecord,
  questions: StudioQuestionItem[],
  options: StudioExportOptions,
): string {
  const lines: string[] = [
    paper.instituteName,
    paper.title,
    `${paper.examName} (${paper.boardOrClass}) | Code: ${paper.paperCode} | Duration: ${paper.durationMinutes} Mins`,
    '='.repeat(60),
    '',
  ];

  if (options.mode !== 'answer_key_only') {
    questions.forEach((q, idx) => {
      const num = q.questionNumber || String(idx + 1);
      const qLabel = formatQuestionNumberLabel(num);
      if (q.passageText) lines.push(`Passage: ${q.passageText}`);
      const stemBlocks = parseQuestionStemBlocks(q.questionText);
      const firstText = stemBlocks[0]?.kind === 'text' ? stemBlocks[0].text : '';
      lines.push(`${qLabel}${firstText ? ` ${firstText}` : ''} [${q.marks} Marks]`);
      for (let sIdx = stemBlocks[0]?.kind === 'text' ? 1 : 0; sIdx < stemBlocks.length; sIdx++) {
        const blk = stemBlocks[sIdx];
        if (blk.kind === 'text') lines.push(blk.text);
        else {
          lines.push(`| ${blk.headers.join(' | ')} |`);
          for (const row of blk.rows) lines.push(`| ${row.join(' | ')} |`);
        }
      }
      q.options.forEach((o) => lines.push(`${o.key}. ${o.text}`));
      if (options.mode === 'paper_with_solutions') {
        lines.push(`Answer : ${cleanAnswerLetter(q.correctAnswer)}`);
        if (q.explanation) {
          lines.push('Solution:');
          lines.push(...formatExplanationPlainLines(q.explanation).map((l) => `  ${l}`));
        }
      }
      lines.push('');
    });
  }

  if (options.mode === 'paper_with_key' || options.mode === 'answer_key_only') {
    lines.push('ANSWER KEY');
    lines.push('-'.repeat(40));
    questions.forEach((q, idx) => {
      lines.push(`${q.questionNumber || idx + 1}. ${cleanAnswerLetter(q.correctAnswer)}`);
    });
    lines.push('');
    lines.push('DETAILED SOLUTIONS');
    lines.push('-'.repeat(40));
    questions.forEach((q, idx) => {
      lines.push(`${formatQuestionNumberLabel(q.questionNumber || idx + 1)} Answer : ${cleanAnswerLetter(q.correctAnswer)}`);
      if (q.explanation) {
        lines.push('Solution:');
        lines.push(...formatExplanationPlainLines(q.explanation).map((l) => `  ${l}`));
      }
      lines.push('');
    });
  }

  return lines.join('\n');
}

export async function exportQuestionPaperFile(
  paper: QuestionPaperRecord,
  questions: StudioQuestionItem[],
  options: StudioExportOptions,
): Promise<{ buffer: Buffer; mimeType: string; extension: string }> {
  if (options.format === 'pdf') {
    const buffer = await generateStudioPdf(paper, questions, options);
    return { buffer, mimeType: 'application/pdf', extension: 'pdf' };
  }
  if (options.format === 'docx') {
    const buffer = await generateStudioDocx(paper, questions, options);
    return {
      buffer,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
    };
  }
  if (options.format === 'html') {
    const html = generateStudioHtml(paper, questions, options);
    return { buffer: Buffer.from(html, 'utf8'), mimeType: 'text/html; charset=utf-8', extension: 'html' };
  }
  const txt = generateStudioTxt(paper, questions, options);
  return { buffer: Buffer.from(txt, 'utf8'), mimeType: 'text/plain; charset=utf-8', extension: 'txt' };
}
