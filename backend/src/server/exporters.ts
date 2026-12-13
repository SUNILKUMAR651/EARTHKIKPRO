import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEVA_REGEX = /[\u0900-\u097F]/;

let cachedDevaFont: Buffer | null = null;
let cachedLatinFont: Buffer | null = null;

function loadPdfFonts(): { deva: Buffer | null; latin: Buffer | null } {
  if (cachedDevaFont && cachedLatinFont) {
    return { deva: cachedDevaFont, latin: cachedLatinFont };
  }
  const candidates = [
    path.resolve(__dirname, '../assets/fonts'),
    path.resolve(process.cwd(), 'backend/src/assets/fonts'),
    path.resolve(process.cwd(), 'src/assets/fonts'),
  ];
  for (const dir of candidates) {
    const devaPath = path.join(dir, 'NotoSansDevanagari.ttf');
    const latinPath = path.join(dir, 'NotoSans.ttf');
    if (!cachedDevaFont && fs.existsSync(devaPath)) {
      cachedDevaFont = fs.readFileSync(devaPath);
    }
    if (!cachedLatinFont && fs.existsSync(latinPath)) {
      cachedLatinFont = fs.readFileSync(latinPath);
    }
  }
  return { deva: cachedDevaFont, latin: cachedLatinFont };
}

function cleanPdfText(input: string): string {
  return String(input ?? '')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '($1/$2)')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\pi/g, 'π')
    .replace(/\\degree|\^\\circ/g, '°')
    .replace(/\r\n/g, '\n')
    .trim();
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

