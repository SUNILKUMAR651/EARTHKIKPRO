import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampRequestedCount,
  normalizeGeneratedMCQs,
  planGenerationBatches,
  slicePdfPagesByRange,
} from './mcqGeneratorHelper';

test('clamps requested MCQ count and plans batches cleanly', () => {
  assert.equal(clampRequestedCount(0), 1);
  assert.equal(clampRequestedCount(25), 25);
  assert.equal(clampRequestedCount(200), 60);
  assert.deepEqual(planGenerationBatches(10, 15), [10]);
  assert.deepEqual(planGenerationBatches(32, 15), [15, 15, 2]);
});

test('normalizes and deduplicates generated Hindi & English MCQs cleanly', () => {
  const items = normalizeGeneratedMCQs(
    [
      {
        question: 'भारतीय संविधान का अनुच्छेद 21 किस अधिकार की गारंटी देता है?',
        options: [
          { key: 'A', text: 'समानता का अधिकार' },
          { key: 'B', text: 'प्राण एवं दैहिक स्वतंत्रता का अधिकार' },
          { key: 'C', text: 'धार्मिक स्वतंत्रता का अधिकार' },
          { key: 'D', text: 'शोषण के विरुद्ध अधिकार' },
        ],
        correct_option: '(B)',
        explanation: 'अनुच्छेद 21 जीवन और व्यक्तिगत स्वतंत्रता की सुरक्षा करता है।',
        difficulty: 'Medium',
      },
      // Duplicate question should be filtered
      {
        question: 'भारतीय संविधान का अनुच्छेद 21 किस अधिकार की गारंटी देता है?',
        options: [
          { key: 'A', text: 'समानता का अधिकार' },
          { key: 'B', text: 'प्राण एवं दैहिक स्वतंत्रता का अधिकार' },
        ],
        correct_option: 'B',
      },
      {
        question: 'Which cell organelle is known as the powerhouse of the cell?',
        options: ['(A) Nucleus', '(B) Ribosome', '(C) Mitochondria', '(D) Golgi body'],
        correct_option: 'C',
        explanation: 'Mitochondria synthesize ATP through cellular respiration.',
        difficulty: 'Easy',
        language: 'English',
      },
    ],
    'General Studies',
    'Hindi',
  );

  assert.equal(items.length, 2);
  assert.equal(items[0].number, '1');
  assert.equal(items[0].correctOption, 'B');
  assert.equal(items[0].language, 'Hindi');
  assert.equal(items[1].number, '2');
  assert.equal(items[1].correctOption, 'C');
  assert.equal(items[1].correctAnswerText, 'Mitochondria');
  assert.equal(items[1].language, 'English');
});

test('slices PDF pages by requested page range safely', () => {
  const pages = ['P1', 'P2', 'P3', 'P4', 'P5'];
  assert.deepEqual(slicePdfPagesByRange(pages, '2-4'), ['P2', 'P3', 'P4']);
  assert.deepEqual(slicePdfPagesByRange(pages, '3'), ['P3']);
  assert.deepEqual(slicePdfPagesByRange(pages, ''), pages);
});
