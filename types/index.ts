// ============================================================================
// Limited-AI Hackathon Management Portal — Core TypeScript Definitions
// Aligned strictly with PRD v1.0
// ============================================================================

export type UUID = string;
export type ISODateString = string;

// ----------------------------------------------------------------------------
// Roles & Permissions (PRD Section 3)
// ----------------------------------------------------------------------------

export type UserRole = 'super_admin' | 'event_admin' | 'judge' | 'participant';

export type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type Permission =
  | 'hackathon:create'
  | 'hackathon:configure'
  | 'admin:create'
  | 'registration:view'
  | 'registration:approve'
  | 'registration:reject'
  | 'participant:suspend'
  | 'participant:restore'
  | 'team:create'
  | 'team:manage'
  | 'team:block'
  | 'stage:configure'
  | 'stage:transition'
  | 'challenge:publish'
  | 'ai:configure_budget_pre_event'
  | 'ai:configure_budget_post_start'
  | 'ai:view_analytics'
  | 'ai:trigger_lockdown'
  | 'ai:emergency_unlock'
  | 'ai:use_assistant'
  | 'violation:view'
  | 'violation:review'
  | 'submission:view_all'
  | 'submission:view_assigned'
  | 'submission:create'
  | 'judge:assign'
  | 'judge:score'
  | 'audit:view'
  | 'report:export'
  | 'announcement:publish';

// ----------------------------------------------------------------------------
// Global Event Control System (PRD Section 8)
// ----------------------------------------------------------------------------

export type EventState =
  | 'DRAFT'
  | 'REGISTRATION_OPEN'
  | 'READY'
  | 'STAGE_1_ACTIVE'
  | 'STAGE_1_PAUSED'
  | 'STAGE_2_ACTIVE'
  | 'STAGE_2_PAUSED'
  | 'STAGE_3_ACTIVE'
  | 'COMPLETED';

export type StageNumber = 1 | 2 | 3;

export type StageStatus = 'upcoming' | 'active' | 'paused' | 'completed';

export type RealtimeEventType =
  | 'HACKATHON_STARTED'
  | 'HACKATHON_PAUSED'
  | 'STAGE_ACTIVATED'
  | 'STAGE_PAUSED'
  | 'STAGE_COMPLETED'
  | 'CHALLENGE_RELEASED'
  | 'AI_LOCKDOWN_ACTIVATED'
  | 'TEAM_STATUS_UPDATED'
  | 'SUBMISSION_STATUS_UPDATED'
  | 'ANNOUNCEMENT_PUBLISHED';

export interface RealtimeBroadcastPayload<T = Record<string, unknown>> {
  event: RealtimeEventType;
  hackathon_id: UUID;
  server_timestamp: ISODateString;
  data: T;
}

// ----------------------------------------------------------------------------
// Database Entities (PRD Section 6.2)
// ----------------------------------------------------------------------------

export interface Profile {
  id: UUID;
  full_name: string;
  email: string;
  phone: string | null;
  college: string | null;
  role: UserRole;
  is_suspended: boolean;
  created_at: ISODateString;
  updated_at: ISODateString;
}

export interface Registration {
  id: UUID;
  user_id: UUID;
  registration_number: string;
  roll_number: string;
  academic_year: string;
  college_name: string;
  admit_card_path: string | null;
  verification_status: VerificationStatus;
  approved_by: UUID | null;
  approved_at: ISODateString | null;
  rejection_reason: string | null;
  created_at: ISODateString;
}

export interface ScoringWeights {
  innovation: number;
  code_quality: number;
  problem_solving: number;
  engineering_skills: number;
  prompt_efficiency: number;
}

export type AIProviderType = 'gemini' | 'openai';

export interface Hackathon {
  id: UUID;
  title: string;
  description: string | null;
  status: EventState;
  timezone: string;
  max_team_size: number;
  default_prompt_limit: number;
  ai_provider: AIProviderType;
  ai_model: string;
  refund_failed_requests: boolean;
  allow_multiple_submissions: boolean;
  violation_warning_threshold: number;
  scoring_weights: ScoringWeights;
  created_at: ISODateString;
  created_by: UUID;
}

