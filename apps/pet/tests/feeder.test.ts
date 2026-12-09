import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyGrams, daysLabel, feederGaps, feederLogId, feederReminders, runFeeders } from '../src/logic/feeder.ts';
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

test('요일별 급식: 평일·주말 다른 시간', () => {
  const p = plan({
    slots: [
      { time: '07:00', grams: 30, days: [1, 2, 3, 4, 5] },
      { time: '10:00', grams: 30, days: [0, 6] },
      { time: '19:00', grams: 40, food: '습식 캔' },
    ],
    generatedUntil: new Date(2026, 11, 5, 0, 0).toISOString(), // 토요일 0시
  });
  // 12/5(토), 12/6(일), 12/7(월) 23:00 까지
  const r = runFeeders([p], [], new Date(2026, 11, 7, 23, 0));
  const byDay = (d: string) => r.logs.filter((l) => l.date === d).map((l) => `${l.time}:${l.amount}${l.food ?? ''}`);
  assert.deepEqual(byDay('2026-12-05'), ['10:00:30로얄캐닌', '19:00:40습식 캔']);
  assert.deepEqual(byDay('2026-12-07'), ['07:00:30로얄캐닌', '19:00:40습식 캔']);
});

test('그날만 예외: 여행 기간엔 습식 빼고 건식 늘리기, 메모 남김', () => {
  const p = plan({
    slots: [
      { time: '08:00', grams: 30 },
      { time: '19:00', grams: 40, food: '습식 캔', remind: true },
    ],
    overrides: [{ id: 'o1', from: '2026-12-08', to: '2026-12-09', note: '여행 — 엄마가 봐줌', slots: [{ time: '08:00', grams: 50, food: '건식' }, { time: '20:00', grams: 50, food: '건식' }] }],
    generatedUntil: new Date(2026, 11, 7, 23, 0).toISOString(),
  });
  const r = runFeeders([p], [], new Date(2026, 11, 10, 23, 0));
  const day = (d: string) => r.logs.filter((l) => l.date === d).map((l) => `${l.time} ${l.food} ${l.amount}g`);
  assert.deepEqual(day('2026-12-08'), ['08:00 건식 50g', '20:00 건식 50g']);
  assert.deepEqual(day('2026-12-10'), ['08:00 로얄캐닌 30g', '19:00 습식 캔 40g'], '예외 끝나면 평소대로');
  assert.match(r.logs.find((l) => l.date === '2026-12-09')!.memo, /예외: 여행 — 엄마가 봐줌/);
  // 급식 없음 예외
  const none = plan({ overrides: [{ id: 'o2', from: '2026-12-07', to: '2026-12-07', note: '금식(검사)', slots: [] }] });
  assert.equal(runFeeders([none], [], new Date(2026, 11, 7, 23, 0)).logs.length, 0);
});

test('알림: 알림 켠 급식만, 예외 기간 반영, 지난 시간 제외', () => {
  const p = plan({
    slots: [
      { time: '08:00', grams: 30 },
      { time: '19:00', grams: 40, food: '습식 캔', remind: true },
    ],
    overrides: [{ id: 'o1', from: '2026-12-08', to: '2026-12-08', note: '외출', slots: [{ time: '18:00', grams: 60, food: '건식', remind: true }] }],
  });
  const list = feederReminders([p], () => '나비', new Date(2026, 11, 7, 20, 0), 2);
  assert.deepEqual(list.map((x) => `${x.at.getDate()}일 ${x.at.getHours()}시 ${x.body}`), ['8일 18시 건식 60g · 외출', '9일 19시 습식 캔 40g']);
  assert.equal(list[0].title, '🍽️ 나비 급식 시간');
});

test('요일 표시·형식 검사', () => {
  assert.equal(daysLabel(undefined), '매일');
  assert.equal(daysLabel([1, 2, 3, 4, 5]), '평일');
  assert.equal(daysLabel([6, 0]), '주말');
  assert.equal(daysLabel([1, 3, 5]), '월·수·금');
  assert.equal(isFeeder(plan({ slots: [{ time: '08:00', grams: 10, days: [7] }] })), false);
  assert.equal(isFeeder(plan({ slots: [{ time: '08:00', grams: 10, days: [] }] })), false);
  assert.equal(isFeeder(plan({ overrides: [{ id: 'o', from: '2026-12-09', to: '2026-12-08', note: '', slots: [] }] })), false, '기간 거꾸로');
  assert.equal(isFeeder(plan({ overrides: [{ id: 'o', from: '2026-12-08', to: '2026-12-09', note: '여행', slots: [] }] })), true);
});

test('생활일지: 기록 없는 급식은 예정/빠짐으로 구분, 기록된 건 제외', () => {
  const p = plan({ slots: [...plan().slots, { time: '06:00', grams: 10 }] }); // 4회
  const now = new Date(2026, 11, 7, 14, 0);
  const r = runFeeders([p], [], now); // 07시 이후만 자동 기록 → 08·13시
  const gaps = feederGaps([p], r.logs, 'p1', '2026-12-07', now);
  assert.deepEqual(gaps.map((g) => `${g.log.time} ${g.state}`), ['06:00 missed', '19:00 upcoming']);
  assert.equal(gaps[0].log.id, feederLogId('f1', '2026-12-07', '06:00')); // 눌러서 추가해도 중복 없음
  assert.equal(feederGaps([p], r.logs, 'other', '2026-12-07', now).length, 0);
  assert.equal(feederGaps([{ ...p, enabled: false }], [], 'p1', '2026-12-07', now).length, 0);
});
