import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSafeMathExpr, renderMathPlotSpecToSvg } from './mathDiagramPlotter.ts';
import { renderMermaidFlowchartToSvg, parseMermaidFlowchart } from './mermaidSvgRenderer.ts';
import {
  detectBestVisualKind,
  extractDiagramsFromExplanation,
  sanitizeRasterImageDataUrl,
  serializeDiagramBlock,
  upsertDiagramInExplanation,
} from './diagramHelper.ts';
import { renderVisualToRaster } from './diagramRenderer.ts';

test('evaluateSafeMathExpr evaluates polynomials, trig, implicit multiplication, and rejects unsafe input', () => {
  assert.equal(evaluateSafeMathExpr('x^2 - 2x + 1', 3), 4);
  assert.equal(evaluateSafeMathExpr('2(x + 3)', 4), 14);
  assert.ok(Math.abs(evaluateSafeMathExpr('sin(pi / 2)', 0) - 1) < 1e-9);
  assert.equal(evaluateSafeMathExpr('sqrt(16) + abs(-5)', 0), 9);
  assert.ok(Number.isNaN(evaluateSafeMathExpr('process.exit(1)', 0)));
  assert.ok(Number.isNaN(evaluateSafeMathExpr('1 / 0', 0)));
});

test('renderMathPlotSpecToSvg generates clean Cartesian, Geometry, Venn, and Bar SVGs', () => {
  const cartesian = renderMathPlotSpecToSvg({
    plotType: 'cartesian',
    title: 'परवलय y = x² - 4',
    xLabel: 'x-अक्ष',
    yLabel: 'y-अक्ष',
    xRange: [-4, 4],
    yRange: [-5, 10],
    curves: [{ expr: 'x^2 - 4', label: 'y = x² - 4' }],
    points: [
      { x: -2, y: 0, label: '(-2, 0)' },
      { x: 2, y: 0, label: '(2, 0)' },
      { x: 0, y: -4, label: 'शीर्ष (0, -4)', dropLines: true },
    ],
  });
  assert.ok(cartesian && cartesian.startsWith('<svg') && cartesian.includes('<path d="M'));
  assert.ok(cartesian.includes('शीर्ष (0, -4)'));

  const geometry = renderMathPlotSpecToSvg({
    plotType: 'geometry',
    title: 'समकोण त्रिभुज ABC (पाइथागोरस प्रमेय)',
    shapes: [
      {
        kind: 'polygon',
        points: [
          [0, 0],
          [4, 0],
          [0, 3],
        ],
        vertexLabels: ['B (90°)', 'C', 'A'],
        sideLabels: ['4 cm', '5 cm (कर्ण)', '3 cm'],
      },
    ],
  });
  assert.ok(geometry && geometry.includes('<polygon') && geometry.includes('5 cm (कर्ण)'));

  const venn = renderMathPlotSpecToSvg({
    plotType: 'venn',
    title: 'वेन आरेख (गणित एवं विज्ञान)',
    vennCircles: [
      { label: 'गणित', onlyText: '25' },
      { label: 'विज्ञान', onlyText: '20' },
    ],
    vennIntersection: '15',
    vennUniversal: 'कुल = 60',
  });
  assert.ok(venn && venn.includes('गणित') && venn.includes('15'));

  const bar = renderMathPlotSpecToSvg({
    plotType: 'bar',
    title: 'जीवधारियों की औसत चाल (km/h)',
    yLabel: 'चाल (km/h)',
    bars: [
      { label: 'घोड़ा/शेर', value: 75 },
      { label: 'कंगारू', value: 55 },
      { label: 'खरगोश', value: 42 },
    ],
  });
  assert.ok(bar && bar.includes('घोड़ा/शेर') && bar.includes('75'));
});

