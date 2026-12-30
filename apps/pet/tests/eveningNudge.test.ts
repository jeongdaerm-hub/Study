/** 저녁 기록 알림: 기본 꺼짐, 하루 한 번, 기록했으면 안 울림, 꾸짖지 않음 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EVENING, eveningNotices, eveningSig, eveningStatus, namesLine, planEvening, readEveningSettings, type EveningBook } from '../src/logic/eveningNudge.ts';
import type { DailyLog, Pet, WeightEntry } from '../src/types.ts';

const NOW = new Date(2026, 11, 26, 15, 0);
const TODAY = '2026-12-26';
const pet = (id: string, name: string, species: Pet['species'], order?: number): Pet => ({ id, name, species, breed: '', sex: 'U', neutered: false, birthDate: '', createdAt: order ?? 0, order });
const dog = pet('d', '초코', 'dog', 1);
const cat = pet('c', '나비', 'cat', 2);
const log = (petId: string, extra: Partial<DailyLog> = {}): DailyLog => ({ id: `l-${petId}`, petId, date: TODAY, time: '09:00', kind: 'meal', memo: '', photos: [], ...extra });
const ON = { on: true, hour: 21 };
const plan = (pets: Pet[], logs: DailyLog[] = [], weights: WeightEntry[] = [], s = ON, now = NOW) => eveningNotices(s, pets, logs, weights, now);

test('기본은 꺼짐, 이상한 값도 꺼짐·9시로', () => {
  assert.deepEqual(readEveningSettings(undefined), { on: false, hour: 21 });
  assert.deepEqual(readEveningSettings({ on: 'yes', hour: 3 }), DEFAULT_EVENING);
  assert.deepEqual(readEveningSettings({ on: true, hour: 19 }), { on: true, hour: 19 });
  assert.deepEqual(plan([dog], [], [], DEFAULT_EVENING), []);
});

test('켜면 하루에 하나씩 7일 치, 정한 시각에', () => {
  const n = plan([dog, cat]);
  assert.equal(n.length, 7);
  assert.equal(new Set(n.map((x) => x.key)).size, 7);
  assert.ok(n.every((x) => x.at.getHours() === 21 && x.at.getMinutes() === 0));
  assert.equal(n[0].key, TODAY);
  assert.equal(n[0].title, '🐾 오늘 초코·나비 어땠어요?');
});

test('오늘 모두 기록했으면 오늘은 없음, 내일부터는 그대로', () => {
  const n = plan([dog, cat], [log('d'), log('c')]);
  assert.equal(n[0].key, '2026-12-27');
  assert.equal(n.length, 6);
});

test('한 마리만 기록했으면 남은 아이 이름만', () => {
  assert.equal(plan([dog, cat], [log('d')])[0].title, '🐾 오늘 나비 어땠어요?');
});

test("자동 급식기·영양제 자동 기록만 있으면 '기록함'이 아님, 체중·어제랑 같게는 기록으로 침", () => {
  assert.equal(plan([cat], [log('c', { feederId: 'f' }), log('c', { id: 'x', kind: 'medicine', autoDose: true })])[0].key, TODAY);
  assert.equal(plan([cat], [], [{ id: 'w', petId: 'c', date: TODAY, kg: 4 }])[0].key, '2026-12-27');
  assert.equal(plan([cat], [log('c', { copiedFrom: '2026-12-25' })])[0].key, '2026-12-27');
  assert.equal(plan([cat], [log('c', { date: '2026-12-25' })])[0].key, TODAY, '어제 기록은 오늘 기록이 아님');
});

test('이미 지난 시각이면 오늘은 건너뜀, 반려동물이 없으면 없음', () => {
  const late = plan([dog], [], [], ON, new Date(2026, 11, 26, 21, 0));
  assert.equal(late.find((n) => !n.past)!.key, '2026-12-27');
  assert.deepEqual(planEvening({}, late).add.map((n) => n.key).slice(0, 1), ['2026-12-27'], '지난 것은 새로 안 걸음');
  assert.deepEqual(plan([]), []);
});

test('말: 꾸짖지 않고 건강 내용이 없음, 긴 이름도 껍데기 한도 안', () => {
  const many = [1, 2, 3, 4].map((i) => pet(`p${i}`, '가'.repeat(20), 'dog', i));
  const n = plan(many)[0];
  assert.ok(n.title.length <= 120 && n.body.length <= 400);
  assert.match(n.title, /외 2마리/);
  for (const x of plan([dog, cat])) assert.doesNotMatch(x.title + x.body, /안 했|안 남|아직|잊|배변|구토|약|병원/);
  assert.equal(namesLine(['초코']), '초코');
});

test('장부: 그대로면 아무것도 안 함, 기록하면 오늘 것만 취소, 끄면 모두 취소', () => {
  const w = plan([dog]);
  const book: EveningBook = Object.fromEntries(w.map((n, i) => [n.key, { id: `n${i}`, sig: eveningSig(n) }]));
  assert.deepEqual(planEvening(book, w), { cancel: [], add: [] });
  assert.deepEqual(planEvening(book, plan([dog], [log('d')])), { cancel: [TODAY], add: [] });
  assert.equal(planEvening(book, []).cancel.length, 7);
  // 시각을 바꾸면 모두 취소하고 새로 → 하루에 두 번 울리지 않음
  const moved = planEvening(book, plan([dog], [], [], { on: true, hour: 20 }));
  assert.equal(moved.cancel.length, 7);
  assert.equal(moved.add.length, 7);
  // 첫 실행
  assert.equal(planEvening({}, w).add.length, 7);
});

/* ───────── 2026-12-28 폰에서 안 울린 문제 ───────── */
const bookOf = (n: ReturnType<typeof plan>): EveningBook => Object.fromEntries(n.map((x, i) => [x.key, { id: `n${i}`, sig: eveningSig(x) }]));
const at = (h: number, m = 0) => new Date(2026, 11, 26, h, m);

