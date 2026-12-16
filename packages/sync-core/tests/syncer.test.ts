import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Syncer, type KeyValue } from '../src/syncer.ts';
import { diffList, initialUpload, mergeLocal, type RemoteChange, type Row } from '../src/engine.ts';

/** 실제 SQL(upsert_item, join_family …)과 같은 규칙의 가짜 Supabase */
function fakeServer() {
  const users = new Map<string, string>(); // token → userId
  const members = new Map<string, { family: string; name: string; role: string }>();
  const families = new Map<string, string>();
  const invites = new Map<string, { family: string; revoked: boolean }>();
  const items = new Map<string, { family_id: string; collection: string; id: string; data: unknown; deleted: boolean; rev: number; seq: number }>();
  let seq = 0;
  let n = 0;
  let offline = false;
  let batchEnabled = true;
  let batchCalls = 0;
  const fetch = async (url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<Response> => {
    if (offline) throw new TypeError('Network request failed');
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : {};
    const uid = users.get((init.headers.Authorization ?? '').replace('Bearer ', ''));
    const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
    const err = (status: number, message: string) => new Response(JSON.stringify({ message }), { status });
    const p = u.pathname;
    if (p === '/auth/v1/otp') return ok({});
    if (p === '/auth/v1/signup') {
      const token = `t${++n}`;
      const id = `anon-${n}`;
      users.set(token, id);
      return ok({ access_token: token, refresh_token: 'r', expires_in: 3600, user: { id, email: '', is_anonymous: true } });
    }
    if (p === '/auth/v1/verify') {
      if (body.token !== '123456') return err(403, 'Token has expired or is invalid');
      const token = `t${++n}`;
      users.set(token, `user-${body.email}`);
      return ok({ access_token: token, refresh_token: 'r', expires_in: 3600, user: { id: `user-${body.email}`, email: body.email } });
    }
    if (!uid) return err(401, 'JWT expired');
    const me = members.get(uid);
    if (p === '/rest/v1/rpc/create_family') {
      if (me) return err(400, 'already_in_family');
      const id = `fam${++n}`;
      families.set(id, body.family_name);
      members.set(uid, { family: id, name: body.my_name, role: 'owner' });
      return ok(id);
    }
    if (p === '/rest/v1/rpc/create_invite') {
      if (!me) return err(400, 'not_in_family');
      const code = `CODE${++n}XYZ`.slice(0, 8);
      invites.set(code, { family: me.family, revoked: false });
      return ok(code);
    }
    if (p === '/rest/v1/rpc/join_family') {
      const inv = invites.get(String(body.invite_code).toUpperCase());
      if (!inv || inv.revoked) return err(400, 'invalid_invite');
      members.set(uid, { family: inv.family, name: body.my_name, role: 'member' });
      return ok(inv.family);
    }
    if (p === '/rest/v1/rpc/upsert_item') {
      if (!me) return err(400, 'not_in_family');
      const k = `${me.family}|${body.p_collection}|${body.p_id}`;
      const cur = items.get(k);
      if (!cur) {
        if (body.p_deleted) return ok([{ status: 'ok', rev: 0, seq: 0, data: null, deleted: true }]);
        const row = { family_id: me.family, collection: body.p_collection, id: body.p_id, data: body.p_data, deleted: false, rev: 1, seq: ++seq };
        items.set(k, row);
        return ok([{ status: 'ok', ...row }]);
      }
      if (cur.rev !== body.p_base_rev) return ok([{ status: 'conflict', ...cur }]);
      Object.assign(cur, { data: body.p_data ?? cur.data, deleted: body.p_deleted, rev: cur.rev + 1, seq: ++seq });
      return ok([{ status: 'ok', ...cur }]);
    }
    if (p === '/rest/v1/rpc/revoke_invites') {
      let n2 = 0;
      for (const inv of invites.values()) if (inv.family === me?.family && !inv.revoked) (inv.revoked = true), n2++;
      return ok(n2);
    }
    if (p === '/rest/v1/rpc/remove_member') {
      if (me?.role !== 'owner') return err(400, 'owner_only');
      members.delete(body.target);
      return ok(null);
    }
    if (p === '/rest/v1/rpc/upsert_items') {
      if (!batchEnabled) return err(404, 'Could not find the function public.upsert_items');
      if (!me) return err(400, 'not_in_family');
      batchCalls++;
      const out = [];
      for (const it of body.p_items) {
        const res: Response = await fetch(url.replace('upsert_items', 'upsert_item'), {
          ...init,
          body: JSON.stringify({ p_collection: it.collection, p_id: it.id, p_data: it.data, p_deleted: it.deleted, p_base_rev: it.base_rev }),
        });
        const [r] = (await res.json()) as Record<string, unknown>[];
        out.push({ collection: it.collection, id: it.id, ...r });
      }
      return ok(out);
    }
    if (p === '/rest/v1/families') return ok(me ? [{ id: me.family, name: families.get(me.family) }] : []);
    if (p === '/rest/v1/family_members') return ok([...members].filter(([, m]) => m.family === me?.family).map(([id, m]) => ({ user_id: id, display_name: m.name, role: m.role })));
    if (p === '/rest/v1/items') {
      const after = Number(u.searchParams.get('seq')!.replace('gt.', ''));
      return ok([...items.values()].filter((r) => me && r.family_id === me.family && r.seq > after).sort((a, b) => a.seq - b.seq));
    }
    return err(404, 'not found');
  };
  return { fetch, setOffline: (v: boolean) => (offline = v), items, setBatch: (v: boolean) => (batchEnabled = v), batchCalls: () => batchCalls };
}

/** 폰 한 대: 기기 저장소 + 앱 데이터(logs, pets) + Syncer */
function phone(server: ReturnType<typeof fakeServer>, data: Record<string, Row[]>, opts: { whenReady?: () => Promise<void> } = {}) {
  const store = new Map<string, string>();
  const kv: KeyValue = { get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v), remove: async (k) => void store.delete(k) };
  const db: Record<string, Row[]> = { pets: [], logs: [], ...data };
  const syncer = new Syncer({
    config: { url: 'https://abcdefghijklmnopqrst.supabase.co', anonKey: 'anon' },
    kv,
    namespace: 'pet',
    snapshot: () => initialUpload(db),
    whenReady: opts.whenReady,
    applyRemote: async (changes: RemoteChange[]) => {
      for (const c of changes) {
        const list = db[c.collection] ?? [];
        const local = list.find((x) => x.id === c.id);
        db[c.collection] = c.data === null ? list.filter((x) => x.id !== c.id) : [mergeLocal(c.data, local, { photos: [] }) as Row, ...list.filter((x) => x.id !== c.id)];
      }
    },
  });
  /** 앱에서 저장하는 것처럼: 목록 교체 + 변경 기록 */
  const save = async (c: string, list: Row[]) => {
    const prev = db[c];
    db[c] = list;
    await syncer.record(diffList(c, prev, list));
  };
  return { db, syncer, save, kv };
}

