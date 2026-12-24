-- ============================================================================
-- JobPilot AI — Initial PostgreSQL / Supabase Migration
-- Includes: 26 normalized tables, enums/checks, indexes, unique constraints,
--           updated_at triggers, private schema helpers, and strict RLS.
-- ============================================================================

create extension if not exists "pgcrypto";
create schema if not exists private;

-- ----------------------------------------------------------------------------
-- Private helper functions (non-exposed schema, safe search_path)
-- ----------------------------------------------------------------------------
create or replace function private.handle_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users)
-- ----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('user', 'admin')),
  privacy_consent boolean not null default false,
  consent_updated_at timestamptz,
  application_mode text not null default 'semi_auto' check (application_mode in ('manual', 'semi_auto', 'auto')),
  max_apps_per_day integer not null default 10 check (max_apps_per_day between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Never rely on user-editable user_metadata for admin authorization.
-- Admin checks read from public.profiles.role (only modifiable by service_role).
-- Placed after public.profiles so Postgres validates the SQL body cleanly.
create or replace function private.is_admin()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

revoke execute on function private.is_admin() from PUBLIC, anon;
grant execute on function private.is_admin() to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. candidate_profiles
-- ----------------------------------------------------------------------------
create table public.candidate_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  phone text,
  current_location text,
  preferred_locations text[] not null default '{}',
  headline text,
  summary text,
  graduation_year integer check (graduation_year is null or graduation_year between 1970 and 2035),
  cgpa numeric(4,2) check (cgpa is null or (cgpa >= 0 and cgpa <= 10)),
  percentage numeric(5,2) check (percentage is null or (percentage >= 0 and percentage <= 100)),
  github_url text,
  linkedin_url text,
  portfolio_url text,
  expected_salary_min integer,
  expected_salary_max integer,
  salary_currency text not null default 'USD',
  preferred_roles text[] not null default '{}',
  certifications text[] not null default '{}',
  projects jsonb not null default '[]'::jsonb,
  notice_period_days integer check (notice_period_days is null or notice_period_days >= 0),
  work_authorization text,
  work_mode_preferences text[] not null default '{remote,hybrid,onsite}',
  willing_to_relocate boolean not null default false,
  internship_available boolean not null default false,
  active_backlogs integer not null default 0 check (active_backlogs >= 0),
  years_of_experience numeric(4,1) not null default 0 check (years_of_experience >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. education
-- ----------------------------------------------------------------------------
create table public.education (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  institution text not null,
  degree text not null,
  field_of_study text,
  start_year integer,
  end_year integer,
  grade text,
  cgpa numeric(4,2),
  percentage numeric(5,2),
  is_current boolean not null default false,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. experience
-- ----------------------------------------------------------------------------
create table public.experience (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  company text not null,
  title text not null,
  experience_type text not null default 'full_time' check (experience_type in ('full_time', 'part_time', 'internship', 'freelance')),
  location text,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  description text,
  highlights text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 5. skills
-- ----------------------------------------------------------------------------
create table public.skills (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  category text not null default 'technical' check (category in ('technical', 'soft', 'tool', 'language')),
  proficiency text not null default 'intermediate' check (proficiency in ('beginner', 'intermediate', 'advanced', 'expert')),
  years numeric(4,1),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

-- ----------------------------------------------------------------------------
-- 6. resumes
-- ----------------------------------------------------------------------------
create table public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  file_name text not null,
  mime_type text not null,
  file_size_bytes integer not null,
  storage_path text,
  raw_text text not null default '',
  parsed_data jsonb not null default '{}'::jsonb,
  ats_score integer check (ats_score is null or ats_score between 0 and 100),
  ats_feedback jsonb not null default '{}'::jsonb,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 7. resume_versions (job-tailored resumes requiring user approval)
-- ----------------------------------------------------------------------------
create table public.resume_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  resume_id uuid not null references public.resumes (id) on delete cascade,
  job_id uuid,
  version_name text not null,
  tailored_summary text,
  highlighted_skills text[] not null default '{}',
  missing_keywords text[] not null default '{}',
  suggestions text[] not null default '{}',
  cover_letter text,
  user_approved boolean not null default false,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 8. companies
-- ----------------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  domain text,
  careers_url text,
  logo_url text,
  company_type text not null default 'mnc' check (company_type in ('mnc', 'startup', 'midsize', 'agency', 'other')),
  ats_platform text check (ats_platform is null or ats_platform in ('greenhouse', 'lever', 'ashby', 'workday', 'smartrecruiters', 'superset', 'custom', 'mock')),
  ats_board_token text,
  is_verified boolean not null default false,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 9. job_sources
-- ----------------------------------------------------------------------------
create table public.job_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  source_type text not null check (source_type in ('ats_api', 'public_feed', 'official_portal', 'mock_test')),
  base_url text not null,
  enabled boolean not null default true,
  rate_limit_ms integer not null default 2000,
  requires_auth boolean not null default false,
  notes text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 10. jobs
-- ----------------------------------------------------------------------------
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  external_id text not null,
  source_id uuid references public.job_sources (id) on delete set null,
  source_name text not null,
  company_id uuid references public.companies (id) on delete set null,
  company_name text not null,
  company_logo text,
  company_type text not null default 'other' check (company_type in ('mnc', 'startup', 'midsize', 'agency', 'other')),
  title text not null,
  description text not null default '',
  location text not null default 'Remote',
  work_mode text not null default 'remote' check (work_mode in ('remote', 'hybrid', 'onsite', 'unspecified')),
  employment_type text not null default 'full_time' check (employment_type in ('full_time', 'part_time', 'internship', 'contract')),
  experience_level text not null default 'any' check (experience_level in ('fresher', 'entry', 'mid', 'senior', 'lead', 'any')),
  salary_min integer,
  salary_max integer,
  salary_currency text,
  graduation_batch text[] not null default '{}',
  skills text[] not null default '{}',
  apply_url text not null,
  official_portal boolean not null default true,
  ats_platform text,
  posted_at timestamptz,
  deadline_at timestamptz,
  scam_risk_score integer not null default 0 check (scam_risk_score between 0 and 100),
  scam_warnings text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_name, external_id)
);

-- ----------------------------------------------------------------------------
-- 11. job_matches
-- ----------------------------------------------------------------------------
create table public.job_matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  overall_score integer not null check (overall_score between 0 and 100),
  skills_score integer not null check (skills_score between 0 and 100),
  education_score integer not null check (education_score between 0 and 100),
  experience_score integer not null check (experience_score between 0 and 100),
  location_score integer not null check (location_score between 0 and 100),
  graduation_eligible boolean,
  salary_compatible boolean,
  missing_requirements text[] not null default '{}',
  matched_skills text[] not null default '{}',
  explanation text not null default '',
  classification text not null check (classification in (
    'Highly Recommended', 'Good Match', 'Partial Match', 'Not Eligible', 'Eligibility Uncertain'
  )),
  computed_at timestamptz not null default now(),
  unique (user_id, job_id)
);

-- ----------------------------------------------------------------------------
-- 12. saved_jobs
-- ----------------------------------------------------------------------------
create table public.saved_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  notes text,
  created_at timestamptz not null default now(),
  unique (user_id, job_id)
);

-- ----------------------------------------------------------------------------
-- 13. applications
-- ----------------------------------------------------------------------------
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  company_name text not null,
  company_logo text,
  job_title text not null,
  salary_display text,
  location text,
  apply_url text not null,
  resume_version_id uuid references public.resume_versions (id) on delete set null,
  external_application_id text,
  status text not null default 'Discovered' check (status in (
    'Discovered', 'Eligible', 'Saved', 'In Progress', 'Verification Required',
    'Pending Approval', 'Applied', 'Assessment Received', 'Interview Scheduled',
    'Shortlisted', 'Rejected', 'Offer Received', 'Failed', 'Expired'
  )),
  mode text not null default 'semi_auto' check (mode in ('manual', 'semi_auto', 'auto')),
  cover_letter text,
  confirmation_evidence jsonb not null default '{}'::jsonb,
  failure_reason text,
  next_action text,
  applied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id)
);

