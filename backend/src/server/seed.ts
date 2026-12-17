import { asc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  aiModels,
  apiProviders,
  exportTemplates,
  organizations,
  promptTemplates,
  promptVersions,
} from '../db/schema.ts';
import { resolveGeminiApiKey } from './aiService.ts';

export const DEFAULT_PROMPT_TEMPLATES = [
  {
    name: 'BPSC Examination Standard',
    category: 'BPSC Examination',
    description: 'Formatted for Bihar Public Service Commission prelims with crisp exam-oriented explanation and Hindi/English accuracy.',
    isDefault: true,
    content: `Format and solve the following BPSC examination MCQ for {{subject}} in {{language}}.
Provide a {{solution_length}} tailored for competitive civil services preparation.
Keep factual precision high, verify every option carefully, and format output as {{output_format}}.

Question:
{{question}}

Options:
{{options}}`,
  },
  {
    name: 'Bihar Police Constable & SI',
    category: 'Bihar Police',
    description: 'Clear, direct solutions tuned for Bihar Police recruitment exams in simple Hindi or bilingual format.',
    isDefault: false,
    content: `Solve this Bihar Police exam question on {{subject}} in {{language}}.
Give a {{solution_length}} highlighting the key fact students must remember.
Output format: {{output_format}}.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'Daroga Examination (BPSSC)',
    category: 'Daroga Examination',
    description: 'Exam-focused solution style for Bihar Police Sub-Inspector (Daroga) prelims and mains practice sets.',
    isDefault: false,
    content: `Prepare a BPSSC Daroga exam solution for {{subject}} in {{language}} with {{solution_length}}.
Highlight elimination points for incorrect distractors.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'SSC CGL / CHSL Rapid Solve',
    category: 'SSC Examination',
    description: 'Shortcut-oriented explanations ideal for SSC Quantitative Aptitude, Reasoning, and General Awareness.',
    isDefault: false,
    content: `Solve this SSC examination question for {{subject}} in {{language}}.
Use {{solution_length}} and include quick exam shortcuts where applicable. Use LaTeX for math formulas.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'Railway RRB NTPC & Group D',
    category: 'Railway Examination',
    description: 'Concise NCERT-aligned solutions for Railway Recruitment Board science and GK questions.',
    isDefault: false,
    content: `Solve this Railway RRB exam question for {{subject}} in {{language}}.
Provide a {{solution_length}} grounded in standard NCERT facts.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'UPSC CSE Analytical Prelims',
    category: 'UPSC Examination',
    description: 'Statement-by-statement verification and conceptual breakdown for UPSC Civil Services Prelims.',
    isDefault: false,
    content: `Analyze and solve this UPSC CSE Prelims MCQ on {{subject}} in {{language}}.
Evaluate each statement systematically using {{solution_length}}. Never invent citations.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'Current Affairs Fact-Check',
    category: 'Current Affairs',
    description: 'Date-aware current affairs verification that flags uncertain or post-cutoff events for manual review.',
    isDefault: false,
    content: `Solve this Current Affairs MCQ in {{language}} with {{solution_length}}.
If the event date or latest office-holder cannot be verified with high certainty, explicitly set needs_review to true instead of guessing.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'Mathematics Step-by-Step (LaTeX)',
    category: 'Mathematics',
    description: 'Rigorous step-by-step mathematical derivation using KaTeX-compatible LaTeX equations.',
    isDefault: false,
    content: `Solve this Mathematics MCQ step by step in {{language}} ({{solution_length}}).
Wrap inline math in $...$ and display equations in $$...$$. Double-check all arithmetic before selecting the final option.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'General Studies Comprehensive',
    category: 'General Studies',
    description: 'Balanced conceptual explanation covering History, Geography, Polity, Economy, and Science.',
    isDefault: false,
    content: `Provide a structured General Studies solution for {{subject}} in {{language}} using {{solution_length}}.
Include relevant constitutional articles, historical dates, or scientific principles when accurate.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'Bilingual Hindi + English Publishing',
    category: 'Bilingual MCQ',
    description: 'Produces clean side-by-side Hindi and English formatted questions and explanations for print books.',
    isDefault: false,
    content: `Format this {{subject}} question bilingually in both English and Hindi (Devanagari script).
Provide {{solution_length}} clearly readable in both languages.

Question: {{question}}
Options: {{options}}`,
  },
  {
    name: 'Custom Editorial Formatting',
    category: 'Custom Formatting',
    description: 'Cleans OCR typos, standardizes punctuation, and produces publication-ready MCQ blocks.',
    isDefault: false,
    content: `Clean formatting errors without changing the original meaning of this {{subject}} MCQ.
Output language: {{language}}. Solution length: {{solution_length}}. Format: {{output_format}}.

Question: {{question}}
Options: {{options}}`,
  },
];

