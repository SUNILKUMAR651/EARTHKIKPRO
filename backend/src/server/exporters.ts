import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import {
  formatExplanationMarkdownLines,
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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedDevaFont: Buffer | null = null;
let cachedLatinFont: Buffer | null = null;
let cachedMathFont: Buffer | null = null;
let cachedMathBoldFont: Buffer | null = null;

function loadPdfFonts(): {
  deva: Buffer | null;
  latin: Buffer | null;
  math: Buffer | null;
  mathBold: Buffer | null;
} {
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
    if (!cachedDevaFont && fs.existsSync(devaPath)) {
      cachedDevaFont = fs.readFileSync(devaPath);
    }
    if (!cachedLatinFont && fs.existsSync(latinPath)) {
      cachedLatinFont = fs.readFileSync(latinPath);
    }
    if (!cachedMathFont && fs.existsSync(mathPath)) {
      cachedMathFont = fs.readFileSync(mathPath);
    }
    if (!cachedMathBoldFont && fs.existsSync(mathBoldPath)) {
      cachedMathBoldFont = fs.readFileSync(mathBoldPath);
    }
  }
  return {
    deva: cachedDevaFont,
    latin: cachedLatinFont,
    math: cachedMathFont,
    mathBold: cachedMathBoldFont,
  };
}

function cleanPdfText(input: string): string {
  return cleanMathForDocumentExport(input);
}

export interface ExportQuestionItem {
  originalNumber: string;
  sequenceIndex: number;
  questionText: string;
  options: Array<{ key: string; text: string }>;
  correctOption: string;
  correctAnswerText: string;
  explanation: string;
  subject: string;
  topic: string;
  difficulty: string;
  language: string;
  reviewStatus: string;
}

export interface ExportConfig {
  title: string;
  format: 'pdf' | 'docx' | 'xlsx' | 'csv' | 'json' | 'txt' | 'md' | 'html';
  includeAnswers: boolean;
  includeExplanations: boolean;
  separateAnswerKey: boolean;
  numberingMode: 'original' | 'sequential';
  headerText: string;
  footerText: string;
  watermarkText: string;
  showPageNumbers: boolean;
}

