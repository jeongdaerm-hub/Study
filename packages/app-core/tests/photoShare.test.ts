import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blobToDataUri, createPhotoSharer, createPhotoStore, dataUriToBlob, type PhotoBackend, type PhotoShareDeps } from '../logic.ts';

const IMG = (n: string) => `data:image/jpeg;base64,${Buffer.from(`jpeg-${n}`).toString('base64')}`;
const FAM = '0b6f2c1e-1111-4222-8333-444455556666';

function setup(opts: { local?: Record<string, string>; noBucket?: boolean; failUpload?: string } = {}) {
  const kvStore = new Map<string, string>();
  const cloud = new Map<string, string>();
  const removed: string[] = [];
  let fam: string | null = FAM;
  const deps: PhotoShareDeps = {
    familyId: () => fam,
    local: async (id) => opts.local?.[id] ?? null,
    upload: async (id, data) => {
      if (opts.noBucket) return 'no_bucket';
      if (opts.failUpload === id) throw new Error('network');
      cloud.set(id, data);
      return 'ok';
    },
    remove: async (id) => {
      removed.push(id);
      cloud.delete(id);
    },
    kv: { get: async (k) => kvStore.get(k) ?? null, set: async (k, v) => void kvStore.set(k, v) },
    key: 'pet:family-photos:v1',
  };
  return { deps, cloud, removed, kvStore, setFamily: (f: string | null) => (fam = f) };
}

test('가족 없으면 아무것도 안 함', async () => {
  const s = setup({ local: { a: IMG('a') } });
  s.setFamily(null);
  const r = await createPhotoSharer(s.deps).run(['a']);
  assert.equal(r.state, 'off');
  assert.equal(s.cloud.size, 0);
});

test('이 폰에 있는 사진만 한 번씩 올림, 없는 사진은 missing', async () => {
  const s = setup({ local: { a: IMG('a'), b: IMG('b') } });
  const sharer = createPhotoSharer(s.deps);
  const r1 = await sharer.run(['a', 'b', 'c', 'a', '../bad']);
  assert.deepEqual([r1.state, r1.uploaded, r1.missing], ['ok', 2, 1]);
  const r2 = await sharer.run(['a', 'b', 'c']);
  assert.equal(r2.uploaded, 0); // 이미 올린 사진은 다시 안 올림
});

test('보관함이 아직 없으면 멈추고 알림 (사진은 이 폰에만)', async () => {
  const s = setup({ local: { a: IMG('a') }, noBucket: true });
  const r = await createPhotoSharer(s.deps).run(['a']);
  assert.equal(r.state, 'no_bucket');
  assert.equal(s.cloud.size, 0);
});

test('기록·사진을 지우면 내가 올린 사진은 보관함에서도 지움, 받은 사진은 올린 폰이 지움', async () => {
  const s = setup({ local: { a: IMG('a'), b: IMG('b') } });
  const sharer = createPhotoSharer(s.deps);
  await sharer.run(['a', 'b']);
  await sharer.markKnown('x'); // 가족에게서 받은 사진
  const r = await sharer.run(['b']);
  assert.equal(r.removed, 1);
  assert.deepEqual(s.removed, ['a']);
  assert.deepEqual([...s.cloud.keys()], ['b']);
});

test('받은 사진은 다시 올리지 않음', async () => {
  const s = setup({ local: { x: IMG('x') } });
  const sharer = createPhotoSharer(s.deps);
  await sharer.markKnown('x');
  const r = await sharer.run(['x']);
  assert.equal(r.uploaded, 0);
});

test('올리다 실패하면 error, 성공한 것은 기억 → 다음에 나머지만', async () => {
  const s = setup({ local: { a: IMG('a'), b: IMG('b') }, failUpload: 'b' });
  const sharer = createPhotoSharer(s.deps);
  const r = await sharer.run(['a', 'b']);
  assert.deepEqual([r.state, r.uploaded], ['error', 1]);
  const again = createPhotoSharer({ ...s.deps, upload: async (id, d) => (s.cloud.set(id, d), 'ok') });
  const r2 = await again.run(['a', 'b']);
  assert.equal(r2.uploaded, 1);
});

test('가족이 바뀌면 처음부터 (다른 가족 보관함에 다시 올림)', async () => {
  const s = setup({ local: { a: IMG('a') } });
  const sharer = createPhotoSharer(s.deps);
  await sharer.run(['a']);
  s.setFamily('9b6f2c1e-1111-4222-8333-444455556666');
  assert.equal((await sharer.run(['a'])).uploaded, 1);
});

test('data URI ↔ Blob 왕복, JPEG 아니면 받지 않음', async () => {
  const uri = IMG('round');
  const blob = dataUriToBlob(uri);
  assert.equal(blob.type, 'image/jpeg');
  assert.equal(await blobToDataUri(blob), uri);
  assert.equal(await blobToDataUri(new Blob(['<svg/>'], { type: 'image/svg+xml' })), null);
});

function mem() {
  const m = new Map<string, string>();
  const b: PhotoBackend = { put: async (id, d) => void m.set(id, d), get: async (id) => m.get(id), delete: async (id) => void m.delete(id) };
  return { m, backend: async () => b };
}

test('이 폰에 없는 사진은 보관함에서 받아 같은 아이디로 저장, 못 받으면 잠시 다시 안 물음', async () => {
  const { m, backend } = mem();
  let t = 0;
  const store = createPhotoStore(backend, () => t);
  let calls = 0;
  store.setFallback(async (id) => (calls++, id === 'have' ? IMG('have') : null));
  assert.equal(await store.resolve('idbphoto:have'), IMG('have'));
  assert.equal(m.get('have'), IMG('have'));
  assert.equal(await store.local('idbphoto:have'), IMG('have'));
  assert.equal(await store.resolve('idbphoto:none'), null);
  assert.equal(await store.resolve('idbphoto:none'), null);
  assert.equal(calls, 2); // 못 받은 사진은 2분 동안 다시 묻지 않음
  t += 3 * 60_000;
  await store.resolve('idbphoto:none');
  assert.equal(calls, 3);
  // 동시에 여러 번 그려도 한 번만 받음
  const [a, b] = await Promise.all([store.resolve('idbphoto:p'), store.resolve('idbphoto:p')]);
  assert.equal(a, b);
  assert.equal(calls, 4);
  // 받아 온 값이 사진이 아니면 쓰지 않음
  store.setFallback(async () => 'javascript:alert(1)');
  assert.equal(await store.resolve('idbphoto:evil'), null);
  store.setFallback(null);
  assert.equal(await store.local('idbphoto:nothing'), null);
});
