import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import { completeFace, faceTotal, moodDetail, moodSignals, recentConcerns, signsFor } from '../src/logic/mood.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import { isLog } from '../src/logic/validate.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import type { DailyLog, FaceScores, MoodSign, PetDb } from '../src/types.ts';

const NOW = new Date(2026, 11, 19, 20, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const M = (n: number, signs: MoodSign[], extra: Partial<DailyLog> = {}): DailyLog => ({
  id: `m${seq++}`, petId: 'A', date: day(n), time: '21:00', kind: 'mood', signs, memo: '', photos: [], ...extra,
});
const L = (n: number, kind: DailyLog['kind'], amount?: number): DailyLog => ({
  id: `l${seq++}`, petId: 'A', date: day(n), time: '09:00', kind, amount, memo: '', photos: [],
});
const range = (from: number, to: number, f: (n: number) => DailyLog[]) => Array.from({ length: to - from + 1 }, (_, i) => f(from + i)).flat();
const FACE0: FaceScores = { ears: 0, eyes: 0, muzzle: 0, whiskers: 0, head: 0 };
const db = (logs: DailyLog[]): PetDb => ({
  pets: [{ id: 'A', name: '다로', species: 'cat', breed: '', sex: 'U', neutered: false, createdAt: '' } as unknown as PetDb['pets'][number]],
  visits: [], labs: [], vaccines: [], weights: [], logs, schedules: [], feeders: [],
});

test('숨는 날이 최근 3일 중 2일이고 평소엔 드물면 알려 줌', () => {
  const logs = [...range(3, 16, (n) => [M(n, n === 10 ? ['hiding'] : ['play'])]), M(0, ['hiding']), M(1, ['hiding'])];
  const r = moodSignals(logs, 'A', NOW);
  const h = r.find((x) => x.key === 'mood-hiding');
  assert.ok(h);
  assert.equal(h.level, 'watch');
  assert.match(h.text, /최근 3일 중 2일 '숨어 있어요', 평소\(2주\)엔 체크한 14일 중 1일/);
});

test('하루만 체크한 행동은 알리지 않음 (오알림 방지)', () => {
  const logs = [M(0, ['hiding']), M(1, ['play'])];
  assert.equal(moodSignals(logs, 'A', NOW).filter((x) => x.key === 'mood-hiding').length, 0);
});

test('평소 기록이 적으면 비교 문구 없이 최근만 알려 줌', () => {
  const logs = [M(0, ['vocal']), M(2, ['vocal'])];
  const r = moodSignals(logs, 'A', NOW);
  assert.match(r[0].text, /^최근 3일 중 2일 '평소보다 많이 울어요'$/);
});

test('평소에도 자주 있던 행동은 이어지고 있다고 알려 줌', () => {
  const logs = [...range(3, 16, (n) => [M(n, ['overgroom'])]), M(0, ['overgroom']), M(1, ['overgroom'])];
  const r = moodSignals(logs, 'A', NOW);
  assert.match(r.find((x) => x.key === 'mood-overgroom')!.text, /2주 넘게 이어지고 있어요/);
});

test('평소 자주 놀던 아이가 최근 3일 놀이 체크가 없으면 알려 줌', () => {
  const logs = [...range(3, 16, (n) => [M(n, ['play', 'relaxed'])]), M(0, ['relaxed']), M(1, ['relaxed'])];
  const r = moodSignals(logs, 'A', NOW);
  const p = r.find((x) => x.key === 'mood-less-play');
  assert.ok(p);
  assert.match(p.text, /최근 3일 '잘 놀아요' 체크가 없어요/);
  assert.equal(r.filter((x) => x.key === 'mood-less-relaxed').length, 0);
});

test('최근 체크가 하루뿐이면 좋은 행동이 줄었다고 하지 않음', () => {
  const logs = [...range(3, 16, (n) => [M(n, ['play'])]), M(0, ['relaxed'])];
  assert.equal(moodSignals(logs, 'A', NOW).filter((x) => x.key === 'mood-less-play').length, 0);
});

test('오늘 살펴볼 행동이 3개 이상이면 한 줄로 알려 줌', () => {
  const r = moodSignals([M(0, ['hiding', 'lethargic', 'irritable', 'play'])], 'A', NOW);
  assert.equal(r[0].key, 'mood-today');
  assert.match(r[0].text, /오늘 살펴볼 행동 3개/);
});

test('표정 체크: 합계 4 이상이면 병원에 물어보라고, 1~3은 지켜보기, 0은 편안', () => {
  const hi = moodSignals([M(0, [], { face: { ears: 2, eyes: 1, muzzle: 1, whiskers: 0, head: 0 } })], 'A', NOW);
  assert.equal(hi[0].level, 'vet');
  assert.match(hi[0].text, /오늘 표정 체크: 불편해 보이는 신호가 여러 개예요 \(3곳\)/);
  const mid = moodSignals([M(1, [], { face: { ...FACE0, eyes: 1 } })], 'A', NOW);
  assert.equal(mid[0].level, 'watch');
  assert.match(mid[0].text, /어제 표정 체크: 불편해 보이는 신호 1곳/);
  const ok = moodSignals([M(0, [], { face: FACE0 })], 'A', NOW);
  assert.equal(ok[0].level, 'ok');
  assert.equal(moodSignals([M(2, [], { face: { ...FACE0, ears: 2, eyes: 2 } })], 'A', NOW).length, 0, '이틀 지난 표정은 안 씀');
});

test('다른 아이 기록은 섞지 않음', () => {
  const logs = [M(0, ['hiding'], { petId: 'B' }), M(1, ['hiding'], { petId: 'B' })];
  assert.equal(moodSignals(logs, 'A', NOW).length, 0);
});

test('홈 상태: 식사 변화 + 행동 변화가 같이 보이면 묶은 줄을 맨 위에', () => {
  const logs = [
    ...range(4, 17, (n) => [L(n, 'meal', 60)]),
    ...range(1, 3, (n) => [L(n, 'meal', 25)]),
    M(0, ['hiding']),
    M(1, ['hiding']),
  ];
  const items = statusItems(db(logs), 'A', NOW);
  const combo = items.find((i) => i.key === 'mood-combo');
  assert.ok(combo);
  assert.match(combo.text, /식사 변화와 행동 변화가 같이 보여요.*진단 아님/);
  assert.ok(items.findIndex((i) => i.key === 'mood-combo') < items.findIndex((i) => i.key === 'mood-hiding'));
  assert.ok(items.some((i) => i.key === 'unusual-mealG'), '기존 평소와 다름 줄도 그대로');
});

test('홈 상태: 행동 체크가 없으면 예전과 같은 항목만', () => {
  const items = statusItems(db([L(0, 'water', 100)]), 'A', NOW);
  assert.equal(items.filter((i) => i.key.startsWith('mood')).length, 0);
});

test('저장 형식 검사: 기분·행동 기록은 통과, 모르는 행동·표정 값은 거름', () => {
  assert.equal(isLog(M(0, ['play', 'hiding'], { face: FACE0 })), true);
  assert.equal(isLog(M(0, ['fly' as MoodSign])), false);
  assert.equal(isLog(M(0, [], { face: { ...FACE0, ears: 3 } as unknown as FaceScores })), false);
  assert.equal(isLog(M(0, [], { face: { ears: 0 } as unknown as FaceScores })), false);
  assert.equal(isLog(L(0, 'meal', 50)), true, '예전 기록은 그대로 통과');
});

test('종마다 고를 수 있는 행동이 다름', () => {
  assert.ok(!signsFor('cat').includes('panting'));
  assert.ok(signsFor('cat').includes('undergroom'));
  assert.ok(!signsFor('dog').includes('undergroom'));
  assert.ok(signsFor('dog').includes('panting'));
});

test('생활일지 요약 줄과 표정 합계', () => {
  assert.equal(moodDetail(M(0, ['play', 'hiding'], { face: { ...FACE0, eyes: 2 } })), '잘 놀아요 · 숨어 있어요 · 표정 체크 1곳 신호');
  assert.deepEqual(faceTotal({ ears: 1, eyes: 2, muzzle: 0, whiskers: 1, head: 0 }), { total: 4, count: 3 });
});

test('병원 요약: 기간 안 살펴볼 행동과 기분 메모가 들어감', () => {
  const logs = [M(0, ['hiding', 'play'], { memo: '밤에 침대 밑' }), M(2, ['hiding']), M(3, ['vocal']), M(20, ['litter'])];
  assert.deepEqual(recentConcerns(logs, 'A', NOW, 7), [{ sign: 'hiding', days: 2 }, { sign: 'vocal', days: 1 }]);
  const b = buildVetBrief(db(logs), db(logs).pets[0], NOW, 7);
  assert.deepEqual(b.behaviors, ['숨어 있어요 2일', '평소보다 많이 울어요 1일']);
  const text = vetBriefText(b);
  assert.match(text, /보호자가 본 행동: 숨어 있어요 2일, 평소보다 많이 울어요 1일/);
  assert.match(text, /기분·행동.*밤에 침대 밑/);
});

test('표정 체크: 5칸을 다 골라야 저장값이 생김 (안 고른 칸을 없음으로 보지 않음)', () => {
  assert.equal(completeFace({}), null);
  assert.equal(completeFace({ ears: 0, eyes: 0, muzzle: 0, whiskers: 0 }), null, '하나 빠짐');
  assert.equal(completeFace({ ...FACE0, head: -1 as unknown as 0 }), null, '고르지 않은 표시값');
  assert.deepEqual(completeFace(FACE0), FACE0);
  assert.deepEqual(completeFace({ ears: 2, eyes: 1, muzzle: 0, whiskers: 1, head: 0 }), { ears: 2, eyes: 1, muzzle: 0, whiskers: 1, head: 0 });
});
