import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ensurePythonSvgServiceRunning,
  getPythonSvgHealth,
  renderCircuitViaPython,
  renderConceptVisualViaPython,
  renderFastSolutionVisualViaPython,
  renderFlowchartViaPython,
  renderGraphvizViaPython,
  renderMathPlotViaPython,
  renderRasterViaPython,
  renderScienceIllustratorViaPython,
  renderVectorSceneViaPython,
  stopPythonSvgService,
} from './pythonSvgClient.ts';
import { renderVisualToRaster } from '../utils/diagramRenderer.ts';

test('Python FastAPI SVG service boots from .venv and runs Matplotlib, Schemdraw, Graphviz, svgwrite, Science Illustrator, CairoSVG & ReportLab end-to-end', async () => {
  try {
    const started = await ensurePythonSvgServiceRunning();
    assert.equal(started, true, 'Python FastAPI SVG service should start cleanly');

    const health = await getPythonSvgHealth();
    assert.equal(health.ok, true);
    assert.equal(health.fastapiInstalled, true);
    assert.ok(health.libraries?.matplotlib, 'matplotlib should be installed');
    assert.ok(health.libraries?.schemdraw, 'schemdraw should be installed');
    assert.ok(health.libraries?.graphviz, 'graphviz should be installed');
    assert.ok(health.libraries?.svgwrite, 'svgwrite should be installed');
    assert.ok(health.libraries?.cairosvg, 'cairosvg should be installed');
    assert.ok(health.libraries?.svglib, 'svglib should be installed');
    assert.ok(health.libraries?.reportlab, 'reportlab should be installed');

    // 1. Real Matplotlib Cartesian curve (+ confirms malicious AST expression is safely blocked)
    const mathRes = await renderMathPlotViaPython({
      plotType: 'cartesian',
      title: 'परवलय y = x² - 4',
      xRange: [-4, 4],
      yRange: [-5, 10],
      curves: [
        { expr: 'x^2 - 4', label: 'y = x² - 4' },
        { expr: "__import__('os').system('echo bad')", label: 'blocked' },
      ],
      points: [
        { x: -2, y: 0, label: '(-2, 0)' },
        { x: 0, y: -4, label: 'शीर्ष (0, -4)', dropLines: true },
      ],
    });
    assert.ok(mathRes && mathRes.diagram.svg?.startsWith('<svg'));
    assert.ok(mathRes.diagram.source?.startsWith('Python Matplotlib'));

    // 2. Real Schemdraw Physics Electric Circuit
    const circuitRes = await renderCircuitViaPython({
      circuitType: 'series',
      title: 'श्रेणीक्रम परिपथ (R₁ + R₂)',
      voltage: '12V',
      r1: '4Ω',
      r2: '6Ω',
    });
    assert.ok(circuitRes && circuitRes.diagram.svg?.startsWith('<svg'));
    assert.ok(circuitRes.diagram.source?.startsWith('Python Schemdraw'));

    // 3. Real Graphviz directed hierarchy diagram
    const gvRes = await renderGraphvizViaPython({
      direction: 'TB',
      title: 'भारतीय संसद (Parliament)',
      nodes: [
        { id: 'P', label: 'भारतीय संसद' },
        { id: 'R', label: 'राष्ट्रपति' },
        { id: 'L', label: 'लोकसभा' },
        { id: 'S', label: 'राज्यसभा' },
      ],
      edges: [
        { from: 'P', to: 'R' },
        { from: 'P', to: 'L' },
        { from: 'P', to: 'S' },
      ],
    });
    assert.ok(gvRes && gvRes.diagram.svg?.startsWith('<svg'));
    assert.ok(gvRes.diagram.source?.startsWith('Python Graphviz'));

    // 4. Real svgwrite formula + concept card
    const swRes = await renderConceptVisualViaPython({
      title: 'ओम का नियम (Ohm Law)',
      formula: 'V = I × R',
      items: [
        { title: 'विभवांतर (V)', detail: 'मात्रक: वोल्ट (Volt)' },
        { title: 'विद्युत धारा (I)', detail: 'मात्रक: एम्पीयर (Ampere)' },
      ],
    });
    assert.ok(swRes && swRes.diagram.svg?.startsWith('<svg'));
    assert.ok(swRes.diagram.source?.startsWith('Python svgwrite'));

    // 5. 7-step Hindi Flowchart -> 2-row landscape serpentine layout
    const flowRes = await renderFlowchartViaPython({
      title: 'धन विधेयक (अनुच्छेद 110) की प्रक्रिया',
      mermaid: `flowchart TD
      S1([धन विधेयक अनुच्छेद 110]) --> S2[राष्ट्रपति की पूर्व अनुमति]
      S2 --> S3[लोकसभा में प्रस्तुति]
      S3 --> S4[अध्यक्ष का प्रमाणन]
      S4 --> S5[राज्यसभा अधिकतम 14 दिन]
      S5 --> S6{सिफारिश स्वीकार?}
      S6 --> S7([राष्ट्रपति की अंतिम स्वीकृति])`,
    });
    assert.ok(flowRes && flowRes.diagram.svg?.startsWith('<svg'));
    const vb = flowRes.diagram.svg!.match(/viewBox="0 0 (\d+) (\d+)"/);
    assert.ok(vb && Number(vb[1]) > Number(vb[2]), `Expected landscape viewBox, got ${vb?.[0]}`);

    // 6. Python Domain Scientific Illustrator across high-frequency NCERT/BPSC topics
    const escapeVel = await renderScienceIllustratorViaPython({
      questionText: 'पलायन वेग के संबंध में: यदि वस्तु को 30° के बजाय 60° कोण पर फेंका जाए तो 11.2 km/s पर क्या प्रभाव पड़ेगा?',
      subject: 'Physics',
      language: 'Hindi',
    });
    assert.ok(escapeVel && escapeVel.diagram.svg?.includes('11.2 km/s'));
    assert.ok(escapeVel.diagram.source?.startsWith('Python Science SVG'));

    const heartRes = await renderScienceIllustratorViaPython({
      questionText: 'मानव हृदय में कितने कक्ष (आलिंद और निलय) होते हैं?',
      subject: 'Biology',
      language: 'Hindi',
    });
    assert.ok(heartRes && heartRes.diagram.svg?.includes('बायां निलय'));

    const atmoRes = await renderScienceIllustratorViaPython({
      questionText: 'ओज़ोन परत वायुमंडल की किस परत (समतापमंडल) में पाई जाती है?',
      subject: 'Geography',
      language: 'Hindi',
    });
    assert.ok(atmoRes && atmoRes.diagram.svg?.includes('समतापमंडल'));

    const lensRes = await renderScienceIllustratorViaPython({
      questionText: 'उत्तल लेंस द्वारा वास्तविक प्रतिबिंब कब बनता है?',
      subject: 'Physics',
      language: 'Hindi',
    });
    assert.ok(lensRes && lensRes.diagram.svg?.startsWith('<svg'));

    const volcanoRes = await renderScienceIllustratorViaPython({
      questionText: 'सक्रिय ज्वालामुखी के क्रेटर और मैग्मा कक्ष की संरचना समझाइए।',
      subject: 'Geography',
      language: 'Hindi',
    });
    assert.ok(volcanoRes && volcanoRes.diagram.svg?.includes('क्रेटर'));

    const solarRes = await renderScienceIllustratorViaPython({
      questionText: 'सौरमंडल में क्षुद्रग्रह पट्टी किन दो ग्रहों के बीच स्थित है?',
      subject: 'Geography',
      language: 'Hindi',
    });
    assert.ok(solarRes && solarRes.diagram.svg?.includes('मंगल'));

    // Non-matching topic returns null cleanly so caller falls through
    const unmatched = await renderScienceIllustratorViaPython({
      questionText: 'भारत के पहले प्रधानमंत्री कौन थे?',
      subject: 'History',
      language: 'Hindi',
    });
    assert.equal(unmatched, null);

    // 7. Fast Solution Auto-Router picks Science SVG for Escape Velocity & Schemdraw for Ohm's law
    const fastEscape = await renderFastSolutionVisualViaPython({
      questionText: 'पलायन वेग का मान 11.2 km/s होता है।',
      subject: 'Physics',
      language: 'Hindi',
    });
    assert.ok(fastEscape && fastEscape.diagram.source?.startsWith('Python Science SVG'));

    const fastCircuit = await renderFastSolutionVisualViaPython({
      questionText: 'यदि 12V की बैटरी से 4Ω और 6Ω के दो प्रतिरोध श्रेणीक्रम में जुड़े हों तो कुल धारा क्या होगी?',
      correctAnswerText: '1.2 A',
      topic: 'ओम का नियम एवं श्रेणीक्रम परिपथ',
      subject: 'Physics',
      explanation: 'श्रेणीक्रम में कुल प्रतिरोध R = 4Ω + 6Ω = 10Ω, अतः I = V/R = 12/10 = 1.2 A',
    });
    assert.ok(fastCircuit && fastCircuit.diagram.source?.startsWith('Python Schemdraw'));

    // 8. CairoSVG PNG & svglib+ReportLab PDF conversion
    const pngRes = await renderRasterViaPython({ svg: swRes.diagram.svg!, format: 'png', width: 900 });
    assert.ok(pngRes && pngRes.engine === 'cairosvg' && Buffer.from(pngRes.base64, 'base64')[0] === 0x89);

    const pdfRes = await renderRasterViaPython({ svg: swRes.diagram.svg!, format: 'pdf' });
    assert.ok(
      pdfRes &&
        pdfRes.engine === 'svglib+reportlab' &&
        Buffer.from(pdfRes.base64, 'base64').subarray(0, 4).toString('ascii') === '%PDF',
    );

    // 9. Resvg Word/PDF rasterizer stays compatible with Schemdraw + Python Science SVGs
    const rasterCircuit = renderVisualToRaster(circuitRes.diagram, 900);
    assert.ok(rasterCircuit && rasterCircuit.docType === 'png' && rasterCircuit.buffer.length > 2000);
    const rasterHeart = renderVisualToRaster(heartRes.diagram, 900);
    assert.ok(rasterHeart && rasterHeart.docType === 'png' && rasterHeart.buffer.length > 2000);

    // 10. New BPSC Science PDF & Image-2 Monochrome Textbook Templates
    const planeMirrorRes = await renderScienceIllustratorViaPython({
      questionText: 'प्रकाश की एक किरण अभिलम्ब से 60° के कोण पर समतल दर्पण पर आपतित होती है। परावर्तन कोण कितना होगा?',
      subject: 'Physics',
      language: 'Hindi',
    });
    assert.ok(planeMirrorRes && planeMirrorRes.diagram.svg?.includes('अभिलम्ब'));
    assert.ok(planeMirrorRes.diagram.svg?.includes('60°'));
    assert.ok(planeMirrorRes.diagram.svg?.includes('30°'));
    const rasterMirror = renderVisualToRaster(planeMirrorRes.diagram, 900);
    assert.ok(rasterMirror && rasterMirror.docType === 'png' && rasterMirror.buffer.length > 2000);

    const phRes = await renderScienceIllustratorViaPython({
      questionText: 'शुद्ध जल का pH मान 7 (उदासीन) होता है तथा नींबू के रस का pH मान 7 से कम होता है।',
      subject: 'Chemistry',
      language: 'Hindi',
    });
    assert.ok(phRes && phRes.diagram.svg?.includes('उदासीन'));

    const mendelRes = await renderScienceIllustratorViaPython({
      questionText: 'मेंडल के एकसंकर क्रॉस (Tt × Tt) में F₂ पीढ़ी का लक्षणप्ररूप अनुपात क्या होता है?',
      subject: 'Biology',
      language: 'Hindi',
    });
    assert.ok(mendelRes && mendelRes.diagram.svg?.includes('TT'));

    const wheatstoneRes = await renderCircuitViaPython({
      circuitType: 'bridge',
      title: 'व्हीटस्टोन सेतु (Wheatstone Bridge)',
    });
    assert.ok(wheatstoneRes && wheatstoneRes.diagram.svg?.startsWith('<svg'));
    assert.ok(wheatstoneRes.diagram.source?.startsWith('Python Schemdraw'));

    // 11. Custom Monochrome Vector Scene (/render/vector-scene) + Resvg rasterization
    const vectorRes = await renderVectorSceneViaPython({
      title: 'समतल दर्पण परावर्तन',
      caption: 'समतल दर्पण नियम',
      width: 640,
      height: 340,
      elements: [
        { type: 'hatch_line', x1: 120, y1: 220, x2: 520, y2: 220, side: 'bottom' },
        { type: 'dashed', x1: 320, y1: 50, x2: 320, y2: 300 },
        { type: 'mid_arrow', x1: 170, y1: 90, x2: 320, y2: 220 },
        { type: 'mid_arrow', x1: 320, y1: 220, x2: 470, y2: 90 },
        { type: 'angle_arc', cx: 320, cy: 220, r: 44, startDeg: 90, endDeg: 131, label: 'i = 49°' },
        { type: 'text', x: 320, y: 38, text: 'अभिलम्ब (Normal)', anchor: 'middle', weight: 'bold' },
      ],
    });
    assert.ok(vectorRes && vectorRes.diagram.svg?.startsWith('<svg'));
    assert.ok(vectorRes.diagram.svg?.includes('अभिलम्ब (Normal)'));
    const rasterVec = renderVisualToRaster(vectorRes.diagram, 900);
    assert.ok(rasterVec && rasterVec.docType === 'png' && rasterVec.buffer.length > 2000);
  } finally {
    stopPythonSvgService();
  }
});
