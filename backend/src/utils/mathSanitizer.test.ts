import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanMathForDocumentExport,
  convertLatexToReadableUnicode,
  normalizeBareLatexOutsideDelimiters,
  splitTextForPdfRuns,
  splitTextForWordRuns,
} from './mathSanitizer.ts';

test('converts bare undelimited Physics/Hindi LaTeX formulas into crisp Unicode without raw backslashes', () => {
  assert.equal(convertLatexToReadableUnicode('\\text{kg}\\cdot\\text{m}^2'), 'kg·m²');
  assert.equal(
    convertLatexToReadableUnicode('\\text{कुल चली गई दूरी} / \\text{कुल लगा समय}'),
    'कुल चली गई दूरी / कुल लगा समय',
  );
  assert.equal(convertLatexToReadableUnicode('70-80\\text{ km/h}'), '70-80 km/h');
  assert.equal(convertLatexToReadableUnicode('11.2\\text{ km/s}'), '11.2 km/s');
  assert.equal(convertLatexToReadableUnicode('30^\\circ के कोण के बजाय 60^\\circ'), '30° के कोण के बजाय 60°');
  assert.equal(convertLatexToReadableUnicode('समय : \\text{s} (सेकंड)'), 'समय : s (सेकंड)');
  assert.equal(convertLatexToReadableUnicode('m/s^2 और 10^{-3} तथा H_2O'), 'm/s² और 10⁻³ तथा H₂O');
  assert.equal(convertLatexToReadableUnicode('\\frac{v - u}{t} \\Rightarrow a'), '(v - u)/t ⇒ a');
});

test('preserves valid $...$ KaTeX blocks while cleaning bare LaTeX outside delimiters', () => {
  const mixed = 'बल $F = ma$ तथा जड़त्व आघूर्ण \\text{kg}\\cdot\\text{m}^2 और कोण 30^\\circ';
  const out = normalizeBareLatexOutsideDelimiters(mixed);
  assert.ok(out.includes('$F = ma$'), 'Should keep valid $...$ block for KaTeX');
  assert.ok(out.includes('kg·m²'), 'Should convert bare LaTeX outside $...$');
  assert.ok(out.includes('30°'), 'Should convert bare degree symbol outside $...$');
});

test('splits Word (.docx) runs into Devanagari, Latin, and native superScript/subScript segments', () => {
  const runs = splitTextForWordRuns('जड़त्व आघूर्ण: \\text{kg}\\cdot\\text{m}^2 और H_2O');
  assert.ok(runs.some((r) => r.script === 'deva' && r.text.includes('जड़त्व')));
  assert.ok(runs.some((r) => r.superScript === true && r.text === '2'));
  assert.ok(runs.some((r) => r.subScript === true && r.text === '2'));
});

test('routes superscripts, Greek symbols, and math arrows to math font (DejaVuSans) in Hindi PDF lines', () => {
  const runs = splitTextForPdfRuns('जड़त्व आघूर्ण = \\text{kg}\\cdot\\text{m}^2 \\Rightarrow 10^{-3}');
  assert.ok(runs.some((r) => r.fontRole === 'deva' && r.text.includes('जड़त्व')));
  assert.ok(runs.some((r) => r.fontRole === 'math' && r.text.includes('²')));
  assert.ok(runs.some((r) => r.fontRole === 'math' && r.text.includes('⇒')));
  assert.ok(runs.some((r) => r.fontRole === 'math' && r.text.includes('⁻³')));
  assert.equal(cleanMathForDocumentExport('$\\text{Ns}$'), 'Ns');
});
