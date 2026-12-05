-- ============================================================================
-- KYU CONNECT — Phase 3: Storage Bucket & Policies for Campus Media (5MB Max)
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'campus-media',
  'campus-media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = true,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

drop policy if exists "Authenticated users can upload campus media" on storage.objects;
create policy "Authenticated users can upload campus media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'campus-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Anyone can view campus media" on storage.objects;
create policy "Anyone can view campus media"
  on storage.objects for select
  to public
  using (bucket_id = 'campus-media');

drop policy if exists "Users delete own campus media" on storage.objects;
create policy "Users delete own campus media"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'campus-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );