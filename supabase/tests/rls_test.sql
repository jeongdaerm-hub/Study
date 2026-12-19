-- 가족 공유 권한 테스트 (로컬 Postgres). 실패하면 ERROR 로 중단
\set ON_ERROR_STOP 1
insert into auth.users values
  ('11111111-1111-1111-1111-111111111111'),  -- 나
  ('22222222-2222-2222-2222-222222222222'),  -- 다래
  ('33333333-3333-3333-3333-333333333333');  -- 남

create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', u, false), set_config('role', 'authenticated', false);
$$;
create function pg_temp.expect_error(q text, msg text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'EXPECTED ERROR (%), got success: %', msg, q;
exception when others then
  if sqlerrm like 'EXPECTED ERROR%' then raise; end if;
  if sqlerrm not like '%' || msg || '%' then raise exception 'wrong error for %: % (wanted %)', q, sqlerrm, msg; end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to authenticated, anon;

-- 1) 나: 가족 만들기 + 기록 쓰기
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_family('다로네', '나') is not null as created;
select pg_temp.expect_error($q$select public.create_family('또', '나')$q$, 'already_in_family');
select status = 'ok' and rev = 1 as first_write from public.upsert_item('pets', 'p1', '{"name":"다로"}', false, 0);
select status = 'ok' and rev = 2 as second_write from public.upsert_item('pets', 'p1', '{"name":"다로!"}', false, 1);
select status = 'conflict' and rev = 2 and data->>'name' = '다로!' as stale_write_conflicts
  from public.upsert_item('pets', 'p1', '{"name":"옛값"}', false, 1);
select pg_temp.expect_error($q$select * from public.upsert_item('secrets', 'x', '{}', false, 0)$q$, 'check');
select status = 'ok' as feeders_allowed from public.upsert_item('feeders', 'f1', '{"name":"급식기"}', false, 0);
-- 여러 개 한 번에: 새 항목 2개 + 버전이 맞지 않는 항목 1개(충돌)
select string_agg(id || ':' || status, ',' order by id) = 'b1:ok,b2:ok,p1:conflict' as batch_upsert
  from public.upsert_items('[{"collection":"logs","id":"b1","data":{"n":1}},{"collection":"logs","id":"b2","data":{"n":2}},{"collection":"pets","id":"p1","data":{"name":"x"},"base_rev":1}]');
select pg_temp.expect_error($q$select * from public.upsert_items('{"not":"array"}')$q$, 'bad_batch');
-- 직접 쓰기 금지 (RPC 로만)
select pg_temp.expect_error($q$insert into public.items (family_id, collection, id, seq) values (public.my_family_id(), 'pets', 'p9', 1)$q$, 'permission denied');
select pg_temp.expect_error($q$update public.items set data = '{}'$q$, 'permission denied');
select pg_temp.expect_error($q$delete from public.items$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.family_invites$q$, 'permission denied');
select public.create_invite() as code \gset
select :'code' ~ '^[A-HJ-NP-Z2-9]{8}$' as code_format;

-- 1-1) 로그인 안 한 사용자(anon): 함수·표 모두 사용 불가
reset role;
select (set_config('request.jwt.claim.sub', '', false) || set_config('role', 'anon', false)) = 'anon' as anon_mode;
select pg_temp.expect_error($q$select public.create_invite()$q$, 'permission denied');
select pg_temp.expect_error($q$select * from public.items$q$, 'permission denied');
reset role;

-- 2) 남(가족 아님): 아무것도 못 봄, 못 씀
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select count(*) = 0 as stranger_sees_no_items from public.items;
select count(*) = 0 as stranger_sees_no_family from public.families;
select count(*) = 0 as stranger_sees_no_members from public.family_members;
select pg_temp.expect_error($q$select * from public.upsert_item('pets', 'p1', '{}', false, 2)$q$, 'not_in_family');
select pg_temp.expect_error($q$select public.join_family('AAAAAAAA', '남')$q$, 'invalid_invite');

-- 3) 다래: 초대 코드로 합류 → 같은 기록 봄, 함께 씀
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.join_family(lower(:'code'), '다래') is not null as joined;
select count(*) = 1 and min(data->>'name') = '다로!' as darae_sees_pet from public.items where collection = 'pets';
select status = 'ok' and rev = 3 as darae_edits from public.upsert_item('pets', 'p1', '{"name":"다로♥"}', false, 2);
select status = 'ok' as darae_deletes from public.upsert_item('logs', 'l1', '{"kind":"meal"}', false, 0);
select status = 'ok' and deleted as tombstone from public.upsert_item('logs', 'l1', null, true, 1);
select count(*) = 2 as two_members from public.family_members;

-- 4) 같은 코드로 여러 명 참여 (인원 제한 없음) → 방장이 내보내기, 코드 중지 후엔 참여 불가
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.join_family(:'code', '셋째') is not null as same_code_reused;
select count(*) = 3 as three_members from public.family_members;
select pg_temp.expect_error($q$select public.remove_member('22222222-2222-2222-2222-222222222222')$q$, 'owner_only');
select public.revoke_invites() >= 1 as revoked;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($q$select public.remove_member('11111111-1111-1111-1111-111111111111')$q$, 'cannot_remove_self');
select public.remove_member('33333333-3333-3333-3333-333333333333')::text = '' as owner_removed_member;
select count(*) = 2 as two_members_again from public.family_members;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format($q$select public.join_family(%L, '셋째')$q$, :'code'), 'invalid_invite');
select count(*) = 0 as removed_sees_nothing from public.items;

