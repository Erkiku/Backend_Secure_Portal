import { z } from 'zod';

const uuidSchema = z.string().uuid('Must be a valid UUID');

const safeUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .refine((val) => val.startsWith('https://') || val.startsWith('http://'), {
    message: 'URL must use http or https scheme',
  });

// ----------------------------------------------------------------------------
// Auth & Registration
// ----------------------------------------------------------------------------

export const registerSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  full_name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20).optional(),
  college: z.string().trim().min(2).max(160),
  registration_number: z.string().trim().min(2).max(64),
  roll_number: z.string().trim().min(1).max(64),
  academic_year: z.string().trim().min(1).max(32),
  admit_card_path: z.string().trim().max(512).optional().nullable(),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1, 'Password is required'),
});

// ----------------------------------------------------------------------------
// Admin: Hackathons, Participants, Teams, Stages
// ----------------------------------------------------------------------------

export const scoringWeightsSchema = z
  .object({
    innovation: z.number().int().min(0).max(100),
    code_quality: z.number().int().min(0).max(100),
    problem_solving: z.number().int().min(0).max(100),
    engineering_skills: z.number().int().min(0).max(100),
    prompt_efficiency: z.number().int().min(0).max(100),
  })
  .refine(
    (w) =>
      w.innovation +
        w.code_quality +
        w.problem_solving +
        w.engineering_skills +
        w.prompt_efficiency ===
      100,
    { message: 'Scoring weights must sum to 100' }
  );

export const createHackathonSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(2000).optional().nullable(),
  timezone: z.string().trim().min(2).max(64).default('Asia/Kolkata'),
  max_team_size: z.number().int().min(1).max(10).default(4),
  default_prompt_limit: z.number().int().min(1).max(100).default(20),
  ai_provider: z.enum(['gemini', 'openai']).default('gemini'),
  ai_model: z.string().trim().min(2).max(100).default('gemini-2.5-flash'),
  refund_failed_requests: z.boolean().default(true),
  allow_multiple_submissions: z.boolean().default(false),
  violation_warning_threshold: z.number().int().min(1).max(20).default(3),
  scoring_weights: scoringWeightsSchema.optional(),
});

export const updateHackathonSchema = createHackathonSchema.partial().extend({
  status: z
    .enum([
      'DRAFT',
      'REGISTRATION_OPEN',
      'READY',
      'STAGE_1_ACTIVE',
      'STAGE_1_PAUSED',
      'STAGE_2_ACTIVE',
      'STAGE_2_PAUSED',
      'STAGE_3_ACTIVE',
      'COMPLETED',
    ])
    .optional(),
});

export const participantDecisionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const participantSuspendSchema = z.object({
  suspend: z.boolean(),
  reason: z.string().trim().max(500).optional(),
});

export const adminCreateTeamSchema = z.object({
  hackathon_id: uuidSchema,
  team_name: z.string().trim().min(2).max(100),
  leader_id: uuidSchema,
  member_ids: z.array(uuidSchema).max(10).optional().default([]),
  status: z.enum(['pending', 'approved']).optional().default('approved'),
});

export const adminManageTeamSchema = z.object({
  team_name: z.string().trim().min(2).max(100).optional(),
  status: z.enum(['pending', 'approved', 'blocked', 'disqualified']).optional(),
  add_member_id: uuidSchema.optional(),
  remove_member_id: uuidSchema.optional(),
});

export const createStageSchema = z.object({
  hackathon_id: uuidSchema,
  stage_number: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional().nullable(),
  duration_minutes: z.number().int().min(1).max(4320),
  start_at: z.string().datetime().optional().nullable(),
  end_at: z.string().datetime().optional().nullable(),
});

export const activateStageSchema = z.object({
  duration_minutes: z.number().int().min(1).max(4320).optional(),
});

export const createChallengeSchema = z.object({
  hackathon_id: uuidSchema,
  stage_id: uuidSchema,
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(10).max(10000),
  instructions: z.string().trim().min(10).max(20000),
  attachment_path: z.string().trim().max(512).optional().nullable(),
  documentation_url: safeUrlSchema.optional().nullable(),
  release_at: z.string().datetime().optional().nullable(),
  is_published: z.boolean().default(false),
});

export const updateChallengeSchema = createChallengeSchema.partial();

export const lockdownSchema = z.object({
  hackathon_id: uuidSchema,
  reason: z.string().trim().min(3).max(500),
  unlock: z.boolean().optional().default(false),
});

export const adjustTeamBudgetSchema = z.object({
  team_id: uuidSchema,
  hackathon_id: uuidSchema,
  prompt_limit: z.number().int().min(0).max(200),
  reason: z.string().trim().min(5).max(500),
});

export const createAnnouncementSchema = z.object({
  hackathon_id: uuidSchema,
  stage_id: uuidSchema.optional().nullable(),
  title: z.string().trim().min(3).max(160),
  body: z.string().trim().min(5).max(4000),
});

