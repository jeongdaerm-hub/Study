import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoStore, isPhotoRef, type PhotoBackend } from '@daro/app-core/logic.ts';
import { buildSample } from '../src/data/sample.ts';
import { mapPhotos } from '../src/logic/photoRefs.ts';
import { MIGRATED_MARK, openData, type MigrationIO } from '../src/logic/storageMigration.ts';
import { buildBackup, parseBackup } from '../src/logic/backup.ts';
import type { Collection, PetDb } from '../src/types.ts';

const IMG = (n: number) => `data:image/jpeg;base64,${'A'.repeat(50)}${n}`;

function memBackend(opts: { failPut?: (n: number) => boolean } = {}) {
  const m = new Map<string, string>();
  let puts = 0;
  const b: PhotoBackend = {
    put: async (id, data) => {
      puts++;
      if (opts.failPut?.(puts)) throw new Error('quota');
      m.set(id, data);
    },
    get: async (id) => m.get(id),
    delete: async (id) => {
      m.delete(id);
    },
  };
  return { m, backend: async () => b };
}

const withPhotos = (): PetDb => {
  const db = buildSample(new Date(2026, 11, 15));
  db.pets[0] = { ...db.pets[0], photo: IMG(0) };
  db.visits[0] = { ...db.visits[0], photos: [IMG(1), IMG(2)] };
  db.logs[0] = { ...db.logs[0], photos: [IMG(3), 'file:///photos/x.jpg'] };
  return db;
};

test('사진 저장소: 저장 → 참조 → 꺼내기 → 지우기', async () => {
  const { m, backend } = memBackend();
  const store = createPhotoStore(backend);
  const ref = await store.put(IMG(1));
  assert.ok(ref && isPhotoRef(ref));
  assert.equal(await store.resolve(ref!), IMG(1));
  assert.equal(await store.resolve('file:///a.jpg'), 'file:///a.jpg', '참조가 아니면 그대로');
  await store.remove([ref!, 'data:image/jpeg;base64,x']);
  assert.equal(m.size, 0);
  assert.equal(await createPhotoStore(backend).resolve(ref!), null, '지운 사진은 null');
});

test('사진 저장소: IndexedDB 가 없거나 실패하면 null (부르는 쪽이 data URI 유지)', async () => {
  assert.equal(await createPhotoStore(async () => null).put(IMG(1)), null);
  const { backend } = memBackend({ failPut: () => true });
  assert.equal(await createPhotoStore(backend).put(IMG(1)), null);
  assert.equal(await createPhotoStore(backend).put('javascript:alert(1)'), null, '이미지 data URI 만');
  assert.equal(isPhotoRef('idbphoto:../x'), false);
});

function memIO(v2: PetDb, o: { failSave?: boolean; dropOnReload?: boolean; failPut?: (n: number) => boolean } = {}) {
  const mem = memBackend({ failPut: o.failPut });
  const store = createPhotoStore(mem.backend);
  const disk: { v2: PetDb; v3?: PetDb; mark?: string } = { v2 };
  const io: MigrationIO = {
    readMark: async () => disk.mark,
    writeMark: async () => {
      disk.mark = MIGRATED_MARK;
      return true;
    },
    load: async (v) => {
      const d = v === 2 ? disk.v2 : disk.v3;
      if (!d) return { pets: [], visits: [], labs: [], vaccines: [], weights: [], logs: [], schedules: [], feeders: [] };
      return o.dropOnReload && v === 3 ? { ...d, logs: d.logs.slice(1) } : d;
    },
    saveV3: async (db) => {
      if (o.failSave) return false;
      disk.v3 = db;
      return true;
    },
    putPhoto: (u) => store.put(u),
    removePhotos: (refs) => store.remove(refs),
  };
  return { io, disk, store, mem };
}

test('v2 → v3: 사진을 옮기고 v2 원본은 그대로', async () => {
  const v2 = withPhotos();
  const { io, disk, store } = memIO(v2);
  const r = await openData(io);
  assert.equal(r.version, 3);
  assert.equal(r.moved, 4);
  assert.equal(r.kept, 0);
  assert.equal(disk.mark, MIGRATED_MARK);
  assert.ok(isPhotoRef(r.db.pets[0].photo));
  assert.ok(r.db.visits[0].photos.every(isPhotoRef));
  assert.ok(isPhotoRef(r.db.logs[0].photos[0]));
  assert.equal(r.db.logs[0].photos[1], 'file:///photos/x.jpg');
  assert.equal(disk.v2.visits[0].photos[0], IMG(1), 'v2 원본 유지');
  for (const c of Object.keys(v2) as Collection[]) assert.equal(r.db[c].length, v2[c].length, c);
  assert.equal(await store.resolve(r.db.visits[0].photos[1]), IMG(2));
  // 두 번째 실행은 v3 를 그대로 읽음
  const again = await openData(io);
  assert.equal(again.version, 3);
  assert.equal(again.moved, 0);
});

test('v2 → v3: 저장 실패·확인 실패면 v2 그대로 사용, 표시 안 함', async () => {
  for (const o of [{ failSave: true }, { dropOnReload: true }]) {
    const v2 = withPhotos();
    const { io, disk, mem } = memIO(v2, o);
    const r = await openData(io);
    assert.equal(r.version, 2);
    assert.equal(r.db, v2);
    assert.equal(disk.mark, undefined);
    assert.equal(mem.m.size, 0, '이번에 넣은 사진은 정리');
  }
});

test('v2 → v3: 사진 하나를 못 옮기면 그 사진만 data URI 로 남김', async () => {
  const { io } = memIO(withPhotos(), { failPut: (n) => n === 2 });
  const r = await openData(io);
  assert.equal(r.version, 3);
  assert.equal(r.moved, 3);
  assert.equal(r.kept, 1);
  const all = [r.db.pets[0].photo!, ...r.db.visits[0].photos, r.db.logs[0].photos[0]];
  assert.equal(all.filter((u) => u.startsWith('data:')).length, 1);
});

test('백업: 참조를 data URI 로 풀어서 넣고, 못 찾은 사진은 뺌', async () => {
  const { io, store } = memIO(withPhotos());
  const { db } = await openData(io);
  await store.remove([db.visits[0].photos[0]]); // 사진 하나가 사라진 상황
  let missing = 0;
  const inlined = await mapPhotos(db, async (u) => {
    const d = await store.resolve(u);
    if (d === null) missing++;
    return d;
  });
  assert.equal(missing, 1);
  assert.deepEqual(inlined.visits[0].photos, [IMG(2)]);
  assert.equal(inlined.pets[0].photo, IMG(0));
  const parsed = parseBackup(JSON.stringify(buildBackup(inlined)));
  assert.ok(parsed.ok);
  assert.equal(parsed.db.logs[0].photos[0], IMG(3));
  assert.equal(db.visits[0].photos.length, 2, '원본 기록은 그대로');
});
