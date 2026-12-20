import test from 'node:test';
import assert from 'node:assert/strict';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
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
    explanation:
      'Mars is called the Red Planet because iron oxide on its surface gives it a reddish appearance.\n• It has two natural moons: Phobos and Deimos.\n• Olympus Mons on Mars is the tallest volcano in the Solar System.',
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
    explanation:
      'मूल अवधारणा: भारतीय संविधान के भाग-3 (अनुच्छेद 12–35) में नागरिकों के मौलिक अधिकारों का वर्णन है।\nविस्तृत स्पष्टीकरण: अनुच्छेद 32 संवैधानिक उपचारों का अधिकार प्रदान करता है, जिसके तहत नागरिक सीधे उच्चतम न्यायालय जा सकते हैं।\nमहत्वपूर्ण तथ्य:\n• डॉ. भीमराव अंबेडकर ने इसे भारतीय संविधान का हृदय और आत्मा कहा था।\n• उच्चतम न्यायालय इसके अंतर्गत 5 प्रकार की रिट जारी कर सकता है।\nपरीक्षा के लिए अतिरिक्त उपयोगी जानकारी:\n• उच्च न्यायालय अनुच्छेद 226 के तहत रिट जारी करता है।\nतालिका / गणना:\n| अनुच्छेद | विषय | न्यायालय |\n|---|---|---|\n| अनुच्छेद 32 | संवैधानिक उपचार | उच्चतम न्यायालय |\n| अनुच्छेद 226 | रिट अधिकारिता | उच्च न्यायालय |',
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
      assert.ok(extracted.totalPages >= 1 && extracted.totalPages <= 2, '2-question rich sample PDF should fit cleanly without blank pages');
    }
    if (format === 'docx' || format === 'xlsx') {
      // ZIP header magic bytes PK\x03\x04
      assert.equal(out.buffer[0], 0x50);
      assert.equal(out.buffer[1], 0x4b);
    }
  }
});

test('generates Exam Book Word (.docx) with Answer Key grid, 6-section Hindi Discussion, and real comparison table', async () => {
  const examBookDocx = await generateExportFile(SAMPLE_ITEMS, {
    title: 'BSSC CGL-4 Practice Set 303',
    format: 'docx',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: true,
    numberingMode: 'sequential',
    headerText: 'Platform Style Test Series',
    footerText: 'Earthpuls Publishing',
    watermarkText: 'Earthpuls',
    showPageNumbers: true,
  });

  const { value: extractedText } = await mammoth.extractRawText({ buffer: examBookDocx.buffer });
  assert.ok(extractedText.includes('ANSWER KEY'), 'DOCX Exam Book should include ANSWER KEY section');
  assert.ok(extractedText.includes('DISCUSSION'), 'DOCX Exam Book should include DISCUSSION section');
  assert.ok(extractedText.includes('1. B'), 'DOCX Answer Key should include 1. B');
  assert.ok(extractedText.includes('मूल अवधारणा:'), 'DOCX Discussion should include Core Concept heading');
  assert.ok(extractedText.includes('विस्तृत स्पष्टीकरण:'), 'DOCX Discussion should include Detailed Explanation heading');
  assert.ok(extractedText.includes('महत्वपूर्ण तथ्य:'), 'DOCX Discussion should include Important Facts heading');
  assert.ok(extractedText.includes('परीक्षा के लिए अतिरिक्त उपयोगी जानकारी:'), 'DOCX Discussion should include Extra Exam Info heading');
  assert.ok(extractedText.includes('अनुच्छेद 226'), 'DOCX Discussion should embed comparison table rows');
  assert.ok(extractedText.includes('•'), 'DOCX Discussion should render visible point-wise bullet markers');

  const inlineDocx = await generateExportFile(SAMPLE_ITEMS, {
    title: 'BSSC Inline Study Notes',
    format: 'docx',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'sequential',
    headerText: 'Earthpuls Notes',
    footerText: 'Earthpuls Publishing',
    watermarkText: '',
    showPageNumbers: true,
  });

  const { value: inlineText } = await mammoth.extractRawText({ buffer: inlineDocx.buffer });
  assert.ok(inlineText.includes('Answer : B'), 'Inline DOCX should show Answer : B');
  assert.ok(inlineText.includes('Solution:'), 'Inline DOCX should include Solution heading');
  assert.ok(inlineText.includes('Olympus Mons'), 'Inline DOCX should include point-wise bullets');
  assert.ok(inlineText.includes('उच्चतम न्यायालय'), 'Inline DOCX should render embedded comparison tables');
});

