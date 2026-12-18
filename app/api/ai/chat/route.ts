import { executeAIGatewayRequest } from '@/lib/ai';
import { requireApprovedParticipant } from '@/lib/auth';
import { enforceRateLimit, handleRouteError, HttpError, ok, parseJsonBody } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { aiChatRequestSchema } from '@/lib/validation';
import type { AIPromptLog } from '@/types';

export async function GET() {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from('ai_prompt_logs')
      .select(
        'id, team_id, user_id, stage_id, request_id, prompt_preview, response_preview, status, provider, model, prompt_tokens, completion_tokens, created_at, completed_at, failure_reason'
      )
      .eq('team_id', ctx.team!.id)
      .order('created_at', { ascending: false })
      .limit(50)
      .returns<AIPromptLog[]>();

    if (error) {
      throw new HttpError(500, 'AI_HISTORY_FETCH_FAILED', error.message);
    }

    return ok({ history: data ?? [] });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireApprovedParticipant({ requireTeam: true });
    enforceRateLimit(`ai_chat:${ctx.team!.id}`, 20, 60_000);

    const input = await parseJsonBody(request, aiChatRequestSchema);
    const result = await executeAIGatewayRequest({
      ctx,
      requestId: input.request_id,
      prompt: input.prompt,
      context: input.context,
      history: input.history,
    });

    return ok(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
