-- 초대 코드: 한 코드로 여러 명 참여, 가족 인원 제한 없음, 7일 유효
-- + 코드 사용 중지(revoke_invites), 방장의 멤버 내보내기(remove_member)
-- 여러 번 실행해도 안전
alter table public.family_invites add column if not exists uses integer not null default 0;
alter table public.family_invites add column if not exists revoked boolean not null default false;

create or replace function public.create_invite()
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); fid uuid; c text;
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
begin
  select family_id into fid from public.family_members where user_id = uid;
  if fid is null then raise exception 'not_in_family'; end if;
  -- 만료·중지된 코드 정리, 쓸 수 있는 코드는 가족당 최대 5개
  delete from public.family_invites where family_id = fid and (expires_at < now() or revoked);
  if (select count(*) from public.family_invites where family_id = fid) >= 5 then raise exception 'too_many_invites'; end if;
  loop
    b := extensions.gen_random_bytes(8);
    c := '';
    for i in 0..7 loop c := c || substr(alphabet, (get_byte(b, i) % 32) + 1, 1); end loop;
    exit when not exists (select 1 from public.family_invites where code = c);
  end loop;
  insert into public.family_invites (code, family_id, created_by, expires_at) values (c, fid, uid, now() + interval '7 days');
  return c;
end $$;

create or replace function public.join_family(invite_code text, my_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); inv public.family_invites;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from public.family_members where user_id = uid) then raise exception 'already_in_family'; end if;
  select * into inv from public.family_invites where code = upper(trim(invite_code)) for update;
  if inv.code is null or inv.revoked or inv.expires_at < now() then raise exception 'invalid_invite'; end if;
  update public.family_invites set uses = uses + 1, used_by = uid, used_at = now() where code = inv.code;
  insert into public.family_members (family_id, user_id, role, display_name) values (inv.family_id, uid, 'member', trim(my_name));
  return inv.family_id;
end $$;

-- 우리 가족의 초대 코드를 모두 중지 (가족 누구나)
create or replace function public.revoke_invites()
returns integer language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); fid uuid; n integer;
begin
  select family_id into fid from public.family_members where user_id = uid;
  if fid is null then raise exception 'not_in_family'; end if;
  update public.family_invites set revoked = true where family_id = fid and not revoked and expires_at > now();
  get diagnostics n = row_count;
  return n;
end $$;

-- 방장만: 다른 멤버 내보내기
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

revoke all on function public.revoke_invites(), public.remove_member(uuid) from public, anon;
grant execute on function public.revoke_invites(), public.remove_member(uuid) to authenticated;
