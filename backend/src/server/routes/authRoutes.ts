import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDatabaseConnectionError, isDatabaseSchemaMissingError } from '../../db/index.ts';
import { invitations, notifications, organizations, passwordResets, profiles, userLimits } from '../../db/schema.ts';
import {
  type AuthRequest,
  clearSessionCookie,
  ensureUserLimits,
  extractRequestToken,
  hashPassword,
  logAudit,
  requireAuth,
  resolveOrProvisionFirebaseProfile,
  resolveUserOrganization,
  sanitizeProfile,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../auth.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { ensureDefaultOrganization } from '../seed.ts';

export const authRouter = Router();

const bootstrapSchema = z.object({
  fullName: z.string().min(2).max(100),
  email: z.string().email().max(180),
  password: z.string().min(8).max(128),
  organizationName: z.string().min(2).max(100).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  rememberMe: z.boolean().optional().default(true),
});

const registerSchema = z.object({
  fullName: z.string().min(2).max(100),
  email: z.string().email().max(180),
  password: z.string().min(8).max(128),
  inviteToken: z.string().optional(),
});

authRouter.get('/status', async (req, res) => {
  try {
    const org = await ensureDefaultOrganization();
    const existingSuperAdmins = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.role, 'super_admin'))
      .limit(1);

    let authenticated = false;
    const { token } = extractRequestToken(req);
    if (token && token.startsWith('ep.')) {
      const payload = verifySessionToken(token);
      if (payload) {
        const [user] = await db
          .select({
            id: profiles.id,
            sessionVersion: profiles.sessionVersion,
            status: profiles.status,
          })
          .from(profiles)
          .where(eq(profiles.id, payload.userId))
          .limit(1);
        if (user && user.sessionVersion === payload.sv && user.status === 'active') {
          authenticated = true;
        }
      }
    }

    res.json({
      needsBootstrap: existingSuperAdmins.length === 0,
      authenticated,
      organization: {
        name: org.name,
        tagline: org.tagline,
        primaryColor: org.primaryColor,
      },
    });
  } catch (error) {
    console.error('Auth status check error:', error);
    if (isDatabaseSchemaMissingError(error)) {
      res.status(503).json({
        error: 'Database tables are missing. Run "npm run db:migrate" to initialize PostgreSQL.',
        code: 'DB_UNINITIALIZED',
      });
      return;
    }
    if (isDatabaseConnectionError(error)) {
      res.status(503).json({
        error: 'Cannot connect to PostgreSQL database. Verify DATABASE_URL and database availability.',
        code: 'DB_UNAVAILABLE',
      });
      return;
    }
    res.status(500).json({ error: 'Unable to check workspace status.' });
  }
});

