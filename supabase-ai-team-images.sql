-- Team channel images: private bucket, admins only, signed URLs, owner delete.
-- Approved by the user 2027-01-01. Apply once in Kargo_db.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('ai-team-images','ai-team-images',false,8388608,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=false,file_size_limit=8388608,
  allowed_mime_types=array['image/jpeg','image/png','image/webp'];
drop policy if exists ai_team_images_admin_select on storage.objects;
drop policy if exists ai_team_images_admin_insert on storage.objects;
drop policy if exists ai_team_images_owner_delete on storage.objects;
create policy ai_team_images_admin_select on storage.objects for select to authenticated
  using (bucket_id='ai-team-images' and public.is_admin());
create policy ai_team_images_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id='ai-team-images' and public.is_admin()
    and (storage.foldername(name))[1]=auth.uid()::text);
create policy ai_team_images_owner_delete on storage.objects for delete to authenticated
  using (bucket_id='ai-team-images' and public.is_admin()
    and (storage.foldername(name))[1]=auth.uid()::text);
commit;
-- No update policy, no anon policy, bucket not public: unsigned public URL denied.
-- Agent image replies upload via service_role (bridge) under agents/<slug>/ and
-- reference the path as [img:<path>] in the message body; admins view via
-- 1-hour signed URLs. Cafe/supplier (non-admin) denied by is_admin() check.