-- ----------------------------------------------------------------------------
-- 14. application_events
-- ----------------------------------------------------------------------------
create table public.application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  event_type text not null,
  message text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 15. agent_sessions
-- ----------------------------------------------------------------------------
create table public.agent_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  application_id uuid references public.applications (id) on delete set null,
  job_id uuid references public.jobs (id) on delete set null,
  status text not null default 'idle' check (status in (
    'idle', 'running', 'paused_verification', 'paused_approval',
    'paused_user', 'completed', 'skipped', 'cancelled', 'failed'
  )),
  mode text not null default 'semi_auto' check (mode in ('manual', 'semi_auto', 'auto')),
  current_step text,
  progress integer not null default 0 check (progress between 0 and 100),
  portal_url text,
  last_screenshot_base64 text,
  logs jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 16. automation_tasks
-- ----------------------------------------------------------------------------
create table public.automation_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id uuid references public.agent_sessions (id) on delete set null,
  task_type text not null check (task_type in ('discover_jobs', 'apply_job', 'sync_email', 'parse_resume')),
  status text not null default 'queued' check (status in ('queued', 'active', 'paused', 'completed', 'failed', 'cancelled')),
  payload jsonb not null default '{}'::jsonb,
  attempts integer not null default 0,
  error_message text,
  scheduled_for timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 17. verification_requests (Human-in-the-Loop pauses)