function getDisplayNum(q: ExportQuestionItem, idx: number, mode: 'original' | 'sequential'): string {
  return mode === 'sequential' ? String(idx + 1) : q.originalNumber || String(idx + 1);
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatExplanationForSpreadsheet(raw: string): string {
  const { textOnly, diagrams } = extractDiagramsFromExplanation(raw || '');
  if (diagrams.length === 0) return textOnly;
  const labels = diagrams.map((d) => `[चित्र / Diagram: ${d.caption || 'Solution Diagram'}]`).join('\n');
  return textOnly ? `${textOnly}\n${labels}` : labels;
}

async function generateFastUnicodePdf(
  items: ExportQuestionItem[],
  config: ExportConfig,
): Promise<Buffer> {
  const fonts = loadPdfFonts();

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 44, bottom: 40, left: 42, right: 42 },
      bufferPages: true,
      compress: true,
      info: {
        Title: config.title || 'Earthpuls Practice Set',
        Author: 'Earthpuls',
        Creator: 'Earthpuls MCQ Publishing Platform',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const hasDevaFont = Boolean(fonts.deva);
    const hasLatinFont = Boolean(fonts.latin);
    const hasMathFont = Boolean(fonts.math);
    const hasMathBoldFont = Boolean(fonts.mathBold);
    if (fonts.deva) doc.registerFont('NotoDeva', fonts.deva);
    if (fonts.latin) doc.registerFont('NotoLatin', fonts.latin);
    if (fonts.math) doc.registerFont('DejaVuMath', fonts.math);
    if (fonts.mathBold) doc.registerFont('DejaVuMathBold', fonts.mathBold);

    const resolvePdfFont = (role: 'deva' | 'math', bold = false): string => {
      if (role === 'deva' && hasDevaFont) return 'NotoDeva';
      if (bold) {
        if (hasMathBoldFont) return 'DejaVuMathBold';
        if (hasMathFont) return 'DejaVuMath';
        if (hasLatinFont) return 'NotoLatin';
        return 'Helvetica-Bold';
      }
      if (hasMathFont) return 'DejaVuMath';
      if (hasLatinFont) return 'NotoLatin';
      return 'Helvetica';
    };

    const measureRichPdfHeight = (
      text: string,
      opts: { width: number; fontSize: number; bold?: boolean; lineGap?: number },
    ): number => {
      const cleaned = cleanPdfText(text);
      if (!cleaned) return opts.fontSize;
      const runs = splitTextForPdfRuns(cleaned);
      const primaryRole: 'deva' | 'math' = runs.some((r) => r.fontRole === 'deva') ? 'deva' : 'math';
      doc.font(resolvePdfFont(primaryRole, opts.bold)).fontSize(opts.fontSize);
      return doc.heightOfString(cleaned, { width: opts.width, lineGap: opts.lineGap ?? 2 });
    };

    const drawRichPdfText = (
      text: string,
      x: number,
      y: number,
      opts: {
        width: number;
        fontSize: number;
        color: string;
        bold?: boolean;
        lineGap?: number;
        align?: 'left' | 'center' | 'right' | 'justify';
        lineBreak?: boolean;
      },
    ) => {
      const cleaned = cleanPdfText(text);
      if (!cleaned) return;
      const lines = cleaned.split('\n');
      let curY = y;
      doc.fontSize(opts.fontSize).fillColor(opts.color);

      for (const line of lines) {
        if (!line) {
          curY += opts.fontSize + (opts.lineGap ?? 2);
          doc.y = curY;
          continue;
        }
        const runs = splitTextForPdfRuns(line);
        if (runs.length <= 1) {
          const role = runs[0]?.fontRole ?? 'math';
          doc.font(resolvePdfFont(role, opts.bold)).text(runs[0]?.text ?? line, x, curY, {
            width: opts.width,
            lineGap: opts.lineGap ?? 2,
            align: opts.align,
            lineBreak: opts.lineBreak,
          });
          curY = doc.y;
        } else {
          for (let idx = 0; idx < runs.length; idx++) {
            const run = runs[idx];
            const isFirst = idx === 0;
            const isLast = idx === runs.length - 1;
            doc.font(resolvePdfFont(run.fontRole, opts.bold));
            if (isFirst) {
              doc.text(run.text, x, curY, {
                width: opts.width,
                lineGap: opts.lineGap ?? 2,
                align: opts.align,
                lineBreak: opts.lineBreak,
                continued: !isLast,
              });
            } else {
              doc.text(run.text, {
                width: opts.width,
                lineGap: opts.lineGap ?? 2,
                align: opts.align,
                lineBreak: opts.lineBreak,
                continued: !isLast,
              });
            }
          }
          curY = doc.y;
        }
      }
    };

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const marginX = 42;
    const contentWidth = pageWidth - marginX * 2;
    const bottomLimit = pageHeight - 42;

    const ensureSpace = (minHeight: number) => {
      if (doc.y + minHeight > bottomLimit) {
        doc.addPage();
      }
    };

    const drawPdfDiagram = (
      visual: { svg?: string; imageDataUrl?: string },
      caption: string,
      baseLeftX: number,
    ) => {
      const rendered = renderVisualToRaster(visual, 960);
      if (!rendered) return;
      const availW = pageWidth - marginX - baseLeftX;
      const maxImgW = Math.min(availW - 14, 380);
      const maxImgH = 165;
      let drawW = maxImgW;
      let drawH = (rendered.height / Math.max(rendered.width, 1)) * drawW;
      if (drawH > maxImgH) {
        drawH = maxImgH;
        drawW = (rendered.width / Math.max(rendered.height, 1)) * drawH;
      }

      const capLine = cleanPdfText(`चित्र / Figure: ${caption || 'Solution Diagram'}`);
      const capH = measureRichPdfHeight(capLine, {
        width: availW,
        fontSize: 8.2,
        lineGap: 1.2,
      });
      const boxPad = 12;
      const overhead = boxPad + 3 + capH + 8;
      const remaining = bottomLimit - doc.y;

      // Scale down proportionally when meaningful space remains so pages fill down to the footer
      if (drawH + overhead > remaining) {
        if (remaining >= 96) {
          const fitH = Math.max(58, remaining - overhead);
          if (fitH < drawH) {
            drawH = fitH;
            drawW = (rendered.width / Math.max(rendered.height, 1)) * drawH;
            if (drawW > maxImgW) {
              drawW = maxImgW;
              drawH = (rendered.height / Math.max(rendered.width, 1)) * drawW;
            }
          }
        } else {
          doc.addPage();
        }
      }

      const boxH = drawH + boxPad;
      doc.y += 3;
      const boxTop = doc.y;
      const boxW = Math.min(availW, drawW + 14);
      const boxX = baseLeftX + Math.max(0, (availW - boxW) / 2);
      try {
        doc.rect(boxX, boxTop, boxW, boxH).fillAndStroke('#FFFFFF', '#CBD5E1');
        const imgX = boxX + (boxW - drawW) / 2;
        doc.image(rendered.buffer, imgX, boxTop + 6, { width: drawW, height: drawH });
        doc.y = boxTop + boxH + 3;
        drawRichPdfText(capLine, baseLeftX, doc.y, {
          width: availW,
          fontSize: 8.2,
          color: '#475569',
          align: 'center',
          lineGap: 1.2,
        });
        doc.y += 4;
      } catch {
        // Skip corrupt diagram buffer gracefully without aborting PDF generation
      }
    };

    // Title Banner
    const titleText = cleanPdfText(config.title || 'Practice Question Set');
    doc.rect(marginX, 42, contentWidth, 3).fill('#0D9488');
    doc.y = 51;

    drawRichPdfText(titleText, marginX, doc.y, {
      width: contentWidth,
      fontSize: 15,
      color: '#0F172A',
      bold: true,
    });

    const subtitle = `${items.length} Questions${config.includeAnswers && !config.separateAnswerKey ? '  •  With Answers' : ''}${config.includeExplanations && !config.separateAnswerKey ? ' & Explanations' : ''}${config.separateAnswerKey ? '  •  Separate Answer Key' : ''}`;
    drawRichPdfText(subtitle, marginX, doc.y + 2, {
      width: contentWidth,
      fontSize: 8.8,
      color: '#64748B',
    });

    doc.moveTo(marginX, doc.y + 6).lineTo(pageWidth - marginX, doc.y + 6).lineWidth(0.6).strokeColor('#CBD5E1').stroke();
    doc.y += 14;

    // Questions Loop
    items.forEach((q, i) => {
      const num = getDisplayNum(q, i, config.numberingMode);
      const stemBlocks = parseQuestionStemBlocks(cleanPdfText(q.questionText));
      const firstTextIdx = stemBlocks.findIndex((b) => b.kind === 'text');
      const qLabel = formatQuestionNumberLabel(num);
      const leadStem =
        firstTextIdx === 0 && stemBlocks[0]?.kind === 'text'
          ? `${qLabel} ${stemBlocks[0].text}`
          : qLabel;

      const qHeight = measureRichPdfHeight(leadStem, {
        width: contentWidth,
        fontSize: 10.5,
        bold: true,
        lineGap: 2.2,
      });
      ensureSpace(Math.min(Math.max(qHeight, 22) + 18, 56));

      drawRichPdfText(leadStem, marginX, doc.y, {
        width: contentWidth,
        fontSize: 10.5,
        color: '#0F172A',
        bold: true,
        lineGap: 2.2,
      });
      doc.y += 3;

      const startBlockIdx = firstTextIdx === 0 ? 1 : 0;
      for (let bIdx = startBlockIdx; bIdx < stemBlocks.length; bIdx++) {
        const blk = stemBlocks[bIdx];
        if (blk.kind === 'table' && blk.headers.length > 0) {
          const tblLeft = marginX + 10;
          const tblW = contentWidth - 10;
          const colCount = blk.headers.length;
          const colW = tblW / colCount;
          const allRows = [blk.headers, ...blk.rows];

          doc.y += 2;
          for (let rIdx = 0; rIdx < allRows.length; rIdx++) {
            const row = allRows[rIdx];
            const isHeader = rIdx === 0;
            let maxCellH = 18;
            for (let cIdx = 0; cIdx < colCount; cIdx++) {
              const cellStr = cleanPdfText(row[cIdx] || '');
              const ch = measureRichPdfHeight(cellStr, {
                width: Math.max(colW - 10, 24),
                fontSize: 9.1,
                bold: isHeader,
                lineGap: 1.6,
              });
              if (ch + 7 > maxCellH) maxCellH = ch + 7;
            }
            ensureSpace(Math.min(maxCellH + 2, 54));
            const yRow = doc.y;
            for (let cIdx = 0; cIdx < colCount; cIdx++) {
              const cellX = tblLeft + cIdx * colW;
              const fill = isHeader ? '#E6F4F1' : rIdx % 2 === 1 ? '#FFFFFF' : '#F8FAFC';
              doc.rect(cellX, yRow, colW, maxCellH).fillAndStroke(fill, '#CBD5E1');
              const cellStr = cleanPdfText(row[cIdx] || '');
              drawRichPdfText(cellStr, cellX + 5, yRow + 3.5, {
                width: Math.max(colW - 10, 24),
                fontSize: 9.1,
                color: isHeader ? '#0F172A' : '#1E293B',
                bold: isHeader,
                lineGap: 1.6,
              });
            }
            doc.y = yRow + maxCellH;
          }
          doc.y += 3;
        } else if (blk.kind === 'text') {
          const lineH = measureRichPdfHeight(blk.text, {
            width: contentWidth - 10,
            fontSize: 9.8,
            bold: true,
            lineGap: 1.8,
          });
          ensureSpace(Math.min(lineH + 2, 34));
          drawRichPdfText(blk.text, marginX + 10, doc.y, {
            width: contentWidth - 10,
            fontSize: 9.8,
            color: '#0F172A',
            bold: true,
            lineGap: 1.8,
          });
          doc.y += 2;
        }
      }
      doc.y += 2;

      // Options
      for (const opt of q.options) {
        const optLine = cleanPdfText(`${opt.key}. ${opt.text}`);
        const isCorrectInline =
          config.includeAnswers && !config.separateAnswerKey && opt.key === q.correctOption;

        const optH = measureRichPdfHeight(optLine, {
          width: contentWidth - 18,
          fontSize: 9.8,
          bold: isCorrectInline,
          lineGap: 1.8,
        });
        ensureSpace(Math.min(optH + 2, 38));

        drawRichPdfText(optLine, marginX + 14, doc.y, {
          width: contentWidth - 18,
          fontSize: 9.8,
          color: isCorrectInline ? '#0F766E' : '#334155',
          bold: isCorrectInline,
          lineGap: 1.8,
        });
        doc.y += 2;
      }

      // Inline Answer
      if (config.includeAnswers && !config.separateAnswerKey && q.correctOption) {
        const ansLine = cleanPdfText(`Answer : ${q.correctOption}`);
        const ansH = measureRichPdfHeight(ansLine, {
          width: contentWidth - 12,
          fontSize: 9.8,
          bold: true,
          lineGap: 1.8,
        });
        ensureSpace(ansH + 4);

        doc.y += 2;
        drawRichPdfText(ansLine, marginX, doc.y, {
          width: contentWidth,
          fontSize: 9.8,
          color: '#0D9488',
          bold: true,
          lineGap: 1.8,
        });
      }

      const renderPdfStructuredItems = (
        parsedExp: ReturnType<typeof parsePointWiseExplanation>,
        baseLeftX: number,
      ) => {
        if (parsedExp.lead) {
          const leadH = measureRichPdfHeight(parsedExp.lead, {
            width: pageWidth - marginX - baseLeftX,
            fontSize: 9.1,
            lineGap: 1.8,
          });
          ensureSpace(Math.min(leadH + 2, 36));
          drawRichPdfText(parsedExp.lead, baseLeftX, doc.y, {
            width: pageWidth - marginX - baseLeftX,
            fontSize: 9.1,
            color: '#1E293B',
            lineGap: 1.8,
          });
          doc.y += 2;
        }

        for (const item of parsedExp.items) {
          if (item.kind === 'heading') {
            const headLine = item.text ? `${item.title}: ${item.text}` : `${item.title}:`;
            const hH = measureRichPdfHeight(headLine, {
              width: pageWidth - marginX - baseLeftX,
              fontSize: 9.1,
              bold: true,
              lineGap: 1.8,
            });
            ensureSpace(Math.min(hH + 4, 36));
            doc.y += 1.5;
            drawRichPdfText(headLine, baseLeftX, doc.y, {
              width: pageWidth - marginX - baseLeftX,
              fontSize: 9.1,
              color: '#0F766E',
              bold: true,
              lineGap: 1.8,
            });
            doc.y += 1.5;
            continue;
          }

          if (item.kind === 'table' && item.headers && item.rows && item.headers.length > 0) {
            const tblLeft = baseLeftX;
            const tblW = pageWidth - marginX - tblLeft;
            const colCount = item.headers.length;
            const colW = tblW / colCount;
            const allRows = [item.headers, ...item.rows];

            doc.y += 2.5;
            for (let rIdx = 0; rIdx < allRows.length; rIdx++) {
              const row = allRows[rIdx];
              const isHeader = rIdx === 0;
              let maxCellH = 16;
              for (let cIdx = 0; cIdx < colCount; cIdx++) {
                const cellStr = cleanPdfText(row[cIdx] || '');
                const ch = measureRichPdfHeight(cellStr, {
                  width: Math.max(colW - 8, 24),
                  fontSize: 8.4,
                  bold: isHeader,
                  lineGap: 1.4,
                });
                if (ch + 7 > maxCellH) maxCellH = ch + 7;
              }
              ensureSpace(Math.min(maxCellH + 2, 54));
              const yRow = doc.y;
              for (let cIdx = 0; cIdx < colCount; cIdx++) {
                const cellX = tblLeft + cIdx * colW;
                const fill = isHeader ? '#E6F4F1' : rIdx % 2 === 1 ? '#FFFFFF' : '#F8FAFC';
                doc.rect(cellX, yRow, colW, maxCellH).fillAndStroke(fill, '#CBD5E1');
                const cellStr = cleanPdfText(row[cIdx] || '');
                drawRichPdfText(cellStr, cellX + 4, yRow + 3.5, {
                  width: Math.max(colW - 8, 24),
                  fontSize: 8.4,
                  color: isHeader ? '#0F172A' : '#334155',
                  bold: isHeader,
                  lineGap: 1.4,
                });
              }
              doc.y = yRow + maxCellH;
            }
            doc.y += 3;
            continue;
          }

          if (item.kind === 'diagram' && (item.imageDataUrl || item.svg)) {
            drawPdfDiagram(
              { svg: item.svg, imageDataUrl: item.imageDataUrl },
              item.caption || item.text || 'Solution Diagram',
              baseLeftX,
            );
            continue;
          }

          if (item.kind === 'numbered') {
            const markerStr = cleanPdfText(item.marker || '1');
            const markerX = baseLeftX + 10;
            const textX = baseLeftX + 26;
            const availW = pageWidth - marginX - textX;
            const lineH = measureRichPdfHeight(item.text, {
              width: availW,
              fontSize: 9.1,
              lineGap: 1.8,
            });
            ensureSpace(lineH <= 42 ? lineH + 2 : 30);
            const rowY = doc.y;
            drawRichPdfText(markerStr, markerX, rowY, {
              width: 12,
              fontSize: 9.1,
              color: '#0F172A',
              bold: true,
              align: 'right',
              lineBreak: false,
            });
            drawRichPdfText(item.text, textX, rowY, {
              width: availW,
              fontSize: 9.1,
              color: '#1E293B',
              lineGap: 1.8,
            });
            doc.y += 1.5;
            continue;
          }

          const prefix =
            item.kind === 'bullet'
              ? '• '
              : item.kind === 'subpoint'
                ? `${item.marker || '–'} `
                : '';
          const leftX = item.kind === 'subpoint' ? baseLeftX + 18 : baseLeftX + 6;
          const lineText = `${prefix}${item.text}`;
          const lineH = measureRichPdfHeight(lineText, {
            width: pageWidth - marginX - leftX,
            fontSize: 9,
            lineGap: 1.8,
          });
          ensureSpace(Math.min(lineH + 2, 34));
          drawRichPdfText(lineText, leftX, doc.y, {
            width: pageWidth - marginX - leftX,
            fontSize: 9,
            color: '#334155',
            lineGap: 1.8,
          });
          doc.y += 1.5;
        }
      };

      // Inline Explanation box (Point-wise formatted)
      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        const parsedExp = parsePointWiseExplanation(cleanPdfText(q.explanation));
        const hasStructuredLines = Boolean(parsedExp.lead) || parsedExp.items.length > 0;
        if (hasStructuredLines) {
          doc.y += 3;
          ensureSpace(26);
          drawRichPdfText('Solution:', marginX + 4, doc.y, {
            width: contentWidth - 8,
            fontSize: 9.4,
            color: '#0F172A',
            bold: true,
            lineGap: 1.8,
          });
          doc.y += 1.5;
          renderPdfStructuredItems(parsedExp, marginX + 8);
          doc.y += 2;
        }
      }

      // Subtle divider between MCQs
      doc.y += 4;
      if (doc.y < bottomLimit - 8 && i < items.length - 1) {
        doc
          .moveTo(marginX, doc.y)
          .lineTo(pageWidth - marginX, doc.y)
          .lineWidth(0.4)
          .strokeColor('#E2E8F0')
          .stroke();
        doc.y += 7;
      }
    });

    // Optional Separate Answer Key + Point-wise Discussion Section (Exam Book Mode)
    if (config.separateAnswerKey) {
      doc.addPage();
      doc.rect(marginX, 42, contentWidth, 3).fill('#0D9488');
      doc.y = 51;
      drawRichPdfText('ANSWER KEY', marginX, doc.y, {
        width: contentWidth,
        fontSize: 14,
        color: '#0F172A',
        bold: true,
        align: 'center',
      });
      doc.y += 10;

      // Compact 5-column bordered Answer Key table (like competitive exam booklets)
      const cols = 5;
      const colW = contentWidth / cols;
      const rowH = 22;
      const totalRows = Math.ceil(items.length / cols);

      for (let r = 0; r < totalRows; r++) {
        ensureSpace(rowH + 4);
        const yTop = doc.y;
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const cellX = marginX + c * colW;
          doc
            .rect(cellX, yTop, colW, rowH)
            .fillAndStroke(r % 2 === 0 ? '#F8FAFC' : '#FFFFFF', '#CBD5E1');
          if (idx < items.length) {
            const q = items[idx];
            const num = getDisplayNum(q, idx, config.numberingMode);
            const cellText = cleanPdfText(`${num}. ${q.correctOption || '-'}`);
            drawRichPdfText(cellText, cellX + 4, yTop + 6, {
              width: colW - 8,
              fontSize: 9.5,
              color: '#0F172A',
              bold: true,
              align: 'center',
              lineBreak: false,
            });
          }
        }
        doc.y = yTop + rowH;
      }

      if (config.includeExplanations && items.some((q) => Boolean(q.explanation?.trim()))) {
        if (bottomLimit - doc.y < 140) {
          doc.addPage();
          doc.rect(marginX, 42, contentWidth, 3).fill('#0D9488');
          doc.y = 51;
        } else {
          doc.y += 18;
          doc.rect(marginX, doc.y, contentWidth, 2).fill('#0D9488');
          doc.y += 10;
        }
        drawRichPdfText('DISCUSSION (Point-wise Solutions)', marginX, doc.y, {
          width: contentWidth,
          fontSize: 13.5,
          color: '#0F172A',
          bold: true,
          align: 'center',
        });
        doc.y += 10;

        items.forEach((q, i) => {
          const num = getDisplayNum(q, i, config.numberingMode);
          const parsedExp = parsePointWiseExplanation(cleanPdfText(q.explanation || ''));
          const leadSuffix = parsedExp.lead || cleanPdfText(q.correctAnswerText || '');
          const headerLine = cleanPdfText(`${num}. ${q.correctOption || '-'} ${leadSuffix}`.trim());

          const headerH = measureRichPdfHeight(headerLine, {
            width: contentWidth,
            fontSize: 9.8,
            bold: true,
            lineGap: 1.8,
          });
          ensureSpace(Math.min(headerH + 16, 58));

          drawRichPdfText(headerLine, marginX, doc.y, {
            width: contentWidth,
            fontSize: 9.8,
            color: '#0F172A',
            bold: true,
            lineGap: 1.8,
          });
          doc.y += 2.5;

          for (const item of parsedExp.items) {
            if (item.kind === 'heading') {
              const headLine = item.text ? `${item.title}: ${item.text}` : `${item.title}:`;
              const hH = measureRichPdfHeight(headLine, {
                width: contentWidth - 8,
                fontSize: 9.1,
                bold: true,
                lineGap: 1.8,
              });
              ensureSpace(Math.min(hH + 4, 36));
              doc.y += 1.5;
              drawRichPdfText(headLine, marginX + 6, doc.y, {
                width: contentWidth - 8,
                fontSize: 9.1,
                color: '#0F766E',
                bold: true,
                lineGap: 1.8,
              });
              doc.y += 1.5;
              continue;
            }
            if (item.kind === 'table' && item.headers && item.rows && item.headers.length > 0) {
              const tblLeft = marginX + 6;
              const tblW = contentWidth - 8;
              const colCount = item.headers.length;
              const colW = tblW / colCount;
              const allRows = [item.headers, ...item.rows];
              doc.y += 2.5;
              for (let rIdx = 0; rIdx < allRows.length; rIdx++) {
                const row = allRows[rIdx];
                const isHeader = rIdx === 0;
                let maxCellH = 16;
                for (let cIdx = 0; cIdx < colCount; cIdx++) {
                  const cellStr = cleanPdfText(row[cIdx] || '');
                  const ch = measureRichPdfHeight(cellStr, {
                    width: Math.max(colW - 8, 24),
                    fontSize: 8.4,
                    bold: isHeader,
                    lineGap: 1.4,
                  });
                  if (ch + 7 > maxCellH) maxCellH = ch + 7;
                }
                ensureSpace(Math.min(maxCellH + 2, 54));
                const yRow = doc.y;
                for (let cIdx = 0; cIdx < colCount; cIdx++) {
                  const cellX = tblLeft + cIdx * colW;
                  const fill = isHeader ? '#E6F4F1' : rIdx % 2 === 1 ? '#FFFFFF' : '#F8FAFC';
                  doc.rect(cellX, yRow, colW, maxCellH).fillAndStroke(fill, '#CBD5E1');
                  const cellStr = cleanPdfText(row[cIdx] || '');
                  drawRichPdfText(cellStr, cellX + 4, yRow + 3.5, {
                    width: Math.max(colW - 8, 24),
                    fontSize: 8.4,
                    color: isHeader ? '#0F172A' : '#334155',
                    bold: isHeader,
                    lineGap: 1.4,
                  });
                }
                doc.y = yRow + maxCellH;
              }
              doc.y += 3;
              continue;
            }
            if (item.kind === 'diagram' && (item.imageDataUrl || item.svg)) {
              drawPdfDiagram(
                { svg: item.svg, imageDataUrl: item.imageDataUrl },
                item.caption || item.text || 'Solution Diagram',
                marginX + 6,
              );
              continue;
            }
            if (item.kind === 'numbered') {
              const markerStr = cleanPdfText(item.marker || '1');
              const markerX = marginX + 16;
              const textX = marginX + 32;
              const availW = pageWidth - marginX - textX;
              const bH = measureRichPdfHeight(item.text, {
                width: availW,
                fontSize: 9.1,
                lineGap: 1.8,
              });
              ensureSpace(bH <= 42 ? bH + 2 : 30);
              const rowY = doc.y;
              drawRichPdfText(markerStr, markerX, rowY, {
                width: 12,
                fontSize: 9.1,
                color: '#0F172A',
                bold: true,
                align: 'right',
                lineBreak: false,
              });
              drawRichPdfText(item.text, textX, rowY, {
                width: availW,
                fontSize: 9.1,
                color: '#1E293B',
                lineGap: 1.8,
              });
              doc.y += 1.5;
              continue;
            }
            const prefix =
              item.kind === 'bullet'
                ? '• '
                : item.kind === 'subpoint'
                  ? `${item.marker || '–'} `
                  : '';
            const leftX = item.kind === 'subpoint' ? marginX + 24 : marginX + 12;
            const bulletText = `${prefix}${item.text}`;
            const bH = measureRichPdfHeight(bulletText, {
              width: pageWidth - marginX - leftX,
              fontSize: 9,
              lineGap: 1.8,
            });
            ensureSpace(Math.min(bH + 2, 34));
            drawRichPdfText(bulletText, leftX, doc.y, {
              width: pageWidth - marginX - leftX,
              fontSize: 9,
              color: '#334155',
              lineGap: 1.8,
            });
            doc.y += 1.5;
          }

          doc.y += 4;
          if (doc.y < bottomLimit - 8 && i < items.length - 1) {
            doc
              .moveTo(marginX, doc.y)
              .lineTo(pageWidth - marginX, doc.y)
              .lineWidth(0.35)
              .strokeColor('#E2E8F0')
              .stroke();
            doc.y += 6;
          }
        });
      }
    }

    // Apply running header, watermark, footer, and page numbers across all buffered pages
    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    const headerStr = cleanPdfText(config.headerText || '');
    const footerStr = cleanPdfText(config.footerText || 'Exported from Earthpuls');
    const watermarkStr = cleanPdfText(config.watermarkText || '');

    for (let p = 0; p < totalPages; p++) {
      doc.switchToPage(range.start + p);
      const savedMargins = { ...doc.page.margins };
      doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };

      if (headerStr) {
        drawRichPdfText(headerStr, marginX, 18, {
          width: contentWidth * 0.68,
          fontSize: 8.5,
          color: '#64748B',
          lineBreak: false,
        });
      }
      if (watermarkStr) {
        drawRichPdfText(watermarkStr, marginX, 18, {
          width: contentWidth,
          fontSize: 8.5,
          color: '#94A3B8',
          align: 'right',
          lineBreak: false,
        });
      }

      doc
        .moveTo(marginX, pageHeight - 32)
        .lineTo(pageWidth - marginX, pageHeight - 32)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke();

      if (footerStr) {
        drawRichPdfText(footerStr, marginX, pageHeight - 23, {
          width: contentWidth * 0.72,
          fontSize: 8.5,
          color: '#64748B',
          lineBreak: false,
        });
      }
      if (config.showPageNumbers) {
        const pageLabel = `Page ${p + 1} of ${totalPages}`;
        drawRichPdfText(pageLabel, marginX, pageHeight - 23, {
          width: contentWidth,
          fontSize: 8.5,
          color: '#64748B',
          align: 'right',
          lineBreak: false,
        });
      }
      doc.page.margins = savedMargins;
    }

    doc.end();
  });
}

