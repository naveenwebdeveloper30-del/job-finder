-- JobPilot AI production database performance and policy cleanup.
-- Preserve authorization behavior while avoiding duplicate permissive SELECT policies.

create index if not exists agent_sessions_application_id_idx on public.agent_sessions (application_id);
create index if not exists agent_sessions_job_id_idx on public.agent_sessions (job_id);
create index if not exists applications_job_id_idx on public.applications (job_id);
create index if not exists applications_resume_version_id_idx on public.applications (resume_version_id);
create index if not exists automation_tasks_session_id_idx on public.automation_tasks (session_id);
create index if not exists interview_events_application_id_idx on public.interview_events (application_id);
create index if not exists job_matches_job_id_idx on public.job_matches (job_id);
create index if not exists jobs_company_id_idx on public.jobs (company_id);
create index if not exists jobs_source_id_idx on public.jobs (source_id);
create index if not exists saved_jobs_job_id_idx on public.saved_jobs (job_id);
create index if not exists scam_reports_job_id_idx on public.scam_reports (job_id);
create index if not exists scam_reports_reported_by_idx on public.scam_reports (reported_by);
create index if not exists user_feedback_user_id_idx on public.user_feedback (user_id);
create index if not exists verification_requests_application_id_idx on public.verification_requests (application_id);
create index if not exists verification_requests_session_id_idx on public.verification_requests (session_id);

drop policy if exists companies_admin_write on public.companies;
create policy companies_admin_insert on public.companies
  for insert to authenticated with check ((select private.is_admin()));
create policy companies_admin_update on public.companies
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy companies_admin_delete on public.companies
  for delete to authenticated using ((select private.is_admin()));

drop policy if exists job_sources_admin_write on public.job_sources;
create policy job_sources_admin_insert on public.job_sources
  for insert to authenticated with check ((select private.is_admin()));
create policy job_sources_admin_update on public.job_sources
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy job_sources_admin_delete on public.job_sources
  for delete to authenticated using ((select private.is_admin()));

drop policy if exists jobs_admin_write on public.jobs;
create policy jobs_admin_insert on public.jobs
  for insert to authenticated with check ((select private.is_admin()));
create policy jobs_admin_update on public.jobs
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy jobs_admin_delete on public.jobs
  for delete to authenticated using ((select private.is_admin()));
