import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGeneratedMCQs, stripDuplicateOptionsFromStem } from './mcqGeneratorHelper.ts';

test('strips duplicate code options accidentally repeated after कूट: inside question stem', () => {
  const dirtyStem = [
    'सूची-I को सूची-II से सुमेलित कीजिए:',
    '| सूची-I | सूची-II |',
    '|---|---|',
    '| a. बहुत तेज थप्पड़ मारना | 1. दिशा का जड़त्व |',
    '| b. चाकू से निकलती चिंगारी | 2. आवेग (Impulse) |',
    'कूट:',
    '- a-2, b-1, c-4, d-3',
    '- a-1, b-2, c-3, d-4',
    'C. a-2, b-4, c-1, d-3',
    '(D) a-3, b-1, c-4, d-2',
  ].join('\n');

  const options = [
    { key: 'A', text: 'a-2, b-1, c-4, d-3' },
    { key: 'B', text: 'a-1, b-2, c-3, d-4' },
    { key: 'C', text: 'a-2, b-4, c-1, d-3' },
    { key: 'D', text: 'a-3, b-1, c-4, d-2' },
  ];

  const cleaned = stripDuplicateOptionsFromStem(dirtyStem, options);
  assert.ok(cleaned.includes('| सूची-I | सूची-II |'));
  assert.ok(cleaned.endsWith('कूट:'));
  assert.ok(!cleaned.includes('a-2, b-1, c-4, d-3'));

  const normalized = normalizeGeneratedMCQs(
    [
      {
        question: dirtyStem,
        options,
        correct_option: 'A',
        explanation: 'मूल अवधारणा: आवेग और जड़त्व।',
      },
    ],
    'Science',
    'Hindi',
  );
  assert.equal(normalized.length, 1);
  assert.ok(normalized[0].questionText.endsWith('कूट:'));
  assert.equal(normalized[0].options.length, 4);
});
