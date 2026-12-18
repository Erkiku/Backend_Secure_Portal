import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedContext } from '@/types';

const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockCallAIProvider = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createAdminSupabaseClient: () => ({
    from: mockFrom,
    rpc: mockRpc,
  }),
}));

vi.mock('@/lib/ai/providers', () => ({
  callAIProvider: (...args: unknown[]) => mockCallAIProvider(...args),
}));

import { executeAIGatewayRequest } from '@/lib/ai/gateway';

const baseCtx: AuthenticatedContext = {
  userId: '11111111-1111-1111-1111-111111111111',
  email: 'rahul@college.edu',
  profile: {
    id: '11111111-1111-1111-1111-111111111111',
    full_name: 'Rahul',
    email: 'rahul@college.edu',
    phone: null,
    college: 'ABC College',
    role: 'participant',
    is_suspended: false,
    created_at: '2026-12-16T00:00:00Z',
    updated_at: '2026-12-16T00:00:00Z',
  },
  registration: {
    id: '22222222-2222-2222-2222-222222222222',
    user_id: '11111111-1111-1111-1111-111111111111',
    registration_number: 'REG-001',
    roll_number: '101',
    academic_year: '3',
    college_name: 'ABC College',
    admit_card_path: null,
    verification_status: 'approved',
    approved_by: null,
    approved_at: null,
    rejection_reason: null,
    created_at: '2026-12-16T00:00:00Z',
  },
  team: {
    id: '33333333-3333-3333-3333-333333333333',
    hackathon_id: '44444444-4444-4444-4444-444444444444',
    team_name: 'Team Alpha',
    team_code: 'HACK-ALPHA',
    leader_id: '11111111-1111-1111-1111-111111111111',
    status: 'approved',
    created_at: '2026-12-16T00:00:00Z',
  },
  memberRole: 'leader',
};

function makeTableBuilder(results: Record<string, unknown>) {
  return (table: string) => {
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: () => chain,
      insert: () => Promise.resolve({ data: null, error: null }),
      update: () => chain,
      single: () => Promise.resolve({ data: results[table], error: null }),
      maybeSingle: () => Promise.resolve({ data: results[table], error: null }),
    };
    return chain;
  };
}

