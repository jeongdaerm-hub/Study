import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet, PeeStatus, PetDb } from '../src/types.ts';
import { peeCount, peeSignal } from '../src/logic/pee.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import { makeQuickLog, quickFromSearch, quickText } from '../src/logic/quickLog.ts';
import { isLog } from '../src/logic/validate.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { findUnusual } from '../src/logic/unusual.ts';

const NOW = new Date(2026, 11, 19, 13, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const pee = (daysAgo: number, status: PeeStatus, time = '09:00', petId = 'c1'): DailyLog => ({
  id: `p${seq++}`, petId, date: day(daysAgo), time, kind: 'pee', pee: status, memo: '', photos: [],
});
const maleCat: Pick<Pet, 'id' | 'species' | 'sex'> = { id: 'c1', species: 'cat', sex: 'M' };
const femaleCat: Pick<Pet, 'id' | 'species' | 'sex'> = { id: 'c1', species: 'cat', sex: 'F' };
const dog: Pick<Pet, 'id' | 'species' | 'sex'> = { id: 'c1', species: 'dog', sex: 'M' };

test('소변 기록이 없으면 알리지 않음 (used=false)', () => {
  const r = peeSignal([], maleCat, NOW);
  assert.equal(r.level, 'ok');
  assert.equal(r.used, false);
});

test('힘주는데 안 나옴 24시간 안 → 바로 병원, 수컷 고양이는 응급 문구', () => {
  const r = peeSignal([pee(0, 'strain', '11:30')], maleCat, NOW);
  assert.equal(r.level, 'vet');
  assert.match(r.message, /수컷 고양이/);
  const f = peeSignal([pee(0, 'strain', '11:30')], femaleCat, NOW);
  assert.equal(f.level, 'vet');
  assert.doesNotMatch(f.message, /수컷/);
  assert.equal(peeSignal([pee(1, 'strain', '20:00')], dog, NOW).level, 'vet'); // 어제 밤 = 17시간 전
});

test('힘주기만 한 게 하루 넘게 지났으면 지켜보기', () => {
  assert.equal(peeSignal([pee(3, 'strain')], maleCat, NOW).level, 'watch');
});

test('피 섞인 소변 7일 안 → 병원 권장, 8일 전은 무시', () => {
  assert.equal(peeSignal([pee(5, 'blood')], femaleCat, NOW).level, 'vet');
  assert.equal(peeSignal([pee(8, 'blood')], femaleCat, NOW).level, 'ok');
});

test('이틀 동안 조금만 2번 → 지켜보기, 화장실 밖 → 지켜보기', () => {
  assert.equal(peeSignal([pee(0, 'small', '08:00'), pee(1, 'small')], maleCat, NOW).level, 'watch');
  assert.equal(peeSignal([pee(0, 'small', '08:00')], maleCat, NOW).level, 'ok');
  assert.equal(peeSignal([pee(4, 'outside')], maleCat, NOW).level, 'watch');
});

test('매일 적던 아이가 하루 넘게 소변 기록 없음 → 확인 신호, 가끔 적는 집은 알리지 않음', () => {
  const daily = [1, 2, 3, 4, 5].map((n) => pee(n, 'normal', '08:00'));
  // 마지막 기록 어제 08:00 → 지금(13:00)까지 29시간
  const r = peeSignal(daily, maleCat, NOW);
  assert.equal(r.level, 'watch');
  assert.match(r.message, /마지막 소변 기록/);
  // 오늘 이미 봤으면 ok
  assert.equal(peeSignal([...daily, pee(0, 'normal', '10:00')], maleCat, NOW).level, 'ok');
  // 가끔 적는 집 (7일 중 2일) → 알리지 않음
  assert.equal(peeSignal([pee(3, 'normal'), pee(5, 'normal')], maleCat, NOW).level, 'ok');
});

test('다른 반려동물 기록은 섞지 않음', () => {
  assert.equal(peeSignal([pee(0, 'strain', '11:00', 'other')], maleCat, NOW).level, 'ok');
});

test('peeCount: 힘주기만 한 기록은 셈에서 뺌', () => {
  assert.equal(peeCount([pee(0, 'normal'), pee(0, 'small'), pee(0, 'strain'), pee(1, 'normal')], 'c1', day(0)), 2);
});

const db = (logs: DailyLog[]): PetDb => ({
  pets: [{ id: 'c1', name: '다로', species: 'cat', breed: '먼치킨', sex: 'M', neutered: true, birthDate: '', createdAt: 1 }],
  visits: [], labs: [], vaccines: [], weights: [], logs, schedules: [], feeders: [],
});

test('홈 상태: 소변을 안 적는 집은 예전 그대로, 막힘이면 맨 위에 병원', () => {
  assert.equal(statusItems(db([]), 'c1', NOW).some((i) => i.key === 'pee'), false);
  const items = statusItems(db([pee(0, 'strain', '12:00')]), 'c1', NOW);
  assert.equal(items[0].key, 'pee');
  assert.equal(items[0].level, 'vet');
});

test('원탭 소변: 정상으로 저장, 위젯 주소 ?quick=pee 허용', () => {
  const l = makeQuickLog([], 'c1', 'pee', NOW, 'q1');
  assert.equal(l.kind, 'pee');
  assert.equal(l.pee, 'normal');
  assert.equal(quickText(l), '🚽 13:00 소변 · 정상');
  assert.equal(quickFromSearch('?quick=pee'), 'pee');
  assert.equal(quickFromSearch('?quick=meal'), 'meal'); // 예전 값 그대로
});

test('저장 형식 검사: 소변 기록 통과, 이상한 상태값은 거부', () => {
  assert.equal(isLog(pee(0, 'normal')), true);
  assert.equal(isLog({ ...pee(0, 'normal'), pee: 'weird' }), false);
  // 예전 기록(소변 칸 없음)은 그대로 통과
  assert.equal(isLog({ id: 'a', petId: 'c1', date: day(0), time: '08:00', kind: 'poop', poop: 'normal', memo: '', photos: [] }), true);
});

test('병원 요약: 소변 적었으면 횟수·이상 표시, 안 적었으면 줄 없음', () => {
  const pet = db([]).pets[0];
  const withPee = db([pee(0, 'normal'), pee(1, 'blood', '07:00'), pee(1, 'strain', '06:00')]);
  const b = buildVetBrief(withPee, pet, NOW);
  assert.equal(b.peeCount, 2);
  assert.equal(b.peeIssues.length, 2);
  assert.match(vetBriefText(b), /소변: 2회, 이상 2회/);
  assert.doesNotMatch(vetBriefText(buildVetBrief(db([]), pet, NOW)), /소변:/);
});

test('평소와 다름: 소변 횟수가 평소보다 많이 늘면 알림', () => {
  const logs: DailyLog[] = [];
  for (let n = 4; n <= 17; n++) logs.push(pee(n, 'normal', '08:00'), pee(n, 'normal', '20:00'));
  for (let n = 1; n <= 3; n++) for (const t of ['06:00', '10:00', '14:00', '18:00', '22:00']) logs.push(pee(n, 'normal', t));
  const r = findUnusual(logs, [], 'c1', NOW);
  const item = r.items.find((i) => i.key === 'peeCount');
  assert.ok(item);
  assert.match(item!.text, /소변 횟수/);
});
