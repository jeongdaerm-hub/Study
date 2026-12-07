import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyGrams, feederLogId, runFeeders } from '../src/logic/feeder.ts';
import { isFeeder } from '../src/logic/validate.ts';
import type { FeederPlan } from '../src/types.ts';

const plan = (over: Partial<FeederPlan> = {}): FeederPlan => ({
  id: 'f1',
  petId: 'p1',
  name: '거실 급식기',
  food: '로얄캐닌',
  slots: [
    { time: '19:00', grams: 30 },
    { time: '08:00', grams: 30 },
    { time: '13:00', grams: 20 },
  ],
  enabled: true,
  generatedUntil: new Date(2026, 11, 7, 7, 0).toISOString(),
  createdAt: 0,
  ...over,
});

test('지난 급식 시간만 식사 기록으로', () => {
  const r = runFeeders([plan()], [], new Date(2026, 11, 7, 14, 0));
  assert.deepEqual(r.logs.map((l) => `${l.time} ${l.amount}g`), ['08:00 30g', '13:00 20g']);
  assert.equal(r.logs[0].kind, 'meal');
  assert.equal(r.logs[0].food, '로얄캐닌');
  assert.equal(r.logs[0].feederId, 'f1');
  assert.equal(r.logs[0].id, feederLogId('f1', '2026-12-07', '08:00'));
  assert.equal(new Date(r.plans[0].generatedUntil).getHours(), 13);
});

test('이미 만든 기록·지운 기록은 다시 안 만듦', () => {
  const first = runFeeders([plan()], [], new Date(2026, 11, 7, 14, 0));
  // 같은 시각에 다시 실행 (예: 다른 가족 폰) → 같은 ID 라 중복 없음
  assert.equal(runFeeders([plan()], first.logs, new Date(2026, 11, 7, 14, 0)).logs.length, 0);
  // 08:00 기록을 지웠어도 generatedUntil 이후만 만들므로 다시 안 생김
  const after = runFeeders(first.plans, first.logs.slice(1), new Date(2026, 11, 7, 20, 0));
  assert.deepEqual(after.logs.map((l) => l.time), ['19:00']);
});

test('꺼진 급식기·급식 없음은 그대로 (매번 바뀌지 않음)', () => {
  assert.deepEqual(runFeeders([plan({ enabled: false })], [], new Date(2026, 11, 8, 23, 0)), { logs: [], plans: [] });
  const r = runFeeders([plan()], [], new Date(2026, 11, 7, 7, 30));
  assert.deepEqual(r, { logs: [], plans: [] });
});

test('오래 안 열었으면 최근 14일까지만 채움', () => {
  const r = runFeeders([plan({ generatedUntil: new Date(2026, 0, 1).toISOString() })], [], new Date(2026, 11, 7, 23, 0));
  const days = new Set(r.logs.map((l) => l.date));
  assert.ok(days.size <= 15 && days.size >= 14, `days=${days.size}`);
});

test('하루 급식량·형식 검사', () => {
  assert.equal(dailyGrams(plan()), 80);
  assert.equal(isFeeder(plan()), true);
  assert.equal(isFeeder(plan({ slots: [{ time: '8시', grams: 10 }] })), false);
  assert.equal(isFeeder(plan({ slots: [{ time: '08:00', grams: -1 }] })), false);
  assert.equal(isFeeder(plan({ generatedUntil: 'nope' })), false);
});
