-- ============================================================================
-- JobPilot AI — Security Hardening & Storage Bucket Migration
-- Adds missing FK on resume_versions.job_id, private `resumes` storage bucket
-- with per-user folder RLS, and verifies strict data isolation.
-- ============================================================================

-- 1. Add missing foreign key from resume_versions.job_id -> jobs.id
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'resume_versions_job_id_fkey'
  ) then
    alter table public.resume_versions
      add constraint resume_versions_job_id_fkey
      foreign key (job_id) references public.jobs (id) on delete set null;
  end if;
end $$;

create index if not exists resume_versions_job_id_idx on public.resume_versions (job_id);

-- 2. Tighten search_preferences & applications composite indexes for scheduler
create index if not exists search_preferences_active_idx
  on public.search_preferences (is_active, frequency, last_run_at);

create index if not exists jobs_active_source_idx
  on public.jobs (is_active, source_name, official_portal);

-- 3. Create private `resumes` storage bucket (if Supabase storage schema exists)
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'resumes',
      'resumes',
      false,
      8388608,
      array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'text/plain'
      ]
    )
    on conflict (id) do update set
      public = false,
      file_size_limit = 8388608;
  end if;
end $$;

-- 4. Folder-scoped Storage RLS policies (userId/<file>) — upsert needs INSERT + SELECT + UPDATE
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    drop policy if exists "resumes_bucket_select_own" on storage.objects;
    drop policy if exists "resumes_bucket_insert_own" on storage.objects;
    drop policy if exists "resumes_bucket_update_own" on storage.objects;
    drop policy if exists "resumes_bucket_delete_own" on storage.objects;

    create policy "resumes_bucket_select_own" on storage.objects
      for select to authenticated
      using (bucket_id = 'resumes' and (storage.foldername(name))[1] = (select auth.uid())::text);

    create policy "resumes_bucket_insert_own" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = (select auth.uid())::text);

    create policy "resumes_bucket_update_own" on storage.objects
      for update to authenticated
      using (bucket_id = 'resumes' and (storage.foldername(name))[1] = (select auth.uid())::text)
      with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = (select auth.uid())::text);

    create policy "resumes_bucket_delete_own" on storage.objects
      for delete to authenticated
      using (bucket_id = 'resumes' and (storage.foldername(name))[1] = (select auth.uid())::text);
  end if;
end $$;

-- 5. Verify RLS stays enabled on every table in public
do $$
declare
  r record;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;
