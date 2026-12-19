-- 보안 점검 High 2건 고침 (2026-12-19)
--  ① 내보낸 가족이 아직 살아 있는 초대 코드로 바로 다시 들어오던 문제
--     → 방장이 멤버를 내보내면 그 가족의 쓸 수 있는 초대 코드를 모두 중지
--       (내보낸 사람이 직접 만들어 둔 코드 포함). 다시 부르려면 새 코드를 만들면 됨
--  ② 사진 인식(AI) 비용 남용: 요청 제한이 서버 메모리에만 있어 재시작하면 초기화되고,
--     익명 계정을 계속 만들면 계정마다 하루 30회씩 쓸 수 있었음
--     → DB 에 하루 사용량을 남김: 한 사람 하루 30회 + 전체 하루 300회 (한국 날짜 기준)
-- 여러 번 실행해도 안전. 되돌리기: supabase/rollback/202612190001_security_high_down.sql

-- ① 내보내기 = 코드도 모두 중지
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
  update public.family_invites set revoked = true
    where family_id = me.family_id and not revoked and expires_at > now();
end $$;
revoke all on function public.remove_member(uuid) from public, anon;
grant execute on function public.remove_member(uuid) to authenticated;

-- ② 사진 인식 하루 사용량 (앱·사용자는 직접 못 봄. take_scan_quota 로만 씀)
create table if not exists public.scan_usage (
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  count integer not null default 0,
  primary key (day, user_id)
);
alter table public.scan_usage enable row level security;
revoke all on public.scan_usage from anon, authenticated;

-- 한 번 쓸 때마다 호출: 'ok' 면 1 올리고 허용, 아니면 'user_limit' / 'global_limit'
-- 한도는 여기 상수로만 (요청에서 받지 않음 → 사용자가 직접 불러도 자기 횟수만 줄어듦)
create or replace function public.take_scan_quota()
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  today date := (now() at time zone 'Asia/Seoul')::date;
  per_user constant integer := 30;
  per_day constant integer := 300;
  mine integer;
  total integer;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  -- 동시에 여러 요청이 와도 전체 한도를 넘지 않게 하루 단위로 줄 세움
  perform pg_advisory_xact_lock(hashtext('daro_scan_quota'), (today - date '2000-01-01'));
  select coalesce(sum(u.count), 0) into total from public.scan_usage u where u.day = today;
  if total >= per_day then return 'global_limit'; end if;
  select u.count into mine from public.scan_usage u where u.day = today and u.user_id = uid;
  if coalesce(mine, 0) >= per_user then return 'user_limit'; end if;
  insert into public.scan_usage (day, user_id, count) values (today, uid, 1)
    on conflict (day, user_id) do update set count = public.scan_usage.count + 1;
  -- 30일 지난 기록 정리
  delete from public.scan_usage u where u.day < today - 30;
  return 'ok';
end $$;
revoke all on function public.take_scan_quota() from public, anon;
grant execute on function public.take_scan_quota() to authenticated;
