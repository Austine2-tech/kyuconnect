-- Applied to the live project on 2026-12-19. Safe to re-run.

-- 1) Hiring: members could not read hiring_jobs.created_by (column-level grants), so the
--    applications policy that referenced it failed with "permission denied for table hiring_jobs".
drop policy if exists "Applicants, hiring owners, and Admin can view applications" on public.hiring_applications;
create policy "Applicants, hiring owners, and Admin can view applications"
  on public.hiring_applications for select to authenticated
  using (
    applicant_id = (select auth.uid())
    or public.is_admin()
    or job_id in (select public.get_my_hiring_job_ids())
  );

-- 2) Feed photos and videos: private bucket, 50 MB per file (Supabase free-plan maximum).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'feed-media', 'feed-media', false, 52428800,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Members can view feed media" on storage.objects;
create policy "Members can view feed media"
  on storage.objects for select to authenticated
  using (bucket_id = 'feed-media');

drop policy if exists "Members can upload own feed media" on storage.objects;
create policy "Members can upload own feed media"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'feed-media' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Members and admins can delete feed media" on storage.objects;
create policy "Members and admins can delete feed media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'feed-media'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin())
  );

notify pgrst, 'reload schema';