authRouter.post('/bootstrap', async (req, res) => {
  try {
    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bootstrap details.' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    let org = await ensureDefaultOrganization();

    const result = await db.transaction(async (tx) => {
      const existingAdmins = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.role, 'super_admin'))
        .limit(1);

      if (existingAdmins.length > 0) {
        return { locked: true as const };
      }

      if (parsed.data.organizationName?.trim()) {
        const [updatedOrg] = await tx
          .update(organizations)
          .set({
            name: parsed.data.organizationName.trim(),
            watermarkText: parsed.data.organizationName.trim(),
            updatedAt: new Date(),
          })
          .where(eq(organizations.id, org.id))
          .returning();
        if (updatedOrg) org = updatedOrg;
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const uid = `local_${crypto.randomBytes(12).toString('hex')}`;

      const [created] = await tx
        .insert(profiles)
        .values({
          uid,
          email,
          fullName: parsed.data.fullName.trim(),
          displayName: parsed.data.fullName.trim(),
          passwordHash,
          role: 'super_admin',
          organizationId: org.id,
          status: 'active',
          emailVerified: true,
        })
        .returning();

      await tx.insert(userLimits).values({
        userId: created.id,
        dailyQuestionLimit: 5000,
        monthlyQuestionLimit: 100000,
        apiRequestLimit: 50000,
        tokenUsageLimit: 50000000,
        maxBatchSize: 2000,
        pdfUploadLimitMb: 50,
        monthlyApiBudgetUsd: 1000,
      });

      return { locked: false as const, profile: created, organization: org };
    });

    if (result.locked) {
      res.status(409).json({
        error: 'Super Admin account has already been initialized. Please sign in instead.',
      });
      return;
    }

    const token = signSessionToken({
      userId: result.profile.id,
      uid: result.profile.uid,
      orgId: result.profile.organizationId,
      sv: result.profile.sessionVersion,
    });

    await logAudit({
      organizationId: result.organization.id,
      userId: result.profile.id,
      action: 'super_admin_bootstrap',
      entityType: 'profile',
      entityId: result.profile.id,
      details: { email },
      ipAddress: req.ip,
    });

    setSessionCookie(req, res, token, true);
    res.status(201).json({
      token,
      profile: sanitizeProfile(result.profile),
      organization: result.organization,
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    res.status(500).json({ error: 'Failed to initialize Super Admin account.' });
  }
});

authRouter.post('/bootstrap-google', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const idToken = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
    if (!idToken) {
      res.status(401).json({ error: 'Google ID token is required for workspace bootstrap.' });
      return;
    }

    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch (verifyErr) {
      console.warn('Google bootstrap token verification failed:', verifyErr instanceof Error ? verifyErr.message : verifyErr);
      res.status(401).json({ error: 'Invalid or expired Google sign-in token.' });
      return;
    }

    const email = (decoded.email ?? '').toLowerCase().trim();
    if (!email) {
      res.status(400).json({ error: 'Google account is missing a verified email address.' });
      return;
    }

    let org = await ensureDefaultOrganization();
    const orgNameInput = typeof req.body?.organizationName === 'string' ? req.body.organizationName.trim() : '';

    const result = await db.transaction(async (tx) => {
      const existingAdmins = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.role, 'super_admin'))
        .limit(1);

      if (existingAdmins.length > 0) {
        return { locked: true as const };
      }

      if (orgNameInput.length >= 2) {
        const [updatedOrg] = await tx
          .update(organizations)
          .set({
            name: orgNameInput,
            watermarkText: orgNameInput,
            updatedAt: new Date(),
          })
          .where(eq(organizations.id, org.id))
          .returning();
        if (updatedOrg) org = updatedOrg;
      }

      const displayName = decoded.name || email.split('@')[0];
      const [created] = await tx
        .insert(profiles)
        .values({
          uid: decoded.uid,
          email,
          fullName: displayName,
          displayName,
          avatarUrl: decoded.picture ?? null,
          role: 'super_admin',
          organizationId: org.id,
          status: 'active',
          emailVerified: Boolean(decoded.email_verified),
        })
        .returning();

      await tx.insert(userLimits).values({
        userId: created.id,
        dailyQuestionLimit: 5000,
        monthlyQuestionLimit: 100000,
        apiRequestLimit: 50000,
        tokenUsageLimit: 50000000,
        maxBatchSize: 2000,
        pdfUploadLimitMb: 50,
        monthlyApiBudgetUsd: 1000,
      });

      return { locked: false as const, profile: created, organization: org };
    });

    if (result.locked) {
      res.status(409).json({
        error: 'Super Admin account has already been initialized. Please sign in instead.',
      });
      return;
    }

    const token = signSessionToken({
      userId: result.profile.id,
      uid: result.profile.uid,
      orgId: result.profile.organizationId,
      sv: result.profile.sessionVersion,
    });

    await logAudit({
      organizationId: result.organization.id,
      userId: result.profile.id,
      action: 'super_admin_bootstrap_google',
      entityType: 'profile',
      entityId: result.profile.id,
      details: { email },
      ipAddress: req.ip,
    });

    setSessionCookie(req, res, token, true);
    res.status(201).json({
      token,
      profile: sanitizeProfile(result.profile),
      organization: result.organization,
    });
  } catch (error) {
    console.error('Google bootstrap error:', error);
    res.status(500).json({ error: 'Failed to initialize Super Admin with Google.' });
  }
});

