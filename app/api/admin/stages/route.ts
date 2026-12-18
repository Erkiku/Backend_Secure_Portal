import { requirePermission } from '@/lib/auth';
import { calculateTimerSnapshot, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { createStageSchema } from '@/lib/validation';
import type { Stage } from '@/types';

export async function GET(request: Request) {
  try {
    await requirePermission('stage:configure');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const hackathonId = searchParams.get('hackathon_id');

    let query = admin
      .from('stages')
      .select('*')
      .order('stage_number', { ascending: true });

    if (hackathonId) {
      query = query.eq('hackathon_id', hackathonId);
    }

    const { data, error } = await query.returns<Stage[]>();
    if (error) {
      throw new HttpError(500, 'STAGES_FETCH_FAILED', error.message);
    }

    const stages = (data ?? []).map((stage) => ({
      ...stage,
      timer: calculateTimerSnapshot(stage),
    }));

    return ok({ stages });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('stage:configure');
    const input = await parseJsonBody(request, createStageSchema);
    const admin = createAdminSupabaseClient();

    const { data: existing } = await admin
      .from('stages')
      .select('id')
      .eq('hackathon_id', input.hackathon_id)
      .eq('stage_number', input.stage_number)
      .maybeSingle();

    if (existing) {
      throw new HttpError(
        409,
        'STAGE_ALREADY_EXISTS',
        `Stage ${input.stage_number} already exists for this hackathon.`
      );
    }

    const { data: stage, error } = await admin
      .from('stages')
      .insert({
        hackathon_id: input.hackathon_id,
        stage_number: input.stage_number,
        title: input.title,
        description: input.description ?? null,
        duration_minutes: input.duration_minutes,
        start_at: input.start_at ?? null,
        end_at: input.end_at ?? null,
        status: 'upcoming',
      })
      .select('*')
      .single<Stage>();

    if (error || !stage) {
      throw new HttpError(500, 'STAGE_CREATE_FAILED', error?.message ?? 'Stage creation failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: input.hackathon_id,
      action: 'STAGE_CREATED',
      entityType: 'stage',
      entityId: stage.id,
      newValues: { stage_number: stage.stage_number, title: stage.title },
    });

    return ok({ stage }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