export const DEFAULT_AI_MODELS = [
  {
    providerSlug: 'gemini',
    modelId: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen (Recommended)',
    category: 'general',
    contextWindow: 1000000,
    inputCostPer1k: 0.00015,
    outputCostPer1k: 0.0006,
  },
  {
    providerSlug: 'gemini',
    modelId: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash Lite (High Throughput)',
    category: 'fast',
    contextWindow: 1000000,
    inputCostPer1k: 0.000075,
    outputCostPer1k: 0.0003,
  },
  {
    providerSlug: 'openai',
    modelId: 'gpt-4o-mini',
    displayName: 'OpenAI GPT-4o Mini',
    category: 'general',
    contextWindow: 128000,
    inputCostPer1k: 0.00015,
    outputCostPer1k: 0.0006,
  },
  {
    providerSlug: 'deepseek',
    modelId: 'deepseek-chat',
    displayName: 'DeepSeek V3 Chat',
    category: 'general',
    contextWindow: 64000,
    inputCostPer1k: 0.00014,
    outputCostPer1k: 0.00028,
  },
  {
    providerSlug: 'deepseek',
    modelId: 'deepseek-reasoner',
    displayName: 'DeepSeek R1 Reasoner (Math)',
    category: 'math',
    contextWindow: 64000,
    inputCostPer1k: 0.00055,
    outputCostPer1k: 0.00219,
  },
  {
    providerSlug: 'anthropic',
    modelId: 'claude-3-5-sonnet-latest',
    displayName: 'Anthropic Claude 3.5 Sonnet',
    category: 'general',
    contextWindow: 200000,
    inputCostPer1k: 0.003,
    outputCostPer1k: 0.015,
  },
  {
    providerSlug: 'groq',
    modelId: 'llama-3.3-70b-versatile',
    displayName: 'Groq Llama 3.3 70B Versatile (Free Fast)',
    category: 'general',
    contextWindow: 128000,
    inputCostPer1k: 0,
    outputCostPer1k: 0,
  },
  {
    providerSlug: 'groq',
    modelId: 'llama-3.1-8b-instant',
    displayName: 'Groq Llama 3.1 8B Instant (Ultra Fast)',
    category: 'fast',
    contextWindow: 128000,
    inputCostPer1k: 0,
    outputCostPer1k: 0,
  },
  {
    providerSlug: 'cloudflare',
    modelId: '@cf/black-forest-labs/flux-1-schnell',
    displayName: 'Cloudflare FLUX.1 Schnell (AI Image Free Quota)',
    category: 'general',
    contextWindow: 4096,
    inputCostPer1k: 0,
    outputCostPer1k: 0,
  },
  {
    providerSlug: 'openrouter',
    modelId: 'google/gemini-2.5-flash',
    displayName: 'OpenRouter Multi-Model Gateway',
    category: 'general',
    contextWindow: 128000,
    inputCostPer1k: 0.0002,
    outputCostPer1k: 0.0006,
  },
];

let pendingEnsureOrg: Promise<typeof organizations.$inferSelect> | null = null;