-- ----------------------------------------------------------------------------
create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id uuid not null references public.agent_sessions (id) on delete cascade,
  application_id uuid references public.applications (id) on delete set null,
  reason text not null check (reason in (
    'captcha', 'email_otp', 'mobile_otp', 'login', 'password_creation',
    'security_verification', 'unknown_question', 'sensitive_declaration', 'mandatory_consent', 'final_approval'
  )),
  prompt_message text not null,
  field_context jsonb not null default '{}'::jsonb,
  user_response jsonb,
  status text not null default 'pending' check (status in ('pending', 'resolved', 'skipped', 'cancelled')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- ----------------------------------------------------------------------------
-- 18. search_preferences (Scheduled discovery)
-- ----------------------------------------------------------------------------
create table public.search_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null default 'Default Job Search',
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly', 'manual')),
  is_active boolean not null default false,
  roles text[] not null default '{}',
  companies text[] not null default '{}',
  locations text[] not null default '{}',
  work_modes text[] not null default '{remote,hybrid,onsite}',
  min_match_score integer not null default 70 check (min_match_score between 0 and 100),
  max_apps_per_day integer not null default 5 check (max_apps_per_day between 1 and 50),
  min_salary integer,
  notify_email boolean not null default true,
  notify_in_app boolean not null default true,
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 19. screening_answers (Verified reusable answers)
-- ----------------------------------------------------------------------------
create table public.screening_answers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  question_pattern text not null,
  answer text not null,
  confirmed_by_user boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, question_pattern)
);

-- ----------------------------------------------------------------------------
-- 20. email_integrations (OAuth tokens stored encrypted at rest by server)
-- ----------------------------------------------------------------------------
create table public.email_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  provider text not null default 'gmail' check (provider in ('gmail')),
  email_address text,
  scopes text[] not null default '{}',
  encrypted_access_token text,
  encrypted_refresh_token text,
  token_expires_at timestamptz,
  is_connected boolean not null default false,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 21. interview_events
-- ----------------------------------------------------------------------------
create table public.interview_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  application_id uuid references public.applications (id) on delete set null,
  company_name text not null,
  role_title text not null,
  round_type text not null default 'technical' check (round_type in ('screening', 'technical', 'system_design', 'hr', 'assessment', 'mock')),
  scheduled_at timestamptz,
  duration_minutes integer not null default 60,
  meeting_url text,
  notes text,
  reminder_sent boolean not null default false,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 22. notifications
-- ----------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  message text not null,
  severity text not null default 'info' check (severity in ('info', 'success', 'warning', 'error')),
  category text not null default 'system' check (category in ('system', 'agent', 'verification', 'application', 'email', 'interview', 'scam')),
  action_url text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 23. subscriptions
-- ----------------------------------------------------------------------------
create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro', 'team')),
  status text not null default 'active' check (status in ('active', 'past_due', 'cancelled')),
  daily_limit integer not null default 10,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 24. audit_logs
