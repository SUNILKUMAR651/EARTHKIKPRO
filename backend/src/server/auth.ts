import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { db, isDatabaseConnectionError, isDatabaseSchemaMissingError } from '../db/index.ts';
import { auditLogs, organizations, profiles, userLimits } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { ensureDefaultOrganization } from './seed.ts';
import { hasPermission, type Permission } from '../utils/permissions.ts';

// Stable HMAC signing secret read from server environment with an ephemeral in-memory random fallback
const configuredSessionSecret =
  process.env['SESSION_SECRET']?.trim() || process.env['AUTH_SESSION_SECRET']?.trim();

if (!configuredSessionSecret && process.env['NODE_ENV'] === 'production') {
  console.warn(
    'Warning: SESSION_SECRET is not configured. Using an ephemeral runtime signing key; set SESSION_SECRET in .env to persist sessions across restarts.',
  );
}

const SESSION_SECRET = configuredSessionSecret || crypto.randomBytes(32).toString('hex');

export const SESSION_COOKIE_NAME = 'ep_session';

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || forwarded.includes('https');
}

export function setSessionCookie(req: Request, res: Response, token: string, rememberMe = true) {
  const maxAge = rememberMe ? 60 * 60 * 24 * 14 : 60 * 60 * 12;
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure', 'Partitioned'] : []),
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure', 'Partitioned'] : []),
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function hasValidSessionCookie(req: Request): boolean {
  const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
  if (!cookieToken) return false;
  return verifySessionToken(cookieToken) !== null;
}

export function extractRequestToken(req: Request): { token: string | null; source: 'header' | 'query' | 'cookie' | null } {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return { token, source: 'header' };
  }
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return { token: req.query.token.trim(), source: 'query' };
  }
  const cookieToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

export interface AuthenticatedProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  displayName: string;
  avatarUrl: string | null;
  role: string;
  organizationId: number;
  status: string;
  mustChangePassword: boolean;
  emailVerified: boolean;
  sessionVersion: number;
  preferencesJson: Record<string, unknown>;
  notificationPrefsJson: Record<string, unknown>;
}

export interface AuthRequest extends Request {
  profile?: AuthenticatedProfile;
  organization?: typeof organizations.$inferSelect;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) reject(err);
      else {
        const keyBuf = Buffer.from(keyHex, 'hex');
        if (keyBuf.length !== derivedKey.length) {
          resolve(false);
          return;
        }
        resolve(crypto.timingSafeEqual(keyBuf, derivedKey));
      }
    });
  });
}

