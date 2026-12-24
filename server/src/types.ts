export type UserRole = 'user' | 'admin';
export type ApplicationMode = 'manual' | 'semi_auto' | 'auto';
export type ApplicationStatus =
  | 'Discovered'
  | 'Eligible'
  | 'Saved'
  | 'In Progress'
  | 'Verification Required'
  | 'Pending Approval'
  | 'Applied'
  | 'Assessment Received'
  | 'Interview Scheduled'
  | 'Shortlisted'
  | 'Rejected'
  | 'Offer Received'
  | 'Failed'
  | 'Expired';

export type MatchClassification =
  | 'Highly Recommended'
  | 'Good Match'
  | 'Partial Match'
  | 'Not Eligible'
  | 'Eligibility Uncertain';

export interface ProfileRecord {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  role: UserRole;
  privacy_consent: boolean;
  consent_updated_at: string | null;
  application_mode: ApplicationMode;
  max_apps_per_day: number;
  created_at: string;
  updated_at: string;
}

export interface EducationItem {
  id: string;
  user_id: string;
  institution: string;
  degree: string;
  field_of_study: string | null;
  start_year: number | null;
  end_year: number | null;
  grade: string | null;
  cgpa: number | null;
  percentage: number | null;
  is_current: boolean;
}

export interface ExperienceItem {
  id: string;
  user_id: string;
  company: string;
  title: string;
  experience_type: 'full_time' | 'part_time' | 'internship' | 'freelance';
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  is_current: boolean;
  description: string | null;
  highlights: string[];
}

export interface SkillItem {
  id: string;
  user_id: string;
  name: string;
  category: 'technical' | 'soft' | 'tool' | 'language';
  proficiency: 'beginner' | 'intermediate' | 'advanced' | 'expert';
  years: number | null;
}

export interface CandidateProfile {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  current_location: string | null;
  preferred_locations: string[];
  headline: string | null;
  summary: string | null;
  graduation_year: number | null;
  cgpa: number | null;
  percentage: number | null;
  github_url: string | null;
  linkedin_url: string | null;
  portfolio_url: string | null;
  expected_salary_min: number | null;
  expected_salary_max: number | null;
  salary_currency: string;
  preferred_roles: string[];
  certifications: string[];
  projects: Array<{ name: string; description: string; tech: string[]; url?: string }>;
  notice_period_days: number | null;
  work_authorization: string | null;
  work_mode_preferences: string[];
  willing_to_relocate: boolean;
  internship_available: boolean;
  active_backlogs: number;
  years_of_experience: number;
  updated_at: string;
}

export interface ResumeRecord {
  id: string;
  user_id: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  storage_path: string | null;
  raw_text: string;
  parsed_data: Record<string, unknown>;
  ats_score: number | null;
  ats_feedback: Record<string, unknown>;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
}

export interface ResumeVersionRecord {
  id: string;
  user_id: string;
  resume_id: string;
  job_id: string | null;
  version_name: string;
  tailored_summary: string | null;
  highlighted_skills: string[];
  missing_keywords: string[];
  suggestions: string[];
  cover_letter: string | null;
  user_approved: boolean;
  approved_at: string | null;
  created_at: string;
}

export interface JobSourceRecord {
  id: string;
  name: string;
  source_type: 'ats_api' | 'public_feed' | 'official_portal' | 'mock_test';
  base_url: string;
  enabled: boolean;
  rate_limit_ms: number;
  requires_auth: boolean;
  notes: string | null;
  last_synced_at: string | null;
}

