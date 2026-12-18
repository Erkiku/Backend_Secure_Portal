import { callAIProvider, type ProviderChatMessage } from '@/lib/ai/providers';
import { calculateTimerSnapshot, isEventActiveForAI } from '@/lib/event/state-machine';
import { HttpError } from '@/lib/http/response';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import type {
  AIPromptLog,
  AuthenticatedContext,
  Hackathon,
  HackathonSettings,
  Stage,
  TeamAIBudget,
  TeamBudgetSnapshot,
} from '@/types';

export interface GatewayRequest {
  ctx: AuthenticatedContext;
  requestId: string;
  prompt: string;
  context?: string;
  history?: ProviderChatMessage[];
}

export interface GatewayResponse {
  request_id: string;
  reply: string;
  provider: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  budget: TeamBudgetSnapshot;
  deduplicated: boolean;
}

interface ReserveRpcResult {
  allowed: boolean;
  reason_code: string;
  log_id: string | null;
  prompts_used: number;
  prompt_limit: number;
}

/**
 * Centralized Server-Side AI Gateway (PRD Section 5.3).
 * Enforces:
 * 1. Event state + active stage + non-expired server timer
 * 2. Global AI lockdown (Stage 3 or manual lockdown)
 * 3. Idempotent request_id handling (prevents double-charging)
 * 4. Atomic PostgreSQL row-locked quota reservation (never exceeds 20)
 * 5. Provider execution + configurable refund policy on failure
 * 6. Mid-flight Stage 3 lockdown cutoff check
 */
