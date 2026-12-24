-- 가족 공유 DB 주간 스냅숏 (DB 안 백업, 비밀값 필요 없음)
--  - 매주 일 03:20 KST pg_cron 이 public 표 5개를 backup.snapshots 에 JSON 으로 복사
--  - 최근 8주만 보관 (오래된 것 자동 삭제)
--  - backup 스키마는 API 로 노출되지 않고, anon·authenticated 는 접근 불가
--  - 한계: 같은 프로젝트 안이라 프로젝트가 통째로 없어지면 함께 사라짐 → docs/backup.md
--  - 되돌리기: supabase/rollback/202612240001_weekly_snapshot_down.sql

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;

create table if not exists backup.snapshots (
  id bigint generated always as identity primary key,
  taken_at timestamptz not null,
  table_name text not null,
  row_count integer not null,
  rows jsonb not null
);
create index if not exists snapshots_taken_idx on backup.snapshots (taken_at desc);
revoke all on backup.snapshots from public, anon, authenticated;

-- 한 번 찍기: 표마다 한 줄. keep_weeks 보다 오래된 회차는 지움. 반환 = 이번 회차 시각
create or replace function backup.take_snapshot(keep_weeks integer default 8)
returns timestamptz language plpgsql set search_path = '' as $$
declare
  t text;
  ts timestamptz := now();
  n integer;
  j jsonb;
begin
  foreach t in array array['families','family_members','family_invites','items','scan_usage'] loop
    execute format('select count(*)::int, coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into n, j;
    insert into backup.snapshots (taken_at, table_name, row_count, rows) values (ts, t, n, j);
  end loop;
  delete from backup.snapshots s
   where s.taken_at not in (
     select d.taken_at from (select distinct taken_at from backup.snapshots) d
      order by d.taken_at desc limit greatest(keep_weeks, 1));
  return ts;
end $$;
revoke all on function backup.take_snapshot(integer) from public, anon, authenticated;

-- 매주 실행 등록 (pg_cron 이 있는 곳만: Supabase 운영 O, 로컬 테스트 DB 는 건너뜀)
do $do$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.unschedule(jobid) from cron.job where jobname = 'daro-weekly-snapshot';
    perform cron.schedule('daro-weekly-snapshot', '20 18 * * 6', 'select backup.take_snapshot(8)');
  end if;
end $do$;
