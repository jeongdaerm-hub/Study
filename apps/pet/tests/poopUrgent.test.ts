/** 2026-12-26 같은 날 심한 설사 → 오늘 안에 병원 상담 (COO 배정 1번 · 03-01) + '변 안 눔' 과잉 경고 (01 P3) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, PoopStatus, VomitType } from '../src/types.ts';
import { poopSignal } from '../src/logic/logs.ts';

const NOW = new Date(2026, 11, 26, 15, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const log = (daysAgo: number, extra: Partial<DailyLog>): DailyLog => ({
  id: `u${seq++}`, petId: 'c1', date: day(daysAgo), time: '09:00', kind: 'poop', memo: '', photos: [], ...extra,
});
const poop = (d: number, status: PoopStatus, extra: Partial<DailyLog> = {}) => log(d, { poop: status, ...extra });
const vomit = (d: number, v: VomitType = 'food') => log(d, { kind: 'vomit', vomit: v });
const times = (n: number, make: () => DailyLog) => Array.from({ length: n }, make);
const sig = (logs: DailyLog[]) => poopSignal(logs, 'c1', NOW);

test('같은 날 설사 3번 → 오늘 안에 병원 상담 (오늘·어제)', () => {
  const t = sig(times(3, () => poop(0, 'diarrhea')));
  assert.equal(t.level, 'vet');
  assert.match(t.message, /^오늘 설사가 3번 .*오늘 안에 병원/);
  assert.match(sig(times(4, () => poop(1, 'diarrhea'))).message, /^어제 설사가 4번 .*오늘 안에 병원/);
});

test("물 같은 설사(7점) 2번 → 병원 상담, '잘 모르겠음'은 세지 않음", () => {
  assert.match(sig(times(2, () => poop(0, 'diarrhea', { poopScore: 7 }))).message, /7점\)가 2번 .*오늘 안에 병원/);
  assert.equal(sig([poop(0, 'diarrhea', { poopScore: 7 }), poop(0, 'diarrhea', { poopScore: 7, poopScoreUnsure: true })]).level, 'watch');
});

test('같은 날 설사와 구토 → 병원 상담 (오늘·어제)', () => {
  for (const d of [0, 1]) {
    const t = sig([poop(d, 'diarrhea'), vomit(d)]);
    assert.equal(t.level, 'vet');
    assert.match(t.message, /설사와 구토가 함께 .*오늘 안에 병원/);
  }
});

test("헤어볼 구토는 '설사+구토'로 세지 않음 (03-01 12-27)", () => {
  assert.equal(sig([poop(0, 'diarrhea'), vomit(0, 'hairball')]).level, 'watch');
  // 헤어볼 말고 다른 구토가 하나라도 있거나, 종류를 안 적은 구토면 그대로 셈
  for (const v of [vomit(0, 'food'), vomit(0, 'foam'), vomit(0, 'blood'), vomit(0, 'other'), log(0, { kind: 'vomit' })]) {
    assert.match(sig([poop(0, 'diarrhea'), vomit(0, 'hairball'), v]).message, /설사와 구토가 함께 .*오늘 안에 병원/);
  }
});

test("헤어볼이 있어도 설사 3번이면 '설사 3번' 신호는 그대로", () => {
  const t = sig([vomit(0, 'hairball'), ...times(3, () => poop(0, 'diarrhea'))]);
  assert.equal(t.level, 'vet');
  assert.match(t.message, /^오늘 설사가 3번 .*오늘 안에 병원/);
});

test('과잉 경고 없음: 기준에 못 미치면 예전처럼 관찰', () => {
  assert.equal(sig(times(2, () => poop(0, 'diarrhea'))).level, 'watch');
  assert.equal(sig([poop(0, 'diarrhea', { poopScore: 6 }), poop(0, 'diarrhea', { poopScore: 7 })]).level, 'watch');
  assert.equal(sig([poop(0, 'diarrhea'), vomit(1)]).level, 'watch'); // 다른 날
  assert.equal(sig([poop(0, 'soft'), vomit(0)]).level, 'watch'); // 무름은 설사 아님
  assert.equal(sig(times(3, () => poop(3, 'diarrhea'))).level, 'watch'); // 사흘 전
  assert.equal(sig(times(3, () => poop(0, 'diarrhea', { petId: 'c2' }))).level, 'ok'); // 다른 아이
});

test('혈변이 같이 있으면 혈변 안내가 가려지지 않음', () => {
  const t = sig([poop(2, 'blood'), poop(0, 'diarrhea'), vomit(0)]);
  assert.equal(t.level, 'vet');
  assert.match(t.message, /혈변/);
  assert.match(t.message, /오늘 안에 병원/);
  assert.equal(sig([poop(0, 'blood')]).message, '최근 7일 내 혈변이 있었어요. 병원 진료를 권장해요.'); // 예전 문구 그대로
});

test("생활일지에서 지난 날짜를 볼 때는 '오늘'이라고 하지 않음", () => {
  const past = addDays(NOW, -10);
  const logs = [poop(10, 'diarrhea'), vomit(10)];
  const same = poopSignal(logs, 'c1', past, true);
  assert.equal(same.level, 'vet');
  assert.match(same.message, /^이날 설사와 구토/);
  assert.doesNotMatch(same.message, /오늘/);
  assert.match(poopSignal(logs, 'c1', addDays(NOW, -9), true).message, /^전날 설사와 구토/);
  assert.equal(poopSignal(logs, 'c1', NOW).level, 'ok'); // 지금 기준으로는 오래된 기록
});

test("같은 날 정상 배변이 있으면 '변 안 눔'은 무시 (적은 순서와 상관없이)", () => {
  assert.equal(sig([poop(0, 'normal'), poop(0, 'none'), poop(1, 'none'), poop(1, 'normal')]).level, 'ok');
  assert.equal(sig([poop(0, 'none'), poop(1, 'none')]).level, 'vet'); // 이틀 내내 안 눔은 예전 그대로
  assert.equal(sig([poop(0, 'none'), poop(0, 'hard')]).level, 'watch');
});