export interface Stage {
  id: UUID;
  hackathon_id: UUID;
  stage_number: StageNumber;
  title: string;
  description: string | null;
  start_at: ISODateString | null;
  end_at: ISODateString | null;
  paused_at: ISODateString | null;
  remaining_seconds_on_pause: number | null;
  duration_minutes: number;
  status: StageStatus;
  created_at: ISODateString;
}

export type TeamStatus = 'pending' | 'approved' | 'blocked' | 'disqualified';
export type TeamMemberRole = 'leader' | 'member';

export interface Team {
  id: UUID;
  hackathon_id: UUID;
  team_name: string;
  team_code: string;
  leader_id: UUID;
  status: TeamStatus;
  created_at: ISODateString;
}

export interface TeamMember {
  id: UUID;
  team_id: UUID;
  user_id: UUID;
  member_role: TeamMemberRole;
  joined_at: ISODateString;
}

export interface TeamAIBudget {
  team_id: UUID;
  hackathon_id: UUID;
  prompt_limit: number;
  prompts_used: number;
  token_limit?: number;
  tokens_used?: number;
  max_output_tokens_per_request?: number;
  max_requests_per_minute?: number;
  enabled?: boolean;
  updated_at: ISODateString;
}

// ----------------------------------------------------------------------------
// Cloud IDE, Workspaces, Team Databases & AI Patch Proposals (PDF PRD)
// ----------------------------------------------------------------------------

export type WorkspaceStatus =
  | 'provisioning'
  | 'running'
  | 'stopped'
  | 'frozen'
  | 'failed';

export type RuntimeTemplate =
  | 'web-html'
  | 'node-express'
  | 'nextjs'
  | 'python-flask'
  | 'blank';

export interface Workspace {
  id: UUID;
  team_id: UUID;
  hackathon_id: UUID;
  status: WorkspaceStatus;
  runtime_template: RuntimeTemplate;
  storage_id: string;
  container_id: string | null;
  preview_port: number | null;
  is_read_only: boolean;
  last_active_at: ISODateString;
  created_at: ISODateString;
  updated_at: ISODateString;
}

export interface WorkspaceFileNode {
  path: string;
  name: string;
  type: 'file' | 'directory';
  size: number;
  updated_at: ISODateString;
  children?: WorkspaceFileNode[];
}

export interface WorkspaceFileContent {
  path: string;
  content: string;
  hash: string;
  language: string;
}

export type DatabaseEngine = 'postgresql' | 'mysql' | 'mongodb';

export interface TeamDatabase {
  id: UUID;
  team_id: UUID;
  engine: DatabaseEngine;
  database_name: string;
  username: string;
  secret_reference: string;
  host: string;
  port: number;
  status: 'requested' | 'provisioned' | 'suspended';
  created_at: ISODateString;
}

export type PatchProposalStatus = 'pending' | 'approved' | 'rejected' | 'stale';

export interface AIPatchProposal {
  id: UUID;
  team_id: UUID;
  user_id: UUID;
  request_id: string;
  file_path: string;
  original_hash: string | null;
  proposed_content: string;
  summary: string | null;
  status: PatchProposalStatus;
  reviewed_by: UUID | null;
  reviewed_at: ISODateString | null;
  created_at: ISODateString;
}

export type AIPromptLogStatus =
  | 'reserved'
  | 'completed'
  | 'failed'
  | 'refunded'
  | 'rejected_lockdown'
  | 'rejected_quota';

export interface AIPromptLog {
  id: UUID;
  team_id: UUID;
  user_id: UUID;
  hackathon_id: UUID;
  stage_id: UUID | null;
  request_id: string;
  prompt_preview: string | null;
  response_preview: string | null;
  status: AIPromptLogStatus;
  provider: string;
  model: string | null;
  prompt_tokens: number;
  completion_tokens: number;
  created_at: ISODateString;
  completed_at: ISODateString | null;
  failure_reason: string | null;
}

