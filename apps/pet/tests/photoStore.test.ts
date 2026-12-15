import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoStore, isPhotoRef, type PhotoBackend } from '@daro/app-core/logic.ts';
import { buildSample } from '../src/data/sample.ts';
import { mapPhotos } from '../src/logic/photoRefs.ts';
import { movePhotosOut, type MigrationIO } from '../src/logic/storageMigration.ts';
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

function memIO(o: { failSave?: Collection[]; failPut?: (n: number) => boolean } = {}) {
  const mem = memBackend({ failPut: o.failPut });
  const store = createPhotoStore(mem.backend);
  const saved = new Map<Collection, unknown[]>();
  const io: MigrationIO = {
    save: async (c, list) => {
      if (o.failSave?.includes(c)) return false;
      saved.set(c, list);
      return true;
    },
    putPhoto: (u) => store.put(u),
    removePhotos: (refs) => store.remove(refs),
  };
  return { io, saved, store, mem };
}

test('사진 옮기기: data URI → 참조, 사진 있는 목록만 저장', async () => {
  const db = withPhotos();
  const { io, saved, store } = memIO();
  const r = await movePhotosOut(db, io);
  assert.equal(r.moved, 4);
  assert.equal(r.kept, 0);
  assert.deepEqual([...saved.keys()].sort(), ['logs', 'pets', 'visits']);
  assert.ok(isPhotoRef(r.db.pets[0].photo));
  assert.ok(r.db.visits[0].photos.every(isPhotoRef));
  assert.ok(isPhotoRef(r.db.logs[0].photos[0]));
  assert.equal(r.db.logs[0].photos[1], 'file:///photos/x.jpg');
  for (const c of Object.keys(db) as Collection[]) assert.equal(r.db[c].length, db[c].length, c);
  assert.equal(r.db.weights, db.weights, '사진 없는 목록은 그대로');
  assert.equal(await store.resolve(r.db.visits[0].photos[1]), IMG(2));
  assert.equal(db.visits[0].photos[0], IMG(1), '원본 객체는 바꾸지 않음');
  // 다시 열면 옮길 것이 없어 저장하지 않음
  const { io: io2, saved: saved2 } = memIO();
  const again = await movePhotosOut(r.db, io2);
  assert.equal(again.moved, 0);
  assert.equal(saved2.size, 0);
});

test('사진 옮기기: 저장에 실패한 목록은 원래대로, 넣은 사진은 정리', async () => {
  const db = withPhotos();
  const { io, mem } = memIO({ failSave: ['visits'] });
  const r = await movePhotosOut(db, io);
  assert.equal(r.db.visits, db.visits);
  assert.equal(r.db.visits[0].photos[0], IMG(1));
  assert.ok(isPhotoRef(r.db.pets[0].photo));
  assert.equal(r.moved, 2);
  assert.equal(r.kept, 2);
  assert.equal(mem.m.size, 2, 'visits 사진 2장은 정리, pets·logs 2장만 남음');
});

test('사진 옮기기: 사진 하나를 못 옮기면 그 사진만 data URI 로 남김', async () => {
  const { io } = memIO({ failPut: (n) => n === 2 });
  const r = await movePhotosOut(withPhotos(), io);
  assert.equal(r.moved, 3);
  assert.equal(r.kept, 1);
  const all = [r.db.pets[0].photo!, ...r.db.visits[0].photos, r.db.logs[0].photos[0]];
  assert.equal(all.filter((u) => u.startsWith('data:')).length, 1);
});

test('백업: 참조를 data URI 로 풀어서 넣고, 못 찾은 사진은 뺌', async () => {
  const { io, store } = memIO();
  const { db } = await movePhotosOut(withPhotos(), io);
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
