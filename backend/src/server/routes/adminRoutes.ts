import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDatabaseConnectionError, isDatabaseSchemaMissingError, pool } from '../../db/index.ts';
import {
  aiModels,
  apiProviders,
  auditLogs,
  batches,
  invitations,
  organizations,
  processingAttempts,
  profiles,
  uploadedDocuments,
  usageRecords,
  userLimits,
} from '../../db/schema.ts';
import {
  type AuthRequest,
  hashPassword,
  logAudit,
  requireAuth,
  requirePermission,
  sanitizeProfile,
} from '../auth.ts';
import { resolveGeminiApiKey, testProviderConnection } from '../aiService.ts';
import { getWorkerQueueStats } from '../batchWorker.ts';
import { getPythonSvgHealth } from '../pythonSvgClient.ts';
import { canAssignRole } from '../../utils/permissions.ts';

export const adminRouter = Router();

function maskEnvKey(envName: string, slug?: string): { configured: boolean; maskedKey: string } {
  if (slug === 'cloudflare' || envName === 'CLOUDFLARE_API_TOKEN') {
    const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
    const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
    const acctOk = /^[a-f0-9]{32}$/i.test(accountId);
    const tokenOk = token.length >= 16 && !/^(MY_|YOUR_|PLACEHOLDER|REPLACE_)/i.test(token);
    if (!acctOk || !tokenOk) {
      return {
        configured: false,
        maskedKey: 'Needs CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN',
      };
    }
    return {
      configured: true,
      maskedKey: 'Managed via CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (••••••••)',
    };
  }
  if (slug === 'gemini' || envName === 'GEMINI_API_KEY') {
    if (!resolveGeminiApiKey()) {
      return { configured: false, maskedKey: 'Not configured' };
    }
    return { configured: true, maskedKey: 'Managed via GEMINI_API_KEY (••••••••••••)' };
  }
  const raw = (process.env[envName] || '').trim();
  if (!raw || raw.length < 8 || /^(MY_|YOUR_|PLACEHOLDER|REPLACE_)/i.test(raw)) {
    return { configured: false, maskedKey: 'Not configured' };
  }
  return { configured: true, maskedKey: `Managed via ${envName} (••••••••••••)` };
}

// Team Management
adminRouter.get('/team', requireAuth, requirePermission('manage_team'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const members = await db
      .select({
        profile: profiles,
        limits: userLimits,
      })
      .from(profiles)
      .leftJoin(userLimits, eq(profiles.id, userLimits.userId))
      .where(eq(profiles.organizationId, profile.organizationId))
      .orderBy(asc(profiles.createdAt));

    const pendingInvites = await db
      .select()
      .from(invitations)
      .where(and(eq(invitations.organizationId, profile.organizationId), eq(invitations.status, 'pending')))
      .orderBy(desc(invitations.createdAt));

    const usageByUser = await db
      .select({
        userId: usageRecords.userId,
        requests: sql<number>`coalesce(sum(${usageRecords.requestCount}), 0)::int`,
        tokens: sql<number>`coalesce(sum(${usageRecords.totalTokens}), 0)::int`,
        costUsd: sql<number>`coalesce(sum(${usageRecords.estimatedCostUsd}), 0)::float`,
      })
      .from(usageRecords)
      .where(eq(usageRecords.organizationId, profile.organizationId))
      .groupBy(usageRecords.userId);

    const usageMap = new Map(usageByUser.map((u) => [u.userId, u]));

    res.json({
      members: members.map((m) => ({
        ...sanitizeProfile(m.profile),
        limits: m.limits,
        usage: usageMap.get(m.profile.id) ?? { requests: 0, tokens: 0, costUsd: 0 },
      })),
      invitations: pendingInvites,
    });
  } catch (error) {
    console.error('List team error:', error);
    res.status(500).json({ error: 'Failed to load team directory.' });
  }
});

