import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog } from '../src/types.ts';
import { dailyKinds, dayProgress, progressLine, recentFoods, recordStreak } from '../src/logic/delight.ts';
import { ageText, birthFromAge } from '../src/logic/age.ts';

const NOW = new Date(2026, 11, 22, 13, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const log = (daysAgo: number, kind: DailyLog['kind'], extra: Partial<DailyLog> = {}, petId = 'p', time = '09:00'): DailyLog => ({
  id: `l${seq++}`, petId, date: day(daysAgo), time, kind, memo: '', photos: [], ...extra,
});

test('오늘 기록 목표: 고양이 4가지, 강아지는 산책 포함 5가지, 구토는 목표 아님', () => {
  assert.deepEqual(dailyKinds('cat'), ['meal', 'water', 'poop', 'pee']);
  assert.deepEqual(dailyKinds('dog'), ['meal', 'water', 'walk', 'poop', 'pee']);
  assert.ok(!dailyKinds('other').includes('vomit'));
});

test('진행 고리: 종류별 한 번이면 채움, 다른 아이·다른 날 기록은 안 셈', () => {
  const logs = [log(0, 'meal'), log(0, 'meal'), log(0, 'water'), log(0, 'vomit'), log(1, 'poop'), log(0, 'pee', {}, 'other')];
  const p = dayProgress(logs, 'p', 'cat', day(0));
  assert.deepEqual(p.done, ['meal', 'water']);
  assert.equal(p.total.length, 4);
});

test('진행 고리: 자동 급식기 식사도 식사로 인정', () => {
  const p = dayProgress([log(0, 'meal', { feederId: 'f1' })], 'p', 'cat', day(0));
  assert.deepEqual(p.done, ['meal']);
});

test('연속 기록: 오늘 포함 이어진 날, 하루 빠지면 끊김', () => {
  const logs = [log(0, 'meal'), log(1, 'water'), log(2, 'poop'), log(4, 'meal')];
  assert.deepEqual(recordStreak(logs, 'p', NOW), { days: 3, today: true });
});

test('연속 기록: 오늘 아직 없으면 어제까지로 (끊긴 걸로 안 봄)', () => {
  const logs = [log(1, 'meal'), log(2, 'meal')];
  assert.deepEqual(recordStreak(logs, 'p', NOW), { days: 2, today: false });
});

test('연속 기록: 자동 급식기·자동 영양제 기록만 있는 날은 안 셈', () => {
  const logs = [log(0, 'meal', { feederId: 'f' }), log(1, 'medicine', { autoDose: true }), log(2, 'meal')];
  assert.deepEqual(recordStreak(logs, 'p', NOW), { days: 0, today: false });
});

test('한 줄 문구: 다 채움 / 이어짐 / 첫 기록 권유 (경고 말투 없음)', () => {
  const total = dailyKinds('cat');
  assert.equal(progressLine({ done: total, total }, { days: 5, today: true }), '오늘 기록 다 채웠어요 · 5일째 이어서 기록 중');
  assert.equal(progressLine({ done: ['meal'], total }, { days: 1, today: true }), '오늘 첫 기록 고마워요');
  assert.equal(progressLine({ done: [], total }, { days: 3, today: false }), '어제까지 3일 이어서 기록했어요 · 오늘도 남겨 볼까요?');
  assert.equal(progressLine({ done: [], total }, { days: 0, today: false }), '오늘 첫 기록을 남겨 볼까요?');
  for (const t of [progressLine({ done: [], total }, { days: 0, today: false })]) assert.ok(!/안 했|놓쳤|실패/.test(t));
});

test('최근 사료: 최근 것 먼저, 이름 같으면 하나, 빈 이름·다른 아이 제외', () => {
  const logs = [
    log(3, 'meal', { food: '연어 사료', amount: 80 }),
    log(0, 'meal', { food: '닭가슴살', amount: 20 }, 'p', '08:00'),
    log(1, 'meal', { food: '연어 사료 ', amount: 90 }),
    log(0, 'meal', { food: '' }),
    log(0, 'meal', { food: '남의 사료' }, 'other'),
  ];
  assert.deepEqual(recentFoods(logs, 'p'), [{ food: '닭가슴살', amount: 20 }, { food: '연어 사료', amount: 90 }]);
  assert.equal(recentFoods(logs, 'p', 1).length, 1);
});

test('약 N살 → 생일 추정, 나이 표시가 그 나이로', () => {
  assert.equal(birthFromAge(3, NOW), '2023-12-22');
  assert.equal(ageText(birthFromAge(3, NOW), NOW), '3살');
  assert.equal(birthFromAge(0, NOW), '2026-12-22');
  assert.equal(birthFromAge(-1, NOW), '');
  assert.equal(birthFromAge(Number.NaN, NOW), '');
  // 2/29 → 그 해에 없으면 2/28
  assert.equal(birthFromAge(1, new Date(2028, 1, 29)), '2027-02-28');
});