-- ----------------------------------------------------------------------------
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 25. scam_reports (Admin review)
-- ----------------------------------------------------------------------------
create table public.scam_reports (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs (id) on delete cascade,
  reported_by uuid references public.profiles (id) on delete set null,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'reviewed', 'confirmed', 'dismissed')),
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 26. user_feedback
-- ----------------------------------------------------------------------------
create table public.user_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  category text not null default 'general',
  message text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Indexes for foreign keys, filtering & RLS performance
-- ----------------------------------------------------------------------------
create index education_user_id_idx on public.education (user_id);
create index experience_user_id_idx on public.experience (user_id);
create index skills_user_id_idx on public.skills (user_id);
create index resumes_user_id_idx on public.resumes (user_id);
create index resume_versions_user_id_idx on public.resume_versions (user_id);
create index resume_versions_resume_id_idx on public.resume_versions (resume_id);
create index jobs_company_name_idx on public.jobs (company_name);
create index jobs_work_mode_idx on public.jobs (work_mode);
create index jobs_employment_type_idx on public.jobs (employment_type);
create index jobs_is_active_posted_idx on public.jobs (is_active, posted_at desc);
create index jobs_skills_gin_idx on public.jobs using gin (skills);
create index job_matches_user_score_idx on public.job_matches (user_id, overall_score desc);
create index saved_jobs_user_id_idx on public.saved_jobs (user_id);
create index applications_user_status_idx on public.applications (user_id, status);
create index applications_user_created_idx on public.applications (user_id, created_at desc);
create index application_events_app_id_idx on public.application_events (application_id);
create index application_events_user_id_idx on public.application_events (user_id);
create index agent_sessions_user_id_idx on public.agent_sessions (user_id, created_at desc);
create index automation_tasks_user_status_idx on public.automation_tasks (user_id, status);
create index verification_requests_user_status_idx on public.verification_requests (user_id, status);
create index search_preferences_user_id_idx on public.search_preferences (user_id);
create index screening_answers_user_id_idx on public.screening_answers (user_id);
create index interview_events_user_id_idx on public.interview_events (user_id, scheduled_at);
create index notifications_user_read_idx on public.notifications (user_id, is_read, created_at desc);
create index audit_logs_user_id_idx on public.audit_logs (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- updated_at triggers
-- ----------------------------------------------------------------------------
create trigger set_profiles_updated_at before update on public.profiles
  for each row execute function private.handle_updated_at();
create trigger set_candidate_profiles_updated_at before update on public.candidate_profiles
  for each row execute function private.handle_updated_at();
create trigger set_resumes_updated_at before update on public.resumes
  for each row execute function private.handle_updated_at();
create trigger set_jobs_updated_at before update on public.jobs
  for each row execute function private.handle_updated_at();
create trigger set_applications_updated_at before update on public.applications
  for each row execute function private.handle_updated_at();
create trigger set_agent_sessions_updated_at before update on public.agent_sessions
  for each row execute function private.handle_updated_at();
create trigger set_automation_tasks_updated_at before update on public.automation_tasks
  for each row execute function private.handle_updated_at();
create trigger set_search_preferences_updated_at before update on public.search_preferences
  for each row execute function private.handle_updated_at();
create trigger set_email_integrations_updated_at before update on public.email_integrations
  for each row execute function private.handle_updated_at();
create trigger set_subscriptions_updated_at before update on public.subscriptions
  for each row execute function private.handle_updated_at();

-- ----------------------------------------------------------------------------
-- Auto-create profile + subscription on new auth.users signup
-- ----------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;

  insert into public.candidate_profiles (user_id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.email
  )
  on conflict (user_id) do nothing;

  insert into public.subscriptions (user_id, plan, status, daily_limit)
  values (new.id, 'free', 'active', 10)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ----------------------------------------------------------------------------
-- Row Level Security (RLS) on every public table
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.candidate_profiles enable row level security;
alter table public.education enable row level security;
alter table public.experience enable row level security;
alter table public.skills enable row level security;
alter table public.resumes enable row level security;
alter table public.resume_versions enable row level security;
alter table public.companies enable row level security;
alter table public.job_sources enable row level security;
alter table public.jobs enable row level security;
alter table public.job_matches enable row level security;
alter table public.saved_jobs enable row level security;
alter table public.applications enable row level security;
alter table public.application_events enable row level security;
alter table public.agent_sessions enable row level security;
alter table public.automation_tasks enable row level security;
alter table public.verification_requests enable row level security;
alter table public.search_preferences enable row level security;
alter table public.screening_answers enable row level security;
alter table public.email_integrations enable row level security;
alter table public.interview_events enable row level security;
alter table public.notifications enable row level security;
alter table public.subscriptions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.scam_reports enable row level security;
alter table public.user_feedback enable row level security;

-- profiles (users can read/update own profile except role)
create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id or (select private.is_admin()));

