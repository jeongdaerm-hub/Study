import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOneTapKind, lastOf, makeQuickLog, quickFromSearch, quickText, recentSame, searchWithoutQuick } from '../src/logic/quickLog.ts';
import type { DailyLog } from '../src/types.ts';

const L = (o: Partial<DailyLog>): DailyLog => ({ id: 'x', petId: 'p1', date: '2026-12-18', time: '08:00', kind: 'meal', memo: '', photos: [], ...o });
const at = (h: number, m: number) => new Date(2026, 11, 18, h, m, 30);

test('주소의 quick 은 허용된 종류만', () => {
  assert.equal(quickFromSearch('?quick=meal'), 'meal');
  assert.equal(quickFromSearch('quick=poop&x=1'), 'poop');
  assert.equal(quickFromSearch('?quick=vomit'), null); // 구토는 원탭 아님
  assert.equal(quickFromSearch('?quick=<script>'), null);
  assert.equal(quickFromSearch(''), null);
  assert.equal(quickFromSearch('?quick=' + 'a'.repeat(600)), null);
  assert.equal(isOneTapKind('water'), true);
  assert.equal(isOneTapKind('note'), false);
});

test('주소에서 quick 만 빼기', () => {
  assert.equal(searchWithoutQuick('?quick=meal'), '');
  assert.equal(searchWithoutQuick('?a=1&quick=meal&b=2'), '?a=1&b=2');
});

test('식사·음수는 지난번 사료·양으로, 배변은 정상으로', () => {
  const logs = [
    L({ id: 'a', time: '07:00', food: '로얄캐닌', amount: 50 }),
    L({ id: 'b', date: '2026-12-17', time: '20:00', food: '옛사료', amount: 40 }),
    L({ id: 'f', time: '09:00', food: '급식기', amount: 30, feederId: 'fd1' }), // 급식기 기록은 기준 아님
    L({ id: 'w', kind: 'water', amount: 120 }),
    L({ id: 'o', petId: 'p2', time: '10:00', food: '다른아이', amount: 99 }),
  ];
  assert.equal(lastOf(logs, 'p1', 'meal')?.id, 'a');
  const meal = makeQuickLog(logs, 'p1', 'meal', at(12, 5), 'n1');
  assert.deepEqual(meal, { id: 'n1', petId: 'p1', date: '2026-12-18', time: '12:05', kind: 'meal', memo: '', photos: [], amount: 50, food: '로얄캐닌' });
  assert.equal(makeQuickLog(logs, 'p1', 'water', at(12, 5), 'n2').amount, 120);
  const poop = makeQuickLog(logs, 'p1', 'poop', at(12, 5), 'n3');
  assert.equal(poop.poop, 'normal');
  // 기록이 없으면 양 없이
  const first = makeQuickLog([], 'p1', 'meal', at(6, 1), 'n4');
  assert.equal(first.amount, undefined);
  assert.equal(first.food, undefined);
  assert.equal(first.time, '06:01');
});

test('1분 안에 같은 기록은 다시 저장하지 않음', () => {
  const logs = [L({ id: 'a', time: '12:05' })];
  assert.equal(recentSame(logs, 'p1', 'meal', at(12, 5))?.id, 'a');
  assert.equal(recentSame(logs, 'p1', 'meal', at(12, 6))?.id, 'a');
  assert.equal(recentSame(logs, 'p1', 'meal', at(12, 7)), null);
  assert.equal(recentSame(logs, 'p1', 'water', at(12, 5)), null);
  assert.equal(recentSame(logs, 'p2', 'meal', at(12, 5)), null);
  assert.equal(recentSame([L({ time: '12:05', feederId: 'f' })], 'p1', 'meal', at(12, 5)), null);
  // 미래 시각 기록(직접 입력)은 방금으로 보지 않음
  assert.equal(recentSame([L({ time: '13:00' })], 'p1', 'meal', at(12, 5)), null);
});

test('안내 줄', () => {
  assert.equal(quickText(L({ time: '12:05', food: '로얄캐닌', amount: 50 })), '🍚 12:05 식사 · 로얄캐닌 50g');
  assert.equal(quickText(L({ kind: 'water', time: '12:05', amount: 120 })), '💧 12:05 음수 · 120ml');
  assert.equal(quickText(L({ kind: 'poop', time: '12:05', poop: 'normal' })), '💩 12:05 배변 · 정상');
  assert.equal(quickText(L({ time: '12:05' })), '🍚 12:05 식사');
});