adminRouter.post('/team/invite', requireAuth, requirePermission('manage_team'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const schema = z.object({
      email: z.string().email(),
      role: z.enum(['super_admin', 'admin', 'manager', 'reviewer', 'member']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and role are required.' });
      return;
    }

    if (!canAssignRole(profile.role, parsed.data.role)) {
      res.status(403).json({ error: 'You cannot invite a member with equal or higher role privileges.' });
      return;
    }

    const token = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const [invite] = await db
      .insert(invitations)
      .values({
        organizationId: profile.organizationId,
        email: parsed.data.email.toLowerCase().trim(),
        role: parsed.data.role,
        token,
        invitedBy: profile.id,
        status: 'pending',
        expiresAt,
      })
      .returning();

    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'team_member_invited',
      entityType: 'invitation',
      entityId: invite.id,
      details: { email: invite.email, role: invite.role },
      ipAddress: req.ip,
    });

    res.status(201).json({ invitation: invite });
  } catch (error) {
    console.error('Invite member error:', error);
    res.status(500).json({ error: 'Failed to create team invitation.' });
  }
});

adminRouter.post('/team/create', requireAuth, requirePermission('manage_team'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const schema = z.object({
      fullName: z.string().min(2).max(100),
      email: z.string().email(),
      role: z.enum(['super_admin', 'admin', 'manager', 'reviewer', 'member']),
      temporaryPassword: z.string().min(8).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid account details.' });
      return;
    }

    if (!canAssignRole(profile.role, parsed.data.role)) {
      res.status(403).json({ error: 'You cannot assign a role equal to or higher than your own.' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const exists = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.email, email)).limit(1);
    if (exists.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = await hashPassword(parsed.data.temporaryPassword);
    const [created] = await db
      .insert(profiles)
      .values({
        uid: `local_${crypto.randomBytes(12).toString('hex')}`,
        email,
        fullName: parsed.data.fullName.trim(),
        displayName: parsed.data.fullName.trim(),
        passwordHash,
        role: parsed.data.role,
        organizationId: profile.organizationId,
        status: 'active',
        mustChangePassword: true, // Enforce password rotation on first login
      })
      .returning();

    await db.insert(userLimits).values({ userId: created.id }).onConflictDoNothing();

    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'team_account_created',
      entityType: 'profile',
      entityId: created.id,
      details: { email, role: created.role },
      ipAddress: req.ip,
    });

    res.status(201).json({ member: sanitizeProfile(created) });
  } catch (error) {
    console.error('Create team member error:', error);
    res.status(500).json({ error: 'Failed to create team account.' });
  }
});

adminRouter.patch('/team/:id', requireAuth, requirePermission('manage_team'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const memberId = parseInt(String(req.params.id), 10);
    if (memberId === profile.id && req.body?.status === 'suspended') {
      res.status(400).json({ error: 'You cannot suspend your own account.' });
      return;
    }

    const [target] = await db
      .select()
      .from(profiles)
      .where(and(eq(profiles.id, memberId), eq(profiles.organizationId, profile.organizationId)))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }

    if (target.role === 'super_admin' && profile.role !== 'super_admin') {
      res.status(403).json({ error: 'Only a Super Admin can modify a Super Admin account.' });
      return;
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof req.body?.role === 'string') {
      const roleCheck = z.enum(['super_admin', 'admin', 'manager', 'reviewer', 'member']).safeParse(req.body.role);
      if (!roleCheck.success) {
        res.status(400).json({ error: 'Invalid role value.' });
        return;
      }
      if (!canAssignRole(profile.role, roleCheck.data)) {
        res.status(403).json({ error: 'Insufficient role privilege to assign this role.' });
        return;
      }
      updates.role = roleCheck.data;
    }
    if (req.body?.status === 'active' || req.body?.status === 'suspended') {
      updates.status = req.body.status;
      if (req.body.status === 'suspended') {
        updates.sessionVersion = target.sessionVersion + 1;
      }
    }
    if (typeof req.body?.temporaryPassword === 'string' && req.body.temporaryPassword.length >= 8) {
      updates.passwordHash = await hashPassword(req.body.temporaryPassword);
      updates.mustChangePassword = true;
      updates.sessionVersion = target.sessionVersion + 1;
    }

    const [updated] = await db.update(profiles).set(updates).where(eq(profiles.id, memberId)).returning();
    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'team_member_updated',
      entityType: 'profile',
      entityId: memberId,
      details: { role: updated.role, status: updated.status },
      ipAddress: req.ip,
    });
    res.json({ member: sanitizeProfile(updated) });
  } catch (error) {
    console.error('Update team member error:', error);
    res.status(500).json({ error: 'Failed to update team member.' });
  }
});