create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id and role = (select p.role from public.profiles p where p.id = (select auth.uid())));

-- Helper pattern for user-owned tables
create policy "candidate_profiles_all_own" on public.candidate_profiles
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "education_all_own" on public.education
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "experience_all_own" on public.experience
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "skills_all_own" on public.skills
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "resumes_all_own" on public.resumes
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "resume_versions_all_own" on public.resume_versions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "job_matches_all_own" on public.job_matches
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "saved_jobs_all_own" on public.saved_jobs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "applications_select_own_or_admin" on public.applications
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));
create policy "applications_insert_own" on public.applications
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "applications_update_own" on public.applications
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "applications_delete_own" on public.applications
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "application_events_all_own" on public.application_events
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "agent_sessions_select_own_or_admin" on public.agent_sessions
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));
create policy "agent_sessions_write_own" on public.agent_sessions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "agent_sessions_update_own" on public.agent_sessions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "automation_tasks_select_own_or_admin" on public.automation_tasks
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));
create policy "automation_tasks_write_own" on public.automation_tasks
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "automation_tasks_update_own" on public.automation_tasks
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "verification_requests_all_own" on public.verification_requests
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "search_preferences_all_own" on public.search_preferences
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "screening_answers_all_own" on public.screening_answers
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- email_integrations: users can view connection status, tokens only managed by backend service_role
create policy "email_integrations_select_own" on public.email_integrations
  for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "email_integrations_delete_own" on public.email_integrations
  for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "interview_events_all_own" on public.interview_events
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "notifications_all_own" on public.notifications
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "subscriptions_select_own_or_admin" on public.subscriptions
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));

-- Public catalog tables (read for authenticated, write for admin only)
create policy "companies_select_all" on public.companies
  for select to authenticated using (true);
create policy "companies_admin_write" on public.companies
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "job_sources_select_all" on public.job_sources
  for select to authenticated using (true);
create policy "job_sources_admin_write" on public.job_sources
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "jobs_select_active_or_admin" on public.jobs
  for select to authenticated
  using (is_active = true or (select private.is_admin()));
create policy "jobs_admin_write" on public.jobs
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- Audit logs & reports
create policy "audit_logs_select_own_or_admin" on public.audit_logs
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));

create policy "scam_reports_insert_own" on public.scam_reports
  for insert to authenticated
  with check ((select auth.uid()) = reported_by);
create policy "scam_reports_select_admin_or_own" on public.scam_reports
  for select to authenticated
  using ((select auth.uid()) = reported_by or (select private.is_admin()));
create policy "scam_reports_update_admin" on public.scam_reports
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "user_feedback_insert_own" on public.user_feedback
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "user_feedback_select_own_or_admin" on public.user_feedback
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));

-- Seed authorized public job sources
insert into public.job_sources (name, source_type, base_url, enabled, rate_limit_ms, requires_auth, notes)
values
  ('Greenhouse', 'ats_api', 'https://boards-api.greenhouse.io/v1/boards', true, 1500, false, 'Public read-only Greenhouse Job Board API'),
  ('Lever', 'ats_api', 'https://api.lever.co/v0/postings', true, 1500, false, 'Public read-only Lever Postings API'),
  ('Ashby', 'ats_api', 'https://api.ashbyhq.com/posting-api/job-board', true, 1500, false, 'Public read-only Ashby Job Board API'),
  ('Arbeitnow', 'public_feed', 'https://www.arbeitnow.com/api/job-board-api', true, 2000, false, 'Public free job board API (no key required)'),
  ('Remotive', 'public_feed', 'https://remotive.com/api/remote-jobs', true, 2000, false, 'Public remote jobs feed (rate-limited)'),
  ('Mock Career Portal', 'mock_test', '/api/mock-portal', false, 100, false, 'Strictly for automated Playwright testing — never submits to real employers')
on conflict (name) do nothing;
