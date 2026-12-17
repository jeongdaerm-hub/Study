import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import { findUnusual, usualLine } from '../src/logic/unusual.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import type { DailyLog, PetDb, WeightEntry } from '../src/types.ts';

const NOW = new Date(2026, 11, 17, 10, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const L = (n: number, kind: DailyLog['kind'], amount?: number, extra: Partial<DailyLog> = {}): DailyLog => ({
  id: `l${seq++}`, petId: 'A', date: day(n), time: '09:00', kind, amount, memo: '', photos: [], ...extra,
});
/** n일 전부터 m일 전까지 매일 */
const range = (from: number, to: number, f: (n: number) => DailyLog[]) => Array.from({ length: to - from + 1 }, (_, i) => f(from + i)).flat();

test('물이 평소보다 절반으로 줄면 알려 줌', () => {
  const logs = [...range(4, 17, (n) => [L(n, 'water', 200)]), ...range(1, 3, (n) => [L(n, 'water', 100)])];
  const r = findUnusual(logs, [], 'A', NOW);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].key, 'water');
  assert.equal(r.items[0].pct, -50);
  assert.match(r.items[0].text, /최근 3일 물 하루 평균 100ml, 평소\(2주\) 200ml보다 50% 적어요/);
});

test('물이 크게 늘어도 알려 줌, 하루 여러 번 기록은 합쳐서 계산', () => {
  const logs = [...range(4, 17, (n) => [L(n, 'water', 100), L(n, 'water', 100)]), ...range(1, 3, (n) => [L(n, 'water', 200), L(n, 'water', 150)])];
  const r = findUnusual(logs, [], 'A', NOW);
  assert.equal(r.items[0].pct, 75);
  assert.match(r.items[0].text, /많아요/);
});

test('기록이 적으면 알리지 않음 (평소 7일 미만, 최근 2일 미만)', () => {
  const fewBase = [...range(4, 9, (n) => [L(n, 'water', 200)]), ...range(1, 3, (n) => [L(n, 'water', 50)])];
  assert.deepEqual(findUnusual(fewBase, [], 'A', NOW), { items: [], checked: [] });
  const fewRecent = [...range(4, 17, (n) => [L(n, 'water', 200)]), L(1, 'water', 50)];
  assert.deepEqual(findUnusual(fewRecent, [], 'A', NOW).items, []);
});

test('기록 안 한 날은 0으로 치지 않음 (빠진 날 때문에 오알림 없음)', () => {
  const logs = [...range(4, 17, (n) => (n % 2 ? [L(n, 'water', 200)] : [])), ...range(4, 17, (n) => (n % 2 ? [] : [L(n, 'water', 210)])), L(1, 'water', 190), L(3, 'water', 200)];
  const r = findUnusual(logs, [], 'A', NOW);
  assert.deepEqual(r.items, []);
  assert.equal(usualLine(r), '물 평소(2주)와 비슷해요.');
});

test('작은 차이는 무시 (물 30ml 미만)', () => {
  const logs = [...range(4, 17, (n) => [L(n, 'water', 40)]), ...range(1, 3, (n) => [L(n, 'water', 20)])];
  assert.deepEqual(findUnusual(logs, [], 'A', NOW).items, []);
});

test('오늘 기록은 아직 하루가 안 끝나서 안 봄', () => {
  const logs = [...range(4, 17, (n) => [L(n, 'water', 200)]), ...range(1, 3, (n) => [L(n, 'water', 200)]), L(0, 'water', 10)];
  assert.deepEqual(findUnusual(logs, [], 'A', NOW).items, []);
});

