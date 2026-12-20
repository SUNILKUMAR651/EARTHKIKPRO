import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatExplanationMarkdownLines,
  formatExplanationPlainLines,
  formatQuestionNumberLabel,
  parsePointWiseExplanation,
  parseQuestionStemBlocks,
} from './explanationFormatter';

test('parses 6-section Hindi exam solution with headings, bullets, subpoints, and comparison table', () => {
  const sample = `मूल अवधारणा: भारतीय संविधान के भाग-3 में अनुच्छेद 12 से 35 तक मौलिक अधिकारों का वर्णन है।
विस्तृत स्पष्टीकरण: अनुच्छेद 32 संवैधानिक उपचारों का अधिकार प्रदान करता है, जिसके तहत नागरिक सीधे उच्चतम न्यायालय जा सकते हैं।
महत्वपूर्ण तथ्य:
• डॉ. भीमराव अंबेडकर ने इसे भारतीय संविधान का 'हृदय और आत्मा' कहा था।
• उच्चतम न्यायालय 5 प्रकार की रिट जारी कर सकता है:
(i) बंदी प्रत्यक्षीकरण (Habeas Corpus)
(ii) परमादेश (Mandamus)
परीक्षा के लिए अतिरिक्त उपयोगी जानकारी:
• उच्च न्यायालय अनुच्छेद 226 के तहत रिट जारी करता है।
तालिका / गणना:
| अनुच्छेद | विषय | न्यायालय |
|---|---|---|
| अनुच्छेद 32 | संवैधानिक उपचार | उच्चतम न्यायालय |
| अनुच्छेद 226 | रिट अधिकारिता | उच्च न्यायालय |`;

  const parsed = parsePointWiseExplanation(sample);
  assert.equal(parsed.lead, null);

  const headings = parsed.items.filter((i) => i.kind === 'heading');
  assert.equal(headings.length, 5);
  assert.equal(headings[0].title, 'मूल अवधारणा');
  assert.ok(headings[0].text.includes('भाग-3'));
  assert.equal(headings[1].title, 'विस्तृत स्पष्टीकरण');
  assert.equal(headings[2].title, 'महत्वपूर्ण तथ्य');
  assert.equal(headings[3].title, 'परीक्षा के लिए अतिरिक्त उपयोगी जानकारी');
  assert.equal(headings[4].title, 'तालिका / गणना');

  const tables = parsed.items.filter((i) => i.kind === 'table');
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].headers, ['अनुच्छेद', 'विषय', 'न्यायालय']);
  assert.equal(tables[0].rows?.length, 2);
  assert.equal(tables[0].rows?.[0]?.[0], 'अनुच्छेद 32');

  const subpoints = parsed.items.filter((i) => i.kind === 'subpoint');
  assert.equal(subpoints.length, 2);
  assert.equal(subpoints[0].marker, '(i)');
});

test('splits inline single-line bullets into structured bullet points', () => {
  const inline =
    'Mars is known as the Red Planet. • Iron oxide on its surface gives it a reddish color. • It has two moons: Phobos and Deimos. • Olympus Mons is its tallest volcano.';

  const parsed = parsePointWiseExplanation(inline);
  assert.equal(parsed.lead, 'Mars is known as the Red Planet.');
  assert.equal(parsed.items.length, 3);
  assert.ok(parsed.items.every((i) => i.kind === 'bullet'));
  assert.equal(parsed.items[1].text, 'It has two moons: Phobos and Deimos.');
});

test('recognizes math/reasoning step lines cleanly', () => {
  const mathExp = `प्रश्न से: 3x - 7 = 14
⇒ 3x = 14 + 7 = 21
⇒ x = 21 / 3 = 7
∴ सही उत्तर x = 7 है।`;

  const parsed = parsePointWiseExplanation(mathExp);
  assert.equal(parsed.lead, null);
  assert.equal(parsed.items.length, 4);
  assert.ok(parsed.items.every((i) => i.kind === 'step'));
});

test('formats plain text and markdown point-wise lines cleanly', () => {
  const sample = 'Lead fact.\n- Point A\n- Point B';
  assert.deepEqual(formatExplanationPlainLines(sample), ['Lead fact.', '  • Point A', '  • Point B']);
  assert.deepEqual(formatExplanationMarkdownLines(sample), ['Lead fact.', '- Point A', '- Point B']);
  assert.deepEqual(parsePointWiseExplanation('   '), { lead: null, items: [] });
});

test('parses numbered solution points (1 ..., 2 ..., 3 ...) cleanly without treating point 1 as lead prose', () => {
  const numbered = [
    '1 एक एसपी³ हाइब्रिड ऑर्बिटल में एक एस और तीन पी ऑर्बिटल्स होते हैं।',
    '2 ग्रेटर एस-कैरेक्टर बॉन्ड को छोटा करता है।',
    '3 अतः केवल कथन 1 सही है, विकल्प ए से मेल खाता है।',
  ].join('\n');

  const parsed = parsePointWiseExplanation(numbered);
  assert.equal(parsed.lead, null);
  assert.equal(parsed.items.length, 3);
  assert.ok(parsed.items.every((i) => i.kind === 'numbered'));
  assert.equal(parsed.items[0].marker, '1');
  assert.equal(parsed.items[2].marker, '3');
  assert.deepEqual(formatExplanationPlainLines(numbered), [
    '  1 एक एसपी³ हाइब्रिड ऑर्बिटल में एक एस और तीन पी ऑर्बिटल्स होते हैं।',
    '  2 ग्रेटर एस-कैरेक्टर बॉन्ड को छोटा करता है।',
    '  3 अतः केवल कथन 1 सही है, विकल्प ए से मेल खाता है।',
  ]);
  assert.deepEqual(formatExplanationMarkdownLines(numbered), [
    '  **1** एक एसपी³ हाइब्रिड ऑर्बिटल में एक एस और तीन पी ऑर्बिटल्स होते हैं।',
    '  **2** ग्रेटर एस-कैरेक्टर बॉन्ड को छोटा करता है।',
    '  **3** अतः केवल कथन 1 सही है, विकल्प ए से मेल खाता है।',
  ]);
});

test('formats question labels as Q1. and splits inline numbered statements onto separate dotless lines', () => {
  assert.equal(formatQuestionNumberLabel('1'), 'Q1.');
  assert.equal(formatQuestionNumberLabel('Q1.'), 'Q1.');
  assert.equal(formatQuestionNumberLabel('प्रश्न 374'), 'Q374.');

  const blocks = parseQuestionStemBlocks(
    'विचार कीजिए: 1. पहला कथन 2. दूसरा कथन 3. तीसरा कथन 4. चौथा कथन',
  );
  assert.deepEqual(
    blocks.map((b) => (b.kind === 'text' ? b.text : '[table]')),
    ['विचार कीजिए:', '1 पहला कथन', '2 दूसरा कथन', '3 तीसरा कथन', '4 चौथा कथन'],
  );
});

