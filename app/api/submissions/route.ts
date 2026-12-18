import { requireApprovedParticipant } from '@/lib/auth';
import {
  broadcastHackathonEvent,
  calculateTimerSnapshot,
  isEventAcceptingSubmissions,
} from '@/lib/event';
import { handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { createSubmissionSchema } from '@/lib/validation';
import type { Hackathon, HackathonSettings, Stage, Submission } from '@/types';

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const input = await parseJsonBody(request, createSubmissionSchema);
    const admin = createAdminSupabaseClient();

    const team = ctx.team!;
    const [{ data: hackathon }, { data: settings }, { data: stage }] = await Promise.all([
      admin.from('hackathons').select('*').eq('id', team.hackathon_id).single<Hackathon>(),
      admin
        .from('hackathon_settings')
        .select('*')
        .eq('hackathon_id', team.hackathon_id)
        .single<HackathonSettings>(),
      admin.from('stages').select('*').eq('id', input.stage_id).single<Stage>(),
    ]);

    if (!hackathon || !settings || !stage) {
      throw new HttpError(404, 'STAGE_OR_EVENT_NOT_FOUND', 'Hackathon or stage not found.');
    }

    if (stage.hackathon_id !== team.hackathon_id) {
      throw new HttpError(403, 'CROSS_HACKATHON_FORBIDDEN', 'Stage does not belong to your hackathon.');
    }

    if (!isEventAcceptingSubmissions(settings.global_event_status)) {
      throw new HttpError(
        403,
        'SUBMISSIONS_CLOSED',
        `Submissions are closed while event status is "${settings.global_event_status}".`
      );
    }

    if (stage.status !== 'active' || settings.active_stage_id !== stage.id) {
      throw new HttpError(403, 'STAGE_NOT_ACTIVE', 'This stage is not currently active for submissions.');
    }

    const timer = calculateTimerSnapshot(stage);
    if (timer.is_expired) {
      throw new HttpError(
        403,
        'SUBMISSION_DEADLINE_PASSED',
        'The submission deadline for this stage has passed.'
      );
    }

    if (!hackathon.allow_multiple_submissions) {
      const { data: existing } = await admin
        .from('submissions')
        .select('id')
        .eq('team_id', team.id)
        .eq('stage_id', stage.id)
        .maybeSingle();

      if (existing) {
        throw new HttpError(
          409,
          'SUBMISSION_ALREADY_EXISTS',
          'Your team has already submitted for this stage.'
        );
      }
    }

    const { data: submission, error } = await admin
      .from('submissions')
      .insert({
        team_id: team.id,
        stage_id: stage.id,
        hackathon_id: team.hackathon_id,
        submitted_by: ctx.userId,
        project_name: input.project_name,
        project_description: input.project_description,
        github_url: input.github_url ?? null,
        deployment_url: input.deployment_url ?? null,
        attachment_path: input.attachment_path ?? null,
        submitted_at: new Date().toISOString(),
        submission_status: 'submitted',
      })
      .select('*')
      .single<Submission>();

    if (error || !submission) {
      throw new HttpError(500, 'SUBMISSION_FAILED', error?.message ?? 'Submission failed.');
    }

    await broadcastHackathonEvent(team.hackathon_id, 'SUBMISSION_STATUS_UPDATED', {
      submission_id: submission.id,
      team_id: team.id,
      stage_id: stage.id,
      status: submission.submission_status,
    });

    return ok({ submission }, 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