test('시각이 막 지났을 때 앱을 열어도, 폰이 늦게 줄 오늘 알림을 지우지 않음', () => {
  const book = bookOf(plan([dog]));
  for (const now of [at(21, 0), at(21, 5), at(22, 30)]) {
    const p = planEvening(book, plan([dog], [], [], ON, now));
    assert.ok(!p.cancel.includes(TODAY), String(now));
    assert.ok(!p.add.some((n) => n.key === TODAY), '두 번 걸지도 않음');
  }
  // 앱을 새로 켜서 모두 다시 걸 때도 오늘 것은 그대로
  const r = planEvening(book, plan([dog], [], [], ON, at(21, 5)), true);
  assert.ok(!r.cancel.includes(TODAY) && !r.add.some((n) => n.key === TODAY));
  assert.equal(r.cancel.length, 6);
});

test('늦게 올 알림이라도 그사이 기록했거나 껐으면 취소', () => {
  const book = bookOf(plan([dog]));
  assert.ok(planEvening(book, plan([dog], [log('d')], [], ON, at(21, 5))).cancel.includes(TODAY));
  assert.ok(planEvening(book, plan([dog], [], [], DEFAULT_EVENING, at(21, 5))).cancel.includes(TODAY));
  // 한 마리만 기록: 이미 걸린 것은 그대로 (남은 아이가 있음)
  assert.ok(!planEvening(bookOf(plan([dog, cat])), plan([dog, cat], [log('d')], [], ON, at(21, 5))).cancel.includes(TODAY));
});

test('앱을 켤 때 다시 걸기: 날마다 하나씩만 (취소한 만큼 다시)', () => {
  const w = plan([dog]);
  const r = planEvening(bookOf(w), w, true);
  assert.deepEqual([...r.cancel].sort(), r.add.map((n) => n.key).sort());
  assert.equal(r.add.length, 7);
});

test('설정의 안내 줄: 오늘 울리는지, 안 울리면 왜', () => {
  const st = (logs: DailyLog[], now: Date, s = ON, pets = [dog, cat]) => eveningStatus(s, pets, logs, [], now);
  assert.equal(st([], NOW), '오늘 오후 9시에 울릴 예정이에요 (오늘 기록 없는 아이: 초코·나비).');
  assert.match(st([log('d')], NOW), /나비\)/);
  assert.equal(st([log('d'), log('c')], NOW), '오늘은 이미 기록이 있어서 안 울려요.');
  assert.match(st([], at(21, 10)), /지났어요. 다음은 내일/);
  assert.equal(st([], NOW, DEFAULT_EVENING), '');
  assert.match(st([], NOW, ON, []), /등록하면/);
});