export async function generateExportFile(
  rawItems: ExportQuestionItem[],
  config: ExportConfig,
): Promise<{ buffer: Buffer; mimeType: string; extension: string }> {
  // Clean raw/bare LaTeX (\text{kg}\cdot\text{m}^2, 30^\circ, 11.2\text{ km/s}) into crisp Unicode across ALL formats
  const items: ExportQuestionItem[] = rawItems.map((q) => ({
    ...q,
    questionText: cleanMathForDocumentExport(q.questionText),
    options: q.options.map((o) => ({ ...o, text: cleanMathForDocumentExport(o.text) })),
    correctAnswerText: cleanMathForDocumentExport(q.correctAnswerText),
    explanation: cleanMathForDocumentExport(q.explanation),
  }));

  if (config.format === 'json') {
    const payload = {
      title: config.title,
      header: config.headerText,
      exportedAt: new Date().toISOString(),
      totalQuestions: items.length,
      questions: items.map((q, i) => {
        const extracted = extractDiagramsFromExplanation(q.explanation || '');
        return {
          number: getDisplayNum(q, i, config.numberingMode),
          question: q.questionText,
          options: q.options,
          ...(config.includeAnswers || config.separateAnswerKey
            ? { correctOption: q.correctOption, correctAnswer: q.correctAnswerText }
            : {}),
          ...(config.includeExplanations
            ? {
                explanation: extracted.textOnly,
                ...(extracted.diagrams.length > 0 ? { diagrams: extracted.diagrams } : {}),
              }
            : {}),
          subject: q.subject,
          topic: q.topic,
          difficulty: q.difficulty,
          language: q.language,
          reviewStatus: q.reviewStatus,
        };
      }),
    };
    return {
      buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf8'),
      mimeType: 'application/json; charset=utf-8',
      extension: 'json',
    };
  }

  if (config.format === 'csv') {
    const headers = [
      'Number',
      'Question',
      'Option A',
      'Option B',
      'Option C',
      'Option D',
      ...(config.includeAnswers || config.separateAnswerKey ? ['Correct Option', 'Correct Answer'] : []),
      ...(config.includeExplanations ? ['Explanation'] : []),
      'Subject',
      'Topic',
      'Difficulty',
      'Language',
      'Review Status',
    ];
    const rows = items.map((q, i) => {
      const optMap = new Map(q.options.map((o) => [o.key, o.text]));
      return [
        getDisplayNum(q, i, config.numberingMode),
        q.questionText,
        optMap.get('A') ?? '',
        optMap.get('B') ?? '',
        optMap.get('C') ?? '',
        optMap.get('D') ?? '',
        ...(config.includeAnswers || config.separateAnswerKey
          ? [q.correctOption, q.correctAnswerText]
          : []),
        ...(config.includeExplanations ? [formatExplanationForSpreadsheet(q.explanation)] : []),
        q.subject,
        q.topic,
        q.difficulty,
        q.language,
        q.reviewStatus,
      ]
        .map(escapeCsvCell)
        .join(',');
    });
    // UTF-8 BOM for proper Hindi Devanagari opening in Excel
    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    return {
      buffer: Buffer.from(csvContent, 'utf8'),
      mimeType: 'text/csv; charset=utf-8',
      extension: 'csv',
    };
  }

  if (config.format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Earthpuls';
    wb.created = new Date();

    const ws = wb.addWorksheet('Questions');
    const includeInlineAnswers = config.includeAnswers && !config.separateAnswerKey;
    const includeInlineExplanations = config.includeExplanations && !config.separateAnswerKey;

    const mainColumns: Array<{ header: string; key: string; width: number }> = [
      { header: 'Number', key: 'number', width: 10 },
      { header: 'Question', key: 'question', width: 52 },
      { header: 'Option A', key: 'optA', width: 24 },
      { header: 'Option B', key: 'optB', width: 24 },
      { header: 'Option C', key: 'optC', width: 24 },
      { header: 'Option D', key: 'optD', width: 24 },
    ];
    if (includeInlineAnswers) {
      mainColumns.push(
        { header: 'Correct Option', key: 'correctOption', width: 15 },
        { header: 'Correct Answer', key: 'correctAnswer', width: 28 },
      );
    }
    if (includeInlineExplanations) {
      mainColumns.push({ header: 'Explanation', key: 'explanation', width: 52 });
    }
    mainColumns.push(
      { header: 'Subject', key: 'subject', width: 18 },
      { header: 'Difficulty', key: 'difficulty', width: 14 },
      { header: 'Language', key: 'language', width: 14 },
    );
    ws.columns = mainColumns;
    ws.getRow(1).font = { bold: true };

    items.forEach((q, i) => {
      const optMap = new Map(q.options.map((o) => [o.key, o.text]));
      ws.addRow({
        number: getDisplayNum(q, i, config.numberingMode),
        question: q.questionText,
        optA: optMap.get('A') ?? '',
        optB: optMap.get('B') ?? '',
        optC: optMap.get('C') ?? '',
        optD: optMap.get('D') ?? '',
        ...(includeInlineAnswers
          ? { correctOption: q.correctOption, correctAnswer: q.correctAnswerText }
          : {}),
        ...(includeInlineExplanations ? { explanation: formatExplanationForSpreadsheet(q.explanation) } : {}),
        subject: q.subject,
        difficulty: q.difficulty,
        language: q.language,
      });
    });

    if (config.separateAnswerKey || config.includeAnswers) {
      const wsKey = wb.addWorksheet('Answer Key');
      const keyColumns: Array<{ header: string; key: string; width: number }> = [
        { header: 'Number', key: 'number', width: 10 },
        { header: 'Correct Option', key: 'correctOption', width: 16 },
        { header: 'Correct Answer', key: 'correctAnswer', width: 32 },
      ];
      if (config.includeExplanations) {
        keyColumns.push({ header: 'Explanation', key: 'explanation', width: 56 });
      }
      wsKey.columns = keyColumns;
      wsKey.getRow(1).font = { bold: true };
      items.forEach((q, i) => {
        wsKey.addRow({
          number: getDisplayNum(q, i, config.numberingMode),
          correctOption: q.correctOption,
          correctAnswer: q.correctAnswerText,
          ...(config.includeExplanations ? { explanation: formatExplanationForSpreadsheet(q.explanation) } : {}),
        });
      });
    }

    const out = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.from(out as ArrayBuffer),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      extension: 'xlsx',
    };
  }

  if (config.format === 'txt') {
    const lines: string[] = [];
    if (config.headerText) lines.push(config.headerText, '='.repeat(60), '');
    lines.push(config.title, '');

    items.forEach((q, i) => {
      const num = getDisplayNum(q, i, config.numberingMode);
      const qLabel = formatQuestionNumberLabel(num);
      const stemBlocks = parseQuestionStemBlocks(q.questionText);
      const firstText = stemBlocks[0]?.kind === 'text' ? stemBlocks[0].text : '';
      lines.push(firstText ? `${qLabel} ${firstText}` : qLabel);
      for (let bIdx = stemBlocks[0]?.kind === 'text' ? 1 : 0; bIdx < stemBlocks.length; bIdx++) {
        const blk = stemBlocks[bIdx];
        if (blk.kind === 'text') {
          lines.push(blk.text);
        } else if (blk.kind === 'table') {
          lines.push(`| ${blk.headers.join(' | ')} |`);
          lines.push(`| ${blk.headers.map(() => '---').join(' | ')} |`);
          for (const row of blk.rows) lines.push(`| ${row.join(' | ')} |`);
        }
      }
      lines.push('');
      for (const opt of q.options) {
        lines.push(`${opt.key}. ${opt.text}`);
      }
      if (config.includeAnswers && !config.separateAnswerKey && q.correctOption) {
        lines.push('');
        lines.push(`Answer : ${q.correctOption}`);
      }
      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        lines.push('');
        lines.push('Solution:');
        lines.push(...formatExplanationPlainLines(q.explanation, ''));
      }
      lines.push('', '-'.repeat(40), '');
    });

    if (config.separateAnswerKey) {
      lines.push('', 'ANSWER KEY', '='.repeat(40), '');
      for (let i = 0; i < items.length; i += 5) {
        const row = items
          .slice(i, i + 5)
          .map((q, offset) => `${getDisplayNum(q, i + offset, config.numberingMode)}. ${q.correctOption}`)
          .join('   |   ');
        lines.push(row);
      }

      if (config.includeExplanations && items.some((q) => Boolean(q.explanation?.trim()))) {
        lines.push('', 'DISCUSSION (Point-wise Solutions)', '='.repeat(40), '');
        items.forEach((q, i) => {
          const num = getDisplayNum(q, i, config.numberingMode);
          const parsedExp = parsePointWiseExplanation(q.explanation || '');
          const lead = parsedExp.lead || q.correctAnswerText || '';
          lines.push(`${num}. ${q.correctOption} ${lead}`.trim());
          for (const item of parsedExp.items) {
            if (item.kind === 'heading') {
              lines.push(`  ${item.title}:${item.text ? ` ${item.text}` : ''}`);
            } else if (item.kind === 'diagram') {
              lines.push(`  [चित्र / Diagram: ${item.caption || item.text || 'Solution Diagram'}]`);
            } else if (item.kind === 'table' && item.headers && item.rows) {
              lines.push(`  | ${item.headers.join(' | ')} |`);
              for (const row of item.rows) lines.push(`  | ${row.join(' | ')} |`);
            } else if (item.kind === 'bullet') {
              lines.push(`  • ${item.text}`);
            } else if (item.kind === 'numbered') {
              lines.push(`  ${item.marker || '1'} ${item.text}`);
            } else if (item.kind === 'subpoint') {
              lines.push(`    ${item.marker || '–'} ${item.text}`);
            } else {
              lines.push(`  ${item.text}`);
            }
          }
          lines.push('');
        });
      }
    }

    if (config.footerText) lines.push('', config.footerText);
    return {
      buffer: Buffer.from(lines.join('\n'), 'utf8'),
      mimeType: 'text/plain; charset=utf-8',
      extension: 'txt',
    };
  }

  if (config.format === 'md') {
    const lines: string[] = [];
    if (config.headerText) lines.push(`> ${config.headerText}`, '');
    lines.push(`# ${config.title}`, '');

    items.forEach((q, i) => {
      const num = getDisplayNum(q, i, config.numberingMode);
      const qLabel = formatQuestionNumberLabel(num);
      const stemBlocks = parseQuestionStemBlocks(q.questionText);
      const firstText = stemBlocks[0]?.kind === 'text' ? stemBlocks[0].text : '';
      lines.push(`### ${firstText ? `${qLabel} ${firstText}` : qLabel}`, '');
      for (let bIdx = stemBlocks[0]?.kind === 'text' ? 1 : 0; bIdx < stemBlocks.length; bIdx++) {
        const blk = stemBlocks[bIdx];
        if (blk.kind === 'text') {
          lines.push(blk.text);
        } else if (blk.kind === 'table') {
          lines.push(`| ${blk.headers.join(' | ')} |`);
          lines.push(`| ${blk.headers.map(() => '---').join(' | ')} |`);
          for (const row of blk.rows) lines.push(`| ${row.join(' | ')} |`);
        }
      }
      if (stemBlocks.length > 1) lines.push('');
      for (const opt of q.options) {
        lines.push(`- **${opt.key}.** ${opt.text}`);
      }
      if (config.includeAnswers && !config.separateAnswerKey && q.correctOption) {
        lines.push('', `**Answer :** ${q.correctOption}`);
      }
      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        lines.push('', '**Solution:**');
        lines.push(...formatExplanationMarkdownLines(q.explanation, ''));
      }
      lines.push('', '---', '');
    });

    if (config.separateAnswerKey) {
      lines.push('## ANSWER KEY', '');
      lines.push('| Q | Ans | Q | Ans | Q | Ans | Q | Ans | Q | Ans |');
      lines.push('|---|---|---|---|---|---|---|---|---|---|');
      for (let i = 0; i < items.length; i += 5) {
        const cells: string[] = [];
        for (let c = 0; c < 5; c++) {
          const item = items[i + c];
          if (item) {
            cells.push(getDisplayNum(item, i + c, config.numberingMode), `**${item.correctOption}**`);
          } else {
            cells.push('', '');
          }
        }
        lines.push(`| ${cells.join(' | ')} |`);
      }

      if (config.includeExplanations && items.some((q) => Boolean(q.explanation?.trim()))) {
        lines.push('', '## DISCUSSION (Point-wise Solutions)', '');
        items.forEach((q, i) => {
          const num = getDisplayNum(q, i, config.numberingMode);
          const parsedExp = parsePointWiseExplanation(q.explanation || '');
          const lead = parsedExp.lead || q.correctAnswerText || '';
          lines.push(`**${num}. ${q.correctOption}** ${lead}`.trim());
          lines.push(...formatExplanationMarkdownLines(q.explanation || '', '').filter((l) => l !== parsedExp.lead));
          lines.push('');
        });
      }
    }

    if (config.footerText) lines.push('', `*${config.footerText}*`);
    return {
      buffer: Buffer.from(lines.join('\n'), 'utf8'),
      mimeType: 'text/markdown; charset=utf-8',
      extension: 'md',
    };
  }

  if (config.format === 'html') {
    const renderExplanationHtml = (rawExp: string, omitLead = false): string => {
      const parsed = parsePointWiseExplanation(rawExp);
      const chunks: string[] = [];
      if (parsed.lead && !omitLead) {
        chunks.push(`<p class="exp-lead">${escapeHtml(parsed.lead)}</p>`);
      }

      let bulletBuffer: string[] = [];
      const flushBullets = () => {
        if (bulletBuffer.length > 0) {
          chunks.push(`<ul class="exp-points">${bulletBuffer.join('')}</ul>`);
          bulletBuffer = [];
        }
      };

      for (const it of parsed.items) {
        if (it.kind === 'heading') {
          flushBullets();
          chunks.push(
            `<p class="exp-heading"><strong>${escapeHtml(it.title || '')}:</strong>${it.text ? ` ${escapeHtml(it.text)}` : ''}</p>`,
          );
        } else if (it.kind === 'table' && it.headers && it.rows) {
          flushBullets();
          const thead = `<thead><tr>${it.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
          const tbody = `<tbody>${it.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
          chunks.push(`<table class="exp-table">${thead}${tbody}</table>`);
        } else if (it.kind === 'diagram' && (it.imageDataUrl || it.svg)) {
          flushBullets();
          const mediaHtml = it.imageDataUrl
            ? `<img src="${escapeHtml(it.imageDataUrl)}" alt="${escapeHtml(it.caption || it.text || 'Solution Illustration')}" />`
            : it.svg || '';
          chunks.push(
            `<figure class="exp-diagram">${mediaHtml}<figcaption>चित्र / Figure: ${escapeHtml(it.caption || it.text || 'Solution Diagram')}</figcaption></figure>`,
          );
        } else if (it.kind === 'numbered') {
          bulletBuffer.push(
            `<li class="numbered-point"><strong class="num-marker">${escapeHtml(it.marker || '')}</strong><span>${escapeHtml(it.text)}</span></li>`,
          );
        } else if (it.kind === 'subpoint') {
          bulletBuffer.push(
            `<li class="subpoint"><strong>${escapeHtml(it.marker || '–')}</strong> ${escapeHtml(it.text)}</li>`,
          );
        } else if (it.kind === 'step') {
          bulletBuffer.push(`<li class="step">${escapeHtml(it.text)}</li>`);
        } else {
          bulletBuffer.push(`<li>${escapeHtml(it.text)}</li>`);
        }
      }
      flushBullets();
      return chunks.join('');
    };

    const renderStemHtml = (num: string, rawText: string): string => {
      const qLabel = formatQuestionNumberLabel(num);
      const blocks = parseQuestionStemBlocks(rawText);
      if (blocks.length === 0) return `<h3>${escapeHtml(qLabel)}</h3>`;
      const parts: string[] = [];
      let numbered = false;
      for (const blk of blocks) {
        if (blk.kind === 'text') {
          if (!numbered) {
            parts.push(`<h3>${escapeHtml(qLabel)} ${escapeHtml(blk.text)}</h3>`);
            numbered = true;
          } else {
            parts.push(`<p class="stem-line">${escapeHtml(blk.text)}</p>`);
          }
        } else {
          if (!numbered) {
            parts.push(`<h3>${escapeHtml(qLabel)}</h3>`);
            numbered = true;
          }
          const thead = `<thead><tr>${blk.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`;
          const tbody = `<tbody>${blk.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
          parts.push(`<table class="exp-table stem-table">${thead}${tbody}</table>`);
        }
      }
      return parts.join('');
    };

    const bodyQuestions = items
      .map((q, i) => {
        const num = getDisplayNum(q, i, config.numberingMode);
        const optsHtml = q.options
          .map((o) => `<li><strong>${escapeHtml(o.key)}.</strong> ${escapeHtml(o.text)}</li>`)
          .join('');
        const ansHtml =
          config.includeAnswers && !config.separateAnswerKey && q.correctOption
            ? `<p class="answer"><strong>Answer :</strong> ${escapeHtml(q.correctOption)}</p>`
            : '';
        const expHtml =
          config.includeExplanations && !config.separateAnswerKey && q.explanation
            ? `<div class="explanation"><div class="exp-title">Solution:</div>${renderExplanationHtml(q.explanation)}</div>`
            : '';
        return `<article class="mcq">${renderStemHtml(num, q.questionText)}<ul class="options">${optsHtml}</ul>${ansHtml}${expHtml}</article>`;
      })
      .join('');

    let keySection = '';
    if (config.separateAnswerKey) {
      const gridCells = items
        .map(
          (q, i) =>
            `<div class="key-cell"><strong>${escapeHtml(getDisplayNum(q, i, config.numberingMode))}.</strong> ${escapeHtml(q.correctOption)}</div>`,
        )
        .join('');
      const discussionHtml =
        config.includeExplanations && items.some((q) => Boolean(q.explanation?.trim()))
          ? `<section class="discussion"><h2>DISCUSSION (Point-wise Solutions)</h2>${items
              .map((q, i) => {
                const num = getDisplayNum(q, i, config.numberingMode);
                const parsed = parsePointWiseExplanation(q.explanation || '');
                const lead = parsed.lead || q.correctAnswerText || '';
                return `<div class="disc-item"><p class="disc-head"><strong>${escapeHtml(num)}. ${escapeHtml(q.correctOption)}</strong> ${escapeHtml(lead)}</p>${renderExplanationHtml(q.explanation || '', true)}</div>`;
              })
              .join('')}</section>`
          : '';
      keySection = `<section class="answer-key"><h2>ANSWER KEY</h2><div class="key-grid">${gridCells}</div></section>${discussionHtml}`;
    }

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(config.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" rel="stylesheet" />
<style>
  body { font-family: 'Plus Jakarta Sans', 'Noto Sans Devanagari', sans-serif; color: #0f172a; max-width: 820px; margin: 40px auto; padding: 0 24px; line-height: 1.65; }
  header { border-bottom: 2px solid #0d9488; padding-bottom: 12px; margin-bottom: 28px; display: flex; justify-content: space-between; align-items: baseline; }
  h1 { margin: 0; font-size: 22px; }
  h2 { font-size: 17px; text-align: center; border-bottom: 2px solid #0d9488; padding-bottom: 6px; margin: 32px 0 16px; }
  .header-note { font-size: 12px; color: #475569; }
  .mcq { margin-bottom: 24px; padding-bottom: 18px; border-bottom: 1px solid #e2e8f0; }
  .mcq h3 { font-size: 16px; margin: 0 0 10px; white-space: pre-line; }
  ul.options { list-style: none; padding: 0; margin: 0 0 10px; display: grid; grid-template-columns: 1fr; gap: 5px; }
  .answer { color: #0f766e; margin: 8px 0 6px; font-size: 14px; }
  .explanation { background: #f8fafc; border-left: 3px solid #0d9488; border-top: 1px solid #e2e8f0; border-right: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; padding: 10px 14px; border-radius: 6px; font-size: 14px; color: #334155; }
  .exp-title { font-weight: 700; color: #0f172a; margin-bottom: 4px; font-size: 13px; }
  .exp-lead { margin: 0 0 6px; color: #0f172a; }
  .exp-heading { margin: 8px 0 4px; color: #1e293b; }
  .exp-heading strong { color: #0f766e; }
  ul.exp-points { margin: 4px 0 6px; padding-left: 20px; list-style: disc; }
  ul.exp-points li { margin-bottom: 4px; }
  ul.exp-points li.subpoint { list-style: none; margin-left: 14px; }
  ul.exp-points li.numbered-point { list-style: none; margin-left: 6px; display: flex; align-items: flex-start; gap: 8px; }
  ul.exp-points li.numbered-point .num-marker { color: #0f172a; min-width: 16px; text-align: right; flex-shrink: 0; }
  ul.exp-points li.step { list-style: none; font-family: inherit; }
  table.exp-table { width: 100%; border-collapse: collapse; margin: 8px 0 10px; font-size: 13px; }
  table.exp-table th, table.exp-table td { border: 1px solid #cbd5e1; padding: 6px 10px; text-align: left; }
  table.exp-table th { background: #e6f4f1; color: #0f172a; font-weight: 700; }
  table.exp-table tr:nth-child(even) td { background: #f8fafc; }
  figure.exp-diagram { margin: 10px 0 12px; padding: 10px; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; text-align: center; }
  figure.exp-diagram svg, figure.exp-diagram img { max-width: 100%; max-height: 360px; height: auto; display: block; margin: 0 auto; border-radius: 6px; }
  figure.exp-diagram figcaption { margin-top: 6px; font-size: 12px; color: #475569; font-style: italic; }
  .key-grid { display: grid; grid-template-columns: repeat(5, 1fr); border: 1px solid #cbd5e1; }
  .key-cell { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: center; font-size: 13px; }
  .disc-item { padding: 10px 0; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
  .disc-head { margin: 0 0 6px; color: #0f172a; }
  footer { margin-top: 40px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(config.title)}</h1>
    <span class="header-note">${escapeHtml(config.headerText)}</span>
  </header>
  ${bodyQuestions}
  ${keySection}
  <footer>${escapeHtml(config.footerText || 'Exported from Earthpuls')}</footer>
</body>
</html>`;
    return {
      buffer: Buffer.from(html, 'utf8'),
      mimeType: 'text/html; charset=utf-8',
      extension: 'html',
    };
  }

  if (config.format === 'docx') {
    // Splits every text string into script-homogeneous Word runs with native superScript/subScript
    // so mixed Hindi + kg·m², 10⁻³, H₂O, 30° NEVER render as missing-glyph square boxes (□) in Word/Docs.
    const makeRuns = (
      text: string,
      opts?: { bold?: boolean; italics?: boolean; color?: string; size?: number },
    ): TextRun[] => {
      const segments = splitTextForWordRuns(text);
      if (segments.length === 0) return [];
      return segments.map(
        (seg) =>
          new TextRun({
            text: seg.text,
            font: seg.script === 'deva' ? 'Noto Sans Devanagari' : 'Calibri',
            bold: opts?.bold,
            italics: opts?.italics,
            color: opts?.color,
            size: opts?.size ?? 22,
            ...(seg.superScript ? { superScript: true } : {}),
            ...(seg.subScript ? { subScript: true } : {}),
          }),
      );
    };

    const buildPointWiseParagraphs = (
      rawExplanation: string,
      opts: { shaded?: boolean; omitLead?: boolean } = {},
    ): Array<Paragraph | Table> => {
      const cleaned = cleanPdfText(rawExplanation);
      const parsed = parsePointWiseExplanation(cleaned);
      const out: Array<Paragraph | Table> = [];

      const boxStyle = opts.shaded
        ? {
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
            border: {
              left: { style: BorderStyle.SINGLE, size: 12, color: '0D9488', space: 8 },
            },
          }
        : {};

      if (parsed.lead && !opts.omitLead) {
        out.push(
          new Paragraph({
            ...boxStyle,
            children: makeRuns(parsed.lead, { size: 21, color: '1E293B' }),
            indent: { left: opts.shaded ? 160 : 220 },
            spacing: { before: 40, after: 70, line: 276 },
          }),
        );
      }

      for (const item of parsed.items) {
        if (item.kind === 'heading') {
          const runs: TextRun[] = [
            ...makeRuns(`${item.title || ''}:`, { bold: true, color: '0F766E', size: 21 }),
          ];
          if (item.text) {
            runs.push(...makeRuns(` ${item.text}`, { size: 20, color: '1E293B' }));
          }
          out.push(
            new Paragraph({
              ...boxStyle,
              children: runs,
              indent: { left: opts.shaded ? 160 : 200 },
              keepNext: !item.text,
              spacing: { before: 95, after: 45, line: 276 },
            }),
          );
        } else if (item.kind === 'table' && item.headers && item.rows && item.headers.length > 0) {
          const colPct = Math.floor(100 / item.headers.length);
          const headerRow = new TableRow({
            tableHeader: true,
            children: item.headers.map(
              (h) =>
                new TableCell({
                  width: { size: colPct, type: WidthType.PERCENTAGE },
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'E6F4F1' },
                  margins: { top: 70, bottom: 70, left: 100, right: 100 },
                  children: [
                    new Paragraph({
                      children: makeRuns(h, { bold: true, size: 19, color: '0F172A' }),
                    }),
                  ],
                }),
            ),
          });
          const bodyRows = item.rows.map(
            (row, rIdx) =>
              new TableRow({
                children: row.map(
                  (cell) =>
                    new TableCell({
                      width: { size: colPct, type: WidthType.PERCENTAGE },
                      shading: {
                        type: ShadingType.CLEAR,
                        color: 'auto',
                        fill: rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF',
                      },
                      margins: { top: 60, bottom: 60, left: 100, right: 100 },
                      children: [
                        new Paragraph({
                          children: makeRuns(cell, { size: 19, color: '334155' }),
                        }),
                      ],
                    }),
                ),
              }),
          );
          out.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                left: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                right: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              },
              rows: [headerRow, ...bodyRows],
            }),
          );
          out.push(new Paragraph({ spacing: { after: 60 } }));
        } else if (item.kind === 'diagram' && (item.imageDataUrl || item.svg)) {
          const rendered = renderVisualToRaster({ svg: item.svg, imageDataUrl: item.imageDataUrl }, 960);
          if (rendered) {
            let width = Math.min(460, Math.round(rendered.width * (rendered.width > 600 ? 0.5 : 1)));
            if (width < 180) width = Math.min(420, rendered.width * 2);
            let height = Math.round((rendered.height / Math.max(rendered.width, 1)) * width);
            if (height > 270) {
              height = 270;
              width = Math.round((rendered.width / Math.max(rendered.height, 1)) * height);
            }
            out.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new ImageRun({
                    data: rendered.buffer,
                    transformation: { width, height },
                    type: rendered.docType,
                  }),
                ],
                keepNext: true,
                spacing: { before: 100, after: 40 },
              }),
            );
            out.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: makeRuns(
                  `चित्र / Figure: ${item.caption || item.text || 'Solution Diagram'}`,
                  { italics: true, size: 18, color: '475569' },
                ),
                spacing: { before: 0, after: 100 },
              }),
            );
          }
        } else if (item.kind === 'bullet') {
          out.push(
            new Paragraph({
              ...boxStyle,
              children: [
                ...makeRuns('• ', { bold: true, color: '0D9488', size: 21 }),
                ...makeRuns(item.text, { size: 20, color: '334155' }),
              ],
              indent: { left: opts.shaded ? 380 : 420, hanging: 180 },
              spacing: { before: 20, after: 55, line: 276 },
            }),
          );
        } else if (item.kind === 'numbered') {
          out.push(
            new Paragraph({
              ...boxStyle,
              children: [
                ...makeRuns(`${item.marker || '1'} `, { bold: true, color: '0F172A', size: 21 }),
                ...makeRuns(item.text, { size: 20, color: '1E293B' }),
              ],
              indent: { left: opts.shaded ? 520 : 540, hanging: 220 },
              spacing: { before: 24, after: 60, line: 276 },
            }),
          );
        } else if (item.kind === 'subpoint') {
          out.push(
            new Paragraph({
              ...boxStyle,
              children: [
                ...makeRuns(`${item.marker || '–'} `, { bold: true, color: '0F172A', size: 20 }),
                ...makeRuns(item.text, { size: 20, color: '334155' }),
              ],
              indent: { left: opts.shaded ? 620 : 660, hanging: 240 },
              spacing: { before: 15, after: 45, line: 276 },
            }),
          );
        } else if (item.kind === 'step') {
          out.push(
            new Paragraph({
              ...boxStyle,
              children: makeRuns(item.text, { size: 20, color: '1E293B' }),
              indent: { left: opts.shaded ? 300 : 340 },
              spacing: { before: 20, after: 45, line: 276 },
            }),
          );
        } else {
          out.push(
            new Paragraph({
              ...boxStyle,
              children: makeRuns(item.text, { size: 20, color: '334155' }),
              indent: { left: opts.shaded ? 200 : 240 },
              spacing: { before: 20, after: 50, line: 276 },
            }),
          );
        }
      }

      return out;
    };

    const children: Array<Paragraph | Table> = [];

    // Document Title Banner
    const cleanTitle = cleanPdfText(config.title || 'Practice Question Set');
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: makeRuns(cleanTitle, { bold: true, size: 32, color: '0F172A' }),
        spacing: { before: 0, after: 80 },
      }),
    );

    const subtitleParts = [
      `${items.length} Questions`,
      config.separateAnswerKey
        ? config.includeExplanations
          ? 'Answer Key + Point-wise Discussion'
          : 'Separate Answer Key'
        : config.includeExplanations
          ? 'With Answers & Point-wise Solutions'
          : config.includeAnswers
            ? 'With Answers'
            : 'Question Paper',
    ];
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: makeRuns(subtitleParts.join('  •  '), { size: 19, color: '475569' }),
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 12, color: '0D9488', space: 8 },
        },
        spacing: { after: 240 },
      }),
    );

    // Part 1: Questions
    items.forEach((q, i) => {
      const num = getDisplayNum(q, i, config.numberingMode);
      const stemBlocks = parseQuestionStemBlocks(cleanPdfText(q.questionText));
      const firstBlock = stemBlocks[0];
      const hasLeadText = firstBlock?.kind === 'text';

      const qLabel = formatQuestionNumberLabel(num);
      children.push(
        new Paragraph({
          children: [
            ...makeRuns(`${qLabel} `, { bold: true, size: 23, color: '0F172A' }),
            ...(hasLeadText ? makeRuns(firstBlock.text, { bold: true, size: 22, color: '0F172A' }) : []),
          ],
          keepNext: true,
          spacing: { before: 180, after: stemBlocks.length > 1 ? 60 : 90, line: 276 },
        }),
      );

      for (let bIdx = hasLeadText ? 1 : 0; bIdx < stemBlocks.length; bIdx++) {
        const blk = stemBlocks[bIdx];
        if (blk.kind === 'table' && blk.headers.length > 0) {
          const colPct = Math.floor(100 / blk.headers.length);
          const headerRow = new TableRow({
            tableHeader: true,
            children: blk.headers.map(
              (h) =>
                new TableCell({
                  width: { size: colPct, type: WidthType.PERCENTAGE },
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'E6F4F1' },
                  margins: { top: 70, bottom: 70, left: 110, right: 110 },
                  children: [
                    new Paragraph({
                      children: makeRuns(h, { bold: true, size: 20, color: '0F172A' }),
                    }),
                  ],
                }),
            ),
          });
          const bodyRows = blk.rows.map(
            (row, rIdx) =>
              new TableRow({
                children: row.map(
                  (cell) =>
                    new TableCell({
                      width: { size: colPct, type: WidthType.PERCENTAGE },
                      shading: {
                        type: ShadingType.CLEAR,
                        color: 'auto',
                        fill: rIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF',
                      },
                      margins: { top: 65, bottom: 65, left: 110, right: 110 },
                      children: [
                        new Paragraph({
                          children: makeRuns(cell, { size: 20, color: '1E293B' }),
                        }),
                      ],
                    }),
                ),
              }),
          );
          children.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                left: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                right: { style: BorderStyle.SINGLE, size: 4, color: '94A3B8' },
                insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              },
              rows: [headerRow, ...bodyRows],
            }),
          );
          children.push(new Paragraph({ keepNext: true, spacing: { after: 60 } }));
        } else if (blk.kind === 'text') {
          children.push(
            new Paragraph({
              children: makeRuns(blk.text, { bold: true, size: 21, color: '0F172A' }),
              indent: { left: 240 },
              keepNext: true,
              spacing: { after: bIdx === stemBlocks.length - 1 ? 85 : 40, line: 276 },
            }),
          );
        }
      }

      for (const opt of q.options) {
        const optText = cleanPdfText(opt.text);
        const isCorrectInline =
          config.includeAnswers && !config.separateAnswerKey && opt.key === q.correctOption;
        children.push(
          new Paragraph({
            children: [
              ...makeRuns(`${opt.key}. `, {
                bold: true,
                size: 21,
                color: isCorrectInline ? '0F766E' : '0F172A',
              }),
              ...makeRuns(optText, {
                bold: isCorrectInline,
                size: 21,
                color: isCorrectInline ? '0F766E' : '1E293B',
              }),
            ],
            indent: { left: 360, hanging: 240 },
            spacing: { after: 55, line: 264 },
          }),
        );
      }

      // Inline Mode: Answer + Shaded Point-wise Discussion right below each question
      if (config.includeAnswers && !config.separateAnswerKey && q.correctOption) {
        children.push(
          new Paragraph({
            children: [
              ...makeRuns('Answer : ', { bold: true, color: '0F766E', size: 21 }),
              ...makeRuns(`${q.correctOption}`, { bold: true, color: '0D9488', size: 21 }),
            ],
            spacing: { before: 90, after: 50 },
          }),
        );
      }

      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        children.push(
          new Paragraph({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
            border: {
              left: { style: BorderStyle.SINGLE, size: 12, color: '0D9488', space: 8 },
            },
            children: makeRuns('Solution:', { bold: true, color: '0F172A', size: 21 }),
            indent: { left: 160 },
            keepNext: true,
            spacing: { before: 40, after: 40 },
          }),
        );
        children.push(...buildPointWiseParagraphs(q.explanation, { shaded: true }));
      }

      // Subtle divider between questions
      if (i < items.length - 1) {
        children.push(
          new Paragraph({
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0', space: 6 },
            },
            spacing: { before: 60, after: 80 },
          }),
        );
      }
    });

    // Part 2 & Part 3 (Exam Book Mode — matching Platform competitive exam booklet)
    if (config.separateAnswerKey) {
      // Page break → Bordered 5-Column ANSWER KEY Table
      children.push(new Paragraph({ children: [new PageBreak()] }));
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: makeRuns('ANSWER KEY', { bold: true, size: 28, color: '0F172A' }),
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 12, color: '0D9488', space: 6 },
          },
          spacing: { before: 40, after: 200 },
        }),
      );

      const cols = 5;
      const totalRows = Math.ceil(items.length / cols);
      const tableRows: TableRow[] = [];

      for (let r = 0; r < totalRows; r++) {
        const cells: TableCell[] = [];
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const q = items[idx];
          const cellText = q
            ? `${getDisplayNum(q, idx, config.numberingMode)}. ${q.correctOption || '-'}`
            : '';
          cells.push(
            new TableCell({
              width: { size: 20, type: WidthType.PERCENTAGE },
              shading: {
                type: ShadingType.CLEAR,
                color: 'auto',
                fill: r % 2 === 0 ? 'F8FAFC' : 'FFFFFF',
              },
              margins: { top: 80, bottom: 80, left: 100, right: 100 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: makeRuns(cellText, { bold: true, size: 20, color: '0F172A' }),
                }),
              ],
            }),
          );
        }
        tableRows.push(new TableRow({ children: cells }));
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
            bottom: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
            left: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
            right: { style: BorderStyle.SINGLE, size: 6, color: '94A3B8' },
            insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
          },
          rows: tableRows,
        }),
      );

      // Page break → DISCUSSION (Point-wise Solutions)
      if (config.includeExplanations && items.some((q) => Boolean(q.explanation?.trim()))) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              ...makeRuns('DISCUSSION', { bold: true, size: 28, color: '0F172A' }),
              ...makeRuns('  (Point-wise Solutions)', { bold: true, size: 22, color: '0D9488' }),
            ],
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 12, color: '0D9488', space: 6 },
            },
            spacing: { before: 40, after: 200 },
          }),
        );

        items.forEach((q, i) => {
          const num = getDisplayNum(q, i, config.numberingMode);
          const cleanedExp = cleanPdfText(q.explanation || '');
          const parsedExp = parsePointWiseExplanation(cleanedExp);
          const leadText = parsedExp.lead || cleanPdfText(q.correctAnswerText || '');

          children.push(
            new Paragraph({
              children: [
                ...makeRuns(`${num}. ${q.correctOption || '-'} `, {
                  bold: true,
                  size: 22,
                  color: '0F766E',
                }),
                ...(leadText ? makeRuns(leadText, { bold: true, size: 21, color: '0F172A' }) : []),
              ],
              keepNext: parsedExp.items.length > 0,
              spacing: { before: 150, after: 60, line: 276 },
            }),
          );

          if (parsedExp.items.length > 0) {
            children.push(...buildPointWiseParagraphs(cleanedExp, { shaded: false, omitLead: true }));
          }

          if (i < items.length - 1) {
            children.push(
              new Paragraph({
                border: {
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0', space: 4 },
                },
                spacing: { before: 40, after: 60 },
              }),
            );
          }
        });
      }
    }

    const headerParts = [config.headerText, config.watermarkText]
      .map((s) => cleanPdfText(s || ''))
      .filter(Boolean);
    const footerLabel = cleanPdfText(config.footerText || 'Exported from Earthpuls');

    const footerRuns: TextRun[] = [...makeRuns(footerLabel, { size: 17, color: '64748B' })];
    if (config.showPageNumbers) {
      footerRuns.push(
        ...makeRuns('   |   Page ', { size: 17, color: '64748B' }),
        new TextRun({ children: [PageNumber.CURRENT], font: 'Calibri', size: 17, color: '64748B' }),
        ...makeRuns(' of ', { size: 17, color: '64748B' }),
        new TextRun({ children: [PageNumber.TOTAL_PAGES], font: 'Calibri', size: 17, color: '64748B' }),
      );
    }

    const doc = new Document({
      sections: [
        {
          properties: {
            page: {
              margin: {
                top: 1008,
                bottom: 1008,
                left: 1008,
                right: 1008,
              },
            },
          },
          headers:
            headerParts.length > 0
              ? {
                  default: new Header({
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.RIGHT,
                        children: makeRuns(headerParts.join('  •  '), { size: 17, color: '64748B' }),
                        border: {
                          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0', space: 4 },
                        },
                      }),
                    ],
                  }),
                }
              : undefined,
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: footerRuns,
                  border: {
                    top: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0', space: 4 },
                  },
                }),
              ],
            }),
          },
          children,
        },
      ],
    });
    const buffer = await Packer.toBuffer(doc);
    return {
      buffer,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      extension: 'docx',
    };
  }

  // Fast Unicode PDF Export via PDFKit + NotoSansDevanagari / NotoSans
  const buffer = await generateFastUnicodePdf(items, config);
  return {
    buffer,
    mimeType: 'application/pdf',
    extension: 'pdf',
  };
}