-- 4-1) 내보내면 그 가족의 초대 코드가 모두 중지됨 (내보낸 사람이 옛 코드·자기가 만든 코드로 다시 못 들어옴)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_invite() as code2 \gset
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.join_family(:'code2', '셋째') is not null as rejoined_with_new_code;
select public.create_invite() as code3 \gset
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.remove_member('33333333-3333-3333-3333-333333333333')::text = '' as removed_again;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format($q$select public.join_family(%L, '셋째')$q$, :'code2'), 'invalid_invite');
select pg_temp.expect_error(format($q$select public.join_family(%L, '셋째')$q$, :'code3'), 'invalid_invite');
select count(*) = 0 as removed_again_sees_nothing from public.items;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_invite() ~ '^[A-HJ-NP-Z2-9]{8}$' as owner_can_make_new_code;
select public.revoke_invites() = 1 as cleanup_new_code;

-- 5) 나: 다래가 바꾼 값과 seq 순서 확인 → 나가기 → 다래가 방장
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select data->>'name' = '다로♥' as sees_darae_edit from public.items where id = 'p1';
select (select seq from public.items where id = 'l1') > (select seq from public.items where id = 'p1') as seq_increases;
select public.leave_family();
select count(*) = 0 as left_sees_nothing from public.items;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select role = 'owner' as darae_now_owner from public.family_members where user_id = '22222222-2222-2222-2222-222222222222';
-- 5-1) 가족 사진 보관함: 같은 가족만 읽고 쓰고 지움, 경로는 <가족 id>/<사진 id>.jpg 만
reset role;
select (select public from storage.buckets where id = 'family-photos') = false as photo_bucket_private;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.my_family_id()::text as fid \gset
insert into storage.objects (bucket_id, name) values ('family-photos', :'fid' || '/ph1.jpg'), ('family-photos', :'fid' || '/ph2.jpg');
select count(*) = 2 as family_sees_photos from storage.objects;
select pg_temp.expect_error(format($q$insert into storage.objects (bucket_id, name) values ('family-photos', %L)$q$, :'fid' || '/../x.jpg'), 'row-level security');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('family-photos', '0b6f2c1e-1111-4222-8333-444455556666/x.jpg')$q$, 'row-level security');
select pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('family-photos', 'not-a-uuid/x.jpg')$q$, 'row-level security');
select pg_temp.expect_error(format($q$insert into storage.objects (bucket_id, name) values ('family-photos', %L)$q$, :'fid' || '/x.png'), 'row-level security');
delete from storage.objects where name = :'fid' || '/ph2.jpg';
select count(*) = 1 as family_deletes_photo from storage.objects;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select count(*) = 0 as left_member_sees_no_photos from storage.objects;
select pg_temp.expect_error(format($q$insert into storage.objects (bucket_id, name) values ('family-photos', %L)$q$, :'fid' || '/ph3.jpg'), 'row-level security');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select count(*) = 0 as stranger_sees_no_photos from storage.objects;
with d as (delete from storage.objects returning 1) select count(*) = 0 as stranger_cannot_delete from d;
reset role;
select (set_config('request.jwt.claim.sub', '', false) || set_config('role', 'anon', false)) = 'anon' as anon_mode_photos;
select count(*) = 0 as anon_sees_no_photos from storage.objects;
reset role;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select count(*) = 1 as family_still_has_photo from storage.objects;
-- 6) 마지막 사람이 나가면 가족·기록 삭제
select public.leave_family();
reset role;
select count(*) = 0 as family_removed from public.families;
select count(*) = 0 as items_removed from public.items;

-- 7) 사진 인식 하루 사용량: 한 사람 30회, 전체 300회. 사용량 표는 직접 못 봄
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select count(*) filter (where q = 'ok') = 30 and count(*) filter (where q = 'user_limit') = 1 as per_user_limit
  from (select public.take_scan_quota() as q from generate_series(1, 31)) x;
select pg_temp.expect_error($q$select * from public.scan_usage$q$, 'permission denied');
select pg_temp.expect_error($q$insert into public.scan_usage values (current_date, '22222222-2222-2222-2222-222222222222', 0)$q$, 'permission denied');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.take_scan_quota() = 'ok' as other_user_still_ok;
reset role;
select (set_config('request.jwt.claim.sub', '', false) || set_config('role', 'anon', false)) = 'anon' as anon_mode_scan;
select pg_temp.expect_error($q$select public.take_scan_quota()$q$, 'permission denied');
reset role;
-- 전체 한도: 사람 10명이 30회씩 = 300 → 그다음은 누구든 global_limit
insert into auth.users select ('44444444-4444-4444-4444-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 9) i;
do $$ declare i int; j int; begin
  for i in 1..9 loop
    perform set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-' || lpad(i::text, 12, '0'), false);
    for j in 1..30 loop perform public.take_scan_quota(); end loop;
  end loop;
end $$;
select sum(count) = 300 as total_300 from public.scan_usage;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.take_scan_quota() = 'global_limit' as global_limit;
reset role;
select sum(count) = 300 as limit_not_exceeded from public.scan_usage;
