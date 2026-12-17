import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCostBook, costBookText, costCategory, costOf } from '../src/logic/costBook.ts';
import type { VisitRecord } from '../src/types.ts';

const NOW = new Date(2026, 11, 17, 10, 0);
const v = (id: string, date: string, cost: unknown, extra: Partial<VisitRecord> = {}): VisitRecord =>
  ({ id, petId: 'A', date, hospital: '연희동물병원', reason: '진료', diagnosis: '', treatment: '', photos: [], cost, ...extra }) as VisitRecord;

const visits: VisitRecord[] = [
  v('1', '2026-01-10', 50000, { reason: '종합백신 접종' }),
  v('2', '2026-03-05', 120000, { reason: '건강검진', treatment: '혈액검사' }),
  v('3', '2026-03-20', 300000, { reason: '스케일링', hospital: '서울치과동물병원' }),
  v('4', '2026-11-25', 80000, { reason: '구토', diagnosis: '위염', treatment: '수액' }),
  v('5', '2026-12-01', undefined, { reason: '재진' }),
  v('6', '2026-12-02', 'abc'),
  v('7', '2025-02-01', 40000, { reason: '광견병 접종' }),
  v('8', '2025-12-30', 999999, { reason: '연말' }),
  v('9', '2026-02-01', 70000, { petId: 'B', reason: '피부 처방' }),
];

test('costOf: 숫자가 아니거나 0 이하는 0', () => {
  assert.equal(costOf(v('a', '2026-01-01', 1000.4)), 1000);
  assert.equal(costOf(v('b', '2026-01-01', 'x')), 0);
  assert.equal(costOf(v('c', '2026-01-01', -5)), 0);
  assert.equal(costOf(v('d', '2026-01-01', Number.NaN)), 0);
});

test('costCategory: 기록 글자로 자동 분류', () => {
  assert.equal(costCategory({ reason: '종합백신 접종', diagnosis: '', treatment: '' }), 'vaccine');
  assert.equal(costCategory({ reason: '건강검진', diagnosis: '', treatment: '혈액검사' }), 'checkup');
  assert.equal(costCategory({ reason: '스케일링', diagnosis: '', treatment: '' }), 'dental');
  assert.equal(costCategory({ reason: '중성화 수술', diagnosis: '', treatment: '' }), 'surgery');
  assert.equal(costCategory({ reason: '구토', diagnosis: '위염', treatment: '수액' }), 'treatment');
  assert.equal(costCategory({ reason: '야간 응급', diagnosis: '', treatment: '혈액검사' }), 'emergency');
});

test('올해: 합계·평균·빠진 진료·월별 12칸', () => {
  const b = buildCostBook(visits, ['A'], 2026, NOW);
  assert.equal(b.total, 550000);
  assert.equal(b.count, 4);
  assert.equal(b.avg, 137500);
  assert.equal(b.missing, 2, '진료비 없음·잘못된 값');
  assert.equal(b.periods.length, 12);
  assert.equal(b.periods[2].total, 420000);
  assert.equal(b.periods[2].count, 2);
  assert.deepEqual(b.years, [2026, 2025]);
});

test('작년 같은 기간은 오늘 날짜까지만 비교', () => {
  const b = buildCostBook(visits, ['A'], 2026, NOW);
  assert.equal(b.prevTotal, 40000, '12-30 진료는 아직 안 지난 날이라 빠짐');
  assert.equal(buildCostBook(visits, ['A'], 2025, NOW).prevTotal, undefined, '2024년 기록 없음');
});

test('항목별·병원별·가장 많이 든 진료', () => {
  const b = buildCostBook(visits, ['A'], 2026, NOW);
  assert.deepEqual(b.byCategory.map((c) => [c.key, c.total]), [['dental', 300000], ['checkup', 120000], ['treatment', 80000], ['vaccine', 50000]]);
  assert.deepEqual(b.byHospital.map((c) => [c.label, c.total]), [['서울치과동물병원', 300000], ['연희동물병원', 250000]]);
  assert.deepEqual(b.top.map((x) => x.id), ['3', '2', '4', '1']);
});

test('전체·여러 반려 합계', () => {
  const all = buildCostBook(visits, ['A', 'B'], 'all', NOW);
  assert.equal(all.total, 550000 + 40000 + 999999 + 70000);
  assert.deepEqual(all.periods.map((p) => p.label), ['2025년', '2026년']);
  assert.equal(all.prevTotal, undefined);
});

test('글로 복사', () => {
  const t = costBookText(buildCostBook(visits, ['A'], 2026, NOW), '다로');
  assert.match(t, /다로 진료비 2026년/);
  assert.match(t, /합계 550,000원 · 진료 4회/);
  assert.match(t, /3월 420,000원 \(2회\)/);
  assert.match(t, /진료비를 안 적은 진료 2회는 빠짐/);
  assert.doesNotMatch(t, /2월/, '0원인 달은 뺌');
});

test('기록 없으면 0원', () => {
  const b = buildCostBook([], ['A'], 2026, NOW);
  assert.equal(b.total, 0);
  assert.equal(b.avg, 0);
  assert.deepEqual(b.byCategory, []);
});
