-- 자동 급식기(feeders) 기록도 가족과 함께 보기
-- 2026-12-07 이전에 family_sharing.sql 을 이미 실행했다면 이 파일도 한 번 실행 (여러 번 실행해도 안전)
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.items'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%collection%'
  loop
    execute format('alter table public.items drop constraint %I', c);
  end loop;
end $$;
alter table public.items add constraint items_collection_check
  check (collection in ('pets','visits','labs','vaccines','weights','logs','schedules','feeders'));