test('식사: 자동 급식기 기록은 빼고, g이 있으면 g으로, 없으면 횟수로', () => {
  const feeder = range(1, 17, (n) => [L(n, 'meal', 50, { feederId: 'f1' })]);
  const byG = [...feeder, ...range(4, 17, (n) => [L(n, 'meal', 60)]), ...range(1, 3, (n) => [L(n, 'meal', 30)])];
  const g = findUnusual(byG, [], 'A', NOW);
  assert.deepEqual(g.items.map((i) => [i.key, i.pct]), [['mealG', -50]]);
  assert.ok(!g.checked.includes('mealCount'), 'g으로 봤으면 횟수는 안 봄');

  const byCount = [...range(4, 17, (n) => [L(n, 'meal'), L(n, 'meal'), L(n, 'meal')]), ...range(1, 3, (n) => [L(n, 'meal')])];
  const c = findUnusual(byCount, [], 'A', NOW);
  assert.deepEqual(c.items.map((i) => [i.key, i.pct]), [['mealCount', -67]]);
  assert.match(c.items[0].text, /식사 횟수 하루 평균 1회, 평소\(2주\) 3회보다 67% 적어요/);
});

test('다른 반려 기록은 섞이지 않음', () => {
  const logs = [...range(4, 17, (n) => [L(n, 'water', 200)]), ...range(1, 3, (n) => [L(n, 'water', 30, { petId: 'B' })]), ...range(1, 3, (n) => [L(n, 'water', 210)])];
  assert.deepEqual(findUnusual(logs, [], 'A', NOW).items, []);
});

test('체중: 그 전 2주 평균보다 5% 넘게 줄면', () => {
  const w = (id: string, date: string, kg: number): WeightEntry => ({ id, petId: 'A', date, kg });
  const ws = [w('1', '2026-12-05', 5.0), w('2', '2026-12-10', 5.0), w('3', '2026-12-16', 4.6)];
  const r = findUnusual([], ws, 'A', NOW);
  assert.deepEqual(r.items.map((i) => [i.key, i.pct]), [['weight', -8]]);
  assert.deepEqual(findUnusual([], [w('1', '2026-12-10', 5.0), w('3', '2026-12-16', 4.6)], 'A', NOW).items, [], '비교할 기록 1개면 안 봄');
  assert.deepEqual(findUnusual([], [w('0', '2026-11-01', 5.0), w('1', '2026-11-05', 5.0), w('3', '2026-12-16', 4.6)], 'A', NOW).items, [], '2주보다 오래된 기록은 안 봄');
});

test('홈 상태: 평소와 다름이 관찰로 뜨고, 비슷하면 한 줄', () => {
  const base: PetDb = { pets: [], visits: [], labs: [], vaccines: [], weights: [], schedules: [], feeders: [], logs: [] };
  const down = statusItems({ ...base, logs: [...range(4, 17, (n) => [L(n, 'water', 200)]), ...range(1, 3, (n) => [L(n, 'water', 80)])] }, 'A', NOW);
  const item = down.find((i) => i.key === 'unusual-water');
  assert.equal(item?.level, 'watch');
  assert.match(item!.text, /^평소와 다름: /);
  assert.equal(down[0].key, 'unusual-water', '관찰이 위로');
  const same = statusItems({ ...base, logs: range(1, 17, (n) => [L(n, 'water', 200)]) }, 'A', NOW);
  assert.equal(same.find((i) => i.key === 'usual')?.text, '물 평소(2주)와 비슷해요.');
  const none = statusItems(base, 'A', NOW);
  assert.ok(!none.some((i) => i.key.startsWith('unusual') || i.key === 'usual'), '기록 없으면 아무 줄도 없음');
});

test('체중: 한 달 10% 알림이 이미 뜨면 겹쳐서 안 보여 줌', () => {
  const base: PetDb = { pets: [], visits: [], labs: [], vaccines: [], weights: [], schedules: [], feeders: [], logs: [] };
  const w = (id: string, date: string, kg: number): WeightEntry => ({ id, petId: 'A', date, kg });
  const items = statusItems({ ...base, weights: [w('0', '2026-11-16', 5.2), w('1', '2026-12-05', 5.0), w('2', '2026-12-10', 5.0), w('3', '2026-12-16', 4.6)] }, 'A', NOW);
  assert.equal(items.find((i) => i.key === 'weight')?.level, 'watch');
  assert.ok(!items.some((i) => i.key === 'unusual-weight'));
});