test('나와 다래가 같은 기록을 봄: 가족 만들기 → 초대 → 합치기 → 수정·삭제·충돌·오프라인', async () => {
  const server = fakeServer();
  (globalThis as { fetch: unknown }).fetch = server.fetch;

  const me = phone(server, { pets: [{ id: 'daro', name: '다로', photo: 'file:///me.jpg' }], logs: [{ id: 'l1', memo: '아침밥', photos: ['file:///a.jpg'] }] });
  const darae = phone(server, { logs: [{ id: 'l2', memo: '산책', photos: [] }] });

  // 나: 로그인 → 가족 만들기 (내 기록이 서버로)
  await me.syncer.init();
  await me.syncer.verifyCode('me@x.com', '123456');
  await assert.rejects(darae.syncer.verifyCode('d@x.com', '000000'), /인증 코드/);
  await me.syncer.createFamily('다로네', '나');
  assert.equal(me.syncer.status.pending, 0);
  assert.equal(server.items.size, 2);
  // 사진 경로는 서버로 가지 않음
  assert.equal([...server.items.values()].some((r) => JSON.stringify(r.data).includes('file://')), false);

  // 다래: 초대 코드로 참여 → 서로의 기록이 합쳐짐
  const code = await me.syncer.createInvite();
  await darae.syncer.init();
  await darae.syncer.verifyCode('d@x.com', '123456');
  await darae.syncer.joinFamily(code.toLowerCase(), '다래');
  // 같은 코드로 여러 명 참여 가능 → 방장이 내보내기 → 코드 중지 후엔 참여 불가
  const third = phone(server, {});
  await third.syncer.verifyCode('s@x.com', '123456');
  await third.syncer.joinFamily(code, '셋째');
  assert.equal((await me.syncer.refreshFamily())?.members.length, 3);
  await assert.rejects(third.syncer.removeMember('user-me@x.com'), /방장만/);
  await me.syncer.removeMember('user-s@x.com');
  assert.equal(me.syncer.status.family?.members.length, 2);
  assert.equal(await me.syncer.revokeInvites(), 1);
  const fourth = phone(server, {});
  await fourth.syncer.init();
  await assert.rejects(fourth.syncer.joinFamily(code, '넷째'), /사용이 중지됐거나/);
  await me.syncer.sync();
  const ids = (db: Record<string, Row[]>) => db.logs.map((x) => x.id).sort().join(',');
  assert.equal(ids(me.db), 'l1,l2');
  assert.equal(ids(darae.db), 'l1,l2');
  assert.equal(darae.db.pets[0].name, '다로');
  assert.deepEqual(darae.db.pets[0].photo, undefined, '내 사진 경로는 다래 폰에 없음');
  assert.deepEqual(me.db.logs.find((x) => x.id === 'l1')!.photos, ['file:///a.jpg'], '내 사진은 그대로');
  const fam = await me.syncer.refreshFamily();
  assert.deepEqual(fam?.members.map((m) => `${m.name}:${m.role}`), ['나:owner', '다래:member']);

  // 다래가 수정 → 나에게 보임 (내 사진은 유지)
  await darae.save('logs', darae.db.logs.map((x) => (x.id === 'l1' ? { ...x, memo: '아침밥 50g' } : x)));
  await darae.syncer.sync();
  await me.syncer.sync();
  assert.equal(me.db.logs.find((x) => x.id === 'l1')!.memo, '아침밥 50g');
  assert.deepEqual(me.db.logs.find((x) => x.id === 'l1')!.photos, ['file:///a.jpg']);

  // 동시에 같은 기록 수정 → 먼저 저장한 다래 값 유지, 나는 '충돌' 알림
  await darae.save('logs', darae.db.logs.map((x) => (x.id === 'l2' ? { ...x, memo: '산책 30분' } : x)));
  await me.save('logs', me.db.logs.map((x) => (x.id === 'l2' ? { ...x, memo: '산책 1시간' } : x)));
  await darae.syncer.sync();
  await me.syncer.sync();
  assert.equal(me.db.logs.find((x) => x.id === 'l2')!.memo, '산책 30분');
  assert.equal(me.syncer.status.conflicts, 1);

  // 오프라인에서 삭제 → 보낼 목록에 남음 → 연결되면 전송 → 다래 폰에서도 삭제
  server.setOffline(true);
  await me.save('logs', me.db.logs.filter((x) => x.id !== 'l1'));
  await me.syncer.sync();
  assert.match(me.syncer.status.error ?? '', /인터넷/);
  assert.equal(me.syncer.status.pending, 1);
  server.setOffline(false);
  await me.syncer.sync();
  assert.equal(me.syncer.status.pending, 0);
  assert.equal(me.syncer.status.error, null);
  await darae.syncer.sync();
  assert.equal(ids(darae.db), 'l2');

  // 앱을 다시 켜도(새 Syncer) 로그인·순번 유지, 받은 것을 또 받지 않음
  const before = JSON.stringify(darae.db);
  await darae.syncer.init();
  await darae.syncer.sync();
  assert.equal(JSON.stringify(darae.db), before);
});