test('exports Match-the-Following Q50 with real 2-column question table in DOCX, HTML, and PDF', async () => {
  const q50Item: ExportQuestionItem = {
    originalNumber: '50',
    sequenceIndex: 0,
    questionText: [
      'सूची-I (व्यावहारिक उदाहरण) को सूची-II (संबंधित भौतिक सिद्धांत) के साथ सुमेलित कीजिए:',
      '| सूची-I | सूची-II |',
      '|---|---|',
      '| a. बहुत तेज थप्पड़ मारना | 1. दिशा का जड़त्व |',
      '| b. चाकू से निकलती चिंगारी | 2. आवेग (Impulse) |',
      '| c. कम्बल से धूल झड़ना | 3. न्यूटन का तृतीय नियम |',
      '| d. नाव से किनारे पर कूदना | 4. विरामावस्था का जड़त्व |',
      'कूट:',
    ].join('\n'),
    options: [
      { key: 'A', text: 'a-2, b-1, c-4, d-3' },
      { key: 'B', text: 'a-1, b-2, c-3, d-4' },
      { key: 'C', text: 'a-2, b-4, c-1, d-3' },
      { key: 'D', text: 'a-3, b-1, c-4, d-2' },
    ],
    correctOption: 'A',
    correctAnswerText: 'a-2, b-1, c-4, d-3',
    explanation: [
      'मूल अवधारणा: यह प्रश्न न्यूटन के गति के नियम, जड़त्व (विराम व दिशा) तथा आवेग के व्यावहारिक अनुप्रयोगों पर आधारित है।',
      'विस्तृत स्पष्टीकरण: बहुत कम समय में बड़ा बल लगने पर आवेग उत्पन्न होता है (a-2), धार तेज करते समय चिंगारी स्पर्शरेखीय दिशा में जाती है (b-1), कम्बल से धूल विराम के जड़त्व से गिरती है (c-4), और नाव से कूदने पर क्रिया-प्रतिक्रिया लागू होती है (d-3)।',
      'महत्वपूर्ण तथ्य:',
      '• आवेग = बल × समय-अंतराल ($J = F \\times \\Delta t$), मात्रक N·s।',
      '• न्यूटन के तृतीय नियम के अनुसार प्रत्येक क्रिया के बराबर व विपरीत प्रतिक्रिया होती है।',
      'तालिका / गणना:',
      '| सूची-I | सही मिलान (सूची-II) | वैज्ञानिक कारण |',
      '|---|---|---|',
      '| a. बहुत तेज थप्पड़ मारना | 2. आवेग (Impulse) | अल्प समय में अधिक बल |',
      '| b. चाकू से निकलती चिंगारी | 1. दिशा का जड़त्व | स्पर्शरेखीय गति |',
      '| c. कम्बल से धूल झड़ना | 4. विरामावस्था का जड़त्व | धूल कण विराम में रहते हैं |',
      '| d. नाव से किनारे पर कूदना | 3. न्यूटन का तृतीय नियम | क्रिया-प्रतिक्रिया |',
    ].join('\n'),
    subject: 'Physics',
    topic: 'Laws of Motion',
    difficulty: 'Medium',
    language: 'Hindi',
    reviewStatus: 'approved',
  };

  const docxRes = await generateExportFile([q50Item], {
    title: 'Physics Match-the-Following Test',
    format: 'docx',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: true,
    numberingMode: 'original',
    headerText: 'Earthpuls',
    footerText: 'Earthpuls',
    watermarkText: '',
    showPageNumbers: true,
  });
  const { value: htmlFromDocx } = await mammoth.convertToHtml({ buffer: docxRes.buffer });
  assert.ok(htmlFromDocx.includes('<table>'), 'DOCX should render real Word tables for सूची-I / सूची-II and solution');
  assert.ok(htmlFromDocx.includes('बहुत तेज थप्पड़ मारना'));
  assert.ok(htmlFromDocx.includes('a-2, b-1, c-4, d-3'));
  assert.ok(htmlFromDocx.includes('50. A'));

  const htmlRes = await generateExportFile([q50Item], {
    title: 'Physics Match-the-Following Test',
    format: 'html',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  const htmlStr = htmlRes.buffer.toString('utf8');
  assert.ok(htmlStr.includes('stem-table'), 'HTML export should render a structured stem table');
  assert.ok(htmlStr.includes('<th>सूची-I</th>'));

  const pdfRes = await generateExportFile([q50Item], {
    title: 'Physics Match-the-Following Test',
    format: 'pdf',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: true,
  });
  assert.equal(pdfRes.buffer.subarray(0, 4).toString('ascii'), '%PDF');
  assert.ok(pdfRes.buffer.length > 5000);
});

test('exports Physics questions with bare LaTeX, powers, subscripts, and degree signs cleanly to DOCX and PDF without raw commands', async () => {
  const physicsItem: ExportQuestionItem = {
    originalNumber: '12',
    sequenceIndex: 0,
    questionText: [
      'पलायन वेग और घूर्णन जड़त्व के संदर्भ में निम्नलिखित पर विचार कीजिए:',
      '1. पलायन वेग का मान 11.2\\text{ km/s} होता है।',
      '2. यदि किसी वस्तु को 30^\\circ के बजाय 60^\\circ के कोण पर फेंका जाए तो घूर्णन जड़त्व \\text{kg}\\cdot\\text{m}^2 बदलता है।',
    ].join('\n'),
    options: [
      { key: 'A', text: 'केवल 1 (11.2\\text{ km/s})' },
      { key: 'B', text: 'केवल 2 (\\text{kg}\\cdot\\text{m}^2)' },
      { key: 'C', text: '1 और 2 दोनों (10^{-3} m/s^2)' },
      { key: 'D', text: 'न तो 1, न ही 2 (H_2O)' },
    ],
    correctOption: 'A',
    correctAnswerText: 'केवल 1 (11.2\\text{ km/s})',
    explanation: [
      'मूल अवधारणा: पलायन वेग $v_e = \\sqrt{2gR} \\Rightarrow 11.2\\text{ km/s}$ प्रक्षेपण कोण (30^\\circ या 60^\\circ) पर निर्भर नहीं करता।',
      'महत्वपूर्ण तथ्य:',
      '• घूर्णन जड़त्व का SI मात्रक \\text{kg}\\cdot\\text{m}^2 तथा गुरुत्वीय त्वरण 9.8\\text{ m/s}^2 होता है।',
      '• जल का रासायनिक सूत्र H_2O और दाब मात्रक 10^{-3} Pa में व्यक्त किया जा सकता है।',
    ].join('\n'),
    subject: 'Physics',
    topic: 'Gravitation',
    difficulty: 'Medium',
    language: 'Hindi',
    reviewStatus: 'approved',
  };

  // 1. Verify Word (.docx) renders native <sup>/<sub> tags and ZERO raw \text{...}
  const docxRes = await generateExportFile([physicsItem], {
    title: 'Physics Formula Export Test',
    format: 'docx',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: 'Earthpuls',
    footerText: 'Earthpuls',
    watermarkText: '',
    showPageNumbers: true,
  });
  const { value: docxHtml } = await mammoth.convertToHtml({ buffer: docxRes.buffer });
  assert.ok(!docxHtml.includes('\\text{'), 'DOCX must never leak raw \\text{ commands');
  assert.ok(!docxHtml.includes('^\\circ'), 'DOCX must convert ^\\circ to °');
  assert.ok(docxHtml.includes('11.2 km/s'), 'DOCX should preserve 11.2 km/s cleanly');
  assert.ok(docxHtml.includes('30°') && docxHtml.includes('60°'), 'DOCX should render degree symbols cleanly');
  assert.ok(docxHtml.includes('<sup>2</sup>'), 'DOCX should emit native Word superscript for m²');
  assert.ok(docxHtml.includes('<sup>-3</sup>'), 'DOCX should emit native Word superscript for 10⁻³');
  assert.ok(docxHtml.includes('<sub>2</sub>'), 'DOCX should emit native Word subscript for H₂O');

  // 2. Verify PDF generates cleanly with mixed NotoDeva + DejaVuMath fonts and ZERO raw \text{...}
  const pdfRes = await generateExportFile([physicsItem], {
    title: 'Physics Formula Export Test',
    format: 'pdf',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: true,
    numberingMode: 'original',
    headerText: 'Earthpuls',
    footerText: 'Earthpuls',
    watermarkText: '',
    showPageNumbers: true,
  });
  assert.equal(pdfRes.buffer.subarray(0, 4).toString('ascii'), '%PDF');
  const extracted = await extractText(new Uint8Array(pdfRes.buffer), { mergePages: true });
  const pdfText = Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text || '');
  assert.ok(!pdfText.includes('\\text{'), 'PDF must never leak raw \\text{ commands');
  assert.ok(!pdfText.includes('^\\circ'), 'PDF must never leak raw ^\\circ commands');
  assert.ok(pdfText.includes('11.2 km/s'), 'PDF should embed readable 11.2 km/s');
  assert.ok(pdfText.includes('30°'), 'PDF should embed readable degree symbol');
  assert.ok(pdfText.includes('kg·m²'), 'PDF should embed readable kg·m² via DejaVuSans');
  assert.ok(/[\u0900-\u097F]/.test(pdfText), 'PDF should embed genuine Hindi Devanagari glyphs alongside math');
});

test('embeds real PNG diagram pictures in Word (.docx) & PDF, SVG figures in HTML, and clean labels in TXT & CSV', async () => {
  const escapeSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320">',
    '<rect x="0" y="0" width="640" height="320" fill="#FFFFFF"/>',
    '<circle cx="140" cy="230" r="56" fill="#EFF6FF" stroke="#0284C7" stroke-width="2.5"/>',
    '<text x="140" y="236" text-anchor="middle" font-size="14" fill="#0F172A">पृथ्वी (Earth)</text>',
    '<line x1="185" y1="190" x2="430" y2="85" stroke="#0D9488" stroke-width="3"/>',
    '<text x="340" y="75" font-size="14" fill="#0F766E">पलायन वेग vₑ = 11.2 km/s (30° / 60° स्वतंत्र)</text>',
    '</svg>',
  ].join('');

  const diagramItem: ExportQuestionItem = {
    originalNumber: '15',
    sequenceIndex: 0,
    questionText: 'पृथ्वी पर पलायन वेग (Escape Velocity) का मान कितना होता है?',
    options: [
      { key: 'A', text: '11.2 km/s' },
      { key: 'B', text: '7.9 km/s' },
      { key: 'C', text: '9.8 m/s²' },
      { key: 'D', text: '2.38 km/s' },
    ],
    correctOption: 'A',
    correctAnswerText: '11.2 km/s',
    explanation: [
      'मूल अवधारणा: पलायन वेग वह न्यूनतम वेग है जिससे फेंकी गई वस्तु पृथ्वी के गुरुत्वीय क्षेत्र से बाहर निकल जाती है।',
      'महत्वपूर्ण तथ्य:',
      '• पलायन वेग vₑ = √(2gR) ≈ 11.2 km/s।',
      '• यह प्रक्षेपण कोण (30° या 60°) पर निर्भर नहीं करता।',
      '',
      '```diagram',
      'caption: पृथ्वी से पलायन वेग आरेख (Escape Velocity = 11.2 km/s)',
      escapeSvg,
      '```',
    ].join('\n'),
    subject: 'Physics',
    topic: 'Escape Velocity',
    difficulty: 'Medium',
    language: 'Hindi',
    reviewStatus: 'approved',
  };

  // 1. Word (.docx) embeds real PNG picture (<img src="data:image/png;base64,...") and caption
  const docxRes = await generateExportFile([diagramItem], {
    title: 'Physics Diagram Export',
    format: 'docx',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: 'Earthpuls',
    footerText: 'Earthpuls',
    watermarkText: '',
    showPageNumbers: true,
  });
  const { value: docxHtml } = await mammoth.convertToHtml({ buffer: docxRes.buffer });
  assert.ok(docxHtml.includes('data:image/png;base64,'), 'DOCX must embed a real rasterized PNG picture');
  assert.ok(docxHtml.includes('पृथ्वी से पलायन वेग आरेख'), 'DOCX must include the figure caption');
  assert.ok(!docxHtml.includes('<svg'), 'DOCX must not dump raw <svg> text');

  // 2. PDF embeds real PNG picture + caption
  const pdfRes = await generateExportFile([diagramItem], {
    title: 'Physics Diagram Export',
    format: 'pdf',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: true,
    numberingMode: 'original',
    headerText: 'Earthpuls',
    footerText: 'Earthpuls',
    watermarkText: '',
    showPageNumbers: true,
  });
  assert.equal(pdfRes.buffer.subarray(0, 4).toString('ascii'), '%PDF');
  assert.ok(pdfRes.buffer.length > 12000, 'PDF with embedded PNG diagram should include image stream bytes');
  const extractedPdf = await extractText(new Uint8Array(pdfRes.buffer), { mergePages: true });
  const pdfText = Array.isArray(extractedPdf.text) ? extractedPdf.text.join('\n') : String(extractedPdf.text || '');
  assert.ok(pdfText.includes('Figure:'), 'PDF should render figure caption');
  assert.ok(!pdfText.includes('<svg'), 'PDF must never dump raw <svg> markup');

  // 3. HTML renders clean <figure class="exp-diagram"><svg...>
  const htmlRes = await generateExportFile([diagramItem], {
    title: 'Physics Diagram Export',
    format: 'html',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  const htmlStr = htmlRes.buffer.toString('utf8');
  assert.ok(htmlStr.includes('<figure class="exp-diagram"><svg'), 'HTML must embed sanitized SVG figure');
  assert.ok(htmlStr.includes('<figcaption>चित्र / Figure:'), 'HTML must include figure caption');

  // 4. TXT & CSV replace raw SVG with clean [चित्र / Diagram: ...]
  const txtRes = await generateExportFile([diagramItem], {
    title: 'Physics Diagram Export',
    format: 'txt',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: true,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  const txtStr = txtRes.buffer.toString('utf8');
  assert.ok(txtStr.includes('[चित्र / Diagram:'), 'TXT should include clean diagram reference');
  assert.ok(!txtStr.includes('<svg'), 'TXT must not leak raw <svg>');

  const csvRes = await generateExportFile([diagramItem], {
    title: 'Physics Diagram Export',
    format: 'csv',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  const csvStr = csvRes.buffer.toString('utf8');
  assert.ok(csvStr.includes('[चित्र / Diagram:'), 'CSV should include clean diagram label');
  assert.ok(!csvStr.includes('<svg'), 'CSV must not bloat cells with raw <svg>');
});

test('exports real raster FLUX PNG imageDataUrl cleanly to DOCX, PDF, HTML, and TXT without raw base64 leaks', async () => {
  const tinyPngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const fluxDataUrl = `data:image/png;base64,${tinyPngB64}`;

  const fluxItem: ExportQuestionItem = {
    originalNumber: '15',
    sequenceIndex: 0,
    questionText: 'सक्रिय ज्वालामुखी के मुख्य भाग कौन-से हैं?',
    options: [
      { key: 'A', text: 'मैग्मा कक्ष एवं क्रेटर' },
      { key: 'B', text: 'केवल तलछट' },
      { key: 'C', text: 'केवल हिमनद' },
      { key: 'D', text: 'इनमें से कोई नहीं' },
    ],
    correctOption: 'A',
    correctAnswerText: 'मैग्मा कक्ष एवं क्रेटर',
    explanation: [
      'मूल अवधारणा: ज्वालामुखी के भीतर मैग्मा कक्ष, नलिका (Vent) और शीर्ष पर क्रेटर होता है।',
      '',
      '```diagram',
      'caption: ज्वालामुखी की आंतरिक संरचना',
      'kind: ai_image',
      'source: Cloudflare FLUX',
      `image: ${fluxDataUrl}`,
      '```',
    ].join('\n'),
    subject: 'Geography',
    topic: 'Volcanoes',
    difficulty: 'Easy',
    language: 'Hindi',
    reviewStatus: 'approved',
  };

  const docxRes = await generateExportFile([fluxItem], {
    title: 'FLUX Image Export',
    format: 'docx',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: 'Earthpuls',
    footerText: 'Earthpuls',
    watermarkText: '',
    showPageNumbers: false,
  });
  const { value: htmlFromDocx } = await mammoth.convertToHtml({ buffer: docxRes.buffer });
  assert.ok(htmlFromDocx.includes('<img src="data:image/png;base64,'), 'DOCX must embed raster FLUX image');
  assert.ok(htmlFromDocx.includes('ज्वालामुखी की आंतरिक संरचना'), 'DOCX must include caption');

  const pdfRes = await generateExportFile([fluxItem], {
    title: 'FLUX Image Export',
    format: 'pdf',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  assert.equal(pdfRes.buffer.subarray(0, 4).toString('ascii'), '%PDF');

  const htmlRes = await generateExportFile([fluxItem], {
    title: 'FLUX Image Export',
    format: 'html',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  const htmlStr = htmlRes.buffer.toString('utf8');
  assert.ok(htmlStr.includes(`<figure class="exp-diagram"><img src="${fluxDataUrl}"`), 'HTML must embed raster FLUX img');

  const txtRes = await generateExportFile([fluxItem], {
    title: 'FLUX Image Export',
    format: 'txt',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  const txtStr = txtRes.buffer.toString('utf8');
  assert.ok(txtStr.includes('[चित्र / Diagram: ज्वालामुखी की आंतरिक संरचना]'));
  assert.ok(!txtStr.includes('data:image/png'), 'TXT must not leak base64 image data');
});

test('exports Image-1 dotless numbered solutions (1 ..., 2 ..., 9 ...) and Image-2 plane-mirror diagram cleanly across DOCX, PDF, HTML, MD, and TXT', async () => {
  const mirrorSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 340">',
    '<rect x="0" y="0" width="640" height="340" fill="#FFFFFF"/>',
    '<line x1="120" y1="210" x2="520" y2="210" stroke="#111827" stroke-width="2"/>',
    '<line x1="320" y1="45" x2="320" y2="305" stroke="#111827" stroke-width="1.5" stroke-dasharray="5 4"/>',
    '<line x1="160" y1="80" x2="320" y2="210" stroke="#111827" stroke-width="2"/>',
    '<line x1="320" y1="210" x2="480" y2="80" stroke="#111827" stroke-width="2"/>',
    '<text x="320" y="34" text-anchor="middle" font-size="14" fill="#111827">अभिलम्ब</text>',
    '<text x="275" y="130" font-size="13" fill="#111827">60°</text>',
    '<text x="360" y="130" font-size="13" fill="#111827">60°</text>',
    '</svg>',
  ].join('');

  const items: ExportQuestionItem[] = [
    {
      originalNumber: '1',
      sequenceIndex: 0,
      questionText: 'भारतीय संविधान के विदेशी स्रोतों का सही मिलान चुनिए।',
      options: [
        { key: 'A', text: '1-कनाडा, 2-दक्षिण अफ्रीका, 3-जापान, 4-ऑस्ट्रेलिया' },
        { key: 'B', text: '1-अमेरिका, 2-ब्रिटेन, 3-फ्रांस, 4-रूस' },
        { key: 'C', text: '1-आयरलैंड, 2-जर्मनी, 3-कनाडा, 4-जापान' },
        { key: 'D', text: 'इनमें से कोई नहीं' },
      ],
      correctOption: 'A',
      correctAnswerText: '1-कनाडा, 2-दक्षिण अफ्रीका, 3-जापान, 4-ऑस्ट्रेलिया',
      explanation: [
        '1 एक मजबूत केंद्र वाली संघीय व्यवस्था कनाडा से उधार ली गई है।',
        '2 संविधान संशोधन प्रक्रिया दक्षिण अफ्रीका से ली गई है।',
        '9 इसलिए विकल्प A सभी चार जोड़ियों से सही ढंग से मेल खाता है।',
      ].join('\n'),
      subject: 'Polity',
      topic: 'Sources of Constitution',
      difficulty: 'Medium',
      language: 'Hindi',
      reviewStatus: 'approved',
    },
    {
      originalNumber: '2',
      sequenceIndex: 1,
      questionText: 'प्रकाश की किरण अभिलम्ब से 60° के कोण पर समतल दर्पण पर आपतित होती है। परावर्तित किरण और अभिलम्ब के बीच कोण कितना होगा?',
      options: [
        { key: 'A', text: '30°' },
        { key: 'B', text: '60°' },
        { key: 'C', text: '90°' },
        { key: 'D', text: '120°' },
      ],
      correctOption: 'B',
      correctAnswerText: '60°',
      explanation: [
        '1 परावर्तन के नियम से आपतन कोण = परावर्तन कोण होता है।',
        '2 यहाँ अभिलम्ब से आपतित किरण का कोण 60° है, अतः परावर्तन कोण = 60° होगा।',
        '',
        '```diagram',
        'caption: समतल दर्पण पर प्रकाश का परावर्तन (60°)',
        'kind: scientific_svg',
        'source: Python Science SVG',
        mirrorSvg,
        '```',
      ].join('\n'),
      subject: 'Physics',
      topic: 'Optics',
      difficulty: 'Easy',
      language: 'Hindi',
      reviewStatus: 'approved',
    },
  ];

  // DOCX inline + Discussion
  const docxInline = await generateExportFile(items, {
    title: 'Dotless Numbered Format Test',
    format: 'docx',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  });
  const { value: docxText } = await mammoth.extractRawText({ buffer: docxInline.buffer });
  assert.ok(docxText.includes('Answer : A'), 'DOCX inline should show Answer : A without brackets');
  assert.ok(!docxText.includes('Answer : (A)'), 'DOCX inline must NOT wrap answer key in brackets');
  assert.ok(docxText.includes('Solution:'), 'DOCX inline should show Solution:');
  assert.ok(docxText.includes('1 एक मजबूत केंद्र'), 'DOCX should keep dotless "1 ..." marker');
  assert.ok(!docxText.includes('1. एक मजबूत केंद्र'), 'DOCX must NOT emit "1." dot after number');
  assert.ok(docxText.includes('9 इसलिए विकल्प A'), 'DOCX should keep dotless "9 ..." marker');

  // PDF separateAnswerKey (Discussion mode)
  const pdfDiscussion = await generateExportFile(items, {
    title: 'Dotless Numbered Format Test',
    format: 'pdf',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: true,
    numberingMode: 'original',
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: true,
  });
  const extractedPdf = await extractText(new Uint8Array(pdfDiscussion.buffer), { mergePages: true });
  const pdfText = Array.isArray(extractedPdf.text) ? extractedPdf.text.join('\n') : String(extractedPdf.text || '');
  assert.ok(pdfText.includes('1') && pdfText.includes('9'), 'PDF Discussion should render numbered points');
  assert.ok(!/1\.\s+एक\s+मजबूत/.test(pdfText), 'PDF must NOT emit "1." dot before Hindi point');

  // HTML, Markdown, TXT
  const htmlStr = (
    await generateExportFile(items, {
      title: 'Test',
      format: 'html',
      includeAnswers: true,
      includeExplanations: true,
      separateAnswerKey: false,
      numberingMode: 'original',
      headerText: '',
      footerText: '',
      watermarkText: '',
      showPageNumbers: false,
    })
  ).buffer.toString('utf8');
  assert.ok(htmlStr.includes('<strong>Answer :</strong> A'), 'HTML should show Answer : A without brackets');
  assert.ok(htmlStr.includes('<div class="exp-title">Solution:</div>'), 'HTML should show exact Solution: header');
  assert.ok(htmlStr.includes('<strong class="num-marker">1</strong>'), 'HTML should render dotless num-marker');
  assert.ok(!htmlStr.includes('<strong class="num-marker">1.</strong>'));

  const mdStr = (
    await generateExportFile(items, {
      title: 'Test',
      format: 'md',
      includeAnswers: true,
      includeExplanations: true,
      separateAnswerKey: false,
      numberingMode: 'original',
      headerText: '',
      footerText: '',
      watermarkText: '',
      showPageNumbers: false,
    })
  ).buffer.toString('utf8');
  assert.ok(mdStr.includes('**Answer :** A'), 'Markdown should emit **Answer :** A without brackets');
  assert.ok(mdStr.includes('**Solution:**'), 'Markdown should emit **Solution:**');
  assert.ok(mdStr.includes('  **1** एक मजबूत केंद्र'), 'Markdown should emit dotless **1**');

  const txtInlineStr = (
    await generateExportFile(items, {
      title: 'Test',
      format: 'txt',
      includeAnswers: true,
      includeExplanations: true,
      separateAnswerKey: false,
      numberingMode: 'original',
      headerText: '',
      footerText: '',
      watermarkText: '',
      showPageNumbers: false,
    })
  ).buffer.toString('utf8');
  assert.ok(txtInlineStr.includes('Answer : A\n\nSolution:'), 'TXT inline should emit Answer : A and Solution:');
  assert.ok(!txtInlineStr.includes('Answer : (A)'), 'TXT must NOT put brackets around A');

  const txtDiscussionStr = (
    await generateExportFile(items, {
      title: 'Test',
      format: 'txt',
      includeAnswers: true,
      includeExplanations: true,
      separateAnswerKey: true,
      numberingMode: 'original',
      headerText: '',
      footerText: '',
      watermarkText: '',
      showPageNumbers: false,
    })
  ).buffer.toString('utf8');
  assert.ok(txtDiscussionStr.includes('  1 एक मजबूत केंद्र'), 'TXT Discussion should emit dotless "  1 ..."');
  assert.ok(txtDiscussionStr.includes('  9 इसलिए विकल्प A'), 'TXT Discussion should emit dotless "  9 ..."');
});

test('fills non-final PDF pages cleanly down to the footer without half-blank diagram or question breaks', async () => {
  const diagramSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">',
    '<rect width="640" height="360" fill="#FFFFFF"/>',
    '<circle cx="320" cy="180" r="95" fill="#E0F2FE" stroke="#0284C7" stroke-width="3"/>',
    '<text x="320" y="186" text-anchor="middle" font-size="18" fill="#0F172A">Force Diagram</text>',
    '</svg>',
  ].join('');

  const items: ExportQuestionItem[] = Array.from({ length: 8 }, (_, idx) => ({
    originalNumber: String(idx + 1),
    sequenceIndex: idx,
    questionText: [
      'निम्नलिखित कथनों पर विचार कीजिए:',
      '1. बल, वेग और त्वरण सदिश राशियाँ हैं।',
      '2. दाब, ऊर्जा और कार्य अदिश राशियाँ हैं।',
      '3. विद्युत धारा में दिशा होने पर भी यह अदिश राशि है।',
      '4. सदिश राशियाँ हमेशा एकल विमीय होती हैं।',
    ].join('\n'),
    options: [
      { key: 'A', text: 'केवल 1 और 2' },
      { key: 'B', text: 'केवल 1, 2 और 3' },
      { key: 'C', text: 'केवल 2 और 4' },
      { key: 'D', text: 'सभी कथन सही हैं' },
    ],
    correctOption: 'B',
    correctAnswerText: 'केवल 1, 2 और 3',
    explanation: [
      '1 मूल अवधारणा: भौतिक राशियों को परिमाण और दिशा के आधार पर वर्गीकृत किया जाता है।',
      '2 कथन 1 सही है क्योंकि बल, वेग और त्वरण में परिमाण और दिशा दोनों होती हैं।',
      '3 कथन 2 सही है क्योंकि दाब, ऊर्जा और कार्य अदिश राशियाँ हैं।',
      '4 कथन 3 सही है क्योंकि विद्युत धारा सदिश योग के नियम का पालन नहीं करती।',
      '5 कथन 4 असत्य है क्योंकि सदिश राशियाँ त्रिविमीय अंतरिक्ष में भी कार्य करती हैं।',
      '6 अतः सही उत्तर विकल्प B है।',
      ...(idx < 3 ? ['', '```diagram', 'caption: बल एवं सदिश आरेख', diagramSvg, '```'] : []),
    ].join('\n'),
    subject: 'Physics',
    topic: 'Scalars and Vectors',
    difficulty: 'Medium',
    language: 'Hindi',
    reviewStatus: 'approved',
  }));

  const res = await generateExportFile(items, {
    title: 'Dense Page Fill Test',
    format: 'pdf',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original',
    headerText: 'Dense Page Fill Test',
    footerText: 'Exported from Earthpuls',
    watermarkText: 'Earthpuls',
    showPageNumbers: true,
  });

  const doc = await getDocumentProxy(new Uint8Array(res.buffer));
  assert.ok(doc.numPages >= 3, `Expected multi-page PDF, got ${doc.numPages}`);

  for (let p = 1; p < doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    let minBodyY = vp.height;
    for (const item of tc.items as Array<{ str?: string; transform: number[] }>) {
      const s = (item.str || '').trim();
      if (!s) continue;
      const y = item.transform[5];
      if (y < 36 || y > vp.height - 34) continue;
      if (y < minBodyY) minBodyY = y;
    }
    const fillPct = ((vp.height - 44 - minBodyY) / (vp.height - 44 - 36)) * 100;
    assert.ok(fillPct >= 86, `Expected page ${p}/${doc.numPages} to be densely filled (>=86%), got ${fillPct.toFixed(1)}%`);
  }
});

test('formats all questions consistently as Q1. / 1 2 3 4 / A. B. C. D. / Answer : A across TXT, HTML, MD, DOCX, and PDF', async () => {
  const stmtItem: ExportQuestionItem = {
    originalNumber: '1',
    sequenceIndex: 0,
    questionText:
      'निम्नलिखित कथनों पर विचार कीजिए: 1. पहला कथन 2. दूसरा कथन 3. तीसरा कथन 4. चौथा कथन',
    options: [
      { key: 'A', text: 'केवल 1 और 2' },
      { key: 'B', text: 'केवल 2 और 3' },
      { key: 'C', text: 'केवल 1, 3 और 4' },
      { key: 'D', text: 'उपर्युक्त सभी' },
    ],
    correctOption: 'A',
    correctAnswerText: 'केवल 1 और 2',
    explanation: '1 पहला और दूसरा कथन सही है।\n2 अतः विकल्प A सही है।',
    subject: 'Polity',
    topic: 'Statements',
    difficulty: 'Medium',
    language: 'Hindi',
    reviewStatus: 'approved',
  };
  const baseCfg = {
    title: 'Standard Format Test',
    includeAnswers: true,
    includeExplanations: true,
    separateAnswerKey: false,
    numberingMode: 'original' as const,
    headerText: '',
    footerText: '',
    watermarkText: '',
    showPageNumbers: false,
  };

  const txtOut = (await generateExportFile([stmtItem], { ...baseCfg, format: 'txt' })).buffer.toString('utf8');
  assert.ok(txtOut.includes('Q1. निम्नलिखित कथनों पर विचार कीजिए:'), 'TXT must use Q1. label');
  assert.ok(txtOut.includes('\n1 पहला कथन\n2 दूसरा कथन\n3 तीसरा कथन\n4 चौथा कथन\n'), 'TXT must put statements 1-4 on separate lines');
  assert.ok(txtOut.includes('\nA. केवल 1 और 2\nB. केवल 2 और 3\nC. केवल 1, 3 और 4\nD. उपर्युक्त सभी\n'), 'TXT must use A. B. C. D.');
  assert.ok(txtOut.includes('\nAnswer : A\n'), 'TXT must use Answer : A');

  const htmlOut = (await generateExportFile([stmtItem], { ...baseCfg, format: 'html' })).buffer.toString('utf8');
  assert.ok(htmlOut.includes('<h3>Q1. '), 'HTML must use Q1.');
  assert.ok(htmlOut.includes('<strong>A.</strong>'), 'HTML must use A.');
  assert.ok(htmlOut.includes('<strong>Answer :</strong> A'), 'HTML must use Answer : A');
  assert.ok(htmlOut.includes('<p class="stem-line">1 पहला कथन</p>'), 'HTML must split statement 1');

  const mdOut = (await generateExportFile([stmtItem], { ...baseCfg, format: 'md' })).buffer.toString('utf8');
  assert.ok(mdOut.includes('### Q1. '), 'MD must use Q1.');
  assert.ok(mdOut.includes('- **A.** '), 'MD must use A.');
  assert.ok(mdOut.includes('**Answer :** A'), 'MD must use Answer : A');

  const docxOut = await generateExportFile([stmtItem], {
    ...baseCfg,
    title: 'BPSC & General Studies Practice Set',
    headerText: 'BPSC & General Studies Practice Set',
    watermarkText: 'Earthpuls',
    footerText: 'Exported from Earthpuls',
    format: 'docx',
  });
  const { value: docxText } = await mammoth.extractRawText({ buffer: docxOut.buffer });
  assert.ok(docxText.includes('Q1. '), 'DOCX must use Q1.');
  assert.ok(docxText.includes('1 पहला कथन'), 'DOCX must include statement 1');
  assert.ok(docxText.includes('A. केवल 1 और 2'), 'DOCX must use A.');
  assert.ok(docxText.includes('Answer : A'), 'DOCX must use Answer : A');
  assert.ok(!docxText.includes('BPSC & General Studies Practice Set'), 'DOCX must NOT render title banner');
  assert.ok(!docxText.includes('With Answers & Point-wise Solutions'), 'DOCX must NOT render subtitle banner');

  const docxZipEntries = Object.keys((await (await import('jszip')).default.loadAsync(docxOut.buffer)).files);
  assert.ok(!docxZipEntries.some((name) => name.includes('word/header')), 'DOCX must NOT include running header XML');

  const pdfOut = await generateExportFile([stmtItem], {
    ...baseCfg,
    title: 'BPSC & General Studies Practice Set',
    headerText: 'Earthpuls — Official Practice Set',
    watermarkText: 'Earthpuls',
    format: 'pdf',
  });
  const extracted = await extractText(new Uint8Array(pdfOut.buffer), { mergePages: true });
  const pdfText = Array.isArray(extracted.text) ? extracted.text.join('\n') : String(extracted.text || '');
  assert.ok(pdfText.includes('Q1.'), 'PDF must use Q1.');
  assert.ok(pdfText.includes('A.'), 'PDF must use A.');
  assert.ok(pdfText.includes('Answer : A'), 'PDF must use Answer : A');
  assert.ok(!pdfText.includes('BPSC & General Studies Practice Set'), 'PDF must NOT render title banner text');
  assert.ok(!pdfText.includes('Official Practice Set'), 'PDF must NOT render top running header text');
  assert.ok(!pdfText.includes('With Answers'), 'PDF must NOT render subtitle banner text');
  assert.ok(!pdfText.includes('Exported from Earthpuls'), 'PDF must NOT render branded footer text');
});
