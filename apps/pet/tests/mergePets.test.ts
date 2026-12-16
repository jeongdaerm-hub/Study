import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentKey, countRecords, planMerge } from '../src/logic/mergePets.ts';
import type { PetDb } from '../src/types.ts';

const pet = (id: string) => ({ id, name: '다로', species: 'cat' as const, breed: '먼치킨', sex: 'M' as const, neutered: false, birthDate: '2020-12-05', createdAt: 1 });
const lab = (id: string, petId: string, title: string, value: number, photos?: string[]) => ({ id, petId, date: '2026-10-18', title, items: [{ name: 'PL', value, unit: 'U/L' }], memo: '건강수첩 사진에서 가져옴', photos });
const feeder = (id: string, petId: string) => ({ id, petId, name: '자동 급식기', food: '로얄캐닌', slots: [{ time: '06:00', grams: 10 }], enabled: true, generatedUntil: '', createdAt: 1 });
const auto = (id: string, petId: string, feederId: string, date: string) => ({ id, petId, date, time: '06:00', kind: 'meal' as const, amount: 10, memo: '🤖 자동 급식기', photos: [], feederId });

function db(): PetDb {
  return {
    pets: [pet('A'), pet('B')],
    visits: [{ id: 'v1', petId: 'B', date: '2026-11-25', hospital: 'h', reason: 'r', diagnosis: 'd', treatment: 't' }],
    labs: [lab('a1', 'A', 'Catalyst', 0.7), lab('b1', 'B', 'Catalyst', 0.7, ['ref:dup']), lab('b2', 'B', 'CBC', 3)],
    vaccines: [{ id: 'vb', petId: 'B', date: '2026-05-29', name: '광견병', hospital: 'h', nextDate: '2027-05-29', scheduleId: 'sb' }],
    weights: [{ id: 'wa', petId: 'A', date: '2026-12-07', kg: 4.8 }, { id: 'wb', petId: 'B', date: '2026-12-15', kg: 4.8 }, { id: 'wb2', petId: 'B', date: '2026-12-07', kg: 4.8 }],
    logs: [auto('la', 'A', 'fA', '2026-12-15'), auto('lb', 'B', 'fB', '2026-12-15'), auto('lb2', 'B', 'fB', '2026-12-16'), { id: 'n1', petId: 'B', date: '2026-12-10', time: '09:00', kind: 'note', memo: '눈꼽', photos: [] }],
    schedules: [
      { id: 'sa', petId: 'A', title: '광견병 접종', type: 'vaccine', dateTime: '2027-05-29T01:00:00.000Z', remindBefore: 1440, repeat: 'none', done: false, memo: '', notificationId: 'n-a' },
      { id: 'sb', petId: 'B', title: '광견병 접종', type: 'vaccine', dateTime: '2027-05-29T01:00:00.000Z', remindBefore: 1440, repeat: 'none', done: false, memo: '', notificationId: 'n-b' },
    ],
    feeders: [feeder('fA', 'A'), feeder('fB', 'B')],
  } as unknown as PetDb;
}

test('두 번째 다로의 기록을 첫 번째로 옮기고 똑같은 건 하나만', () => {
  const d = db();
  const p = planMerge(d, 'B', 'A');
  const ids = (c: keyof PetDb) => ((p.lists as Record<string, { id: string; petId: string }[]>)[c] ?? (d[c] as { id: string; petId: string }[])).map((x) => `${x.id}:${x.petId}`);
  assert.deepEqual(ids('labs'), ['a1:A', 'b2:A']); // 같은 검사(b1)는 버림, 새 검사(b2)는 옮김
  assert.deepEqual(ids('weights'), ['wa:A', 'wb:A']); // 같은 날 같은 몸무게(wb2)는 버림
  assert.deepEqual(ids('visits'), ['v1:A']);
  assert.deepEqual(ids('feeders'), ['fA:A']); // 겹치는 급식기 하나만
  // 없어지는 급식기의 식사 기록: 같은 날·시간이 있으면 버리고, 없는 날은 옮김
  assert.deepEqual(ids('logs'), ['la:A', 'lb2:A', 'n1:A']);
  assert.deepEqual(ids('schedules'), ['sa:A']);
  // 접종 기록은 남고, 가리키던 일정은 첫 번째 다로의 같은 일정으로 이어짐
  assert.deepEqual(p.lists.vaccines?.map((v) => [v.id, v.petId, v.scheduleId]), [['vb', 'A', 'sa']]);
  assert.deepEqual(p.droppedPhotos, ['ref:dup']);
  assert.equal(p.moved + p.dropped, countRecords(d, 'B'));
  assert.equal(p.dropped, 5);
  // 원본은 그대로 (순수 함수)
  assert.equal(d.labs.length, 3);
});

test('합칠 대상에 급식기가 없으면 급식기와 그 기록을 그대로 옮김', () => {
  const d = db();
  d.feeders = [feeder('fB', 'B')];
  d.logs = d.logs.filter((l) => l.petId === 'B');
  const p = planMerge(d, 'B', 'A');
  assert.deepEqual(p.lists.feeders?.map((f) => `${f.id}:${f.petId}`), ['fB:A']);
  assert.equal(p.lists.logs?.length, 3);
});

test('같은 반려동물이나 없는 반려동물은 거절', () => {
  assert.throws(() => planMerge(db(), 'A', 'A'), /same_pet/);
  assert.throws(() => planMerge(db(), 'X', 'A'), /no_pet/);
});

test('내용 비교는 id·사진·알림을 빼고 함', () => {
  assert.equal(contentKey({ id: 1, petId: 'A', kg: 4, photos: ['x'], notificationId: 'n' }), contentKey({ kg: 4, id: 2, petId: 'B' }));
  assert.notEqual(contentKey({ kg: 4 }), contentKey({ kg: 4.5 }));
});

test('같은 결과지를 나눠 가져온 검사는 겹침 (단위 표기 달라도)', () => {
  const d = db();
  d.labs = [
    { id: 'big', petId: 'A', date: '2026-10-18', title: 'Lab Examination', memo: '', items: [{ name: 'Lekocytes', value: 500, unit: 'Leu/μL' }, { name: 'PL', value: 0.7, unit: 'U/L' }, { name: 'T4', value: 2.27, unit: 'ul/dL' }] },
    { id: 'u', petId: 'B', date: '2026-10-18', title: '요검사', memo: '', items: [{ name: 'Lekocytes', value: 500, unit: 'Leu/uL' }] },
    { id: 't', petId: 'B', date: '2026-10-18', title: '호르몬', memo: '', items: [{ name: 'T4', value: 2.27, unit: 'ul/dL' }, { name: 'SDMA', value: 7, unit: 'ug/dL' }] },
    { id: 'o', petId: 'B', date: '2026-10-19', title: 'PL', memo: '', items: [{ name: 'PL', value: 0.7, unit: 'U/L' }] },
  ] as unknown as PetDb['labs'];
  const p = planMerge(d, 'B', 'A');
  // u: 모두 들어 있음 → 버림 / t: SDMA 가 새 값 → 옮김 / o: 다른 날 → 옮김
  assert.deepEqual(p.lists.labs?.map((l) => l.id), ['big', 't', 'o']);
});
