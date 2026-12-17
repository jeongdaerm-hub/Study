import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, dayLabel, groupByYear, onThisDay, onThisDayLine } from '../src/logic/timeline.ts';
import { stageChanges } from '../src/logic/lifeStage.ts';
import type { DailyLog, Pet, PetDb, Vaccination, VisitRecord, WeightEntry } from '../src/types.ts';

const TODAY = new Date(2026, 11, 17, 10, 0);
const pet = (extra: Partial<Pet> = {}): Pet => ({ id: 'A', name: '다로', species: 'dog', breed: '', sex: 'M', neutered: true, birthDate: '', createdAt: 0, ...extra });
type Db = Pick<PetDb, 'vaccines' | 'visits' | 'weights' | 'logs'>;
const empty: Db = { vaccines: [], visits: [], weights: [], logs: [] };
const vac = (id: string, name: string, date: string, petId = 'A'): Vaccination => ({ id, petId, name, date, hospital: '' });
const visit = (id: string, date: string, reason: string): VisitRecord => ({ id, petId: 'A', date, hospital: '해피동물병원', reason, diagnosis: '', treatment: '', photos: ['receipt.jpg'] });
const w = (id: string, date: string, kg: number): WeightEntry => ({ id, petId: 'A', date, kg });
const log = (id: string, date: string, photos: string[], petId = 'A'): DailyLog => ({ id, petId, date, time: '09:00', kind: 'note', memo: '', photos });
const titles = (db: Db, p = pet()) => buildTimeline(p, db, TODAY).map((m) => m.title);

test('생일·단계: 태어난 날, 지난 생일, 성견 된 날 (오늘 이후는 안 나옴)', () => {
  const m = buildTimeline(pet({ birthDate: '2024-03-05' }), empty, TODAY);
  const t = m.map((x) => `${x.date} ${x.title}`);
  assert.ok(t.includes('2024-03-05 다로 태어난 날'));
  assert.ok(t.includes('2025-03-05 1살 생일'));
  assert.ok(t.includes('2026-03-05 2살 생일'));
  assert.ok(t.includes('2025-03-05 성견이 됐어요'));
  assert.ok(!t.some((x) => x.includes('3살') || x.includes('노령견')));
  // 최근 것 먼저, 같은 날이면 생일이 단계보다 먼저
  assert.equal(m[0].title, '2살 생일');
  const i1 = t.indexOf('2025-03-05 1살 생일');
  assert.equal(t[i1 + 1], '2025-03-05 성견이 됐어요');
});

test('2월 29일 생일은 평년엔 2월 28일', () => {
  const m = buildTimeline(pet({ birthDate: '2020-02-29' }), empty, TODAY);
  assert.ok(m.some((x) => x.date === '2021-02-28' && x.title === '1살 생일'));
  assert.ok(m.some((x) => x.date === '2024-02-29' && x.title === '4살 생일'));
  assert.deepEqual(stageChanges('dog', 'bad'), []);
});

test('접종: 이름별 첫 접종만, 구충·심장사상충 예방은 빼고, 다른 아이 기록도 빼고', () => {
  const t = titles({ ...empty, vaccines: [vac('1', '종합백신', '2025-02-01'), vac('2', '종합백신', '2024-12-01'), vac('3', '광견병', '2025-06-01'), vac('4', '심장사상충 예방', '2025-01-01'), vac('5', '코로나', '2025-01-01', 'B')] });
  assert.deepEqual(t.filter((x) => x.startsWith('첫')).sort(), ['첫 광견병', '첫 종합백신']);
  const first = buildTimeline(pet(), { ...empty, vaccines: [vac('1', '종합백신', '2025-02-01'), vac('2', '종합백신', '2024-12-01')] }, TODAY);
  assert.equal(first[0].date, '2024-12-01');
});

test('진료: 수술·응급만 (진료 사유와 병원 이름), 일반 진료는 안 나옴', () => {
  const m = buildTimeline(pet(), { ...empty, visits: [visit('1', '2025-04-01', '중성화 수술'), visit('2', '2025-05-01', '야간 응급'), visit('3', '2025-06-01', '귀 염증')] }, TODAY);
  assert.deepEqual(m.map((x) => x.title), ['야간 응급', '중성화 수술']);
  assert.equal(m[0].icon, '🚑');
  assert.equal(m[1].sub, '해피동물병원');
  // 영수증 사진은 타임라인 사진으로 안 들어감
  assert.ok(m.every((x) => !x.photos));
});

test('체중: 첫 기록, 10% 넘게 달라진 때, 가장 최근', () => {
  const m = buildTimeline(pet(), { ...empty, weights: [w('a', '2025-01-01', 2), w('b', '2025-02-01', 2.1), w('c', '2025-03-01', 2.3), w('d', '2025-04-01', 2.4), w('e', '2025-05-01', 2.45)] }, TODAY).reverse();
  assert.deepEqual(m.map((x) => x.title), ['첫 체중 2kg', '체중 2kg → 2.3kg', '최근 체중 2.45kg']);
  assert.equal(m[1].sub, '+15%');
  // 기록이 하나면 첫 체중만
  assert.deepEqual(titles({ ...empty, weights: [w('a', '2025-01-01', 2)] }), ['첫 체중 2kg']);
});

test('사진: 생활일지 사진을 날짜별로 묶고 (크게 보기용으로 전부), 사진 없는 일지는 빠짐', () => {
  const m = buildTimeline(pet(), { ...empty, logs: [log('1', '2025-07-01', ['a', 'b']), log('2', '2025-07-01', ['c', 'd', 'e']), log('3', '2025-07-02', []), log('4', '2025-07-03', ['z'], 'B')] }, TODAY);
  assert.equal(m.length, 1);
  assert.equal(m[0].title, '사진 5장');
  assert.deepEqual(m[0].photos, ['a', 'b', 'c', 'd', 'e']);
});

test('등록일·미래 기록·잘못된 날짜', () => {
  const t = buildTimeline(pet({ createdAt: new Date(2025, 8, 1, 12).getTime() }), { ...empty, weights: [w('a', '2027-01-01', 3), w('b', 'nope', 3)] }, TODAY);
  assert.deepEqual(t.map((x) => `${x.date} ${x.title}`), ['2025-09-01 다로펫에 함께 기록 시작']);
});

test('지난해 오늘: 같은 월·일만, 생일은 빼고, 가까운 해 먼저', () => {
  const m = buildTimeline(pet({ birthDate: '2023-12-17' }), { ...empty, vaccines: [vac('1', '종합백신', '2025-12-17'), vac('2', '광견병', '2024-12-17'), vac('3', '코로나', '2025-12-16')] }, TODAY);
  const o = onThisDay(m, TODAY);
  assert.deepEqual(o.map((x) => `${x.yearsAgo} ${x.moment.title}`), ['1 첫 종합백신', '2 성견이 됐어요', '2 첫 광견병', '3 다로 태어난 날']);
  assert.equal(onThisDayLine(o), '1년 전 오늘: 첫 종합백신 외 3개');
  assert.equal(onThisDayLine([]), undefined);
});

test('연도 묶기·날짜 표시', () => {
  const g = groupByYear(buildTimeline(pet({ birthDate: '2024-03-05' }), empty, TODAY));
  assert.deepEqual(g.map((y) => y.year), ['2026', '2025', '2024']);
  assert.equal(dayLabel('2026-12-17'), '12/17(목)');
});