export const assignJudgeSchema = z.object({
  judge_id: uuidSchema,
  submission_id: uuidSchema,
});

export const reviewViolationSchema = z.object({
  review_status: z.enum(['pending', 'warned', 'dismissed', 'flagged']),
});

// ----------------------------------------------------------------------------
// Participant: Team, AI Chat, Submissions, Violations
// ----------------------------------------------------------------------------

export const participantTeamActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    hackathon_id: uuidSchema,
    team_name: z.string().trim().min(2).max(100),
  }),
  z.object({
    action: z.literal('join'),
    team_code: z.string().trim().min(4).max(32),
  }),
]);

export const aiChatRequestSchema = z.object({
  request_id: z.string().trim().min(8).max(128),
  prompt: z.string().trim().min(1, 'Prompt cannot be empty').max(8000, 'Prompt exceeds 8000 characters'),
  context: z.string().trim().max(16000).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(8000),
      })
    )
    .max(20)
    .optional(),
});

export const createSubmissionSchema = z.object({
  stage_id: uuidSchema,
  project_name: z.string().trim().min(2).max(160),
  project_description: z.string().trim().min(10).max(5000),
  github_url: safeUrlSchema.optional().nullable(),
  deployment_url: safeUrlSchema.optional().nullable(),
  attachment_path: z.string().trim().max(512).optional().nullable(),
});

export const reportViolationSchema = z.object({
  violation_type: z.enum([
    'visibility_hidden',
    'window_blur',
    'fullscreen_exit',
    'devtools_suspected',
    'other',
  ]),
  evidence_metadata: z.record(z.unknown()).optional().default({}),
});

// ----------------------------------------------------------------------------
// Judge: Evaluation & Feedback
// ----------------------------------------------------------------------------

export const judgeScoreSchema = z.object({
  submission_id: uuidSchema,
  innovation_score: z.number().min(0).max(100),
  code_quality_score: z.number().min(0).max(100),
  problem_solving_score: z.number().min(0).max(100),
  engineering_score: z.number().min(0).max(100),
  prompt_efficiency_score: z.number().min(0).max(100),
  feedback: z.string().trim().min(5).max(5000),
  technical_observations: z.string().trim().max(5000).optional().nullable(),
  recommendation: z.enum(['strong_accept', 'accept', 'borderline', 'reject']).optional().nullable(),
});

export const judgeFeedbackSchema = z.object({
  submission_id: uuidSchema,
  feedback: z.string().trim().min(5).max(5000),
  technical_observations: z.string().trim().max(5000).optional().nullable(),
});

// ----------------------------------------------------------------------------
// Cloud IDE, Workspaces, Team DBs & AI Patch Approval (PDF PRD)
// ----------------------------------------------------------------------------

export const provisionWorkspaceSchema = z.object({
  runtime_template: z
    .enum(['web-html', 'node-express', 'nextjs', 'python-flask', 'blank'])
    .default('web-html'),
});

export const writeWorkspaceFileSchema = z.object({
  path: z.string().trim().min(1).max(300),
  content: z.string().max(512 * 1024),
});

export const createWorkspaceEntrySchema = z.object({
  path: z.string().trim().min(1).max(300),
  type: z.enum(['file', 'directory']),
  content: z.string().max(512 * 1024).optional().default(''),
});

export const renameWorkspaceEntrySchema = z.object({
  old_path: z.string().trim().min(1).max(300),
  new_path: z.string().trim().min(1).max(300),
});

export const terminalCommandSchema = z
  .object({
    command: z.string().trim().min(1).max(500).optional(),
    run_file: z.string().trim().min(1).max(300).optional(),
    cwd: z.string().trim().max(300).optional().default(''),
  })
  .refine((data) => Boolean(data.command || data.run_file), {
    message: 'Either command or run_file must be provided.',
  });

export const gitCommitSchema = z.object({
  message: z.string().trim().min(1).max(140),
});

export const provisionDatabaseSchema = z.object({
  engine: z.enum(['postgresql', 'mysql', 'mongodb']),
});

export const aiPatchProposeSchema = z.object({
  request_id: z.string().trim().min(8).max(128),
  file_path: z.string().trim().min(1).max(300),
  proposed_content: z.string().max(512 * 1024),
  original_hash: z.string().trim().max(128).optional().nullable(),
  summary: z.string().trim().max(500).optional().nullable(),
});

export const aiPatchActionSchema = z.object({
  proposal_id: uuidSchema,
});

export const adminTeamQuotaUpdateSchema = z.object({
  prompt_limit: z.number().int().min(0).max(500).optional(),
  token_limit: z.number().int().min(0).max(5000000).optional(),
  max_output_tokens_per_request: z.number().int().min(100).max(16000).optional(),
  max_requests_per_minute: z.number().int().min(1).max(60).optional(),
  enabled: z.boolean().optional(),
  reason: z.string().trim().min(3).max(500),
});
