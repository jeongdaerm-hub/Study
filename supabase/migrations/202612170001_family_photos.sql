-- 가족 사진 보관함 (F10 가족 사진 공유)
--  - 비공개 bucket 'family-photos': 경로 = <가족 id>/<사진 id>.jpg
--  - 같은 가족만 읽기·올리기·지우기 (다른 가족·로그인 안 한 사람은 못 봄)
--  - JPEG 만, 한 장 최대 2MB (앱은 긴 변 960px 로 줄여서 올림, 보통 0.1~0.3MB)
--  - 여러 번 실행해도 안전
-- 되돌리기: supabase/rollback/202612170001_family_photos_down.sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-photos', 'family-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 경로 검사 + 가족 확인 (잘못된 경로·다른 가족 폴더는 false)
create or replace function public.can_use_family_photo(object_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(object_name, '/'); fid uuid;
begin
  if object_name is null or array_length(parts, 1) <> 2 or parts[2] !~ '^[A-Za-z0-9_-]{1,64}\.jpg$' then return false; end if;
  begin
    fid := parts[1]::uuid;
  exception when others then
    return false;
  end;
  return public.is_family_member(fid);
end $$;
revoke all on function public.can_use_family_photo(text) from public, anon;
grant execute on function public.can_use_family_photo(text) to authenticated;

drop policy if exists family_photos_select on storage.objects;
create policy family_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'family-photos' and public.can_use_family_photo(name));
drop policy if exists family_photos_insert on storage.objects;
create policy family_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'family-photos' and public.can_use_family_photo(name));
drop policy if exists family_photos_delete on storage.objects;
create policy family_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'family-photos' and public.can_use_family_photo(name));