adminRouter.patch('/team/:id/limits', requireAuth, requirePermission('manage_team'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const memberId = parseInt(String(req.params.id), 10);
    const [target] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, memberId), eq(profiles.organizationId, profile.organizationId)))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }

    const schema = z.object({
      dailyQuestionLimit: z.number().int().min(10).max(50000),
      monthlyQuestionLimit: z.number().int().min(50).max(500000),
      apiRequestLimit: z.number().int().min(10).max(500000),
      tokenUsageLimit: z.number().int().min(10000).max(500000000),
      maxBatchSize: z.number().int().min(5).max(5000),
      pdfUploadLimitMb: z.number().int().min(1).max(100),
      monthlyApiBudgetUsd: z.number().min(1).max(50000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quota limits provided.' });
      return;
    }

    const [updated] = await db
      .insert(userLimits)
      .values({ userId: memberId, ...parsed.data, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: userLimits.userId,
        set: { ...parsed.data, updatedAt: new Date() },
      })
      .returning();

    res.json({ limits: updated });
  } catch (error) {
    console.error('Update user limits error:', error);
    res.status(500).json({ error: 'Failed to update member limits.' });
  }
});

adminRouter.delete('/team/:id', requireAuth, requirePermission('manage_team'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const memberId = parseInt(String(req.params.id), 10);
    if (memberId === profile.id) {
      res.status(400).json({ error: 'You cannot remove your own account.' });
      return;
    }
    await db
      .delete(profiles)
      .where(and(eq(profiles.id, memberId), eq(profiles.organizationId, profile.organizationId)));
    res.json({ message: 'Member removed.' });
  } catch (error) {
    console.error('Remove member error:', error);
    res.status(500).json({ error: 'Failed to remove member.' });
  }
});

// Multi-Provider API Management & AI Models
adminRouter.get('/providers', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const providers = await db
      .select()
      .from(apiProviders)
      .where(eq(apiProviders.organizationId, profile.organizationId))
      .orderBy(asc(apiProviders.priority));

    const models = await db.select().from(aiModels).orderBy(asc(aiModels.providerSlug), asc(aiModels.displayName));

    const usage = await db
      .select({
        providerSlug: usageRecords.providerSlug,
        requests: sql<number>`coalesce(sum(${usageRecords.requestCount}), 0)::int`,
        tokens: sql<number>`coalesce(sum(${usageRecords.totalTokens}), 0)::int`,
        costUsd: sql<number>`coalesce(sum(${usageRecords.estimatedCostUsd}), 0)::float`,
      })
      .from(usageRecords)
      .where(eq(usageRecords.organizationId, profile.organizationId))
      .groupBy(usageRecords.providerSlug);

    const usageMap = new Map(usage.map((u) => [u.providerSlug, u]));

    res.json({
      providers: providers.map((p) => {
        const keyInfo = maskEnvKey(p.envKeyName, p.slug);
        return {
          ...p,
          keyConfigured: keyInfo.configured,
          maskedKey: keyInfo.maskedKey,
          usage: usageMap.get(p.slug) ?? { requests: 0, tokens: 0, costUsd: 0 },
        };
      }),
      models,
    });
  } catch (error) {
    console.error('List providers error:', error);
    res.status(500).json({ error: 'Failed to load AI provider settings.' });
  }
});

adminRouter.patch('/providers/:id', requireAuth, requirePermission('manage_api'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const providerId = parseInt(String(req.params.id), 10);
    const [existing] = await db
      .select()
      .from(apiProviders)
      .where(and(eq(apiProviders.id, providerId), eq(apiProviders.organizationId, profile.organizationId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    const schema = z.object({
      enabled: z.boolean().optional(),
      priority: z.number().int().min(1).max(20).optional(),
      defaultModel: z.string().min(1).max(120).optional(),
      mathModel: z.string().min(1).max(120).optional(),
      ocrModel: z.string().min(1).max(120).optional(),
      fallbackProvider: z.string().nullable().optional(),
      timeoutMs: z.number().int().min(5000).max(120000).optional(),
      maxConcurrency: z.number().int().min(1).max(10).optional(),
      monthlyBudgetUsd: z.number().min(1).max(100000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid provider settings.' });
      return;
    }

    const [updated] = await db
      .update(apiProviders)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(apiProviders.id, providerId))
      .returning();

    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'provider_config_updated',
      entityType: 'api_provider',
      entityId: providerId,
      details: { slug: updated.slug, enabled: updated.enabled, defaultModel: updated.defaultModel },
      ipAddress: req.ip,
    });

    res.json({ provider: updated });
  } catch (error) {
    console.error('Update provider error:', error);
    res.status(500).json({ error: 'Failed to update provider settings.' });
  }
});

adminRouter.post('/providers/:id/test', requireAuth, requirePermission('manage_api'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const providerId = parseInt(String(req.params.id), 10);
    const [provider] = await db
      .select()
      .from(apiProviders)
      .where(and(eq(apiProviders.id, providerId), eq(apiProviders.organizationId, profile.organizationId)))
      .limit(1);
    if (!provider) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    const result = await testProviderConnection(provider.slug);
    await db
      .update(apiProviders)
      .set({
        lastHealthStatus: result.status,
        lastHealthCheckedAt: new Date(),
        lastError: result.ok ? null : result.message,
        updatedAt: new Date(),
      })
      .where(eq(apiProviders.id, providerId));

    res.json(result);
  } catch (error) {
    console.error('Test provider error:', error);
    res.status(500).json({ error: 'Connection test failed.' });
  }
});

