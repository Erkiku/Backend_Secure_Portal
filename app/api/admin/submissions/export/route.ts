import { requirePermission } from '@/lib/auth';
import { recordAuditLog } from '@/lib/event';
import { handleRouteError, HttpError } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';

function escapeCsv(value: unknown): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET() {
  try {
    const ctx = await requirePermission('report:export');
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from('submissions')
      .select(`
        id,
        project_name,
        github_url,
        deployment_url,
        submission_status,
        submitted_at,
        team:teams!submissions_team_id_fkey ( team_name, team_code ),
        stage:stages!submissions_stage_id_fkey ( stage_number, title ),
        scores:judge_scores ( total_score )
      `)
      .order('submitted_at', { ascending: false });

    if (error) {
      throw new HttpError(500, 'EXPORT_FAILED', error.message);
    }

    const header = [
      'Submission ID',
      'Team Name',
      'Team Code',
      'Stage',
      'Project Name',
      'GitHub URL',
      'Deployment URL',
      'Status',
      'Average Score',
      'Submitted At',
    ].join(',');

    const rows = (data ?? []).map((row) => {
      const team = row.team as { team_name?: string; team_code?: string } | null;
      const stage = row.stage as { stage_number?: number; title?: string } | null;
      const scores = (row.scores as Array<{ total_score: number }> | null) ?? [];
      const avgScore =
        scores.length > 0
          ? (scores.reduce((acc, s) => acc + Number(s.total_score), 0) / scores.length).toFixed(2)
          : '';

      return [
        escapeCsv(row.id),
        escapeCsv(team?.team_name),
        escapeCsv(team?.team_code),
        escapeCsv(stage ? `Stage ${stage.stage_number}` : ''),
        escapeCsv(row.project_name),
        escapeCsv(row.github_url),
        escapeCsv(row.deployment_url),
        escapeCsv(row.submission_status),
        escapeCsv(avgScore),
        escapeCsv(row.submitted_at),
      ].join(',');
    });

    await recordAuditLog({
      adminId: ctx.userId,
      action: 'SUBMISSIONS_EXPORTED',
      entityType: 'submission',
      newValues: { row_count: rows.length },
    });

    const csv = [header, ...rows].join('\n');
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="hackathon-submissions.csv"',
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
