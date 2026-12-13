import test from 'node:test';
import assert from 'node:assert/strict';
import { extractText } from 'unpdf';
import { generateExportFile, type ExportConfig, type ExportQuestionItem } from './exporters';

const SAMPLE_ITEMS: ExportQuestionItem[] = [
  {
    originalNumber: '1',
    sequenceIndex: 0,
    questionText: 'Which planet is known as the Red Planet?',
    options: [
      { key: 'A', text: 'Earth' },
      { key: 'B', text: 'Mars' },
      { key: 'C', text: 'Jupiter' },
      { key: 'D', text: 'Venus' },
    ],
    correctOption: 'B',
    correctAnswerText: 'Mars',
    explanation: 'Mars is called the Red Planet because iron oxide on its surface gives it a reddish appearance.',
    subject: 'Science',
    topic: 'Solar System',
    difficulty: 'Easy',
    language: 'English',
    reviewStatus: 'approved',
  },
  {
    originalNumber: '2',
    sequenceIndex: 1,
    questionText: 'भारत के संविधान का अनुच्छेद 32 किससे संबंधित है?',
    options: [
      { key: 'A', text: 'समानता का अधिकार' },
      { key: 'B', text: 'संवैधानिक उपचारों का अधिकार' },
      { key: 'C', text: 'शोषण के विरुद्ध अधिकार' },
      { key: 'D', text: 'धार्मिक स्वतंत्रता का अधिकार' },
    ],
    correctOption: 'B',
    correctAnswerText: 'संवैधानिक उपचारों का अधिकार',
    explanation: 'डॉ. भीमराव अंबेडकर ने अनुच्छेद 32 को भारतीय संविधान की आत्मा कहा था।',
    subject: 'Polity',
    topic: 'Fundamental Rights',
    difficulty: 'Medium',
    language: 'Hindi',
    reviewStatus: 'approved',
  },
];

const FORMATS: ExportConfig['format'][] = ['pdf', 'docx', 'xlsx', 'csv', 'json', 'txt', 'md', 'html'];

test('generates valid non-empty export files for all 8 supported formats including Unicode Hindi PDF', async () => {
  for (const format of FORMATS) {
    const start = Date.now();
    const out = await generateExportFile(SAMPLE_ITEMS, {
      title: 'BPSC Practice Set 01',
      format,
      includeAnswers: true,
      includeExplanations: true,
      separateAnswerKey: format === 'docx' || format === 'xlsx',
      numberingMode: 'original',
      headerText: 'Earthpuls Exam Series',
      footerText: 'Earthpuls Publishing',
      watermarkText: 'Earthpuls',
      showPageNumbers: true,
    });
    const elapsedMs = Date.now() - start;

    assert.equal(out.extension, format);
    assert.ok(out.buffer.length > 100, `Expected non-empty buffer for ${format}`);

    if (format === 'json' || format === 'csv' || format === 'txt' || format === 'md' || format === 'html') {
      const text = out.buffer.toString('utf8');
      assert.ok(text.includes('Red Planet'), `${format} should contain English question`);
      assert.ok(text.includes('अनुच्छेद 32'), `${format} should preserve Hindi Devanagari text`);
    }
    if (format === 'pdf') {
      assert.equal(out.buffer.subarray(0, 4).toString('ascii'), '%PDF');
      assert.ok(elapsedMs < 2000, `Expected fast PDF generation (<2000ms), got ${elapsedMs}ms`);
      const extracted = await extractText(new Uint8Array(out.buffer), { mergePages: true });
      const pdfText = Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text || '');
      assert.ok(pdfText.includes('Red Planet'), 'PDF should embed readable English text');
      assert.ok(pdfText.includes('32'), 'PDF should embed Hindi question numbers');
      assert.ok(/[\u0900-\u097F]/.test(pdfText), 'PDF should embed genuine Hindi Devanagari glyphs');
      assert.equal(extracted.totalPages, 1, '2-question sample PDF must fit cleanly on 1 page with no blank pages');
    }
    if (format === 'docx' || format === 'xlsx') {
      // ZIP header magic bytes PK\x03\x04
      assert.equal(out.buffer[0], 0x50);
      assert.equal(out.buffer[1], 0x4b);
    }
  }
});
