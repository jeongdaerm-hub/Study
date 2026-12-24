-- 주간 스냅숏 테스트 (rls_test.sql 다음에 실행, 같은 DB)
\set ON_ERROR_STOP 1
reset role;
select backup.take_snapshot(2) is not null as snap1;
select count(*) = 5 as five_tables from backup.snapshots;
select (select row_count from backup.snapshots where table_name = 'items' order by taken_at desc limit 1)
     = (select count(*) from public.items) as items_count_matches;
select jsonb_array_length(rows) = row_count as rows_match from backup.snapshots where table_name = 'items' order by taken_at desc limit 1;
select pg_sleep(0.01);
select backup.take_snapshot(2) is not null as snap2;
select pg_sleep(0.01);
select backup.take_snapshot(2) is not null as snap3;
select count(distinct taken_at) = 2 as keeps_two from backup.snapshots;
-- 복원 모양 확인: 스냅숏 JSON 을 원래 표 모양으로 되살릴 수 있음
select count(*) = (select count(*) from public.items) as restore_shape
  from backup.snapshots s, jsonb_populate_recordset(null::public.items, s.rows) r
 where s.table_name = 'items' and s.taken_at = (select max(taken_at) from backup.snapshots);
-- 앱 사용자(로그인·익명)는 백업에 접근 못 함
set role authenticated;
select pg_temp.expect_error('select count(*) from backup.snapshots', 'permission denied');
select pg_temp.expect_error('select backup.take_snapshot(1)', 'permission denied');
reset role;
set role anon;
select pg_temp.expect_error('select count(*) from backup.snapshots', 'permission denied');
reset role;
