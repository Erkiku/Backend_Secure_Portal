import { headers } from 'next/headers';
import { HttpError } from '@/lib/http/response';
import { assertPermission } from '@/lib/permissions';
import {
  createAdminSupabaseClient,
  createServerSupabaseClient,
} from '@/lib/supabase/server';
import type {
  AuthenticatedContext,
  Permission,
  Profile,
  Registration,
  Team,
  TeamMemberRole,
  UserRole,
} from '@/types';

/**
 * Authenticates the current request via Authorization Bearer JWT (for cross-origin
 * deployments) OR Supabase SSR cookies (for same-origin deployments), then loads
 * profile, registration status, and team membership.
 */
export async function getAuthenticatedContext(): Promise<AuthenticatedContext | null> {
  const admin = createAdminSupabaseClient();
  const headerList = await headers();
  const authHeader = headerList.get('authorization');

  let userId: string | null = null;
  let userEmail: string | null = null;

  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      const {
        data: { user },
        error,
      } = await admin.auth.getUser(token);
      if (!error && user) {
        userId = user.id;
        userEmail = user.email ?? null;
      }
    }
  }

  if (!userId) {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (!error && user) {
      userId = user.id;
      userEmail = user.email ?? null;
    }
  }

  if (!userId) {
    return null;
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single<Profile>();

  if (profileError || !profile) {
    return null;
  }

  const { data: registration } = await admin
    .from('registrations')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle<Registration>();

  const { data: membership } = await admin
    .from('team_members')
    .select('team_id, member_role')
    .eq('user_id', userId)
    .maybeSingle<{ team_id: string; member_role: TeamMemberRole }>();

  let team: Team | null = null;
  if (membership?.team_id) {
    const { data: teamData } = await admin
      .from('teams')
      .select('*')
      .eq('id', membership.team_id)
      .maybeSingle<Team>();
    team = teamData ?? null;
  }

  return {
    userId,
    email: userEmail ?? profile.email,
    profile,
    registration: registration ?? null,
    team,
    memberRole: membership?.member_role ?? null,
  };
}

export async function requireAuth(): Promise<AuthenticatedContext> {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }
  if (ctx.profile.is_suspended) {
    throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended.');
  }
  return ctx;
}

export async function requireRole(allowedRoles: UserRole[]): Promise<AuthenticatedContext> {
  const ctx = await requireAuth();
  if (!allowedRoles.includes(ctx.profile.role)) {
    throw new HttpError(
      403,
      'FORBIDDEN',
      `Access denied. Required role: ${allowedRoles.join(' or ')}.`
    );
  }
  return ctx;
}

export async function requirePermission(permission: Permission): Promise<AuthenticatedContext> {
  const ctx = await requireAuth();
  assertPermission(ctx.profile.role, permission);
  return ctx;
}

export async function requireApprovedParticipant(options?: {
  requireTeam?: boolean;
}): Promise<AuthenticatedContext> {
  const ctx = await requireRole(['participant']);

  if (!ctx.registration || ctx.registration.verification_status !== 'approved') {
    throw new HttpError(
      403,
      'REGISTRATION_NOT_APPROVED',
      'Your hackathon registration is pending approval or has been rejected.'
    );
  }

  if (options?.requireTeam) {
    if (!ctx.team) {
      throw new HttpError(
        403,
        'TEAM_REQUIRED',
        'You must belong to a team to perform this action.'
      );
    }
    if (ctx.team.status !== 'approved') {
      throw new HttpError(
        403,
        'TEAM_NOT_APPROVED',
        `Your team status is "${ctx.team.status}". Approved team status is required.`
      );
    }
  }

  return ctx;
}