export async function executeAIGatewayRequest(
  req: GatewayRequest
): Promise<GatewayResponse> {
  const { ctx, requestId, prompt, context, history } = req;
  if (!ctx.team) {
    throw new HttpError(403, 'TEAM_REQUIRED', 'Team membership is required.');
  }

  const admin = createAdminSupabaseClient();
  const teamId = ctx.team.id;
  const hackathonId = ctx.team.hackathon_id;

  // Load hackathon, settings, and active stage
  const [{ data: hackathon }, { data: settings }] = await Promise.all([
    admin.from('hackathons').select('*').eq('id', hackathonId).single<Hackathon>(),
    admin
      .from('hackathon_settings')
      .select('*')
      .eq('hackathon_id', hackathonId)
      .single<HackathonSettings>(),
  ]);

  if (!hackathon || !settings) {
    throw new HttpError(404, 'EVENT_NOT_FOUND', 'Hackathon configuration not found.');
  }

  // Idempotency check before consuming or rejecting if already completed
  const { data: existingLog } = await admin
    .from('ai_prompt_logs')
    .select('*')
    .eq('team_id', teamId)
    .eq('request_id', requestId)
    .maybeSingle<AIPromptLog>();

  if (existingLog) {
    if (existingLog.status === 'completed' && existingLog.response_preview) {
      const { data: currentBudget } = await admin
        .from('team_ai_budgets')
        .select('*')
        .eq('team_id', teamId)
        .single<TeamAIBudget>();

      const limit = currentBudget?.prompt_limit ?? hackathon.default_prompt_limit;
      const used = currentBudget?.prompts_used ?? 0;

      return {
        request_id: requestId,
        reply: existingLog.response_preview,
        provider: existingLog.provider,
        model: existingLog.model ?? hackathon.ai_model,
        prompt_tokens: existingLog.prompt_tokens,
        completion_tokens: existingLog.completion_tokens,
        deduplicated: true,
        budget: {
          team_id: teamId,
          prompt_limit: limit,
          prompts_used: used,
          prompts_remaining: Math.max(0, limit - used),
          ai_locked: settings.ai_locked,
          global_event_status: settings.global_event_status,
        },
      };
    }

    if (existingLog.status === 'reserved') {
      throw new HttpError(
        409,
        'DUPLICATE_REQUEST_IN_PROGRESS',
        'A request with this request_id is already being processed.'
      );
    }

    throw new HttpError(
      409,
      'DUPLICATE_REQUEST_ID',
      `Request ID "${requestId}" was already processed with status "${existingLog.status}".`
    );
  }

  // Enforce global lockdown
  if (
    settings.ai_locked ||
    settings.global_event_status === 'STAGE_3_ACTIVE' ||
    settings.global_event_status === 'COMPLETED'
  ) {
    await admin.from('ai_prompt_logs').insert({
      team_id: teamId,
      user_id: ctx.userId,
      hackathon_id: hackathonId,
      stage_id: settings.active_stage_id,
      request_id: requestId,
      prompt_preview: prompt.slice(0, 240),
      status: 'rejected_lockdown',
      provider: hackathon.ai_provider,
      model: hackathon.ai_model,
      failure_reason: 'Global AI lockdown is active.',
    });

    throw new HttpError(
      423,
      'AI_LOCKDOWN_ACTIVE',
      'Global AI lockdown is active. All portal AI endpoints are disabled.'
    );
  }

  // Enforce active event stage & server-authoritative deadline
  if (!isEventActiveForAI(settings.global_event_status) || !settings.active_stage_id) {
    throw new HttpError(
      403,
      'AI_NOT_ACTIVE',
      `AI assistant is not active during event state "${settings.global_event_status}".`
    );
  }

  const { data: activeStage } = await admin
    .from('stages')
    .select('*')
    .eq('id', settings.active_stage_id)
    .single<Stage>();

  if (!activeStage || activeStage.stage_number === 3 || activeStage.status !== 'active') {
    throw new HttpError(403, 'STAGE_NOT_ACTIVE', 'No AI-enabled stage is currently active.');
  }

  const timer = calculateTimerSnapshot(activeStage);
  if (timer.is_expired) {
    throw new HttpError(
      403,
      'STAGE_EXPIRED',
      'The active stage deadline has expired.'
    );
  }

  // Atomic quota reservation via PostgreSQL RPC
  const { data: rpcRows, error: rpcError } = await admin.rpc('reserve_team_ai_prompt', {
    p_team_id: teamId,
    p_user_id: ctx.userId,
    p_hackathon_id: hackathonId,
    p_stage_id: activeStage.id,
    p_request_id: requestId,
    p_provider: hackathon.ai_provider,
    p_model: hackathon.ai_model,
    p_prompt_preview: prompt.slice(0, 240),
  });

  if (rpcError) {
    throw new HttpError(
      500,
      'QUOTA_RESERVATION_FAILED',
      `Failed to reserve AI quota: ${rpcError.message}`
    );
  }

  const reservation = (Array.isArray(rpcRows) ? rpcRows[0] : rpcRows) as
    | ReserveRpcResult
    | undefined;

  if (!reservation || !reservation.allowed) {
    const code = reservation?.reason_code ?? 'QUOTA_EXHAUSTED';
    if (code === 'AI_LOCKED') {
      throw new HttpError(
        423,
        'AI_LOCKDOWN_ACTIVE',
        'Global AI lockdown is active.'
      );
    }
    throw new HttpError(
      429,
      'PROMPT_QUOTA_EXCEEDED',
      'Your team has exhausted its shared 20-prompt AI budget.'
    );
  }

  // Forward to AI provider server-side
  try {
    const providerResult = await callAIProvider({
      provider: hackathon.ai_provider,
      model: hackathon.ai_model,
      prompt,
      context,
      history,
    });

    // Cutoff check: did Stage 3 / lockdown activate while provider call was in flight?
    const { data: latestSettings } = await admin
      .from('hackathon_settings')
      .select('ai_locked, global_event_status')
      .eq('hackathon_id', hackathonId)
      .single<Pick<HackathonSettings, 'ai_locked' | 'global_event_status'>>();

    if (
      latestSettings?.ai_locked ||
      latestSettings?.global_event_status === 'STAGE_3_ACTIVE'
    ) {
      await admin
        .from('ai_prompt_logs')
        .update({
          status: 'rejected_lockdown',
          completed_at: new Date().toISOString(),
          failure_reason: 'Cut off by Stage 3 global AI lockdown mid-request.',
        })
        .eq('id', reservation.log_id);

      throw new HttpError(
        423,
        'AI_LOCKDOWN_ACTIVE',
        'Global AI lockdown was activated while processing this request.'
      );
    }

    await admin
      .from('ai_prompt_logs')
      .update({
        status: 'completed',
        response_preview: providerResult.reply,
        prompt_tokens: providerResult.promptTokens,
        completion_tokens: providerResult.completionTokens,
        completed_at: new Date().toISOString(),
      })
      .eq('id', reservation.log_id);

    const totalTokens =
      (providerResult.promptTokens ?? 0) + (providerResult.completionTokens ?? 0);
    if (totalTokens > 0) {
      const { data: latestBudget } = await admin
        .from('team_ai_budgets')
        .select('tokens_used')
        .eq('team_id', teamId)
        .maybeSingle<{ tokens_used: number }>();

      await Promise.all([
        admin
          .from('team_ai_budgets')
          .update({
            tokens_used: (latestBudget?.tokens_used ?? 0) + totalTokens,
            updated_at: new Date().toISOString(),
          })
          .eq('team_id', teamId),
        admin.from('ai_usage_ledger').insert({
          request_id: requestId,
          team_id: teamId,
          usage_type: 'tokens_debited',
          amount: totalTokens,
        }),
      ]);
    }

    return {
      request_id: requestId,
      reply: providerResult.reply,
      provider: providerResult.provider,
      model: providerResult.model,
      prompt_tokens: providerResult.promptTokens,
      completion_tokens: providerResult.completionTokens,
      deduplicated: false,
      budget: {
        team_id: teamId,
        prompt_limit: reservation.prompt_limit,
        prompts_used: reservation.prompts_used,
        prompts_remaining: Math.max(0, reservation.prompt_limit - reservation.prompts_used),
        ai_locked: false,
        global_event_status: settings.global_event_status,
      },
    };
  } catch (err) {
    if (err instanceof HttpError) {
      throw err;
    }

    const failureReason =
      err instanceof Error ? err.message : 'AI provider invocation failed.';

    if (hackathon.refund_failed_requests && reservation.log_id) {
      await admin.rpc('refund_team_ai_prompt', {
        p_log_id: reservation.log_id,
        p_failure_reason: failureReason.slice(0, 500),
      });
    } else if (reservation.log_id) {
      await admin
        .from('ai_prompt_logs')
        .update({
          status: 'failed',
          completed_at: new Date().toISOString(),
          failure_reason: failureReason.slice(0, 500),
        })
        .eq('id', reservation.log_id);
    }

    throw new HttpError(
      502,
      'AI_PROVIDER_ERROR',
      hackathon.refund_failed_requests
        ? 'AI provider failed. Your prompt reservation was refunded.'
        : 'AI provider failed.'
    );
  }
}