test('이메일 없이: 가족 만들기·초대 코드 참여만으로 같은 기록', async () => {
  const server = fakeServer();
  (globalThis as { fetch: unknown }).fetch = server.fetch;
  const me = phone(server, { pets: [{ id: 'daro', name: '다로' }] });
  const darae = phone(server, {});
  await me.syncer.init();
  await me.syncer.createFamily('다로네', '나'); // 로그인 없이 바로
  assert.ok(me.syncer.status.session, '이메일 없는 계정이 자동으로 생김');
  const code = await me.syncer.createInvite();
  await darae.syncer.init();
  await darae.syncer.joinFamily(code, '다래');
  assert.equal(darae.db.pets[0]?.name, '다로');
  // 앱을 다시 켜도 같은 계정 유지
  await darae.syncer.init();
  await darae.syncer.sync();
  assert.equal(darae.syncer.status.family?.members.length, 2);
});

test('처음 합칠 때 여러 기록을 묶어서 보냄 (서버에 없으면 하나씩)', async () => {
  for (const batch of [true, false]) {
    const server = fakeServer();
    server.setBatch(batch);
    (globalThis as { fetch: unknown }).fetch = server.fetch;
    const logs = Array.from({ length: 120 }, (_, i) => ({ id: `l${i}`, memo: String(i), photos: [] }));
    const me = phone(server, { logs });
    await me.syncer.init();
    await me.syncer.createFamily('다로네', '나');
    assert.equal(me.syncer.status.pending, 0);
    assert.equal(server.items.size, 120);
    assert.equal(server.batchCalls(), batch ? 3 : 0, batch ? '50+50+20' : '하나씩');
  }
});

