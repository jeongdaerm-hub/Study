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
