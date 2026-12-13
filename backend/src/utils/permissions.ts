export type UserRole = 'super_admin' | 'admin' | 'manager' | 'reviewer' | 'member';

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  manager: 'Manager',
  reviewer: 'Reviewer',
  member: 'Member',
};

export const ROLE_HIERARCHY: Record<UserRole, number> = {
  super_admin: 100,
  admin: 80,
  manager: 60,
  reviewer: 40,
  member: 20,
};

export type Permission =
  | 'view_workspace'
  | 'create_batch'
  | 'manage_batches'
  | 'review_questions'
  | 'manage_prompts'
  | 'manage_exports'
  | 'manage_ai_models'
  | 'manage_team'
  | 'manage_api'
  | 'view_analytics'
  | 'view_audit_logs'
  | 'view_system_health'
  | 'manage_branding';

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  super_admin: [
    'view_workspace',
    'create_batch',
    'manage_batches',
    'review_questions',
    'manage_prompts',
    'manage_exports',
    'manage_ai_models',
    'manage_team',
    'manage_api',
    'view_analytics',
    'view_audit_logs',
    'view_system_health',
    'manage_branding',
  ],
  admin: [
    'view_workspace',
    'create_batch',
    'manage_batches',
    'review_questions',
    'manage_prompts',
    'manage_exports',
    'manage_ai_models',
    'manage_team',
    'manage_api',
    'view_analytics',
    'view_audit_logs',
    'view_system_health',
    'manage_branding',
  ],
  manager: [
    'view_workspace',
    'create_batch',
    'manage_batches',
    'review_questions',
    'manage_prompts',
    'manage_exports',
    'view_analytics',
  ],
  reviewer: [
    'view_workspace',
    'review_questions',
    'manage_exports',
  ],
  member: [
    'view_workspace',
    'create_batch',
    'manage_prompts',
    'manage_exports',
  ],
};

export function hasPermission(role: string, permission: Permission): boolean {
  const normalized = role as UserRole;
  const perms = ROLE_PERMISSIONS[normalized];
  if (!perms) return false;
  return perms.includes(permission);
}

export function isAdminRole(role: string): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canAssignRole(actorRole: string, targetRole: string): boolean {
  const actorRank = ROLE_HIERARCHY[actorRole as UserRole] ?? 0;
  const targetRank = ROLE_HIERARCHY[targetRole as UserRole] ?? 0;
  if (actorRole === 'super_admin') return true;
  if (actorRole === 'admin') return targetRank < actorRank;
  return false;
}
