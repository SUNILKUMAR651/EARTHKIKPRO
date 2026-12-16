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

test('parses Match-the-Following (सूची-I / सूची-II) Q50 cleanly into 2-col table with 4 code options and zero duplicate warnings', () => {
  const sample = `
Q50. सूची-I (व्यावहारिक उदाहरण) को सूची-II (संबंधित भौतिक सिद्धांत) के साथ सुमेलित कीजिए:
सूची-I सूची-II
a. बहुत तेज थप्पड़ मारना 1. दिशा का जड़त्व
b. चाकू से निकलती चिंगारी 2. आवेग (Impulse)
c. कम्बल से धूल झड़ना 3. न्यूटन का तृतीय नियम
d. नाव से किनारे पर कूदना 4. विरामावस्था का जड़त्व कूट
A. a-2, b-1, c-4, d-3
B. a-1, b-2, c-3, d-4
C. a-2, b-4, c-1, d-3
D. a-3, b-1, c-4, d-2
`;

  const parsed = parseMCQText(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].originalNumber, '50');
  assert.equal(parsed[0].options.length, 4);
  assert.deepEqual(
    parsed[0].options.map((o) => `${o.key}:${o.text}`),
    [
      'A:a-2, b-1, c-4, d-3',
      'B:a-1, b-2, c-3, d-4',
      'C:a-2, b-4, c-1, d-3',
      'D:a-3, b-1, c-4, d-2',
    ],
  );
  assert.equal(parsed[0].validationWarnings.length, 0);
  assert.ok(parsed[0].originalText.includes('| सूची-I | सूची-II |'));
  assert.ok(parsed[0].originalText.includes('| a. बहुत तेज थप्पड़ मारना | 1. दिशा का जड़त्व |'));
  assert.ok(parsed[0].originalText.includes('| d. नाव से किनारे पर कूदना | 4. विरामावस्था का जड़त्व |'));
  assert.ok(parsed[0].originalText.includes('कूट:'));
});

test('keeps List-I/List-II rows inside stem even when only 1 option (A.) is pasted', () => {
  const sample = `Q50. सूची-I (व्यावहारिक उदाहरण) को सूची-II (संबंधित भौतिक सिद्धांत) के साथ सुमेलित कीजिए:
सूची-I सूची-II
a. बहुत तेज थप्पड़ मारना 1. दिशा का जड़त्व
b. चाकू से निकलती चिंगारी 2. आवेग (Impulse)
c. कम्बल से धूल झड़ना 3. न्यूटन का तृतीय नियम
d. नाव से किनारे पर कूदना 4. विरामावस्था का जड़त्व कूट
A. a-2, b-1, c-4, d-3`;

  const parsed = parseMCQText(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].originalNumber, '50');
  assert.equal(parsed[0].options.length, 1);
  assert.equal(parsed[0].options[0].key, 'A');
  assert.equal(parsed[0].options[0].text, 'a-2, b-1, c-4, d-3');
  assert.ok(!parsed[0].validationWarnings.some((w) => w.includes('Duplicate option key')));
});

test('keeps numbered statements (1., 2.) inside a single statement-based question instead of splitting', () => {
  const sample = `
Q51. निम्नलिखित कथनों पर विचार कीजिए:
1. जड़त्व किसी वस्तु का वह गुण है जो उसकी अवस्था में परिवर्तन का विरोध करता है।
2. आवेग बल और समय के गुणनफल के बराबर होता है।
उपर्युक्त कथनों में से कौन-सा सही है?
(A) केवल 1
(B) केवल 2
(C) 1 और 2 दोनों
(D) न तो 1, न ही 2
`;

  const parsed = parseMCQText(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].originalNumber, '51');
  assert.equal(parsed[0].options.length, 4);
  assert.equal(parsed[0].validationWarnings.length, 0);
  assert.ok(parsed[0].originalText.includes('1. जड़त्व'));
  assert.ok(parsed[0].originalText.includes('2. आवेग'));
});

test('cleans bare LaTeX, chat tags (Bpsc book (naruto):), clipped ची-I headers, Answer (D), and back-to-back unnumbered MCQs', () => {
  const sample = `
ची-I\tसूची-II
a. औसत चाल\t1. \\text{kg}\\cdot\\text{m}^2
b. त्वरण\t2. \\text{कुल चली गई दूरी} / \\text{कुल लगा समय}
c. घूर्णन जड़त्व\t3. (v - u) / t
d. आवेग\t4. \\text{Ns}
कूट:
A. a-2, b-3, c-1, d-4
B. a-1, b-2, c-3, d-4
C. a-2, b-1, c-4, d-3
D. a-4, b-3, c-1, d-2
Answer (A)
भौतिक राशियों और उनके SI प्रतीकों के संदर्भ में निम्नलिखित में से कौन-सा युग्म सही सुमेलित नहीं है?
A. समय : \\text{s} (सेकंड)
B. ज्योति तीव्रता : \\text{cd} (कैण्डेला)
C. पदार्थ की मात्रा : \\text{mol} (मोल)
Bpsc book (naruto):
D. समतल कोण : \\text{sr} (स्टेरेडियन)
Answer (D)
पलायन वेग के संबंध में निम्नलिखित कथनों पर विचार कीजिए:
1 पलायन वेग का मान 11.2\\text{ km/s} होता है।
2 यदि किसी वस्तु को 30^\\circ के कोण के बजाय 60^\\circ के कोण पर फेंका जाए, तो पलायन वेग का मान बढ़ जाएगा।
उपर्युक्त में से कौन-सा/से कथन सही है/हैं?
A. केवल 1
B. केवल 2
C. 1 और 2 दोनों
D. न तो 1, न ही 2
`;

  const parsed = parseMCQText(sample);
  assert.equal(parsed.length, 3);

  // Q1: healed सूची-I table + clean Unicode formulas (no raw \text{...})
  assert.ok(parsed[0].originalText.includes('| सूची-I | सूची-II |'));
  assert.ok(parsed[0].originalText.includes('1. kg·m²'));
  assert.ok(parsed[0].originalText.includes('2. कुल चली गई दूरी / कुल लगा समय'));
  assert.ok(parsed[0].originalText.includes('4. Ns'));
  assert.equal(parsed[0].options.length, 4);
  assert.equal(parsed[0].validationWarnings.length, 0);

  // Q2: chat tag skipped, bare \text{s} / \text{sr} cleaned
  assert.equal(parsed[1].options.length, 4);
  assert.equal(parsed[1].options[0].text, 'समय : s (सेकंड)');
  assert.equal(parsed[1].options[2].text, 'पदार्थ की मात्रा : mol (मोल)');
  assert.ok(!parsed[1].options[2].text.includes('naruto'));
  assert.equal(parsed[1].options[3].text, 'समतल कोण : sr (स्टेरेडियन)');

  // Q3: space-numbered statements preserved + 11.2 km/s & 30° / 60° cleaned
  assert.ok(parsed[2].originalText.includes('1. पलायन वेग का मान 11.2 km/s होता है।'));
  assert.ok(parsed[2].originalText.includes('2. यदि किसी वस्तु को 30° के कोण के बजाय 60°'));
  assert.equal(parsed[2].options.length, 4);
});