async function generateFastUnicodePdf(
  items: ExportQuestionItem[],
  config: ExportConfig,
): Promise<Buffer> {
  const fonts = loadPdfFonts();

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 58, bottom: 54, left: 46, right: 46 },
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
    if (fonts.deva) doc.registerFont('NotoDeva', fonts.deva);
    if (fonts.latin) doc.registerFont('NotoLatin', fonts.latin);

    const pickFont = (text: string, bold = false): string => {
      if (DEVA_REGEX.test(text) && hasDevaFont) return 'NotoDeva';
      if (hasLatinFont) return 'NotoLatin';
      return bold ? 'Helvetica-Bold' : 'Helvetica';
    };

    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const contentWidth = pageWidth - 92;

    const ensureSpace = (minHeight: number) => {
      if (doc.y + minHeight > pageHeight - 62) {
        doc.addPage();
      }
    };

    // Title Banner
    const titleText = cleanPdfText(config.title || 'Practice Question Set');
    doc.rect(46, 54, contentWidth, 3).fill('#0D9488');
    doc.y = 66;

    doc
      .font(pickFont(titleText, true))
      .fontSize(16)
      .fillColor('#0F172A')
      .text(titleText, 46, doc.y, { width: contentWidth });

    const subtitle = `${items.length} Questions${config.includeAnswers && !config.separateAnswerKey ? '  •  With Answers' : ''}${config.includeExplanations && !config.separateAnswerKey ? ' & Explanations' : ''}${config.separateAnswerKey ? '  •  Separate Answer Key' : ''}`;
    doc
      .font(pickFont(subtitle))
      .fontSize(9)
      .fillColor('#64748B')
      .text(subtitle, 46, doc.y + 3, { width: contentWidth });

    doc.moveTo(46, doc.y + 8).lineTo(pageWidth - 46, doc.y + 8).lineWidth(0.6).strokeColor('#CBD5E1').stroke();
    doc.y += 18;

    // Questions Loop
    items.forEach((q, i) => {
      const num = getDisplayNum(q, i, config.numberingMode);
      const qLine = cleanPdfText(`${num}. ${q.questionText}`);

      doc.font(pickFont(qLine, true)).fontSize(10.5);
      const qHeight = doc.heightOfString(qLine, { width: contentWidth, lineGap: 2.5 });
      ensureSpace(Math.min(qHeight + 68, 160));

      doc
        .fillColor('#0F172A')
        .text(qLine, 46, doc.y, { width: contentWidth, lineGap: 2.5 });
      doc.y += 5;

      // Options
      for (const opt of q.options) {
        const optLine = cleanPdfText(`(${opt.key}) ${opt.text}`);
        const isCorrectInline =
          config.includeAnswers && !config.separateAnswerKey && opt.key === q.correctOption;

        doc.font(pickFont(optLine)).fontSize(9.8);
        const optH = doc.heightOfString(optLine, { width: contentWidth - 18, lineGap: 2 });
        ensureSpace(optH + 6);

        doc
          .fillColor(isCorrectInline ? '#0F766E' : '#334155')
          .text(optLine, 60, doc.y, { width: contentWidth - 18, lineGap: 2 });
        doc.y += 2.5;
      }

      // Inline Answer
      if (config.includeAnswers && !config.separateAnswerKey && q.correctOption) {
        const ansLine = cleanPdfText(
          `Answer: (${q.correctOption}) ${q.correctAnswerText || ''}`.trim(),
        );
        doc.font(pickFont(ansLine, true)).fontSize(9.8);
        const ansH = doc.heightOfString(ansLine, { width: contentWidth - 12, lineGap: 2 });
        ensureSpace(ansH + 10);

        doc.y += 3;
        doc
          .fillColor('#0D9488')
          .text(ansLine, 46, doc.y, { width: contentWidth, lineGap: 2 });
      }

      // Inline Explanation box
      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        const expText = cleanPdfText(`Explanation: ${q.explanation}`);
        doc.font(pickFont(expText)).fontSize(9.2);
        const expH = doc.heightOfString(expText, { width: contentWidth - 20, lineGap: 2.2 });
        ensureSpace(Math.min(expH + 18, 180));

        const boxTop = doc.y + 4;
        if (boxTop + expH + 12 <= pageHeight - 58) {
          doc
            .roundedRect(46, boxTop, contentWidth, expH + 12, 4)
            .fillAndStroke('#F8FAFC', '#E2E8F0');
          doc
            .fillColor('#334155')
            .text(expText, 56, boxTop + 6, { width: contentWidth - 20, lineGap: 2.2 });
          doc.y = boxTop + expH + 16;
        } else {
          doc.y += 4;
          doc
            .fillColor('#334155')
            .text(expText, 54, doc.y, { width: contentWidth - 12, lineGap: 2.2 });
          doc.y += 6;
        }
      }

      // Subtle divider between MCQs
      doc.y += 6;
      if (doc.y < pageHeight - 66 && i < items.length - 1) {
        doc
          .moveTo(46, doc.y)
          .lineTo(pageWidth - 46, doc.y)
          .lineWidth(0.4)
          .strokeColor('#E2E8F0')
          .stroke();
        doc.y += 10;
      }
    });

    // Optional Separate Answer Key Section
    if (config.separateAnswerKey) {
      doc.addPage();
      doc.rect(46, 54, contentWidth, 3).fill('#0D9488');
      doc.y = 66;
      doc
        .font(pickFont('Answer Key', true))
        .fontSize(14)
        .fillColor('#0F172A')
        .text('Answer Key', 46, doc.y, { width: contentWidth });
      doc.y += 10;

      items.forEach((q, i) => {
        const num = getDisplayNum(q, i, config.numberingMode);
        const line = cleanPdfText(`${num}. (${q.correctOption}) ${q.correctAnswerText || ''}`.trim());
        doc.font(pickFont(line, true)).fontSize(10);
        const lineH = doc.heightOfString(line, { width: contentWidth, lineGap: 2 });
        ensureSpace(lineH + 14);

        doc.fillColor('#0F172A').text(line, 46, doc.y, { width: contentWidth, lineGap: 2 });

        if (config.includeExplanations && q.explanation) {
          const exp = cleanPdfText(q.explanation);
          doc.font(pickFont(exp)).fontSize(9);
          const expH = doc.heightOfString(exp, { width: contentWidth - 14, lineGap: 2 });
          ensureSpace(Math.min(expH + 10, 120));
          doc.fillColor('#475569').text(exp, 60, doc.y + 2, { width: contentWidth - 14, lineGap: 2 });
        }
        doc.y += 6;
      });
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
        doc
          .font(pickFont(headerStr))
          .fontSize(8.5)
          .fillColor('#64748B')
          .text(headerStr, 46, 24, { width: contentWidth * 0.68, lineBreak: false });
      }
      if (watermarkStr) {
        doc
          .font(pickFont(watermarkStr))
          .fontSize(8.5)
          .fillColor('#94A3B8')
          .text(watermarkStr, 46, 24, { width: contentWidth, align: 'right', lineBreak: false });
      }

      doc
        .moveTo(46, pageHeight - 40)
        .lineTo(pageWidth - 46, pageHeight - 40)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke();

      if (footerStr) {
        doc
          .font(pickFont(footerStr))
          .fontSize(8.5)
          .fillColor('#64748B')
          .text(footerStr, 46, pageHeight - 31, { width: contentWidth * 0.72, lineBreak: false });
      }
      if (config.showPageNumbers) {
        const pageLabel = `Page ${p + 1} of ${totalPages}`;
        doc
          .font(pickFont(pageLabel))
          .fontSize(8.5)
          .fillColor('#64748B')
          .text(pageLabel, 46, pageHeight - 31, {
            width: contentWidth,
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
  items: ExportQuestionItem[],
  config: ExportConfig,
): Promise<{ buffer: Buffer; mimeType: string; extension: string }> {
  if (config.format === 'json') {
    const payload = {
      title: config.title,
      header: config.headerText,
      exportedAt: new Date().toISOString(),
      totalQuestions: items.length,
      questions: items.map((q, i) => ({
        number: getDisplayNum(q, i, config.numberingMode),
        question: q.questionText,
        options: q.options,
        ...(config.includeAnswers || config.separateAnswerKey
          ? { correctOption: q.correctOption, correctAnswer: q.correctAnswerText }
          : {}),
        ...(config.includeExplanations ? { explanation: q.explanation } : {}),
        subject: q.subject,
        topic: q.topic,
        difficulty: q.difficulty,
        language: q.language,
        reviewStatus: q.reviewStatus,
      })),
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
        ...(config.includeExplanations ? [q.explanation] : []),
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
        ...(includeInlineExplanations ? { explanation: q.explanation } : {}),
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
          ...(config.includeExplanations ? { explanation: q.explanation } : {}),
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
      lines.push(`${num}. ${q.questionText}`);
      lines.push('');
      for (const opt of q.options) {
        lines.push(`(${opt.key}) ${opt.text}`);
      }
      if (config.includeAnswers && !config.separateAnswerKey) {
        lines.push('');
        lines.push(`Correct Answer: (${q.correctOption}) ${q.correctAnswerText}`);
      }
      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        lines.push('');
        lines.push('Explanation:');
        lines.push(q.explanation);
      }
      lines.push('', '-'.repeat(40), '');
    });

    if (config.separateAnswerKey) {
      lines.push('', 'ANSWER KEY', '='.repeat(40), '');
      items.forEach((q, i) => {
        const num = getDisplayNum(q, i, config.numberingMode);
        lines.push(`${num}. (${q.correctOption}) ${q.correctAnswerText}`);
        if (config.includeExplanations && q.explanation) {
          lines.push(`   Explanation: ${q.explanation}`);
        }
      });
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
      lines.push(`### ${num}. ${q.questionText}`, '');
      for (const opt of q.options) {
        lines.push(`- **(${opt.key})** ${opt.text}`);
      }
      if (config.includeAnswers && !config.separateAnswerKey) {
        lines.push('', `**Correct Answer:** (${q.correctOption}) ${q.correctAnswerText}`);
      }
      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        lines.push('', `**Explanation:** ${q.explanation}`);
      }
      lines.push('', '---', '');
    });

    if (config.separateAnswerKey) {
      lines.push('## Answer Key', '');
      items.forEach((q, i) => {
        const num = getDisplayNum(q, i, config.numberingMode);
        lines.push(`- **${num}.** (${q.correctOption}) ${q.correctAnswerText}`);
        if (config.includeExplanations && q.explanation) {
          lines.push(`  - ${q.explanation}`);
        }
      });
    }

    if (config.footerText) lines.push('', `*${config.footerText}*`);
    return {
      buffer: Buffer.from(lines.join('\n'), 'utf8'),
      mimeType: 'text/markdown; charset=utf-8',
      extension: 'md',
    };
  }

  if (config.format === 'html') {
    const bodyQuestions = items
      .map((q, i) => {
        const num = getDisplayNum(q, i, config.numberingMode);
        const optsHtml = q.options
          .map((o) => `<li><strong>(${escapeHtml(o.key)})</strong> ${escapeHtml(o.text)}</li>`)
          .join('');
        const ansHtml =
          config.includeAnswers && !config.separateAnswerKey
            ? `<p class="answer"><strong>Correct Answer:</strong> (${escapeHtml(q.correctOption)}) ${escapeHtml(q.correctAnswerText)}</p>`
            : '';
        const expHtml =
          config.includeExplanations && !config.separateAnswerKey && q.explanation
            ? `<div class="explanation"><strong>Explanation:</strong> ${escapeHtml(q.explanation)}</div>`
            : '';
        return `<article class="mcq"><h3>${escapeHtml(num)}. ${escapeHtml(q.questionText)}</h3><ul>${optsHtml}</ul>${ansHtml}${expHtml}</article>`;
      })
      .join('');

    const keySection = config.separateAnswerKey
      ? `<section class="answer-key"><h2>Answer Key</h2><ol>${items
          .map(
            (q, i) =>
              `<li><strong>#${escapeHtml(getDisplayNum(q, i, config.numberingMode))}:</strong> (${escapeHtml(q.correctOption)}) ${escapeHtml(q.correctAnswerText)}${
                config.includeExplanations && q.explanation
                  ? `<p>${escapeHtml(q.explanation)}</p>`
                  : ''
              }</li>`,
          )
          .join('')}</ol></section>`
      : '';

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
  .header-note { font-size: 12px; color: #475569; }
  .mcq { margin-bottom: 24px; padding-bottom: 18px; border-bottom: 1px solid #e2e8f0; }
  .mcq h3 { font-size: 16px; margin: 0 0 10px; }
  ul { list-style: none; padding: 0; margin: 0 0 10px; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; }
  .answer { color: #0f766e; margin: 8px 0 4px; font-size: 14px; }
  .explanation { background: #f8fafc; border: 1px solid #e2e8f0; padding: 10px 14px; border-radius: 6px; font-size: 14px; color: #334155; }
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
    const children: Paragraph[] = [];
    if (config.headerText) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: config.headerText, color: '475569', size: 20 })],
          spacing: { after: 120 },
        }),
      );
    }
    children.push(
      new Paragraph({
        text: config.title,
        heading: HeadingLevel.HEADING_1,
        spacing: { after: 240 },
      }),
    );

    items.forEach((q, i) => {
      const num = getDisplayNum(q, i, config.numberingMode);
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `${num}. ${q.questionText}`, bold: true, size: 24 })],
          spacing: { before: 160, after: 100 },
        }),
      );
      for (const opt of q.options) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: `(${opt.key}) `, bold: true, size: 22 }),
              new TextRun({ text: opt.text, size: 22 }),
            ],
            spacing: { after: 60 },
          }),
        );
      }
      if (config.includeAnswers && !config.separateAnswerKey) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Correct Answer: (${q.correctOption}) ${q.correctAnswerText}`,
                bold: true,
                color: '0D9488',
                size: 22,
              }),
            ],
            spacing: { before: 80, after: 60 },
          }),
        );
      }
      if (config.includeExplanations && !config.separateAnswerKey && q.explanation) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({ text: 'Explanation: ', bold: true, size: 21 }),
              new TextRun({ text: q.explanation, size: 21, color: '334155' }),
            ],
            spacing: { after: 160 },
          }),
        );
      }
    });

    if (config.separateAnswerKey) {
      children.push(
        new Paragraph({
          text: 'Answer Key',
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 320, after: 160 },
        }),
      );
      items.forEach((q, i) => {
        const num = getDisplayNum(q, i, config.numberingMode);
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `${num}. (${q.correctOption}) ${q.correctAnswerText}`,
                bold: true,
                size: 22,
              }),
            ],
            spacing: { after: 60 },
          }),
        );
        if (config.includeExplanations && q.explanation) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: q.explanation, size: 20, color: '475569' })],
              spacing: { after: 120 },
            }),
          );
        }
      });
    }

    const doc = new Document({
      sections: [{ children }],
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
