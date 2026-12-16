import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDiagramsFromExplanation,
  questionBenefitsFromDiagram,
  sanitizeDiagramSvg,
  serializeDiagramBlock,
  upsertDiagramInExplanation,
} from './diagramHelper.ts';
import { renderDiagramSvgToPng } from './diagramRenderer.ts';

const SAMPLE_PHYSICS_SVG = `
<svg viewBox="0 0 640 300" xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="640" height="300" fill="#FFFFFF"/>
  <circle cx="180" cy="210" r="65" fill="#E0F2FE" stroke="#0D9488" stroke-width="2.5"/>
  <text x="180" y="216" text-anchor="middle" font-size="16" font-weight="bold" fill="#0F172A">पृथ्वी (Earth)</text>
  <line x1="230" y1="168" x2="430" y2="95" stroke="#0D9488" stroke-width="2.5"/>
  <line x1="230" y1="168" x2="365" y2="40" stroke="#EA580C" stroke-width="2.5" stroke-dasharray="6 4"/>
  <text x="445" y="96" font-size="14" fill="#0F172A">30° → v = 11.2 km/s</text>
  <text x="380" y="46" font-size="14" fill="#EA580C">60° → v = 11.2 km/s</text>
</svg>
`;

test('sanitizes SVG diagrams by stripping scripts/events while keeping valid vector graphics', () => {
  const malicious = `<svg viewBox="0 0 400 200" onclick="alert(1)"><script>evil()</script><rect x="10" y="10" width="100" height="50" fill="#0D9488" onload="hack()"/><text x="20" y="40">Safe Label</text></svg>`;
  const clean = sanitizeDiagramSvg(malicious);
  assert.ok(clean, 'Sanitized SVG should not be null');
  assert.ok(!clean!.includes('<script'), 'Must strip script tags');
  assert.ok(!clean!.includes('onclick'), 'Must strip inline event handlers');
  assert.ok(!clean!.includes('onload'), 'Must strip onload attributes');
  assert.ok(clean!.includes('xmlns="http://www.w3.org/2000/svg"'), 'Must ensure xmlns');
  assert.ok(clean!.includes('Safe Label'), 'Must keep legitimate text labels');
});

test('serializes, extracts, and upserts diagram blocks cleanly inside explanations', () => {
  const baseExp = 'मूल अवधारणा: पलायन वेग प्रक्षेपण कोण पर निर्भर नहीं करता।\n• मान: 11.2 km/s';
  const updated = upsertDiagramInExplanation(baseExp, {
    caption: 'पलायन वेग और प्रक्षेपण कोण (30° vs 60°)',
    svg: SAMPLE_PHYSICS_SVG,
  });
  assert.ok(updated.includes('```diagram'));
  assert.ok(updated.includes('caption: पलायन वेग और प्रक्षेपण कोण (30° vs 60°)'));

  const extracted = extractDiagramsFromExplanation(updated);
  assert.equal(extracted.diagrams.length, 1);
  assert.equal(extracted.diagrams[0].caption, 'पलायन वेग और प्रक्षेपण कोण (30° vs 60°)');
  assert.ok(extracted.diagrams[0].svg?.startsWith('<svg'));
  assert.equal(extracted.textOnly, baseExp);

  // Removing diagram restores exact original text
  const removed = upsertDiagramInExplanation(updated, null);
  assert.equal(removed, baseExp);
});

test('rasterizes Hindi + English + Math SVG diagram to a crisp PNG buffer via @resvg/resvg-js', () => {
  const block = serializeDiagramBlock({
    caption: 'Escape Velocity Diagram',
    svg: SAMPLE_PHYSICS_SVG,
  });
  const { diagrams } = extractDiagramsFromExplanation(block);
  assert.ok(diagrams[0].svg, 'Expected extracted SVG string');
  const rendered = renderDiagramSvgToPng(diagrams[0].svg, 800);
  assert.ok(rendered, 'Expected valid PNG output');
  assert.equal(rendered!.width, 800);
  assert.ok(rendered!.height > 200);
  // Check PNG signature bytes: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(rendered!.png[0], 0x89);
  assert.equal(rendered!.png[1], 0x50);
  assert.equal(rendered!.png[2], 0x4e);
  assert.equal(rendered!.png[3], 0x47);
  assert.ok(rendered!.png.length > 3000, 'Rendered PNG should contain rich raster data');
});

test('detects visual/diagram-worthy exam questions accurately', () => {
  assert.equal(
    questionBenefitsFromDiagram({
      questionText: 'यदि किसी वस्तु को 30° के कोण पर फेंका जाए तो पलायन वेग का मान क्या होगा?',
      subject: 'Physics',
    }),
    true,
  );
  assert.equal(
    questionBenefitsFromDiagram({
      questionText: 'मनुष्य के हृदय में कितने कोष्ठ होते हैं?',
      subject: 'Biology',
    }),
    true,
  );
  assert.equal(
    questionBenefitsFromDiagram({
      questionText: 'भारत के प्रथम राष्ट्रपति कौन थे?',
      subject: 'History',
    }),
    false,
  );
  assert.equal(
    questionBenefitsFromDiagram({
      questionText: 'प्रकाश की किरण अभिलम्ब से 60° के कोण पर समतल दर्पण पर आपतित होती है, परावर्तन कोण क्या होगा?',
      subject: 'Physics',
    }),
    true,
  );
  assert.equal(
    questionBenefitsFromDiagram({
      questionText: 'सूची-I को सूची-II से सुमेलित कीजिए: संविधान संशोधन प्रक्रिया दक्षिण अफ्रीका से तथा समवर्ती सूची ऑस्ट्रेलिया से ली गई है।',
      subject: 'Polity',
    }),
    false,
  );
});

test('repairs bare ampersands and HTML entities in SVG labels so @resvg/resvg-js rasterizes cleanly', () => {
  const brokenSvg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240">
    <rect x="0" y="0" width="640" height="240" fill="#FFFFFF"/>
    <!-- Event A: Glass & Bullet -->
    <text x="320" y="48" text-anchor="middle" font-size="14" font-weight="bold" fill="#0F172A">Escape Velocity & Atmosphere Concept (30&deg;&nbsp;&mdash;&nbsp;60&deg;)</text>
    <text x="320" y="96" text-anchor="middle" font-size="12" fill="#334155">Key Formula & Statements: x < 5 &amp; y &times; z</text>
  </svg>`;
  const clean = sanitizeDiagramSvg(brokenSvg);
  assert.ok(clean && clean.includes('Escape Velocity &amp; Atmosphere Concept'));
  assert.ok(clean && clean.includes('30°'));
  assert.ok(clean && clean.includes('—'));
  assert.ok(clean && clean.includes('x &lt; 5 &amp; y × z'));

  const rendered = renderDiagramSvgToPng(brokenSvg, 800);
  assert.ok(rendered && rendered.png.length > 2000, 'Repaired SVG must rasterize via Resvg without malformed entity error');
});