test('extracts Answer:, numbered Solution: blocks, Column A/B tables, कोड:, and 0_ noise cleanly without creating fake questions', () => {
  const sample = `
1. निम्नलिखित कथनों पर विचार करें:
1 sp³ संकरित कार्बन परमाणुओं के बीच बनने वाले एकल बंधन में 25% s-वर्ण होता है।
2 बेंजीन (C₆H₆) में कार्बन-कार्बन बॉन्ड की लंबाई शुद्ध डबल बॉन्ड (sp²) से कम है।
उपरोक्त में से कौन सा/से कथन सही है/हैं?
A.   केवल 1
B.   केवल 2
C.   1 और 2 दोनों
D.   न 1 न 2
Answer: A
Solution:
1 एक एसपी³ हाइब्रिड ऑर्बिटल में एक एस और तीन पी ऑर्बिटल्स होते हैं।
2 ग्रेटर एस-कैरेक्टर बॉन्ड को छोटा करता है।
3 अतः केवल कथन 1 सही है, विकल्प ए से मेल खाता है।

4. सूची-I (भारतीय संविधान के प्रावधान) को सूची-II (स्रोत देश) के साथ सुमेलित करें:
Column A\tColumn B
a. एक मजबूत केंद्र के साथ संघीय व्यवस्था\t1 जापान
b. संविधान संशोधन प्रक्रिया\t2 कनाडा
c. कानून द्वारा स्थापित प्रक्रिया\t3 ऑस्ट्रेलिया
d. समवर्ती सूची का प्रावधान\t4 दक्षिण अफ़्रीका
A.   ए-2, बी-4, सी-1, डी-3
B.   a-2, b-1, c-4, d-3
C.   a-3, b-4, c-1, d-2
D.   a-4, b-2, c-3, d-1
Answer: A
Solution:
1 एक मजबूत केंद्र वाली संघीय व्यवस्था कनाडा से उधार ली गई है।
2 संविधान संशोधन प्रक्रिया दक्षिण अफ्रीका से ली गई है।

10. 0_ लोक अदालत के संदर्भ में निम्नलिखित कथनों पर विचार करें:
1 लोक अदालत को वैधानिक दर्जा दिया गया है।
कोड:
A.   केवल 1
B.   केवल 2
C.   1 और 2 दोनों
D.   न 1 न 2
Answer: A
Solution:
1. लोक अदालत को कानूनी सेवा प्राधिकरण अधिनियम, 1987 से वैधानिक दर्जा प्राप्त है।
2. इसलिए विकल्प A सही विकल्प बनता है।
`;

  const parsed = parseMCQText(sample);
  assert.equal(parsed.length, 3);

  assert.equal(parsed[0].originalNumber, '1');
  assert.equal(parsed[0].correctOption, 'A');
  assert.ok(parsed[0].explanation?.includes('1 एक एसपी³ हाइब्रिड ऑर्बिटल'));
  assert.ok(parsed[0].explanation?.includes('3 अतः केवल कथन 1 सही है'));
  assert.equal(parsed[0].validationWarnings.length, 0);

  assert.equal(parsed[1].originalNumber, '4');
  assert.equal(parsed[1].correctOption, 'A');
  assert.ok(parsed[1].originalText.includes('| Column A | Column B |'));
  assert.ok(parsed[1].originalText.includes('| a. एक मजबूत केंद्र के साथ संघीय व्यवस्था | 1 जापान |'));
  assert.equal(parsed[1].options.length, 4);
  assert.equal(parsed[1].validationWarnings.length, 0);

  assert.equal(parsed[2].originalNumber, '10');
  assert.ok(parsed[2].originalText.startsWith('लोक अदालत के संदर्भ में'));
  assert.ok(parsed[2].originalText.includes('कूट:'));
  assert.equal(parsed[2].correctOption, 'A');
  assert.ok(parsed[2].explanation?.includes('1. लोक अदालत'));
  assert.ok(parsed[2].explanation?.includes('2. इसलिए विकल्प A'));
});
