-- 되돌리기: 202612190001_security_high.sql
-- 주의: scan 함수를 이전 버전으로 먼저 되돌린 뒤 실행 (새 함수는 take_scan_quota 가 없으면 사진 인식을 멈춤)
create or replace function public.remove_member(target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); me public.family_members;
begin
  select * into me from public.family_members where user_id = uid;
  if me.user_id is null then raise exception 'not_in_family'; end if;
  if me.role <> 'owner' then raise exception 'owner_only'; end if;
  if target = uid then raise exception 'cannot_remove_self'; end if;
  delete from public.family_members where family_id = me.family_id and user_id = target;
  if not found then raise exception 'not_member'; end if;
end $$;
drop function if exists public.take_scan_quota();
drop table if exists public.scan_usage;
