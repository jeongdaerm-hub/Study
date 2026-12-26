/** 어제랑 같게: 밥·약만, 약은 하나씩, 두 번 기록 막기, 식욕 신호가 가려지지 않게 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import { copyLogId, sameAsYesterday, sameSummary } from '../src/logic/sameAsYesterday.ts';
import { findUnusual, usualLine } from '../src/logic/unusual.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { isAbnormalLog, logDetail } from '../src/logic/logDetail.ts';
import { isLog } from '../src/logic/validate.ts';
import type { DailyLog, Pet, PetDb, Schedule } from '../src/types.ts';

const at = (h: number, m = 0) => new Date(2026, 11, 26, h, m);
const NOW = at(21);
const TODAY = '2026-12-26';
const YDAY = '2026-12-25';
let seq = 0;
const L = (date: string, time: string, kind: DailyLog['kind'], extra: Partial<DailyLog> = {}): DailyLog => ({ id: `l${seq++}`, petId: 'A', date, time, kind, memo: '', photos: [], ...extra });
const S = (extra: Partial<Schedule> = {}): Schedule => ({ id: 's1', petId: 'A', type: 'medicine', title: '심장약', dateTime: at(8).toISOString(), memo: '', remindBefore: 0, repeat: 'daily', done: false, ...extra });
const run = (logs: DailyLog[], sch: Schedule[] = [], now = NOW) => sameAsYesterday(logs, sch, 'A', now);

test('밥: 종류·양·시각을 그대로, 메모·사진은 빼고, 복사 표시를 남김', () => {
  const src = L(YDAY, '08:00', 'meal', { food: '연어 사료', amount: 50, memo: '조금 남김', photos: ['idb:1'] });
  const [i] = run([src]);
  assert.equal(i.state, 'ready');
  assert.equal(i.preset, true);
  assert.deepEqual(i.log, { id: copyLogId(src.id, TODAY), petId: 'A', date: TODAY, time: '08:00', kind: 'meal', memo: '', photos: [], copiedFrom: YDAY, food: '연어 사료', amount: 50 });
  assert.ok(isLog(i.log));
});

test('밥·약만: 물·배변·소변·구토·기분·숨·산책·메모는 목록에 없음', () => {
  const others = (['water', 'poop', 'pee', 'vomit', 'mood', 'sound', 'breath', 'walk', 'note'] as const).map((k) => L(YDAY, '09:00', k));
  assert.deepEqual(run(others), []);
  assert.equal(sameSummary(run(others)), '어제 밥·약 기록이 없어요');
});

test('자동 급식기·영양제 자동 기록·건너뛴 약·다른 아이·그저께는 빼기', () => {
  assert.deepEqual(
    run([
      L(YDAY, '08:00', 'meal', { feederId: 'f1' }),
      L(YDAY, '08:00', 'medicine', { medicine: '유산균', dose: 'given', supplement: true, autoDose: true }),
      L(YDAY, '09:00', 'medicine', { medicine: '항생제', dose: 'skipped' }),
      L(YDAY, '08:00', 'meal', { petId: 'B' }),
      L('2026-12-24', '08:00', 'meal'),
    ]),
    [],
  );
});

test('약은 처음에 골라 두지 않음 (하나씩 확인), 고르면 줬어요로', () => {
  const [i] = run([L(YDAY, '09:00', 'medicine', { medicine: ' 항생제 ', dose: 'given' })]);
  assert.equal(i.state, 'ready');
  assert.equal(i.pickable, true);
  assert.equal(i.preset, false);
  assert.equal(i.log.medicine, '항생제');
  assert.equal(i.log.dose, 'given');
  assert.equal(i.log.supplement, undefined);
});

test('약: 오늘 이미 줬으면(시간이 멀어도, 이름 띄어쓰기·대소문자 달라도) 못 고름', () => {
  const y = L(YDAY, '08:00', 'medicine', { medicine: 'Pill A', dose: 'given' });
  const [i] = run([y, L(TODAY, '14:00', 'medicine', { medicine: 'pill  a', dose: 'given' })]);
  assert.equal(i.state, 'given');
  assert.equal(i.pickable, false);
  assert.match(i.note, /14:00/);
  // 오늘 '건너뜀'은 준 게 아님
  assert.equal(run([y, L(TODAY, '08:00', 'medicine', { medicine: 'Pill A', dose: 'skipped' })])[0].state, 'ready');
});

test('약: 어제 두 번, 오늘 아침 한 번 → 아침은 이미, 저녁만 고를 수 있음', () => {
  const y = [L(YDAY, '08:00', 'medicine', { medicine: '약', dose: 'given' }), L(YDAY, '20:00', 'medicine', { medicine: '약', dose: 'given' })];
  assert.deepEqual(run([...y, L(TODAY, '08:10', 'medicine', { medicine: '약', dose: 'given' })]).map((i) => i.state), ['given', 'ready']);
});

test('약: 일정이 있으면 여기서 기록하지 않고 오늘 할 일로, 끝난 일정 약은 막기', () => {
  const y = L(YDAY, '08:00', 'medicine', { medicine: '심장약', dose: 'given', scheduleId: 's1' });
  const due = run([y], [S()])[0];
  assert.equal(due.state, 'schedule');
  assert.equal(due.pickable, false);
  assert.match(due.note, /오늘 할 일/);
  assert.match(run([y], [S({ repeat: 'monthly', dateTime: new Date(2027, 0, 25, 8).toISOString() })])[0].note, /다음 예정은 1월 25일/);
  assert.equal(run([y], [S({ done: true })])[0].state, 'ended');
  assert.equal(run([y], [])[0].state, 'ended', '지운 일정');
  // 손으로 적은 기록이라도 같은 이름의 진행 중 일정이 있으면 일정 쪽으로
  assert.equal(run([L(YDAY, '08:00', 'medicine', { medicine: '심장약', dose: 'given' })], [S()])[0].state, 'schedule');
  // 다른 아이의 일정과는 상관없음
  assert.equal(run([L(YDAY, '08:00', 'medicine', { medicine: '심장약', dose: 'given' })], [S({ petId: 'B' })])[0].state, 'ready');
});

test('아직 안 된 시간은 못 고름, 1시간 안쪽으로 먼저 준 건 지금 시각으로', () => {
  const y = [L(YDAY, '08:00', 'meal'), L(YDAY, '19:00', 'meal')];
  const early = run(y, [], at(7, 20));
  assert.deepEqual(early.map((i) => i.state), ['ready', 'later']);
  assert.equal(early[0].log.time, '07:20');
  assert.equal(run(y, [], at(6, 59))[0].state, 'later');
  assert.equal(run(y, [], at(0, 5)).every((i) => !i.pickable), true);
});

test('밥: 비슷한 시간에 오늘 기록이 있으면 안 골라 두지만, 정말 또 줬으면 고를 수 있음', () => {
  const y = [L(YDAY, '08:00', 'meal'), L(YDAY, '19:00', 'meal')];
  const r = run([...y, L(TODAY, '08:20', 'meal')]);
  assert.deepEqual(r.map((i) => [i.state, i.pickable, i.preset]), [['similar', true, false], ['ready', true, true]]);
  assert.equal(sameSummary(r), '밥 1개');
  // 급식기가 자동으로 적은 오늘 밥은 사람이 준 밥과 짝짓지 않음
  assert.equal(run([y[0], L(TODAY, '08:00', 'meal', { feederId: 'f' })])[0].state, 'ready');
});

test('같은 요청 두 번: 옮긴 뒤에는 못 고르고 ID 가 같아 한 줄만', () => {
  const src = L(YDAY, '08:00', 'meal', { amount: 50 });
  const first = run([src])[0];
  const again = run([src, first.log])[0];
  assert.equal(again.state, 'copied');
  assert.equal(again.pickable, false);
  assert.equal(again.log.id, first.log.id);
  assert.equal(sameSummary(run([src, first.log])), '지금 옮길 기록이 없어요');
  // 옮긴 뒤 시각을 고쳐도 다시 안 생김
  assert.equal(run([src, { ...first.log, time: '12:30', copiedFrom: undefined }])[0].state, 'copied');
  // 되돌리면(지우면) 다시 옮길 수 있음
  assert.equal(run([src])[0].state, 'ready');
});

test('매일 이어서 복사해도 ID 가 길어지지 않음, 원본이 같은 두 줄도 따로', () => {
  assert.equal(copyLogId(copyLogId(copyLogId('abc', '2026-12-24'), YDAY), TODAY), `copy-${TODAY}-abc`);
  const two = run([L(YDAY, '08:00', 'meal', { id: 'abc' }), L(YDAY, '18:00', 'meal', { id: 'copy-2026-12-24-abc' })]);
  assert.equal(new Set(two.map((i) => i.log.id)).size, 2);
});

test('강아지·고양이 같은 규칙, 달·해가 바뀌어도 어제를 찾음', () => {
  const r = sameAsYesterday([L('2026-12-31', '08:00', 'meal')], [], 'A', new Date(2027, 0, 1, 12));
  assert.equal(r[0].log.date, '2027-01-01');
});

test('화면 표시: 전날 복사, 빨간 글씨는 아님, 표시가 없으면 예전 그대로', () => {
  assert.equal(logDetail(L(TODAY, '08:00', 'meal', { food: '사료', amount: 50, copiedFrom: YDAY })), '사료 · 50g · 🔁 전날 복사');
  assert.equal(logDetail(L(TODAY, '08:00', 'meal', { food: '사료', amount: 50 })), '사료 · 50g');
  assert.equal(isAbnormalLog(L(TODAY, '08:00', 'meal', { copiedFrom: YDAY })), false);
  assert.equal(isLog({ ...L(TODAY, '08:00', 'meal'), copiedFrom: 'x' }), false);
});

/* ───────── 식욕 신호가 복사값으로 가려지지 않게 ───────── */
const day = (n: number) => toDateKey(addDays(NOW, -n));
const meals = (from: number, to: number, g: number, extra: Partial<DailyLog> = {}) => Array.from({ length: to - from + 1 }, (_, i) => L(day(from + i), '08:00', 'meal', { amount: g, ...extra }));

