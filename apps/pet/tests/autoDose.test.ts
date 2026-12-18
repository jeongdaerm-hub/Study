import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTO_DOSE_BACKFILL_DAYS, autoDoseLogId, runAutoDoses } from '../src/logic/autoDose.ts';
import { doseLog } from '../src/logic/doses.ts';
import { isLog, isSchedule } from '../src/logic/validate.ts';
import type { DailyLog, Schedule } from '../src/types.ts';

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);
const iso = (d: number, h: number, m = 0) => at(d, h, m).toISOString();

const yogurt = (extra: Partial<Schedule> = {}): Schedule => ({
  id: 'y1', petId: 'A', title: '유산균', type: 'supplement', memo: '',
  dateTime: iso(18, 8), repeat: 'daily', remindBefore: 0, done: false,
  autoGiven: true, autoSince: iso(17, 20), ...extra,
});

test('시간이 되면 줬어요 기록이 예정 시각으로 한 줄 생기고 일정은 다음 회차로', () => {
  const r = runAutoDoses([yogurt()], [], at(18, 8, 1));
  assert.equal(r.logs.length, 1);
  const l = r.logs[0];
  assert.equal(l.id, autoDoseLogId('y1', iso(18, 8)));
  assert.equal(l.date, '2026-12-18');
  assert.equal(l.time, '08:00');
  assert.equal(l.dose, 'given');
  assert.equal(l.supplement, true);
  assert.equal(l.autoDose, true);
  assert.equal(l.scheduleId, 'y1');
  assert.equal(l.dueAt, iso(18, 8));
  assert.ok(isLog(l), '가족 동기화·백업 검증 통과');
  assert.equal(r.schedules[0].dateTime, iso(19, 8));
  assert.ok(isSchedule(r.schedules[0]));
});

test('시간 전에는 아무것도 안 함', () => {
  const r = runAutoDoses([yogurt()], [], at(18, 7, 59));
  assert.deepEqual(r, { logs: [], schedules: [] });
});

test('자동 기록이 꺼진 영양제, 약, 끝난 일정은 대상이 아님', () => {
  const now = at(18, 9);
  assert.equal(runAutoDoses([yogurt({ autoGiven: undefined })], [], now).logs.length, 0);
  assert.equal(runAutoDoses([yogurt({ type: 'medicine' })], [], now).logs.length, 0);
  assert.equal(runAutoDoses([yogurt({ done: true, repeat: 'none' })], [], now).logs.length, 0);
});

test('가족 폰 두 대: 같은 회차는 같은 ID라 합쳐도 한 줄', () => {
  const a = runAutoDoses([yogurt()], [], at(18, 8, 1)).logs;
  const b = runAutoDoses([yogurt()], [], at(18, 8, 3)).logs;
  assert.deepEqual(a, b, '두 폰이 만든 기록 내용이 완전히 같음 (동기화 충돌 알림도 안 뜸)');
  // 다른 폰이 이미 만든 기록이 들어와 있으면 또 만들지 않음
  assert.equal(runAutoDoses([yogurt()], a, at(18, 8, 5)).logs.length, 0);
});

test('지운 기록은 다시 안 생김: 기록한 회차는 일정이 이미 다음 회차로 넘어감', () => {
  const first = runAutoDoses([yogurt()], [], at(18, 8, 1));
  const rolled = first.schedules[0];
  // 못 줘서 기록을 지움 → 같은 날 다시 돌려도 아무것도 안 생김
  assert.deepEqual(runAutoDoses([rolled], [], at(18, 20)), { logs: [], schedules: [] });
});

test('시간 전에 직접 [줬어요]를 눌렀으면(같은 회차 기록 있음) 자동 기록 안 만듦', () => {
  const manual: DailyLog = doseLog(yogurt(), 'given', at(18, 7, 50), 'm1');
  const r = runAutoDoses([yogurt()], [manual], at(18, 8, 1));
  assert.equal(r.logs.length, 0);
  assert.equal(r.schedules[0].dateTime, iso(19, 8), '회차는 그대로 넘어감');
});

test('앱을 이틀 안 열었으면 지난 회차를 모두 기록 (켜기 전 회차는 제외)', () => {
  const r = runAutoDoses([yogurt({ dateTime: iso(16, 8), autoSince: iso(16, 12) })], [], at(18, 9));
  assert.deepEqual(r.logs.map((l) => l.date), ['2026-12-17', '2026-12-18'], '16일 8시는 켜기 전이라 제외');
  assert.equal(r.schedules[0].dateTime, iso(19, 8));
});

test('너무 오래된 회차는 만들지 않음', () => {
  const r = runAutoDoses([yogurt({ dateTime: iso(1, 8), autoSince: iso(1, 0) })], [], at(18, 9));
  assert.equal(r.logs.length, AUTO_DOSE_BACKFILL_DAYS);
  assert.equal(r.logs[0].date, '2026-12-12');
  assert.equal(r.schedules[0].dateTime, iso(19, 8));
});

test('반복 없는 일정은 한 번 기록하고 끝남', () => {
  const r = runAutoDoses([yogurt({ repeat: 'none' })], [], at(18, 9));
  assert.equal(r.logs.length, 1);
  assert.equal(r.schedules[0].done, true);
});
