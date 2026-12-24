-- 주간 스냅숏 되돌리기 (스냅숏 데이터도 함께 지워짐. 필요하면 먼저 내보내기)
do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'daro-weekly-snapshot';
  end if;
end $do$;
drop schema if exists backup cascade;