adminRouter.post('/models', requireAuth, requirePermission('manage_ai_models'), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      providerSlug: z.string().min(2).max(40),
      modelId: z.string().min(2).max(120),
      displayName: z.string().min(2).max(120),
      category: z.enum(['general', 'math', 'ocr', 'fast']),
      contextWindow: z.number().int().min(4000).max(2000000).default(128000),
      inputCostPer1k: z.number().min(0).default(0.0002),
      outputCostPer1k: z.number().min(0).default(0.0006),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid AI model configuration.' });
      return;
    }

    const [created] = await db
      .insert(aiModels)
      .values(parsed.data)
      .onConflictDoUpdate({
        target: [aiModels.providerSlug, aiModels.modelId],
        set: {
          displayName: parsed.data.displayName,
          category: parsed.data.category,
          contextWindow: parsed.data.contextWindow,
          inputCostPer1k: parsed.data.inputCostPer1k,
          outputCostPer1k: parsed.data.outputCostPer1k,
          enabled: true,
        },
      })
      .returning();

    res.status(201).json({ model: created });
  } catch (error) {
    console.error('Add AI model error:', error);
    res.status(500).json({ error: 'Failed to save AI model.' });
  }
});

// Audit Logs
adminRouter.get('/audit-logs', requireAuth, requirePermission('view_audit_logs'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const rows = await db
      .select({
        log: auditLogs,
        actorName: profiles.displayName,
        actorEmail: profiles.email,
      })
      .from(auditLogs)
      .leftJoin(profiles, eq(auditLogs.userId, profiles.id))
      .where(eq(auditLogs.organizationId, profile.organizationId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);

    res.json({
      logs: rows.map((r) => ({
        ...r.log,
        actorName: r.actorName || 'System',
        actorEmail: r.actorEmail || '',
      })),
    });
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ error: 'Failed to load activity logs.' });
  }
});

// System Health & Error Monitoring (real live diagnostics)
adminRouter.get('/health', requireAuth, requirePermission('view_system_health'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const dbStart = Date.now();
    await db.execute(sql`SELECT 1`);
    const dbLatencyMs = Date.now() - dbStart;

    const [failedAttempts, activeBatchesCount, storageUsage, providers] = await Promise.all([
      db
        .select()
        .from(processingAttempts)
        .where(
          and(
            sql`${processingAttempts.status} != 'success'`,
          ),
        )
        .orderBy(desc(processingAttempts.createdAt))
        .limit(25),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(batches)
        .where(
          and(
            eq(batches.organizationId, profile.organizationId),
            sql`${batches.status} IN ('queued', 'processing')`,
          ),
        ),
      db
        .select({ totalBytes: sql<number>`coalesce(sum(${uploadedDocuments.fileSizeBytes}), 0)::bigint` })
        .from(uploadedDocuments)
        .where(eq(uploadedDocuments.organizationId, profile.organizationId)),
      db
        .select()
        .from(apiProviders)
        .where(eq(apiProviders.organizationId, profile.organizationId))
        .orderBy(asc(apiProviders.priority)),
    ]);

    const workerStats = getWorkerQueueStats();
    const mem = process.memoryUsage();

    res.json({
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      services: {
        backend: { status: 'healthy', memoryMb: Math.round(mem.rss / (1024 * 1024)) },
        database: { status: 'healthy', engine: 'Cloud SQL PostgreSQL', latencyMs: dbLatencyMs },
        workers: {
          status: 'healthy',
          activeWorkers: workerStats.activeWorkers,
          pausedWorkers: workerStats.pausedWorkers,
          queuedBatches: activeBatchesCount[0]?.count ?? 0,
        },
        storage: {
          status: 'healthy',
          usedBytes: Number(storageUsage[0]?.totalBytes ?? 0),
        },
      },
      providers: providers.map((p) => {
        const keyInfo = maskEnvKey(p.envKeyName, p.slug);
        return {
          slug: p.slug,
          displayName: p.displayName,
          enabled: p.enabled,
          keyConfigured: keyInfo.configured,
          status: keyInfo.configured ? p.lastHealthStatus : 'unconfigured',
          lastError: p.lastError,
          lastCheckedAt: p.lastHealthCheckedAt,
        };
      }),
      recentErrors: failedAttempts,
    });
  } catch (error) {
    console.error('System health error:', error);
    res.status(503).json({ error: 'Health check encountered a database or service error.' });
  }
});