export interface HackathonSettings {
  hackathon_id: UUID;
  active_stage_id: UUID | null;
  ai_locked: boolean;
  ai_locked_at: ISODateString | null;
  ai_locked_by: UUID | null;
  global_event_status: EventState;
  updated_at: ISODateString;
  updated_by: UUID | null;
}

export interface Challenge {
  id: UUID;
  hackathon_id: UUID;
  stage_id: UUID;
  title: string;
  description: string;
  instructions: string;
  attachment_path: string | null;
  documentation_url: string | null;
  release_at: ISODateString | null;
  is_published: boolean;
  created_by: UUID;
  created_at: ISODateString;
}

export type ViolationType =
  | 'visibility_hidden'
  | 'window_blur'
  | 'fullscreen_exit'
  | 'devtools_suspected'
  | 'other';

export type ViolationReviewStatus = 'pending' | 'warned' | 'dismissed' | 'flagged';

export interface Violation {
  id: UUID;
  user_id: UUID;
  team_id: UUID | null;
  violation_type: ViolationType;
  event_stage_id: UUID | null;
  evidence_metadata: Record<string, unknown>;
  created_at: ISODateString;
  reviewed_by: UUID | null;
  review_status: ViolationReviewStatus;
}

export type SubmissionStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'evaluated'
  | 'rejected';

export interface Submission {
  id: UUID;
  team_id: UUID;
  stage_id: UUID;
  hackathon_id: UUID;
  submitted_by: UUID;
  project_name: string;
  project_description: string;
  github_url: string | null;
  deployment_url: string | null;
  attachment_path: string | null;
  submitted_at: ISODateString;
  submission_status: SubmissionStatus;
}

export interface JudgeAssignment {
  id: UUID;
  judge_id: UUID;
  submission_id: UUID;
  assigned_by: UUID;
  assigned_at: ISODateString;
}

export interface JudgeScore {
  id: UUID;
  submission_id: UUID;
  judge_id: UUID;
  innovation_score: number;
  code_quality_score: number;
  problem_solving_score: number;
  engineering_score: number;
  prompt_efficiency_score: number;
  feedback: string;
  technical_observations: string | null;
  recommendation: 'strong_accept' | 'accept' | 'borderline' | 'reject' | null;
  total_score: number;
  created_at: ISODateString;
  updated_at: ISODateString;
}

export interface AuditLog {
  id: UUID;
  admin_id: UUID;
  hackathon_id: UUID | null;
  action: string;
  entity_type: string;
  entity_id: UUID | null;
  previous_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: ISODateString;
}

export interface Announcement {
  id: UUID;
  hackathon_id: UUID;
  stage_id: UUID | null;
  title: string;
  body: string;
  created_by: UUID;
  created_at: ISODateString;
}

// ----------------------------------------------------------------------------
// Composite & API Response Types
// ----------------------------------------------------------------------------

export interface AuthenticatedContext {
  userId: UUID;
  email: string;
  profile: Profile;
  registration: Registration | null;
  team: Team | null;
  memberRole: TeamMemberRole | null;
}

export interface TimerSnapshot {
  server_timestamp: ISODateString;
  stage_id: UUID | null;
  stage_number: StageNumber | null;
  stage_status: StageStatus | null;
  start_at: ISODateString | null;
  end_at: ISODateString | null;
  remaining_seconds: number;
  is_expired: boolean;
}

export interface TeamBudgetSnapshot {
  team_id: UUID;
  prompt_limit: number;
  prompts_used: number;
  prompts_remaining: number;
  ai_locked: boolean;
  global_event_status: EventState;
}

export interface ApiSuccess<T = unknown> {
  success: true;
  data: T;
  server_timestamp: ISODateString;
}

export interface ApiFailure {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Array<{ field: string; message: string }>;
  };
  server_timestamp: ISODateString;
}

export type ApiResult<T = unknown> = ApiSuccess<T> | ApiFailure;