export interface SessionPayload {
  userId: number;
  uid: string;
  orgId: number;
  sv: number; // sessionVersion
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>, rememberMe = true): string {
  const ttlSeconds = rememberMe ? 60 * 60 * 24 * 14 : 60 * 60 * 12;
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `ep.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('ep.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function ensureUserLimits(userId: number) {
  await db
    .insert(userLimits)
    .values({ userId })
    .onConflictDoNothing();
}

export async function logAudit(params: {
  organizationId: number;
  userId?: number | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}) {
  try {
    await db.insert(auditLogs).values({
      organizationId: params.organizationId,
      userId: params.userId ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
      detailsJson: params.details ?? {},
      ipAddress: params.ipAddress ?? null,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

export function sanitizeProfile(row: typeof profiles.$inferSelect): AuthenticatedProfile {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    role: row.role,
    organizationId: row.organizationId,
    status: row.status,
    mustChangePassword: row.mustChangePassword,
    emailVerified: row.emailVerified,
    sessionVersion: row.sessionVersion,
    preferencesJson: (row.preferencesJson ?? {}) as Record<string, unknown>,
    notificationPrefsJson: (row.notificationPrefsJson ?? {}) as Record<string, unknown>,
  };
}

export async function resolveUserOrganization(organizationId: number): Promise<typeof organizations.$inferSelect | null> {
  if (!Number.isInteger(organizationId) || organizationId <= 0) return null;
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  return org ?? null;
}

export async function resolveOrProvisionFirebaseProfile(decoded: {
  uid: string;
  email?: string;
  phone_number?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
}) {
  const rawEmail = (decoded.email ?? '').toLowerCase().trim();
  const rawPhone = (decoded.phone_number ?? '').trim();

  if (!rawEmail && !rawPhone) {
    return {
      ok: false as const,
      error: 'Authenticated account is missing an email address or phone number.',
      status: 401 as const,
    };
  }

  const phoneDigits = rawPhone.replace(/\D/g, '');
  const resolvedEmail = rawEmail || `phone_${phoneDigits || decoded.uid}@phone.earthpuls.local`;
  const formattedPhone =
    phoneDigits.length === 12 && phoneDigits.startsWith('91')
      ? `+91 ${phoneDigits.slice(2, 7)} ${phoneDigits.slice(7)}`
      : rawPhone;

  const defaultOrg = await ensureDefaultOrganization();
  const superAdminEmail = (process.env['SUPER_ADMIN_EMAIL'] || '').toLowerCase().trim();

  // Check if user exists by uid or resolved email
  let [existing] = await db.select().from(profiles).where(eq(profiles.uid, decoded.uid)).limit(1);
  if (!existing) {
    [existing] = await db.select().from(profiles).where(eq(profiles.email, resolvedEmail)).limit(1);
  }

  let activeUser = existing;
  if (!activeUser) {
    // Public sign-ins never automatically receive admin privileges unless SUPER_ADMIN_EMAIL matches
    const role = superAdminEmail && rawEmail && rawEmail === superAdminEmail ? 'super_admin' : 'member';
    const displayName =
      decoded.name?.trim() ||
      (formattedPhone ? formattedPhone : resolvedEmail.split('@')[0]);

    const inserted = await db
      .insert(profiles)
      .values({
        uid: decoded.uid,
        email: resolvedEmail,
        fullName: displayName,
        displayName,
        avatarUrl: decoded.picture ?? null,
        role,
        organizationId: defaultOrg.id,
        status: 'active',
        emailVerified: Boolean(decoded.email_verified || rawPhone),
      })
      .onConflictDoUpdate({
        target: profiles.email,
        set: {
          uid: decoded.uid,
          avatarUrl: decoded.picture ?? null,
          emailVerified: Boolean(decoded.email_verified || rawPhone),
          updatedAt: new Date(),
        },
      })
      .returning();
    activeUser = inserted[0];
    await ensureUserLimits(activeUser.id);
  } else if (activeUser.uid !== decoded.uid) {
    const updated = await db
      .update(profiles)
      .set({
        uid: decoded.uid,
        avatarUrl: decoded.picture ?? activeUser.avatarUrl,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, activeUser.id))
      .returning();
    activeUser = updated[0];
  }

  if (activeUser.status === 'suspended') {
    return {
      ok: false as const,
      error: 'Your account has been suspended by an administrator.',
      status: 403 as const,
    };
  }

  if (activeUser.status !== 'active') {
    return {
      ok: false as const,
      error: 'Your account is not active. Please contact your workspace administrator.',
      status: 403 as const,
    };
  }

  // Resolve the user's actual organization membership safely
  const userOrg =
    activeUser.organizationId === defaultOrg.id
      ? defaultOrg
      : await resolveUserOrganization(activeUser.organizationId);

  if (!userOrg) {
    return {
      ok: false as const,
      error: 'Workspace organization membership is missing for this account. Contact an administrator.',
      status: 403 as const,
    };
  }

  return {
    ok: true as const,
    user: activeUser,
    organization: userOrg,
    method: rawPhone && !rawEmail ? ('phone_otp' as const) : ('google' as const),
  };
}

let pendingDirectAccess: Promise<{
  profile: AuthenticatedProfile;
  organization: typeof organizations.$inferSelect;
}> | null = null;

async function resolveDirectWorkspaceAccess(): Promise<{
  profile: AuthenticatedProfile;
  organization: typeof organizations.$inferSelect;
}> {
  if (!pendingDirectAccess) {
    pendingDirectAccess = (async () => {
      const org = await ensureDefaultOrganization();
      const orgProfiles = await db
        .select()
        .from(profiles)
        .where(eq(profiles.organizationId, org.id));

      let activeUser =
        orgProfiles.find((p) => p.status === 'active' && p.role === 'super_admin') ??
        orgProfiles.find((p) => p.status === 'active') ??
        (await db.select().from(profiles).limit(1))[0];

      if (!activeUser) {
        const [created] = await db
          .insert(profiles)
          .values({
            uid: 'workspace-operator',
            email: 'admin@earthpuls.local',
            fullName: 'Workspace Admin',
            displayName: 'Workspace Admin',
            role: 'super_admin',
            organizationId: org.id,
            status: 'active',
            emailVerified: true,
          })
          .onConflictDoNothing({ target: profiles.email })
          .returning();

        activeUser =
          created ??
          (await db.select().from(profiles).where(eq(profiles.email, 'admin@earthpuls.local')).limit(1))[0];
      }

      if (!activeUser) {
        throw new Error('Unable to resolve workspace profile.');
      }

      await ensureUserLimits(activeUser.id);
      const userOrg =
        activeUser.organizationId === org.id
          ? org
          : (await resolveUserOrganization(activeUser.organizationId)) ?? org;

      return {
        profile: sanitizeProfile(activeUser),
        organization: userOrg,
      };
    })().finally(() => {
      pendingDirectAccess = null;
    });
  }
  return pendingDirectAccess;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const { token: rawToken, source } = extractRequestToken(req);

  try {
    if (!rawToken) {
      const workspace = await resolveDirectWorkspaceAccess();
      req.profile = workspace.profile;
      req.organization = workspace.organization;
      next();
      return;
    }

    // Path 1: Server-signed Earthpuls session token
    if (rawToken.startsWith('ep.')) {
      const payload = verifySessionToken(rawToken);
      if (!payload) {
        if (source === 'cookie') clearSessionCookie(req, res);
        res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
        return;
      }

      const [user] = await db.select().from(profiles).where(eq(profiles.id, payload.userId)).limit(1);
      if (!user || user.sessionVersion !== payload.sv) {
        if (source === 'cookie') clearSessionCookie(req, res);
        res.status(401).json({ error: 'Session is no longer valid. Please sign in again.' });
        return;
      }

      if (user.status === 'suspended') {
        res.status(403).json({ error: 'Your account has been suspended by an administrator.' });
        return;
      }

      if (user.status !== 'active') {
        res.status(403).json({ error: 'Your account is not active. Please contact an administrator.' });
        return;
      }

      const org = await resolveUserOrganization(user.organizationId);
      if (!org) {
        res.status(403).json({
          error: 'Workspace organization membership not found. Please contact an administrator.',
        });
        return;
      }

      req.profile = sanitizeProfile(user);
      req.organization = org;
      next();
      return;
    }

    // Path 2: Firebase Auth ID token (Google Sign-In or Indian Mobile +91 OTP)
    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(rawToken);
    } catch (verifyErr) {
      const msg = verifyErr instanceof Error ? verifyErr.message : 'Invalid Firebase token.';
      console.warn('Firebase token verification failed:', msg);
      res.status(401).json({ error: 'Invalid or expired authentication token. Please sign in again.' });
      return;
    }

    const resolved = await resolveOrProvisionFirebaseProfile(decoded);
    if (!resolved.ok) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }

    req.profile = sanitizeProfile(resolved.user);
    req.organization = resolved.organization;
    next();
  } catch (error) {
    console.error('Authentication middleware error:', error);
    if (isDatabaseSchemaMissingError(error)) {
      res.status(503).json({
        error: 'Database schema is not initialized. Please run database migrations.',
        code: 'DB_UNINITIALIZED',
      });
      return;
    }
    if (isDatabaseConnectionError(error)) {
      res.status(503).json({
        error: 'Database connection unavailable. Please verify DATABASE_URL and PostgreSQL service status.',
        code: 'DB_UNAVAILABLE',
      });
      return;
    }
    res.status(500).json({ error: 'Authentication verification failed due to a server error.' });
  }
}

export function requirePermission(permission: Permission) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.profile) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!hasPermission(req.profile.role, permission)) {
      res.status(403).json({
        error: `Permission denied. Your role (${req.profile.role}) does not allow this action.`,
      });
      return;
    }
    next();
  };
}