test('renderMermaidFlowchartToSvg parses Hindi/English flowchart TD & LR cleanly and handles cycles safely', () => {
  const code = `flowchart TD
    A([भारतीय संसद / Parliament]) --> B[राष्ट्रपति / President]
    A --> C[लोकसभा / Lok Sabha]
    A --> D[राज्यसभा / Rajya Sabha]
    C -->|धन विधेयक| E{अनुच्छेद 110}
    E -->|पारित| B`;
  const parsed = parseMermaidFlowchart(code);
  assert.ok(parsed && parsed.nodes.length === 5 && parsed.edges.length === 5);

  const svg = renderMermaidFlowchartToSvg(code, 'भारतीय संसद की संरचना');
  assert.ok(svg && svg.startsWith('<svg') && svg.includes('भारतीय संसद') && svg.includes('धन विधेयक'));
  assert.ok(svg.includes('<polygon')); // Diamond node E

  // 7-step linear TD chain should auto-wrap into a 2-row landscape serpentine layout (width > height)
  const longChain = `flowchart TD
    S1([धन विधेयक अनुच्छेद 110]) --> S2[राष्ट्रपति की पूर्व स्वीकृति]
    S2 --> S3[लोकसभा में प्रस्तुति]
    S3 --> S4[अध्यक्ष का प्रमाणन]
    S4 --> S5[राज्यसभा अधिकतम 14 दिन]
    S5 --> S6{सिफारिश स्वीकार?}
    S6 --> S7([राष्ट्रपति की अंतिम स्वीकृति])`;
  const longSvg = renderMermaidFlowchartToSvg(longChain, 'धन विधेयक प्रक्रिया');
  assert.ok(longSvg);
  const vb = longSvg.match(/viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(vb && Number(vb[1]) > Number(vb[2]), `Expected landscape viewBox, got ${vb?.[0]}`);
});

test('raster AI imageDataUrl round-trips safely through diagramHelper and diagramRenderer while rejecting XSS', () => {
  // Valid 1x1 PNG base64
  const tinyPngB64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const dataUrl = `data:image/png;base64,${tinyPngB64}`;

  assert.equal(sanitizeRasterImageDataUrl(dataUrl), dataUrl);
  assert.equal(sanitizeRasterImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), null);
  assert.equal(sanitizeRasterImageDataUrl('javascript:alert(1)'), null);

  const block = serializeDiagramBlock({
    caption: 'ज्वालामुखी की संरचना',
    imageDataUrl: dataUrl,
    visualKind: 'ai_image',
    source: 'Cloudflare FLUX',
  });
  assert.ok(block.includes('kind: ai_image'));
  assert.ok(block.includes('source: Cloudflare FLUX'));

  const merged = upsertDiagramInExplanation('मूल अवधारणा: ज्वालामुखी मैग्मा से बनता है।', {
    caption: 'ज्वालामुखी की संरचना',
    imageDataUrl: dataUrl,
    visualKind: 'ai_image',
    source: 'Cloudflare FLUX',
  });
  const extracted = extractDiagramsFromExplanation(merged);
  assert.equal(extracted.diagrams.length, 1);
  assert.equal(extracted.diagrams[0].imageDataUrl, dataUrl);
  assert.equal(extracted.diagrams[0].visualKind, 'ai_image');
  assert.equal(extracted.diagrams[0].source, 'Cloudflare FLUX');
  assert.ok(!extracted.textOnly.includes('data:image/png'));

  const raster = renderVisualToRaster(extracted.diagrams[0]);
  assert.ok(raster && raster.docType === 'png' && raster.width === 1 && raster.height === 1);
});

test('detectBestVisualKind selects appropriate Python-first engine per subject/question', () => {
  assert.equal(detectBestVisualKind({ questionText: 'त्रिभुज ABC का क्षेत्रफल ज्ञात कीजिए (पाइथागोरस प्रमेय)' }), 'math_plot');
  assert.equal(detectBestVisualKind({ questionText: 'भारतीय संसद में विधेयक पारित होने की प्रक्रिया का क्रम क्या है?' }), 'flowchart_mermaid');
  assert.equal(detectBestVisualKind({ questionText: 'सूची-I को सूची-II से सुमेलित कीजिए: औसत चाल, त्वरण, आवेग' }), 'python_fast_svg');
  assert.equal(detectBestVisualKind({ questionText: 'सक्रिय ज्वालामुखी से निकलने वाले लावा के बारे में बताएं' }), 'scientific_svg');
  assert.equal(
    detectBestVisualKind({ questionText: 'हड़प्पा सभ्यता के प्राचीन स्मारक के बारे में बताएं' }, { preferAiImage: true }),
    'ai_image',
  );
  assert.equal(detectBestVisualKind({ questionText: 'उत्तल लेंस द्वारा वास्तविक प्रतिबिंब कब बनता है?' }), 'scientific_svg');
});