export interface JobRecord {
  id: string;
  external_id: string;
  source_name: string;
  company_name: string;
  company_logo: string | null;
  company_type: 'mnc' | 'startup' | 'midsize' | 'agency' | 'other';
  title: string;
  description: string;
  location: string;
  work_mode: 'remote' | 'hybrid' | 'onsite' | 'unspecified';
  employment_type: 'full_time' | 'part_time' | 'internship' | 'contract';
  experience_level: 'fresher' | 'entry' | 'mid' | 'senior' | 'lead' | 'any';
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  graduation_batch: string[];
  skills: string[];
  apply_url: string;
  official_portal: boolean;
  ats_platform: string | null;
  posted_at: string | null;
  deadline_at: string | null;
  scam_risk_score: number;
  scam_warnings: string[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface JobMatchRecord {
  id: string;
  user_id: string;
  job_id: string;
  overall_score: number;
  skills_score: number;
  education_score: number;
  experience_score: number;
  location_score: number;
  graduation_eligible: boolean | null;
  salary_compatible: boolean | null;
  missing_requirements: string[];
  matched_skills: string[];
  explanation: string;
  classification: MatchClassification;
  computed_at: string;
}

export interface ApplicationRecord {
  id: string;
  user_id: string;
  job_id: string;
  company_name: string;
  company_logo: string | null;
  job_title: string;
  salary_display: string | null;
  location: string | null;
  apply_url: string;
  resume_version_id: string | null;
  external_application_id: string | null;
  status: ApplicationStatus;
  mode: ApplicationMode;
  cover_letter: string | null;
  confirmation_evidence: Record<string, unknown>;
  failure_reason: string | null;
  next_action: string | null;
  applied_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApplicationEventRecord {
  id: string;
  application_id: string;
  user_id: string;
  event_type: string;
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AgentLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  step?: string;
}

export interface AgentSessionRecord {
  id: string;
  user_id: string;
  application_id: string | null;
  job_id: string | null;
  status:
    | 'idle'
    | 'running'
    | 'paused_verification'
    | 'paused_approval'
    | 'paused_user'
    | 'completed'
    | 'skipped'
    | 'cancelled'
    | 'failed';
  mode: ApplicationMode;
  current_step: string | null;
  progress: number;
  portal_url: string | null;
  last_screenshot_base64: string | null;
  logs: AgentLogEntry[];
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VerificationRequestRecord {
  id: string;
  user_id: string;
  session_id: string;
  application_id: string | null;
  reason:
    | 'captcha'
    | 'email_otp'
    | 'mobile_otp'
    | 'login'
    | 'password_creation'
    | 'security_verification'
    | 'unknown_question'
    | 'sensitive_declaration'
    | 'mandatory_consent'
    | 'final_approval';
  prompt_message: string;
  field_context: Record<string, unknown>;
  user_response: Record<string, unknown> | null;
  status: 'pending' | 'resolved' | 'skipped' | 'cancelled';
  created_at: string;
  resolved_at: string | null;
}

export interface SearchPreferenceRecord {
  id: string;
  user_id: string;
  name: string;
  frequency: 'daily' | 'weekly' | 'manual';
  is_active: boolean;
  roles: string[];
  companies: string[];
  locations: string[];
  work_modes: string[];
  min_match_score: number;
  max_apps_per_day: number;
  min_salary: number | null;
  notify_email: boolean;
  notify_in_app: boolean;
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScreeningAnswerRecord {
  id: string;
  user_id: string;
  question_pattern: string;
  answer: string;
  confirmed_by_user: boolean;
  created_at: string;
}

export interface InterviewEventRecord {
  id: string;
  user_id: string;
  application_id: string | null;
  company_name: string;
  role_title: string;
  round_type: 'screening' | 'technical' | 'system_design' | 'hr' | 'assessment' | 'mock';
  scheduled_at: string | null;
  duration_minutes: number;
  meeting_url: string | null;
  notes: string | null;
  reminder_sent: boolean;
  created_at: string;
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  category: 'system' | 'agent' | 'verification' | 'application' | 'email' | 'interview' | 'scam';
  action_url: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AuditLogRecord {
  id: string;
  user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ScamReportRecord {
  id: string;
  job_id: string | null;
  reported_by: string | null;
  reason: string;
  status: 'open' | 'reviewed' | 'confirmed' | 'dismissed';
  created_at: string;
}

export interface UserFeedbackRecord {
  id: string;
  user_id: string | null;
  category: string;
  message: string;
  status: 'open' | 'resolved';
  created_at: string;
}
