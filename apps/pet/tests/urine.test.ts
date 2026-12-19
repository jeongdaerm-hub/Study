import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import { daySummary, urineCount, urineSignal } from '../src/logic/logs.ts';
import { findUnusual, usualLine } from '../src/logic/unusual.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import { makeQuickLog, quickText, quickFromSearch } from '../src/logic/quickLog.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { isLog, validateUrineCount } from '../src/logic/validate.ts';
import type { DailyLog, Pet, PetDb, UrineStatus } from '../src/types.ts';

const NOW = new Date(2026, 11, 19, 10, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const U = (n: number, urine: UrineStatus = 'normal', amount?: number): DailyLog => ({
  id: `u${seq++}`, petId: 'A', date: day(n), time: '21:00', kind: 'urine', urine, amount, memo: '', photos: [],
});
const range = (from: number, to: number, f: (n: number) => DailyLog[]) => Array.from({ length: to - from + 1 }, (_, i) => f(from + i)).flat();
const pet: Pet = { id: 'A', name: '다로', species: 'cat', breed: '먼치킨', sex: 'M', neutered: true, createdAt: 0 } as Pet;
const db = (logs: DailyLog[]): PetDb => ({ pets: [pet], visits: [], labs: [], vaccines: [], weights: [], logs, schedules: [], feeders: [] }) as unknown as PetDb;

test('소변 횟수: 덩어리 수, 비었거나 이상한 값은 1, 힘만 준 기록은 0', () => {
  assert.equal(urineCount(U(0, 'normal', 3)), 3);
  assert.equal(urineCount(U(0, 'normal')), 1);
  assert.equal(urineCount(U(0, 'normal', 99)), 1);
  assert.equal(urineCount(U(0, 'normal', 1.5)), 1);
  assert.equal(urineCount(U(0, 'straining', 3)), 0);
  assert.equal(daySummary([U(0, 'normal', 2), U(0, 'large'), U(0, 'straining')], 'A', day(0)).urineCount, 3);
});

test('힘주는데 안 나옴(오늘·어제) → 병원 권장, 응급 안내', () => {
  const s = urineSignal([U(1, 'straining')], 'A', NOW);
  assert.equal(s?.level, 'vet');
  assert.match(s!.message, /응급/);
});

test('피 섞인 소변 → 병원 권장, 찔끔 2일·화장실 밖 → 관찰', () => {
  assert.equal(urineSignal([U(5, 'blood')], 'A', NOW)?.level, 'vet');
  assert.equal(urineSignal([U(2, 'small'), U(3, 'small')], 'A', NOW)?.level, 'watch');
  assert.equal(urineSignal([U(2, 'small')], 'A', NOW)?.level, 'ok');
  assert.equal(urineSignal([U(4, 'outside')], 'A', NOW)?.level, 'watch');
  assert.equal(urineSignal([U(4, 'straining')], 'A', NOW)?.level, 'watch');
});

test('소변을 안 적는 집에는 줄이 안 생김 (30일 기록 없으면 null)', () => {
  assert.equal(urineSignal([], 'A', NOW), null);
  assert.equal(urineSignal([U(40)], 'A', NOW), null);
  assert.equal(statusItems(db([]), 'A', NOW).some((i) => i.key === 'urine'), false);
  const items = statusItems(db([U(0, 'normal', 3)]), 'A', NOW);
  assert.equal(items.find((i) => i.key === 'urine')?.text, '소변 상태 양호');
});

test('평소와 다름: 소변 횟수가 2주 평균보다 크게 늘면 알려 줌', () => {
  const logs = [...range(4, 17, (n) => [U(n, 'normal', 3)]), ...range(1, 3, (n) => [U(n, 'normal', 5)])];
  const r = findUnusual(logs, [], 'A', NOW);
  const u = r.items.find((i) => i.key === 'urine');
  assert.ok(u);
  assert.equal(u!.pct, 67);
  assert.match(u!.text, /소변 횟수 하루 평균 5회, 평소\(2주\) 3회보다 67% 많아요/);
});

test('평소와 다름: 비슷하면 "소변 평소와 비슷" 한 줄', () => {
  const logs = range(1, 17, (n) => [U(n, 'normal', 3)]);
  const r = findUnusual(logs, [], 'A', NOW);
  assert.equal(r.items.length, 0);
  assert.match(usualLine(r) ?? '', /소변/);
});

test('원탭 소변: 정상 1회, 안내 줄', () => {
  const l = makeQuickLog([], 'A', 'urine', NOW, 'x');
  assert.equal(l.kind, 'urine');
  assert.equal(l.urine, 'normal');
  assert.equal(l.amount, 1);
  assert.match(quickText(l), /🚽 10:00 소변 · 정상/);
  assert.equal(quickFromSearch('?quick=urine'), 'urine');
});

test('검사: 소변 기록 형식, 이상한 상태값은 버림, 횟수 입력 확인', () => {
  assert.ok(isLog(U(0, 'normal', 2)));
  assert.equal(isLog({ ...U(0), urine: 'weird' }), false);
  assert.equal(validateUrineCount(null), null);
  assert.equal(validateUrineCount(3), null);
  assert.ok(validateUrineCount(0));
  assert.ok(validateUrineCount(21));
  assert.ok(validateUrineCount(2.5));
});

test('병원 요약: 소변 평균과 이상 기록, 소변을 안 적으면 줄 없음', () => {
  const b = buildVetBrief(db([U(0, 'normal', 3), U(1, 'normal', 2), U(1, 'blood')]), pet, NOW);
  assert.equal(b.urine.days, 2);
  assert.equal(b.urine.perDay, 3);
  assert.equal(b.urine.issues.length, 1);
  assert.match(vetBriefText(b), /소변: 기록한 2일 평균 하루 3회, 이상 1회/);
  const empty = buildVetBrief(db([]), pet, NOW);
  assert.doesNotMatch(vetBriefText(empty), /소변:/);
});