describe('AI Gateway Enforcement (PRD Section 5 & 18)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects requests with 423 when global AI lockdown is active', async () => {
    mockFrom.mockImplementation(
      makeTableBuilder({
        hackathons: {
          id: '44444444-4444-4444-4444-444444444444',
          default_prompt_limit: 20,
          ai_provider: 'gemini',
          ai_model: 'gemini-2.5-flash',
          refund_failed_requests: true,
        },
        hackathon_settings: {
          hackathon_id: '44444444-4444-4444-4444-444444444444',
          active_stage_id: '55555555-5555-5555-5555-555555555555',
          ai_locked: true,
          global_event_status: 'STAGE_3_ACTIVE',
        },
        ai_prompt_logs: null,
      })
    );

    await expect(
      executeAIGatewayRequest({
        ctx: baseCtx,
        requestId: 'req_lockdown_test_01',
        prompt: 'Help me debug Stage 3',
      })
    ).rejects.toMatchObject({ statusCode: 423, code: 'AI_LOCKDOWN_ACTIVE' });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('returns cached response without double-charging on duplicate request_id', async () => {
    mockFrom.mockImplementation(
      makeTableBuilder({
        hackathons: {
          id: '44444444-4444-4444-4444-444444444444',
          default_prompt_limit: 20,
          ai_provider: 'gemini',
          ai_model: 'gemini-2.5-flash',
          refund_failed_requests: true,
        },
        hackathon_settings: {
          hackathon_id: '44444444-4444-4444-4444-444444444444',
          active_stage_id: '55555555-5555-5555-5555-555555555555',
          ai_locked: false,
          global_event_status: 'STAGE_1_ACTIVE',
        },
        ai_prompt_logs: {
          id: 'log_1',
          status: 'completed',
          response_preview: 'Cached reply from earlier call',
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          prompt_tokens: 10,
          completion_tokens: 20,
        },
        team_ai_budgets: {
          team_id: baseCtx.team!.id,
          prompt_limit: 20,
          prompts_used: 5,
        },
      })
    );

    const res = await executeAIGatewayRequest({
      ctx: baseCtx,
      requestId: 'req_duplicate_01',
      prompt: 'Same prompt',
    });

    expect(res.deduplicated).toBe(true);
    expect(res.reply).toBe('Cached reply from earlier call');
    expect(res.budget.prompts_remaining).toBe(15);
    expect(mockRpc).not.toHaveBeenCalled();
    expect(mockCallAIProvider).not.toHaveBeenCalled();
  });

  it('rejects with 429 when team reaches 20 prompt limit', async () => {
    mockFrom.mockImplementation(
      makeTableBuilder({
        hackathons: {
          id: '44444444-4444-4444-4444-444444444444',
          default_prompt_limit: 20,
          ai_provider: 'gemini',
          ai_model: 'gemini-2.5-flash',
          refund_failed_requests: true,
        },
        hackathon_settings: {
          hackathon_id: '44444444-4444-4444-4444-444444444444',
          active_stage_id: '55555555-5555-5555-5555-555555555555',
          ai_locked: false,
          global_event_status: 'STAGE_2_ACTIVE',
        },
        stages: {
          id: '55555555-5555-5555-5555-555555555555',
          stage_number: 2,
          status: 'active',
          start_at: new Date(Date.now() - 60_000).toISOString(),
          end_at: new Date(Date.now() + 600_000).toISOString(),
          remaining_seconds_on_pause: null,
        },
        ai_prompt_logs: null,
      })
    );

    mockRpc.mockResolvedValue({
      data: [
        {
          allowed: false,
          reason_code: 'QUOTA_EXHAUSTED',
          log_id: null,
          prompts_used: 20,
          prompt_limit: 20,
        },
      ],
      error: null,
    });

    await expect(
      executeAIGatewayRequest({
        ctx: baseCtx,
        requestId: 'req_exhausted_21',
        prompt: '21st prompt attempt',
      })
    ).rejects.toMatchObject({ statusCode: 429, code: 'PROMPT_QUOTA_EXCEEDED' });
  });

  it('refunds reserved prompt when provider fails and refund policy is enabled', async () => {
    mockFrom.mockImplementation(
      makeTableBuilder({
        hackathons: {
          id: '44444444-4444-4444-4444-444444444444',
          default_prompt_limit: 20,
          ai_provider: 'gemini',
          ai_model: 'gemini-2.5-flash',
          refund_failed_requests: true,
        },
        hackathon_settings: {
          hackathon_id: '44444444-4444-4444-4444-444444444444',
          active_stage_id: '55555555-5555-5555-5555-555555555555',
          ai_locked: false,
          global_event_status: 'STAGE_1_ACTIVE',
        },
        stages: {
          id: '55555555-5555-5555-5555-555555555555',
          stage_number: 1,
          status: 'active',
          start_at: new Date(Date.now() - 60_000).toISOString(),
          end_at: new Date(Date.now() + 600_000).toISOString(),
          remaining_seconds_on_pause: null,
        },
        ai_prompt_logs: null,
      })
    );

    mockRpc
      .mockResolvedValueOnce({
        data: [
          {
            allowed: true,
            reason_code: 'RESERVED',
            log_id: 'log_reserved_99',
            prompts_used: 6,
            prompt_limit: 20,
          },
        ],
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: null });

    mockCallAIProvider.mockRejectedValue(new Error('Upstream timeout'));

    await expect(
      executeAIGatewayRequest({
        ctx: baseCtx,
        requestId: 'req_provider_fail_01',
        prompt: 'Explain async transactions',
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'AI_PROVIDER_ERROR' });

    expect(mockRpc).toHaveBeenCalledWith('refund_team_ai_prompt', {
      p_log_id: 'log_reserved_99',
      p_failure_reason: 'Upstream timeout',
    });
  });
});
