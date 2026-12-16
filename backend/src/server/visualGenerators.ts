/**
 * Server-side external AI provider integrations for:
 * 1. Groq API (Free fast MCQ generation, solving, and detailed solutions via Llama 3.3 70B)
 * 2. Cloudflare Workers AI FLUX (@cf/black-forest-labs/flux-1-schnell) for real raster AI images
 *
 * Security:
 * - Strictly allowlists outbound hosts (api.groq.com and api.cloudflare.com only).
 * - Validates CLOUDFLARE_ACCOUNT_ID against /^[a-f0-9]{32}$/i to prevent path/SSRF injection.
 * - Never exposes API keys to the client; reads credentials exclusively from process.env.
 * - Validates returned raster image magic bytes and enforces size limits.
 */

import {
  sanitizeRasterImageDataUrl,
  type SolutionDiagram,
} from '../utils/diagramHelper.ts';
import { probeRasterDimensions } from '../utils/diagramRenderer.ts';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const CF_ACCOUNT_ID_RE = /^[a-f0-9]{32}$/i;

export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
export const DEFAULT_CLOUDFLARE_FLUX_MODEL = '@cf/black-forest-labs/flux-1-schnell';

export function isGroqConfigured(): boolean {
  const key = (process.env['GROQ_API_KEY'] || '').trim();
  return key.length >= 12 && !/^(MY_|YOUR_|PLACEHOLDER|REPLACE_)/i.test(key);
}

export function isCloudflareFluxConfigured(): boolean {
  const accountId = (process.env['CLOUDFLARE_ACCOUNT_ID'] || '').trim();
  const token = (process.env['CLOUDFLARE_API_TOKEN'] || '').trim();
  return (
    CF_ACCOUNT_ID_RE.test(accountId) &&
    token.length >= 16 &&
    !/^(MY_|YOUR_|PLACEHOLDER|REPLACE_)/i.test(token)
  );
}

export async function callGroqJsonCompletion(params: {
  systemInstruction: string;
  userPrompt: string;
  modelId?: string;
  timeoutMs?: number;
  temperature?: number;
}): Promise<{
  rawText: string;
  promptTokens: number;
  completionTokens: number;
  modelUsed: string;
}> {
  const apiKey = (process.env['GROQ_API_KEY'] || '').trim();
  if (!isGroqConfigured()) {
    throw new Error('GROQ_API_KEY is not configured in server secrets.');
  }

  const model =
    params.modelId && /^llama|mixtral|gemma|qwen|deepseek/i.test(params.modelId)
      ? params.modelId
      : DEFAULT_GROQ_MODEL;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 32000);
  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: params.temperature ?? 0.25,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: params.userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Groq HTTP ${res.status}: ${errBody.slice(0, 260)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const rawText = (data.choices?.[0]?.message?.content ?? '').trim();
    if (!rawText) {
      throw new Error('Groq returned an empty response.');
    }

    return {
      rawText,
      promptTokens: data.usage?.prompt_tokens ?? Math.ceil(params.userPrompt.length / 4),
      completionTokens: data.usage?.completion_tokens ?? Math.ceil(rawText.length / 4),
      modelUsed: model,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function generateCloudflareFluxImage(params: {
  prompt: string;
  caption: string;
  timeoutMs?: number;
}): Promise<{
  diagram: SolutionDiagram;
  modelUsed: string;
}> {
  const accountId = (process.env['CLOUDFLARE_ACCOUNT_ID'] || '').trim();
  const token = (process.env['CLOUDFLARE_API_TOKEN'] || '').trim();
  if (!isCloudflareFluxConfigured()) {
    throw new Error(
      'Cloudflare FLUX requires CLOUDFLARE_ACCOUNT_ID (32-char hex) and CLOUDFLARE_API_TOKEN in server secrets.',
    );
  }

  // Account ID is strictly validated against /^[a-f0-9]{32}$/i above
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${DEFAULT_CLOUDFLARE_FLUX_MODEL}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 28000);

  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        prompt: params.prompt.slice(0, 1200),
        num_steps: 4,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Cloudflare FLUX HTTP ${res.status}: ${errBody.slice(0, 240)}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    let imageBuf: Buffer | null = null;

    if (contentType.includes('application/json')) {
      const json = (await res.json()) as {
        success?: boolean;
        result?: { image?: string };
        errors?: Array<{ message?: string }>;
      };
      if (json.success === false) {
        throw new Error(json.errors?.[0]?.message || 'Cloudflare FLUX returned an error.');
      }
      const b64 = json.result?.image;
      if (typeof b64 === 'string' && b64.length > 40) {
        const cleaned = b64.replace(/^data:image\/[a-z]+;base64,/i, '').trim();
        imageBuf = Buffer.from(cleaned, 'base64');
      }
    } else if (contentType.includes('image/')) {
      imageBuf = Buffer.from(await res.arrayBuffer());
    }

    if (!imageBuf || imageBuf.length < 100) {
      throw new Error('Cloudflare FLUX returned empty image data.');
    }

    const probed = probeRasterDimensions(imageBuf);
    if (!probed) {
      throw new Error('Cloudflare FLUX returned an unrecognized image format.');
    }

    const dataUrl = sanitizeRasterImageDataUrl(
      `data:${probed.mimeType};base64,${imageBuf.toString('base64')}`,
    );
    if (!dataUrl) {
      throw new Error('Generated FLUX image exceeded safe storage limit.');
    }

    return {
      diagram: {
        caption: params.caption,
        imageDataUrl: dataUrl,
        visualKind: 'ai_image',
        source: 'Cloudflare FLUX',
      },
      modelUsed: DEFAULT_CLOUDFLARE_FLUX_MODEL,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testGroqConnection(): Promise<{
  ok: boolean;
  status: 'healthy' | 'unconfigured' | 'error';
  message: string;
}> {
  if (!isGroqConfigured()) {
    return {
      ok: false,
      status: 'unconfigured',
      message: 'GROQ_API_KEY is not set in server environment secrets.',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(GROQ_MODELS_URL, {
      headers: { Authorization: `Bearer ${(process.env['GROQ_API_KEY'] || '').trim()}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 'error',
        message: `Groq API returned HTTP ${res.status}. Check GROQ_API_KEY.`,
      };
    }
    return {
      ok: true,
      status: 'healthy',
      message: 'Connected to Groq API (Llama 3.3 70B) successfully.',
    };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'Groq connection failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testCloudflareFluxConnection(): Promise<{
  ok: boolean;
  status: 'healthy' | 'unconfigured' | 'error';
  message: string;
}> {
  if (!isCloudflareFluxConfigured()) {
    return {
      ok: false,
      status: 'unconfigured',
      message:
        'Set both CLOUDFLARE_ACCOUNT_ID (32-char hex) and CLOUDFLARE_API_TOKEN in server environment secrets.',
    };
  }
  const accountId = (process.env['CLOUDFLARE_ACCOUNT_ID'] || '').trim();
  const token = (process.env['CLOUDFLARE_API_TOKEN'] || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/models/search?search=flux`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      },
    );
    if (!res.ok) {
      return {
        ok: false,
        status: 'error',
        message: `Cloudflare Workers AI returned HTTP ${res.status}. Verify account ID & token permissions (Workers AI Read/Run).`,
      };
    }
    return {
      ok: true,
      status: 'healthy',
      message: 'Connected to Cloudflare Workers AI (FLUX.1 Schnell) successfully.',
    };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'Cloudflare connection failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}
