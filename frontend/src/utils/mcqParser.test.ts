import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMCQText,
  parseStructuredRowsToMCQs,
  detectLanguage,
  renderPromptTemplate,
  splitIntoChunks,
  estimateBatchThroughput,
  safeParseAIJson,
} from './mcqParser';
import { hasPermission, canAssignRole, isAdminRole } from './permissions';

test('parses English, Hindi, high-numbered, and inline option MCQs while preserving original numbers', () => {
  const sample = `
374. Which planet is known as the Red Planet?
(A) Earth
(B) Mars
(C) Jupiter
(D) Venus

प्रश्न 375. भारत के संविधान का अनुच्छेद 32 किससे संबंधित है?
क. समानता का अधिकार
ख. संवैधानिक उपचारों का अधिकार
ग. शोषण के विरुद्ध अधिकार
घ. धार्मिक स्वतंत्रता का अधिकार

Q376. Solve for $x$: $2x + 6 = 14$
(a) 2  (b) 3  (c) 4  (d) 5
`;

  const parsed = parseMCQText(sample);
  assert.equal(parsed.length, 3);

  assert.equal(parsed[0].originalNumber, '374');
  assert.equal(parsed[0].options.length, 4);
  assert.equal(parsed[0].options[1].key, 'B');
  assert.equal(parsed[0].options[1].text, 'Mars');
  assert.equal(parsed[0].detectedLanguage, 'English');
  assert.equal(parsed[0].validationWarnings.length, 0);

  assert.equal(parsed[1].originalNumber, '375');
  assert.equal(parsed[1].detectedLanguage, 'Hindi');
  assert.equal(parsed[1].options.length, 4);
  assert.equal(parsed[1].options[0].key, 'A');
  assert.equal(parsed[1].options[1].key, 'B');

  assert.equal(parsed[2].originalNumber, '376');
  assert.equal(parsed[2].options.length, 4);
  assert.equal(parsed[2].options[2].key, 'C');
  assert.equal(parsed[2].options[2].text, '4');
});

test('flags missing options, duplicates, unbalanced LaTeX, and non-increasing numbering without deleting questions', () => {
  const sample = `
10. What is the capital of Bihar?
(A) Patna
(B) Gaya
(C) Bhagalpur
(D) Muzaffarpur

10. What is the capital of Bihar?
(A) Patna
(B) Gaya
(C) Bhagalpur
(D) Muzaffarpur

12. Evaluate $\\frac{1}{2} + \\frac{1}{4}
`;

  const parsed = parseMCQText(sample);
  assert.equal(parsed.length, 3, 'Never silently delete duplicates or malformed questions');
  assert.ok(parsed[1].validationWarnings.some((w) => w.includes('Duplicate')));
  assert.ok(parsed[1].validationWarnings.some((w) => w.includes('Non-increasing')));
  assert.ok(parsed[2].validationWarnings.some((w) => w.includes('Missing options')));
  assert.ok(parsed[2].validationWarnings.some((w) => w.includes('mathematical expression')));
});

test('detects bilingual text and maps structured CSV/Excel rows', () => {
  assert.equal(detectLanguage('What is GDP (सकल घरेलू उत्पाद)?'), 'Bilingual');
  const rows = [
    {
      QNo: '42',
      Question: 'Which gas is most abundant in Earth atmosphere?',
      Option_A: 'Oxygen',
      Option_B: 'Nitrogen',
      Option_C: 'Argon',
      Option_D: 'Carbon Dioxide',
    },
  ];
  const parsed = parseStructuredRowsToMCQs(rows);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].originalNumber, '42');
  assert.equal(parsed[0].options.length, 4);
});

test('renders prompt variables safely', () => {
  const rendered = renderPromptTemplate('Solve {{subject}} in {{language}}: {{question}} | {{options}}', {
    question: 'What is 2+2?',
    options: '(A) 3 (B) 4',
    subject: 'Mathematics',
    language: 'English',
    solution_length: 'Short Explanation',
    output_format: 'JSON',
  });
  assert.ok(rendered.includes('Mathematics'));
  assert.ok(rendered.includes('What is 2+2?'));
});

test('enforces RBAC role permissions accurately', () => {
  assert.equal(hasPermission('super_admin', 'manage_api'), true);
  assert.equal(hasPermission('member', 'manage_api'), false);
  assert.equal(hasPermission('reviewer', 'review_questions'), true);
  assert.equal(hasPermission('reviewer', 'create_batch'), false);
  assert.equal(isAdminRole('admin'), true);
  assert.equal(isAdminRole('manager'), false);
  assert.equal(canAssignRole('admin', 'super_admin'), false);
  assert.equal(canAssignRole('super_admin', 'admin'), true);
  assert.equal(canAssignRole('admin', 'reviewer'), true);
});

test('splits large MCQ queues into deterministic 5-question turbo chunks without dropping items', () => {
  const ids = Array.from({ length: 49 }, (_, i) => i + 1);
  const chunks = splitIntoChunks(ids, 5);
  assert.equal(chunks.length, 10);
  assert.equal(chunks[0].length, 5);
  assert.equal(chunks[9].length, 4);
  assert.deepEqual(chunks.flat(), ids);
  assert.deepEqual(splitIntoChunks([], 5), []);
});

test('calculates wall-clock throughput and remaining ETA accurately', () => {
  const now = Date.parse('2026-12-11T00:01:00.000Z');
  const start = '2026-12-11T00:00:30.000Z'; // 30s elapsed
  const res = estimateBatchThroughput({
    processedCount: 30,
    pendingCount: 15,
    avgProcessingMs: 1200,
    startedAt: start,
    nowMs: now,
  });
  assert.equal(res.speedPerMin, 60);
  assert.equal(res.estRemainingSec, 15);
});

test('repairs unescaped LaTeX backslashes and markdown fences in AI JSON responses', () => {
  const broken = '```json\n{"items":[{"question_id":3,"explanation":"Solve $\\frac{10-4}{2} = \\sqrt{9} = 3$ using \\times"}]}\n```';
  // Simulate raw LLM single-backslash LaTeX (invalid JSON escape \f, \s, \t)
  const rawBroken = '```json\n{"items":[{"question_id":3,"explanation":"Solve $\\sqrt{9} = 3$ and $\\pi r^2$"}]}\n```'.replace(/\\\\/g, '\\');
  const parsed = safeParseAIJson(rawBroken) as { items: Array<{ question_id: number; explanation: string }> };
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].question_id, 3);
  assert.ok(parsed.items[0].explanation.includes('\\sqrt{9}'));
  assert.ok(safeParseAIJson(broken));
});


