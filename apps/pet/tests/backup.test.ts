import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSample } from '../src/data/sample.ts';
import {
  BACKUP_COLLECTIONS, BACKUP_VERSION, backupFileName, buildBackup, emptyDb, mergeRestore, parseBackup, planRestore,
} from '../src/logic/backup.ts';

const now = new Date(2026, 11, 15, 9, 0);
const sample = () => {
  const db = buildSample(now);
  db.schedules = db.schedules.map((s, i) => ({ ...s, notificationId: `notif-${i}` }));
  return db;
};

test('내보내기 → 복원: 모든 기록이 그대로 돌아옴 (알림 번호만 제외)', () => {
  const db = sample();
  const text = JSON.stringify(buildBackup(db, now));
  const r = parseBackup(text);
  assert.ok(r.ok);
  assert.equal(r.skipped, 0);
  for (const c of BACKUP_COLLECTIONS) assert.equal(r.db[c].length, db[c].length, c);
  assert.ok(db.schedules.length > 0);
  assert.ok(r.db.schedules.every((s) => s.notificationId === undefined));
  assert.ok(!text.includes('notif-0'));
  assert.deepEqual(r.db.pets, db.pets);
  assert.deepEqual(r.db.logs, db.logs);
});

test('내보내기는 원본을 바꾸지 않음', () => {
  const db = sample();
  buildBackup(db, now);
  assert.equal(db.schedules[0].notificationId, 'notif-0');
});

test('파일 이름', () => {
  assert.equal(backupFileName(now), 'daro-pet-backup-2026-12-15.json');
});

test('잘못된 파일은 거절', () => {
  for (const bad of ['', 'not json', '[]', 'null', '{"format":"other","version":1,"data":{}}', '{"format":"daro-pet-backup","version":1}']) {
    const r = parseBackup(bad);
    assert.equal(r.ok, false, bad);
  }
  const future = parseBackup(JSON.stringify({ format: 'daro-pet-backup', version: BACKUP_VERSION + 1, data: {} }));
  assert.equal(future.ok, false);
  const broken = parseBackup(JSON.stringify({ format: 'daro-pet-backup', version: 1, data: { pets: 'x' } }));
  assert.equal(broken.ok, false);
});

test('형식이 틀린 항목과 중복 id 는 건너뜀', () => {
  const db = sample();
  const file = buildBackup(db, now) as unknown as { data: Record<string, unknown[]> };
  file.data.pets = [...file.data.pets, { id: 'x' }, file.data.pets[0]];
  file.data.logs = [...file.data.logs, { hacked: true }];
  const r = parseBackup(JSON.stringify(file));
  assert.ok(r.ok);
  assert.equal(r.skipped, 3);
  assert.equal(r.db.pets.length, db.pets.length);
  assert.equal(r.db.logs.length, db.logs.length);
});

test('복원은 기존 기록을 지우지 않고, 같은 기록은 백업 내용으로', () => {
  const backup = sample();
  const current = emptyDb();
  const mine = { ...backup.pets[0], id: 'only-here', name: '이 폰에만' };
  const edited = { ...backup.pets[1], name: '이 폰에서 바꾼 이름' };
  current.pets = [mine, edited];
  const plan = planRestore(current, backup);
  const total = BACKUP_COLLECTIONS.reduce((n, c) => n + backup[c].length, 0);
  assert.equal(plan.replaced, 1);
  assert.equal(plan.added, total - 1);
  const out = mergeRestore(current, backup);
  assert.equal(out.pets.length, backup.pets.length + 1);
  assert.ok(out.pets.some((p) => p.id === 'only-here'));
  assert.equal(out.pets.find((p) => p.id === edited.id)?.name, backup.pets[1].name);
  assert.equal(out.logs.length, backup.logs.length);
});

test('기록만 백업: 사진 없이 만들고, 복원할 때 지금 사진은 그대로', async () => {
  const { mapPhotos, countPhotos } = await import('../src/logic/photoRefs.ts');
  const db = sample();
  const pic = 'data:image/jpeg;base64,AAAA';
  db.pets[0] = { ...db.pets[0], photo: pic };
  db.visits[0] = { ...db.visits[0], photos: [pic, 'data:image/jpeg;base64,BBBB'] };
  assert.equal(countPhotos(db), 2);
  const light = await mapPhotos(db, async () => null);
  assert.equal(countPhotos(light), 0);
  const text = JSON.stringify(buildBackup(light, now, { photos: false }));
  assert.ok(!text.includes('base64'));
  const r = parseBackup(text);
  assert.ok(r.ok && r.withPhotos === false);
  if (!r.ok) return;
  // 같은 기록의 메모가 바뀐 백업을 복원해도 사진은 지금 것 그대로
  r.db.visits[0] = { ...r.db.visits[0], reason: '백업 쪽 내용' };
  const merged = mergeRestore(db, r.db, { keepPhotos: true });
  const v = merged.visits.find((x) => x.id === db.visits[0].id)!;
  assert.equal(v.reason, '백업 쪽 내용');
  assert.deepEqual(v.photos, db.visits[0].photos);
  assert.equal(merged.pets.find((p) => p.id === db.pets[0].id)!.photo, pic);
  // 사진 포함 백업은 예전처럼 표시 없음 → 사진도 백업 내용으로
  const full = parseBackup(JSON.stringify(buildBackup(db, now)));
  assert.ok(full.ok && full.withPhotos === true);
});
