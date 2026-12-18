import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { createHackathonSchema } from '@/lib/validation';
import type { Hackathon } from '@/types';

const DEFAULT_WEIGHTS = {
  innovation: 20,
  code_quality: 20,
  problem_solving: 20,
  engineering_skills: 25,
  prompt_efficiency: 15,
};

export async function GET() {
  try {
    await requirePermission('registration:view');
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from('hackathons')
      .select('*')
      .order('created_at', { ascending: false })
      .returns<Hackathon[]>();

    if (error) {
      throw new HttpError(500, 'HACKATHON_FETCH_FAILED', error.message);
    }

    return ok({ hackathons: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('hackathon:create');
    const input = await parseJsonBody(request, createHackathonSchema);
    const admin = createAdminSupabaseClient();

    const { data: hackathon, error } = await admin
      .from('hackathons')
      .insert({
        title: input.title,
        description: input.description ?? null,
        status: 'DRAFT',
        timezone: input.timezone,
        max_team_size: input.max_team_size,
        default_prompt_limit: input.default_prompt_limit,
        ai_provider: input.ai_provider,
        ai_model: input.ai_model,
        refund_failed_requests: input.refund_failed_requests,
        allow_multiple_submissions: input.allow_multiple_submissions,
        violation_warning_threshold: input.violation_warning_threshold,
        scoring_weights: input.scoring_weights ?? DEFAULT_WEIGHTS,
        created_by: ctx.userId,
      })
      .select('*')
      .single<Hackathon>();

    if (error || !hackathon) {
      throw new HttpError(500, 'HACKATHON_CREATE_FAILED', error?.message ?? 'Create failed.');
    }

    // Create central hackathon_settings row
    const { error: settingsError } = await admin.from('hackathon_settings').insert({
      hackathon_id: hackathon.id,
      active_stage_id: null,
      ai_locked: false,
      global_event_status: 'DRAFT',
      updated_by: ctx.userId,
    });

    if (settingsError) {
      throw new HttpError(500, 'SETTINGS_CREATE_FAILED', settingsError.message);
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: hackathon.id,
      action: 'HACKATHON_CREATED',
      entityType: 'hackathon',
      entityId: hackathon.id,
      newValues: { title: hackathon.title, status: hackathon.status },
    });

    return ok({ hackathon }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