test('앱이 저장된 기록을 다 읽기 전에는 받은 기록을 반영하지 않고 기다림', async () => {
  const server = fakeServer();
  (globalThis as { fetch: unknown }).fetch = server.fetch;
  const me = phone(server, { logs: [{ id: 'l1', memo: '아침밥', photos: [] }] });
  await me.syncer.init();
  await me.syncer.verifyCode('me@x.com', '123456');
  await me.syncer.createFamily('다로네', '나');
  const code = await me.syncer.createInvite();

  // 다래 폰: 앱 기록을 아직 읽는 중 (문이 닫혀 있음)
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  let applied = 0;
  const darae = phone(server, { logs: [{ id: 'l2', memo: '산책', photos: [] }] }, { whenReady: () => gate });
  const orig = (darae.syncer as unknown as { opts: { applyRemote: (c: RemoteChange[]) => Promise<void> } }).opts;
  const apply = orig.applyRemote;
  orig.applyRemote = async (c) => {
    applied += c.length;
    await apply(c);
  };
  await darae.syncer.verifyCode('d@x.com', '123456');
  const joining = darae.syncer.joinFamily(code, '다래');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(applied, 0, '로드 전에는 반영 안 함');
  assert.equal(server.items.size, 1, '로드 전에는 이 폰 기록(snapshot)도 안 보냄');
  open();
  await joining;
  assert.equal(server.items.size, 2, '로드 뒤 이 폰 기록이 합쳐짐');
  assert.equal(darae.db.logs.map((x) => x.id).sort().join(','), 'l1,l2');
});

test('가족 기록 다시 받기: 폰에서 잃어버린 기록을 채우고, 삭제는 보내지 않음', async () => {
  const server = fakeServer();
  (globalThis as { fetch: unknown }).fetch = server.fetch;
  const me = phone(server, { logs: [{ id: 'l1', memo: '아침밥', photos: [] }, { id: 'l2', memo: '산책', photos: ['file:///b.jpg'] }] });
  await me.syncer.init();
  await me.syncer.verifyCode('me@x.com', '123456');
  await me.syncer.createFamily('다로네', '나');
  await me.syncer.sync();

  // 예전 문제 재현: 받은 것으로 표시됐지만 폰 목록에서 빠짐 (변경 기록 없이)
  me.db.logs = me.db.logs.filter((x) => x.id !== 'l1');
  await me.syncer.sync();
  assert.equal(me.db.logs.some((x) => x.id === 'l1'), false, '보통 동기화로는 다시 안 옴');

  // 보낼 기록이 남아 있으면 그것부터 보내고 받음
  await me.save('logs', me.db.logs.map((x) => (x.id === 'l2' ? { ...x, memo: '산책 1시간' } : x)));
  assert.equal(await me.syncer.refetchAll(), true);
  assert.equal(me.syncer.status.pending, 0);
  assert.equal(me.db.logs.map((x) => x.id).sort().join(','), 'l1,l2', '빠진 기록이 돌아옴');
  assert.equal(me.db.logs.find((x) => x.id === 'l2')!.memo, '산책 1시간', '방금 고친 내용 유지');
  assert.deepEqual(me.db.logs.find((x) => x.id === 'l2')!.photos, ['file:///b.jpg'], '내 사진 유지');
  assert.equal([...server.items.values()].filter((r) => r.deleted).length, 0, '서버에 삭제 안 보냄');

  // 업데이트 뒤 한 번만 자동
  assert.equal(await me.syncer.refetchOnce('t1'), true);
  assert.equal(await me.syncer.refetchOnce('t1'), false);

  // 인터넷이 없으면 끝나지 않은 것으로 남아 다음에 다시 시도
  server.setOffline(true);
  assert.equal(await me.syncer.refetchOnce('t2'), false);
  server.setOffline(false);
  assert.equal(await me.syncer.refetchOnce('t2'), true);
});

test('가족이 없는 폰은 다시 받을 것이 없어서 한 번 표시만 함', async () => {
  const server = fakeServer();
  (globalThis as { fetch: unknown }).fetch = server.fetch;
  const solo = phone(server, { logs: [{ id: 'l1', memo: '아침밥', photos: [] }] });
  await solo.syncer.init();
  assert.equal(await solo.syncer.refetchAll(), false);
  assert.equal(await solo.syncer.refetchOnce('t1'), true);
  assert.equal(await solo.syncer.refetchOnce('t1'), false);
  assert.equal(solo.db.logs.length, 1);
});
