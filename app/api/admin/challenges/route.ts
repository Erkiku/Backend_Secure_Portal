import { requirePermission } from '@/lib/auth';
import { broadcastHackathonEvent, recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { createChallengeSchema } from '@/lib/validation';
import type { Challenge } from '@/types';

export async function GET(request: Request) {
  try {
    await requirePermission('challenge:publish');
    const admin = createAdminSupabaseClient();
    const { searchParams } = new URL(request.url);
    const stageId = searchParams.get('stage_id');

    let query = admin
      .from('challenges')
      .select('*')
      .order('created_at', { ascending: false });

    if (stageId) {
      query = query.eq('stage_id', stageId);
    }

    const { data, error } = await query.returns<Challenge[]>();
    if (error) {
      throw new HttpError(500, 'CHALLENGES_FETCH_FAILED', error.message);
    }

    return ok({ challenges: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requirePermission('challenge:publish');
    const input = await parseJsonBody(request, createChallengeSchema);
    const admin = createAdminSupabaseClient();

    const releaseAt = input.is_published
      ? input.release_at ?? new Date().toISOString()
      : input.release_at ?? null;

    const { data: challenge, error } = await admin
      .from('challenges')
      .insert({
        hackathon_id: input.hackathon_id,
        stage_id: input.stage_id,
        title: input.title,
        description: input.description,
        instructions: input.instructions,
        attachment_path: input.attachment_path ?? null,
        documentation_url: input.documentation_url ?? null,
        release_at: releaseAt,
        is_published: input.is_published,
        created_by: ctx.userId,
      })
      .select('*')
      .single<Challenge>();

    if (error || !challenge) {
      throw new HttpError(500, 'CHALLENGE_CREATE_FAILED', error?.message ?? 'Create failed.');
    }

    await recordAuditLog({
      adminId: ctx.userId,
      hackathonId: input.hackathon_id,
      action: input.is_published ? 'CHALLENGE_PUBLISHED' : 'CHALLENGE_CREATED',
      entityType: 'challenge',
      entityId: challenge.id,
      newValues: { title: challenge.title, is_published: challenge.is_published },
    });

    if (challenge.is_published) {
      await broadcastHackathonEvent(input.hackathon_id, 'CHALLENGE_RELEASED', {
        challenge_id: challenge.id,
        stage_id: challenge.stage_id,
        title: challenge.title,
      });
    }

    return ok({ challenge }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
