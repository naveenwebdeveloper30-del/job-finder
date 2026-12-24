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

export interface UserProfile {
  id: string;
  email: string;
  full_name: string | null;
  role: 'user' | 'admin';
  privacy_consent: boolean;
  application_mode: ApplicationMode;
  max_apps_per_day: number;
}

export interface JobMatch {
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
  classification: 'Highly Recommended' | 'Good Match' | 'Partial Match' | 'Not Eligible' | 'Eligibility Uncertain';
}

export interface JobItem {
  id: string;
  external_id: string;
  source_name: string;
  company_name: string;
  company_logo: string | null;
  company_type: string;
  title: string;
  description: string;
  location: string;
  work_mode: string;
  employment_type: string;
  experience_level: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  graduation_batch: string[];
  skills: string[];
  apply_url: string;
  official_portal: boolean;
  ats_platform: string | null;
  posted_at: string | null;
  scam_risk_score: number;
  scam_warnings: string[];
  isSaved?: boolean;
  match?: JobMatch;
}

export interface ApplicationItem {
  id: string;
  job_id: string;
  company_name: string;
  company_logo: string | null;
  job_title: string;
  salary_display: string | null;
  location: string | null;
  apply_url: string;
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

export interface AgentLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  step?: string;
}

export interface AgentSession {
  id: string;
  application_id: string | null;
  job_id: string | null;
  status: string;
  mode: ApplicationMode;
  current_step: string | null;
  progress: number;
  portal_url: string | null;
  last_screenshot_base64: string | null;
  logs: AgentLogEntry[];
  started_at: string | null;
  ended_at: string | null;
  updated_at: string;
}

export interface VerificationRequest {
  id: string;
  session_id: string;
  reason: string;
  prompt_message: string;
  field_context: Record<string, unknown>;
  status: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  category: string;
  action_url: string | null;
  is_read: boolean;
  created_at: string;
}
