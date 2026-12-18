import { describe, expect, it } from 'vitest';
import {
  aiChatRequestSchema,
  createSubmissionSchema,
  judgeScoreSchema,
  scoringWeightsSchema,
} from '@/lib/validation';

describe('Zod Request Validation (PRD Sections 5, 7, 13)', () => {
  it('requires scoring weights to sum to 100', () => {
    expect(
      scoringWeightsSchema.safeParse({
        innovation: 20,
        code_quality: 20,
        problem_solving: 20,
        engineering_skills: 25,
        prompt_efficiency: 15,
      }).success
    ).toBe(true);

    expect(
      scoringWeightsSchema.safeParse({
        innovation: 20,
        code_quality: 20,
        problem_solving: 20,
        engineering_skills: 20,
        prompt_efficiency: 10,
      }).success
    ).toBe(false);
  });

  it('rejects unsafe URLs in submissions', () => {
    const result = createSubmissionSchema.safeParse({
      stage_id: '11111111-1111-1111-1111-111111111111',
      project_name: 'Valid Project',
      project_description: 'A solid description of the project.',
      github_url: 'javascript:alert(1)',
    });
    expect(result.success).toBe(false);
  });

  it('enforces idempotency request_id and prompt bounds in AI chat', () => {
    expect(
      aiChatRequestSchema.safeParse({
        request_id: 'req_12345678',
        prompt: 'Explain how to structure a PostgreSQL transaction.',
      }).success
    ).toBe(true);

    expect(
      aiChatRequestSchema.safeParse({
        request_id: 'short',
        prompt: '',
      }).success
    ).toBe(false);
  });

  it('validates judge scores within 0-100 range', () => {
    expect(
      judgeScoreSchema.safeParse({
        submission_id: '11111111-1111-1111-1111-111111111111',
        innovation_score: 85,
        code_quality_score: 90,
        problem_solving_score: 88,
        engineering_score: 92,
        prompt_efficiency_score: 80,
        feedback: 'Strong architecture and clean code.',
      }).success
    ).toBe(true);

    expect(
      judgeScoreSchema.safeParse({
        submission_id: '11111111-1111-1111-1111-111111111111',
        innovation_score: 120,
        code_quality_score: 90,
        problem_solving_score: 88,
        engineering_score: 92,
        prompt_efficiency_score: 80,
        feedback: 'Out of range score.',
      }).success
    ).toBe(false);
  });
});