test("식욕: 최근 식사가 복사 기록이면 '식사 비슷해요'라고 하지 않음", () => {
  const r = findUnusual([...meals(4, 17, 100), ...meals(1, 3, 100, { copiedFrom: YDAY })], [], 'A', NOW);
  assert.deepEqual(r.checked, []);
  assert.equal(r.mealCopied, true);
  const line = usualLine(r)!;
  assert.doesNotMatch(line, /비슷해요/);
  assert.match(line, /비교하지 않았어요/);
});

test('식욕: 평소가 복사 기록이어도 직접 적은 최근 양이 줄면 알려 줌', () => {
  const r = findUnusual([...meals(4, 17, 100, { copiedFrom: YDAY }), ...meals(1, 3, 40)], [], 'A', NOW);
  assert.equal(r.items[0]?.key, 'mealG');
  assert.equal(r.items[0]?.pct, -60);
});

test('식욕: 복사한 날이 하루 섞여도 직접 적은 이틀로 줄어든 걸 찾음', () => {
  const r = findUnusual([...meals(4, 17, 100), ...meals(1, 2, 40), ...meals(3, 3, 100, { copiedFrom: YDAY })], [], 'A', NOW);
  assert.equal(r.items[0]?.pct, -60);
  assert.equal(r.mealCopied, undefined);
});

test('식욕: 복사 기록이 없으면 결과가 예전과 같은 모양', () => {
  assert.deepEqual(findUnusual([...meals(4, 17, 100), ...meals(1, 3, 100)], [], 'A', NOW), { items: [], checked: ['mealG'] });
});

test('병원 요약: 옮긴 식사가 몇 번인지 알려 줌, 없으면 예전 그대로', () => {
  const pet: Pet = { id: 'A', name: '나비', species: 'cat', breed: '', sex: 'F', neutered: true, birthDate: '', createdAt: 0 };
  const db = (logs: DailyLog[]): PetDb => ({ pets: [pet], visits: [], labs: [], vaccines: [], weights: [], logs, schedules: [], feeders: [] });
  const b = buildVetBrief(db([...meals(2, 3, 50), ...meals(0, 1, 50, { copiedFrom: YDAY })]), pet, NOW);
  assert.equal(b.copiedMeals, 2);
  assert.match(vetBriefText(b), /식사 기록 중 2회는 전날 기록을 그대로 옮긴/);
  const plain = buildVetBrief(db(meals(0, 3, 50)), pet, NOW);
  assert.equal('copiedMeals' in plain, false);
  assert.doesNotMatch(vetBriefText(plain), /옮긴/);
});
