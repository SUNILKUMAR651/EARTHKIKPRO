import assert from 'node:assert/strict';
import test from 'node:test';
import { convertHtmlToStructuredText, shouldUseVisionOcrForPdf, validateFileSignature } from './docSignature.ts';

test('validateFileSignature detects pdf, docx, xlsx, image, csv, and txt', () => {
  assert.equal(validateFileSignature(Buffer.from('%PDF-1.7 sample'), 'pyq.pdf'), 'pdf');
  assert.equal(validateFileSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]), 'pyq.docx'), 'docx');
  assert.equal(validateFileSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]), 'renamed.doc'), 'docx');
  assert.equal(validateFileSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]), 'sheet.xlsx'), 'xlsx');
  assert.equal(validateFileSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'scan.png'), 'image');
  assert.equal(validateFileSignature(Buffer.from('q,a,b,c,d\n1,2,3,4,5'), 'items.csv'), 'csv');
  assert.equal(validateFileSignature(Buffer.from('Q1. Sample?'), 'notes.txt'), 'txt');
});

test('validateFileSignature distinguishes legacy binary .doc, HTML .doc, and plain text .doc', () => {
  const oleHeader = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
  assert.equal(validateFileSignature(oleHeader, 'old_paper.doc'), 'doc_legacy');

  const htmlDoc = Buffer.from('<html><body><p>1. Capital of India?</p><p>(A) Delhi</p></body></html>');
  assert.equal(validateFileSignature(htmlDoc, 'exported_pyq.doc'), 'doc_html');

  const rtfDoc = Buffer.from('{\\rtf1\\ansi\\deff0 Sample}');
  assert.equal(validateFileSignature(rtfDoc, 'rtf_paper.doc'), 'doc_legacy');

  const textDoc = Buffer.from('1. Which planet is known as Red Planet?\nA. Mars\nB. Venus');
  assert.equal(validateFileSignature(textDoc, 'plain_paper.doc'), 'doc_text');
});

test('convertHtmlToStructuredText preserves ordered lists, tables, scripts, and strips style/script tags', () => {
  const html = `
    <html>
      <head><style>body { color: red; }</style></head>
      <body>
        <script>alert('ignore')</script>
        <p>Q1. Consider H<sub>2</sub>O and E=mc<sup>2</sup>:</p>
        <ol><li>First statement</li><li>Second statement</li></ol>
        <table><tr><td>List-I</td><td>List-II</td></tr><tr><td>A</td><td>1</td></tr></table>
      </body>
    </html>
  `;
  const text = convertHtmlToStructuredText(html);
  assert.ok(!text.includes('color: red'));
  assert.ok(!text.includes("alert('ignore')"));
  assert.ok(text.includes('H₂O'));
  assert.ok(text.includes('mc²'));
  assert.ok(text.includes('1 First statement'));
  assert.ok(text.includes('2 Second statement'));
  assert.ok(text.includes('List-I\tList-II'));
});

test('shouldUseVisionOcrForPdf triggers for scanned, garbled, zero-question, and broken-option PDFs', () => {
  assert.equal(shouldUseVisionOcrForPdf(['short watermark only'], [{ options: [{ text: 'A' }, { text: 'B' }] }]), true);
  const longCleanPage = '1. Which planet is known as the Red Planet? (A) Earth (B) Mars (C) Jupiter (D) Venus '.repeat(4);
  assert.equal(
    shouldUseVisionOcrForPdf([longCleanPage + '\uFFFD'], [
      { options: [{ text: 'Earth' }, { text: 'Mars' }, { text: 'Jupiter' }, { text: 'Venus' }] },
    ]),
    true,
  );
  assert.equal(shouldUseVisionOcrForPdf([longCleanPage], []), true);
  assert.equal(
    shouldUseVisionOcrForPdf([longCleanPage], [{ options: [] }, { options: [{ text: 'Only one' }] }]),
    true,
  );
  assert.equal(
    shouldUseVisionOcrForPdf([longCleanPage], [
      { options: [{ text: 'Earth' }, { text: 'Mars' }, { text: 'Jupiter' }, { text: 'Venus' }] },
      { options: [{ text: 'A' }, { text: 'B' }, { text: 'C' }, { text: 'D' }] },
    ]),
    false,
  );
});