authRouter.post('/firebase-session', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const idToken = authHeader?.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
    if (!idToken) {
      res.status(401).json({ error: 'Firebase authentication token is required.' });
      return;
    }

    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(idToken);
    } catch (verifyErr) {
      console.warn('Firebase token verification failed:', verifyErr instanceof Error ? verifyErr.message : verifyErr);
      res.status(401).json({ error: 'Unable to verify Firebase sign-in token. Please try signing in again.' });
      return;
    }

    const resolved = await resolveOrProvisionFirebaseProfile(decoded);
    if (!resolved.ok) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }

    const token = signSessionToken(
      {
        userId: resolved.user.id,
        uid: resolved.user.uid,
        orgId: resolved.user.organizationId,
        sv: resolved.user.sessionVersion,
      },
      true,
    );

    await logAudit({
      organizationId: resolved.user.organizationId,
      userId: resolved.user.id,
      action: 'user_login',
      entityType: 'session',
      entityId: resolved.user.id,
      details: { method: resolved.method },
      ipAddress: req.ip,
    });

    setSessionCookie(req, res, token, true);
    res.json({
      token,
      profile: sanitizeProfile(resolved.user),
      organization: resolved.organization,
    });
  } catch (error) {
    console.error('Firebase session exchange error:', error);
    if (isDatabaseSchemaMissingError(error)) {
      res.status(503).json({
        error: 'Database schema is not initialized. Run "npm run db:migrate".',
        code: 'DB_UNINITIALIZED',
      });
      return;
    }
    res.status(500).json({ error: 'Failed to initialize user session.' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const [user] = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);

    if (!user || !user.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended. Contact your administrator.' });
      return;
    }

    if (user.status !== 'active') {
      res.status(403).json({ error: 'This account is not active. Contact your administrator.' });
      return;
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const org = await resolveUserOrganization(user.organizationId);
    if (!org) {
      res.status(403).json({ error: 'Workspace organization membership not found for this account.' });
      return;
    }

    const token = signSessionToken(
      {
        userId: user.id,
        uid: user.uid,
        orgId: user.organizationId,
        sv: user.sessionVersion,
      },
      parsed.data.rememberMe,
    );

    await logAudit({
      organizationId: user.organizationId,
      userId: user.id,
      action: 'user_login',
      entityType: 'session',
      entityId: user.id,
      details: { method: 'password' },
      ipAddress: req.ip,
    });

    setSessionCookie(req, res, token, parsed.data.rememberMe);
    res.json({
      token,
      profile: sanitizeProfile(user),
      organization: org,
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Sign-in failed. Please try again.' });
  }
});

authRouter.post('/register', async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const email = parsed.data.email.toLowerCase().trim();
    const existing = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    let org = await ensureDefaultOrganization();
    let assignedRole = 'member'; // Public registrants NEVER automatically get admin privileges
    let invitationId: number | null = null;

    if (parsed.data.inviteToken?.trim()) {
      const [invite] = await db
        .select()
        .from(invitations)
        .where(
          and(
            eq(invitations.token, parsed.data.inviteToken.trim()),
            eq(invitations.status, 'pending'),
            gt(invitations.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (!invite) {
        res.status(400).json({ error: 'Invitation token is invalid or has expired.' });
        return;
      }
      if (invite.email.toLowerCase() !== email) {
        res.status(400).json({ error: 'This invitation was issued for a different email address.' });
        return;
      }
      const inviteOrg = await resolveUserOrganization(invite.organizationId);
      if (inviteOrg) {
        org = inviteOrg;
      }
      assignedRole = invite.role;
      invitationId = invite.id;
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const uid = `local_${crypto.randomBytes(12).toString('hex')}`;

    const [created] = await db
      .insert(profiles)
      .values({
        uid,
        email,
        fullName: parsed.data.fullName.trim(),
        displayName: parsed.data.fullName.trim(),
        passwordHash,
        role: assignedRole,
        organizationId: org.id,
        status: 'active',
        emailVerified: true,
      })
      .returning();

    await ensureUserLimits(created.id);

    if (invitationId) {
      await db
        .update(invitations)
        .set({ status: 'accepted' })
        .where(eq(invitations.id, invitationId));
    }

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      orgId: created.organizationId,
      sv: created.sessionVersion,
    });

    await logAudit({
      organizationId: org.id,
      userId: created.id,
      action: invitationId ? 'invitation_accepted' : 'user_registered',
      entityType: 'profile',
      entityId: created.id,
      details: { role: assignedRole },
      ipAddress: req.ip,
    });

    setSessionCookie(req, res, token, true);
    res.status(201).json({
      token,
      profile: sanitizeProfile(created),
      organization: org,
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Account registration failed.' });
  }
});

authRouter.post('/forgot-password', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    if (!email) {
      res.status(400).json({ error: 'Please provide an email address.' });
      return;
    }

    const [user] = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
    if (user) {
      const rawToken = crypto.randomBytes(20).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await db.insert(passwordResets).values({
        userId: user.id,
        tokenHash,
        expiresAt,
      });
      await logAudit({
        organizationId: user.organizationId,
        userId: user.id,
        action: 'password_reset_requested',
        entityType: 'profile',
        entityId: user.id,
        ipAddress: req.ip,
      });
    }

    // Never reveal whether an email is registered
    res.json({
      message: 'If an account matches that email, password reset instructions have been generated. Administrators can also issue temporary credentials from Team Management.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Unable to process password reset request.' });
  }
});

authRouter.post('/reset-password', async (req, res) => {
  try {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!token || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid reset token and a password of at least 8 characters are required.' });
      return;
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const [resetRow] = await db
      .select()
      .from(passwordResets)
      .where(
        and(
          eq(passwordResets.tokenHash, tokenHash),
          isNull(passwordResets.usedAt),
          gt(passwordResets.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!resetRow) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }

    const passwordHash = await hashPassword(newPassword);
    const [user] = await db.select().from(profiles).where(eq(profiles.id, resetRow.userId)).limit(1);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    await db
      .update(profiles)
      .set({
        passwordHash,
        mustChangePassword: false,
        sessionVersion: user.sessionVersion + 1,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, user.id));

    await db
      .update(passwordResets)
      .set({ usedAt: new Date() })
      .where(eq(passwordResets.id, resetRow.id));

    res.json({ message: 'Password updated successfully. You may now sign in.' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const organization = req.organization!;
    await ensureUserLimits(profile.id);
    const [limits] = await db.select().from(userLimits).where(eq(userLimits.userId, profile.id)).limit(1);
    const [unreadCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, profile.id), eq(notifications.isRead, false)));

    res.json({
      profile,
      organization,
      limits: limits ?? null,
      unreadNotifications: Number(unreadCountRow?.count ?? 0),
    });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ error: 'Unable to load account profile.' });
  }
});

authRouter.patch('/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const schema = z.object({
      fullName: z.string().min(2).max(100).optional(),
      displayName: z.string().min(2).max(100).optional(),
      preferencesJson: z.record(z.string(), z.unknown()).optional(),
      notificationPrefsJson: z.record(z.string(), z.unknown()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile settings payload.' });
      return;
    }

    const [updated] = await db
      .update(profiles)
      .set({
        ...(parsed.data.fullName ? { fullName: parsed.data.fullName.trim() } : {}),
        ...(parsed.data.displayName ? { displayName: parsed.data.displayName.trim() } : {}),
        ...(parsed.data.preferencesJson
          ? { preferencesJson: { ...profile.preferencesJson, ...parsed.data.preferencesJson } }
          : {}),
        ...(parsed.data.notificationPrefsJson
          ? {
              notificationPrefsJson: {
                ...profile.notificationPrefsJson,
                ...parsed.data.notificationPrefsJson,
              },
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id))
      .returning();

    res.json({ profile: sanitizeProfile(updated) });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to save profile settings.' });
  }
});

authRouter.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }

    const [user] = await db.select().from(profiles).where(eq(profiles.id, profile.id)).limit(1);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (user.passwordHash) {
      const valid = await verifyPassword(currentPassword, user.passwordHash);
      if (!valid) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    const nextHash = await hashPassword(newPassword);
    const nextVersion = user.sessionVersion + 1;
    const [updated] = await db
      .update(profiles)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        sessionVersion: nextVersion,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, user.id))
      .returning();

    const newToken = signSessionToken({
      userId: updated.id,
      uid: updated.uid,
      orgId: updated.organizationId,
      sv: updated.sessionVersion,
    });

    await logAudit({
      organizationId: user.organizationId,
      userId: user.id,
      action: 'password_changed',
      entityType: 'profile',
      entityId: user.id,
      ipAddress: req.ip,
    });

    setSessionCookie(req, res, newToken, true);
    res.json({
      token: newToken,
      profile: sanitizeProfile(updated),
      message: 'Password updated successfully.',
    });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to update password.' });
  }
});

authRouter.post('/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ message: 'Signed out successfully.' });
});

authRouter.post('/logout-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    await db
      .update(profiles)
      .set({
        sessionVersion: profile.sessionVersion + 1,
        updatedAt: new Date(),
      })
      .where(eq(profiles.id, profile.id));

    await logAudit({
      organizationId: profile.organizationId,
      userId: profile.id,
      action: 'logout_all_devices',
      entityType: 'session',
      entityId: profile.id,
      ipAddress: req.ip,
    });

    clearSessionCookie(req, res);
    res.json({ message: 'Signed out from all active devices.' });
  } catch (error) {
    console.error('Logout all error:', error);
    res.status(500).json({ error: 'Failed to revoke active sessions.' });
  }
});