async function ensureDefaultOrganizationInternal(): Promise<typeof organizations.$inferSelect> {
  // Reuse the default 'earthpuls' org or any existing primary org to prevent duplicate organizations
  let [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, 'earthpuls'))
    .limit(1);

  if (!org) {
    [org] = await db
      .select()
      .from(organizations)
      .orderBy(asc(organizations.id))
      .limit(1);
  }

  if (!org) {
    const inserted = await db
      .insert(organizations)
      .values({
        name: 'Earthpuls',
        slug: 'earthpuls',
        tagline: 'AI MCQ Processing & Exam Publishing Platform',
        primaryColor: '#0D9488',
        watermarkText: 'Earthpuls',
      })
      .onConflictDoNothing({ target: organizations.slug })
      .returning();

    org =
      inserted[0] ??
      (await db.select().from(organizations).where(eq(organizations.slug, 'earthpuls')).limit(1))[0] ??
      (await db.select().from(organizations).orderBy(asc(organizations.id)).limit(1))[0];
  }

  if (!org) {
    throw new Error('Failed to resolve or initialize default workspace organization.');
  }

  // Ensure AI models catalog exists (batched idempotent insert)
  await db.insert(aiModels).values(DEFAULT_AI_MODELS).onConflictDoNothing();

  // Ensure default providers for organization (idempotently inserts newly added providers)
  const existingProviders = await db
    .select({ slug: apiProviders.slug })
    .from(apiProviders)
    .where(eq(apiProviders.organizationId, org.id));

  const existingSlugs = new Set(existingProviders.map((p) => p.slug));
  const cloudflareReady = Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim(),
  );

  const defaultProviders = [
    {
      organizationId: org.id,
      slug: 'gemini',
      displayName: 'Google Gemini API',
      enabled: true,
      priority: 1,
      defaultModel: 'gemini-3.5-flash-lite',
      mathModel: 'gemini-4-hydrogen',
      ocrModel: 'gemini-3.5-flash-lite',
      fallbackProvider: 'gemini',
      timeoutMs: 35000,
      maxConcurrency: 6,
      monthlyBudgetUsd: 250,
      envKeyName: 'GEMINI_API_KEY',
      lastHealthStatus: resolveGeminiApiKey() ? 'healthy' : 'unconfigured',
    },
    {
      organizationId: org.id,
      slug: 'groq',
      displayName: 'Groq API (Free Fast MCQ & Solutions)',
      enabled: Boolean(process.env.GROQ_API_KEY),
      priority: 2,
      defaultModel: 'llama-3.3-70b-versatile',
      mathModel: 'llama-3.3-70b-versatile',
      ocrModel: 'llama-3.1-8b-instant',
      fallbackProvider: 'gemini',
      timeoutMs: 30000,
      maxConcurrency: 5,
      monthlyBudgetUsd: 100,
      envKeyName: 'GROQ_API_KEY',
      lastHealthStatus: process.env.GROQ_API_KEY ? 'healthy' : 'unconfigured',
    },
    {
      organizationId: org.id,
      slug: 'cloudflare',
      displayName: 'Cloudflare Workers AI (FLUX Image)',
      enabled: cloudflareReady,
      priority: 3,
      defaultModel: '@cf/black-forest-labs/flux-1-schnell',
      mathModel: '@cf/black-forest-labs/flux-1-schnell',
      ocrModel: '@cf/black-forest-labs/flux-1-schnell',
      fallbackProvider: 'gemini',
      timeoutMs: 35000,
      maxConcurrency: 3,
      monthlyBudgetUsd: 50,
      envKeyName: 'CLOUDFLARE_API_TOKEN',
      lastHealthStatus: cloudflareReady ? 'healthy' : 'unconfigured',
    },
    {
      organizationId: org.id,
      slug: 'deepseek',
      displayName: 'DeepSeek API',
      enabled: Boolean(process.env.DEEPSEEK_API_KEY),
      priority: 4,
      defaultModel: 'deepseek-chat',
      mathModel: 'deepseek-reasoner',
      ocrModel: 'deepseek-chat',
      fallbackProvider: 'gemini',
      timeoutMs: 40000,
      maxConcurrency: 3,
      monthlyBudgetUsd: 150,
      envKeyName: 'DEEPSEEK_API_KEY',
      lastHealthStatus: process.env.DEEPSEEK_API_KEY ? 'healthy' : 'unconfigured',
    },
    {
      organizationId: org.id,
      slug: 'openai',
      displayName: 'OpenAI API',
      enabled: Boolean(process.env.OPENAI_API_KEY),
      priority: 5,
      defaultModel: 'gpt-4o-mini',
      mathModel: 'gpt-4o-mini',
      ocrModel: 'gpt-4o-mini',
      fallbackProvider: 'gemini',
      timeoutMs: 35000,
      maxConcurrency: 3,
      monthlyBudgetUsd: 200,
      envKeyName: 'OPENAI_API_KEY',
      lastHealthStatus: process.env.OPENAI_API_KEY ? 'healthy' : 'unconfigured',
    },
    {
      organizationId: org.id,
      slug: 'anthropic',
      displayName: 'Anthropic Claude API',
      enabled: Boolean(process.env.ANTHROPIC_API_KEY),
      priority: 6,
      defaultModel: 'claude-3-5-sonnet-latest',
      mathModel: 'claude-3-5-sonnet-latest',
      ocrModel: 'claude-3-5-sonnet-latest',
      fallbackProvider: 'gemini',
      timeoutMs: 40000,
      maxConcurrency: 2,
      monthlyBudgetUsd: 200,
      envKeyName: 'ANTHROPIC_API_KEY',
      lastHealthStatus: process.env.ANTHROPIC_API_KEY ? 'healthy' : 'unconfigured',
    },
    {
      organizationId: org.id,
      slug: 'openrouter',
      displayName: 'OpenRouter Gateway',
      enabled: Boolean(process.env.OPENROUTER_API_KEY),
      priority: 7,
      defaultModel: 'google/gemini-2.5-flash',
      mathModel: 'google/gemini-2.5-flash',
      ocrModel: 'google/gemini-2.5-flash',
      fallbackProvider: 'gemini',
      timeoutMs: 40000,
      maxConcurrency: 3,
      monthlyBudgetUsd: 150,
      envKeyName: 'OPENROUTER_API_KEY',
      lastHealthStatus: process.env.OPENROUTER_API_KEY ? 'healthy' : 'unconfigured',
    },
  ];

  const missingProviders = defaultProviders.filter((p) => !existingSlugs.has(p.slug));
  if (missingProviders.length > 0) {
    await db.insert(apiProviders).values(missingProviders).onConflictDoNothing();
  }

  // Ensure default prompt templates
  const existingPrompts = await db
    .select({ id: promptTemplates.id })
    .from(promptTemplates)
    .where(eq(promptTemplates.organizationId, org.id))
    .limit(1);

  if (existingPrompts.length === 0) {
    for (const tpl of DEFAULT_PROMPT_TEMPLATES) {
      const [created] = await db
        .insert(promptTemplates)
        .values({
          organizationId: org.id,
          name: tpl.name,
          category: tpl.category,
          description: tpl.description,
          content: tpl.content,
          isDefault: tpl.isDefault,
          isShared: true,
          currentVersion: 1,
        })
        .returning();
      if (created) {
        await db.insert(promptVersions).values({
          promptId: created.id,
          versionNumber: 1,
          content: tpl.content,
          changeNote: 'Initial default template',
        });
      }
    }
  }

  // Ensure default export templates
  const existingExports = await db
    .select({ id: exportTemplates.id })
    .from(exportTemplates)
    .where(eq(exportTemplates.organizationId, org.id))
    .limit(1);

  if (existingExports.length === 0) {
    await db.insert(exportTemplates).values([
      {
        organizationId: org.id,
        name: 'Exam Booklet — Questions + Explanations (PDF)',
        format: 'pdf',
        isDefault: true,
        configJson: {
          includeAnswers: true,
          includeExplanations: true,
          separateAnswerKey: false,
          bilingualLayout: false,
          numberingMode: 'original',
          headerText: 'Earthpuls — Exam Practice Set',
          footerText: 'Prepared with Earthpuls MCQ Studio',
          watermarkText: 'Earthpuls',
          showPageNumbers: true,
          fontFamily: 'Plus Jakarta Sans',
        },
      },
      {
        organizationId: org.id,
        name: 'Student Test Paper — Separate Answer Key (DOCX)',
        format: 'docx',
        isDefault: false,
        configJson: {
          includeAnswers: false,
          includeExplanations: true,
          separateAnswerKey: true,
          bilingualLayout: true,
          numberingMode: 'original',
          headerText: 'Practice Examination Paper',
          footerText: 'Confidential — Student Copy',
          watermarkText: '',
          showPageNumbers: true,
          fontFamily: 'Noto Sans Devanagari',
        },
      },
      {
        organizationId: org.id,
        name: 'Question Bank Master Sheet (Excel XLSX)',
        format: 'xlsx',
        isDefault: false,
        configJson: {
          includeAnswers: true,
          includeExplanations: true,
          separateAnswerKey: true,
          bilingualLayout: false,
          numberingMode: 'original',
          headerText: 'Question Bank Export',
          footerText: '',
          watermarkText: '',
          showPageNumbers: false,
          fontFamily: 'Plus Jakarta Sans',
        },
      },
    ]);
  }

  return org;
}

export async function ensureDefaultOrganization() {
  if (!pendingEnsureOrg) {
    pendingEnsureOrg = ensureDefaultOrganizationInternal().finally(() => {
      pendingEnsureOrg = null;
    });
  }
  return pendingEnsureOrg;
}
