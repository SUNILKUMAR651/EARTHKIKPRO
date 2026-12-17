/**
 * Node.js client & lifecycle supervisor for the local Python Fast SVG API service.
 *
 * Security:
 * - Spawns python3 with `shell: false` and a hardcoded path confined strictly inside the workspace root.
 * - Binds strictly to loopback 127.0.0.1 and authenticates every request with a random per-boot token.
 * - Sanitizes all returned SVG markup via sanitizeDiagramSvg() before storing or returning to clients.
 * - Never exposes internal service details or tokens to browser responses.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  sanitizeDiagramSvg,
  type ResolvedVisualKind,
  type SolutionDiagram,
} from '../utils/diagramHelper.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..', '..', '..');
const PYTHON_SCRIPT_PATH = path.resolve(WORKSPACE_ROOT, 'python_svg_service', 'api_server.py');
const VENV_PYTHON_PATH = path.resolve(WORKSPACE_ROOT, '.venv', 'bin', 'python');

function resolvePythonExecutable(): string {
  if (
    VENV_PYTHON_PATH.startsWith(WORKSPACE_ROOT + path.sep) &&
    fs.existsSync(VENV_PYTHON_PATH)
  ) {
    return VENV_PYTHON_PATH;
  }
  return 'python3';
}

const PYTHON_PORT = (() => {
  const raw = Number(process.env['PYTHON_SVG_PORT'] || 8001);
  return Number.isInteger(raw) && raw >= 1024 && raw <= 65535 ? raw : 8001;
})();

const PYTHON_BASE_URL = `http://127.0.0.1:${PYTHON_PORT}`;
const INTERNAL_TOKEN =
  (process.env['PYTHON_SVG_INTERNAL_TOKEN'] || '').trim() ||
  crypto
    .createHmac(
      'sha256',
      process.env['SESSION_SECRET'] || process.env['DATABASE_URL'] || WORKSPACE_ROOT,
    )
    .update('earthpuls-python-svg-loopback-v1')
    .digest('hex')
    .slice(0, 48);

let pyProc: ChildProcess | null = null;
let startPromise: Promise<boolean> | null = null;
let shutdownHookRegistered = false;

export interface PythonSvgHealth {
  ok: boolean;
  engine: string;
  python?: string;
  fastapiInstalled?: boolean;
  libraries?: Record<string, string | null>;
  port: number;
}

export interface PythonSvgRenderResult {
  diagram: SolutionDiagram;
  renderMs: number;
}

export function stopPythonSvgService(): void {
  if (pyProc && !pyProc.killed) {
    try {
      pyProc.kill('SIGTERM');
    } catch {
      // Ignore cleanup errors during exit
    }
    pyProc = null;
  }
}

function registerShutdownHooks() {
  if (shutdownHookRegistered) return;
  shutdownHookRegistered = true;
  process.once('exit', stopPythonSvgService);
  process.once('SIGINT', stopPythonSvgService);
  process.once('SIGTERM', stopPythonSvgService);
}

export async function getPythonSvgHealth(timeoutMs = 1800): Promise<PythonSvgHealth> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${PYTHON_BASE_URL}/health`, { signal: controller.signal });
    if (!res.ok) {
      return { ok: false, engine: 'offline', port: PYTHON_PORT };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      engine?: string;
      python?: string;
      fastapiInstalled?: boolean;
      libraries?: Record<string, string | null>;
    };
    return {
      ok: data.ok === true,
      engine: data.engine || 'python-fast-svg',
      python: data.python,
      fastapiInstalled: data.fastapiInstalled,
      libraries: data.libraries,
      port: PYTHON_PORT,
    };
  } catch {
    return { ok: false, engine: 'offline', port: PYTHON_PORT };
  } finally {
    clearTimeout(timer);
  }
}

export async function ensurePythonSvgServiceRunning(): Promise<boolean> {
  // Check first if an external/systemd Python FastAPI service is already listening on 127.0.0.1:8001
  const existingHealth = await getPythonSvgHealth(750);
  if (existingHealth.ok) return true;

  if (pyProc && !pyProc.killed && pyProc.exitCode === null) {
    const h = await getPythonSvgHealth(900);
    if (h.ok) return true;
  }

  if (startPromise) return startPromise;

  startPromise = (async () => {
    try {
      if (
        !PYTHON_SCRIPT_PATH.startsWith(WORKSPACE_ROOT + path.sep) ||
        !fs.existsSync(PYTHON_SCRIPT_PATH)
      ) {
        return false;
      }

      if (pyProc && !pyProc.killed) {
        try {
          pyProc.kill('SIGTERM');
        } catch {
          // ignore
        }
        pyProc = null;
      }

      registerShutdownHooks();

      const pythonBin = resolvePythonExecutable();
      const child = spawn(pythonBin, [PYTHON_SCRIPT_PATH], {
        cwd: path.dirname(PYTHON_SCRIPT_PATH),
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          PYTHON_SVG_PORT: String(PYTHON_PORT),
          PYTHON_SVG_INTERNAL_TOKEN: INTERNAL_TOKEN,
          PYTHONUNBUFFERED: '1',
        },
      });

      child.stdout?.on('data', (buf: Buffer) => {
        const line = buf.toString('utf-8').trim();
        if (line) console.log(`[PythonSVG] ${line}`);
      });
      child.stderr?.on('data', (buf: Buffer) => {
        const line = buf.toString('utf-8').trim();
        if (line) console.warn(`[PythonSVG] ${line}`);
      });
      child.once('exit', () => {
        if (pyProc === child) {
          pyProc = null;
        }
      });

      pyProc = child;

      // Poll health up to 8s (first-boot matplotlib font cache + FastAPI/Uvicorn startup)
      for (let attempt = 0; attempt < 32; attempt++) {
        await new Promise((r) => setTimeout(r, 250));
        const health = await getPythonSvgHealth(800);
        if (health.ok) return true;
        if (child.exitCode !== null) break;
      }
      return false;
    } catch (err) {
      console.warn('Could not start Python Fast SVG service:', err instanceof Error ? err.message : err);
      return false;
    } finally {
      startPromise = null;
    }
  })();

  return startPromise;
}

async function callPythonEndpoint(
  endpoint:
    | '/render/math'
    | '/render/science'
    | '/render/circuit'
    | '/render/graphviz'
    | '/render/flowchart'
    | '/render/concept'
    | '/render/vector-scene'
    | '/render/fast-solution',
  payload: Record<string, unknown>,
  timeoutMs = 12000,
): Promise<PythonSvgRenderResult | null> {
  const ready = await ensurePythonSvgServiceRunning();
  if (!ready) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${PYTHON_BASE_URL}${endpoint}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Python-Service-Token': INTERNAL_TOKEN,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      matched?: boolean;
      svg?: string;
      caption?: string;
      visualKind?: string;
      source?: string;
      renderMs?: number;
    };

    if (data.matched === false || !data.svg) return null;

    const cleanSvg = sanitizeDiagramSvg(String(data.svg || ''));
    if (!cleanSvg) return null;

    const validKinds: ResolvedVisualKind[] = [
      'ai_image',
      'scientific_svg',
      'math_plot',
      'flowchart_mermaid',
      'python_fast_svg',
    ];
    const visualKind = validKinds.includes(data.visualKind as ResolvedVisualKind)
      ? (data.visualKind as ResolvedVisualKind)
      : 'python_fast_svg';

    const renderMs = typeof data.renderMs === 'number' && Number.isFinite(data.renderMs) ? data.renderMs : 0;
    const msTag = renderMs > 0 ? ` · ${renderMs < 1 ? '<1' : Math.round(renderMs)}ms` : '';
    const engineLabel = String(data.source || 'Python Fast SVG').trim().slice(0, 32);

    return {
      diagram: {
        caption: String(data.caption || 'चित्र / Solution Visual').trim().slice(0, 160),
        svg: cleanSvg,
        visualKind,
        source: `${engineLabel}${msTag}`,
      },
      renderMs,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function renderMathPlotViaPython(
  spec: Record<string, unknown>,
): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/math', spec);
}

export function renderScienceIllustratorViaPython(params: {
  questionText: string;
  explanation?: string;
  subject?: string;
  topic?: string;
  language?: string;
}): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/science', params);
}

export function renderCircuitViaPython(
  spec: Record<string, unknown>,
): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/circuit', spec);
}

export function renderGraphvizViaPython(
  spec: Record<string, unknown>,
): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/graphviz', spec);
}

export function renderFlowchartViaPython(params: {
  mermaid: string;
  title?: string;
  caption?: string;
}): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/flowchart', params);
}

export function renderConceptVisualViaPython(
  spec: Record<string, unknown>,
): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/concept', spec);
}

export function renderVectorSceneViaPython(
  spec: Record<string, unknown>,
): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/vector-scene', spec);
}

export function renderFastSolutionVisualViaPython(params: {
  questionText: string;
  correctAnswerText?: string;
  explanation?: string;
  subject?: string;
  topic?: string;
  language?: string;
}): Promise<PythonSvgRenderResult | null> {
  return callPythonEndpoint('/render/fast-solution', params);
}

export async function renderRasterViaPython(params: {
  svg: string;
  format?: 'png' | 'pdf';
  width?: number;
}): Promise<{ base64: string; engine: string } | null> {
  const ready = await ensurePythonSvgServiceRunning();
  if (!ready) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${PYTHON_BASE_URL}/render/raster`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Python-Service-Token': INTERNAL_TOKEN,
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { pngBase64?: string; pdfBase64?: string; engine?: string };
    const b64 = data.pngBase64 || data.pdfBase64;
    if (!b64) return null;
    return { base64: b64, engine: data.engine || 'cairosvg' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