// Organization Branding Settings
adminRouter.patch('/organization', requireAuth, requirePermission('manage_branding'), async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const schema = z.object({
      name: z.string().min(2).max(80).optional(),
      tagline: z.string().min(2).max(160).optional(),
      primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      watermarkText: z.string().max(80).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid organization branding settings.' });
      return;
    }

    const [updated] = await db
      .update(organizations)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(organizations.id, profile.organizationId))
      .returning();

    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'organization_branding_updated',
      entityType: 'organization',
      entityId: updated.id,
      details: parsed.data,
      ipAddress: req.ip,
    });

    res.json({ organization: updated });
  } catch (error) {
    console.error('Update org error:', error);
    res.status(500).json({ error: 'Failed to save organization branding.' });
  }
});

export async function handleAiHealthCheck(_req: AuthRequest, res: Response) {
  const dbStart = Date.now();
  let dbStatus: 'healthy' | 'error' = 'healthy';
  let dbError: string | null = null;
  let dbLatencyMs: number | null = null;

  try {
    await pool.query('SELECT 1');
    dbLatencyMs = Date.now() - dbStart;
  } catch (err) {
    dbStatus = 'error';
    if (isDatabaseSchemaMissingError(err)) {
      dbError = 'Database schema is missing required tables.';
    } else if (isDatabaseConnectionError(err)) {
      dbError = 'PostgreSQL database connection unavailable.';
    } else {
      dbError = 'Database health check failed.';
    }
  }

  const pythonSvg = await getPythonSvgHealth(1800);
  const geminiConfigured = Boolean(resolveGeminiApiKey());
  const mem = process.memoryUsage();
  const workerStats = getWorkerQueueStats();

  res.status(dbStatus === 'healthy' ? 200 : 503).json({
    ok: dbStatus === 'healthy',
    timestamp: new Date().toISOString(),
    geminiConfigured,
    backend: {
      status: 'healthy',
      uptimeSeconds: Math.floor(process.uptime()),
      memoryMb: Math.round(mem.rss / (1024 * 1024)),
      port: Number(process.env['PORT'] || 3000),
      nodeEnv: process.env['NODE_ENV'] || 'development',
      activeWorkers: workerStats.activeWorkers,
    },
    database: {
      status: dbStatus,
      engine: 'PostgreSQL',
      latencyMs: dbLatencyMs,
      ...(dbError ? { error: dbError } : {}),
    },
    pythonSvg: {
      available: pythonSvg.ok,
      engine: pythonSvg.engine,
      port: pythonSvg.port,
      fastapiInstalled: Boolean(pythonSvg.fastapiInstalled),
      libraries: pythonSvg.libraries ?? {},
    },
    providers: {
      gemini: geminiConfigured,
      groq: maskEnvKey('GROQ_API_KEY', 'groq').configured,
      deepseek: maskEnvKey('DEEPSEEK_API_KEY', 'deepseek').configured,
      openai: maskEnvKey('OPENAI_API_KEY', 'openai').configured,
      anthropic: maskEnvKey('ANTHROPIC_API_KEY', 'anthropic').configured,
      openrouter: maskEnvKey('OPENROUTER_API_KEY', 'openrouter').configured,
      cloudflare: maskEnvKey('CLOUDFLARE_API_TOKEN', 'cloudflare').configured,
    },
  });
}
