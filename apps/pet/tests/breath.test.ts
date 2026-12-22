/** 2026-12-22 자는 동안 숨 세기 (수면 호흡수 · FEAT-06 · 02팀 N1 · 03-01 검토 반영) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet, PetDb } from '../src/types.ts';
import { breathBaseline, breathDetail, breathDue, breathHowTo, breathMax, breathSignal, perMinute, validateBreathPerMin } from '../src/logic/breath.ts';
import { isLog } from '../src/logic/validate.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { isAbnormalLog, logDetail } from '../src/logic/logDetail.ts';
import { filterOrderFor, filteredTimeline } from '../src/logic/timeline.ts';
import { logKindsFor } from '../src/logic/speciesView.ts';
import { LOG_LABEL } from '../src/labels.ts';

const NOW = new Date(2026, 11, 22, 23, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const br = (daysAgo: number, perMin: number | undefined, time = '21:00', extra: Partial<DailyLog> = {}, petId = 'c1'): DailyLog => ({
  id: `b${seq++}`, petId, date: day(daysAgo), time, kind: 'breath', breathPerMin: perMin, memo: '', photos: [], ...extra,
});
const cat: Pick<Pet, 'id' | 'breathVetMax' | 'breathPlan'> = { id: 'c1' };
/** 평소값 20 을 만드는 기록: 21~8일 전 6번 */
const baseline20 = () => [21, 19, 17, 15, 13, 8].map((d, i) => br(d, [19, 20, 21, 20, 19, 21][i]));

test('센 횟수 → 분당 횟수 (30초 12번 = 24회, 60초 18번 = 18회)', () => {
  assert.equal(perMinute(12, 30), 24);
  assert.equal(perMinute(18, 60), 18);
  assert.equal(perMinute(11, 30), 22);
});

test('입력 범위: 0·너무 큰 값은 다시 세기 안내', () => {
  assert.equal(validateBreathPerMin(24), null);
  assert.ok(validateBreathPerMin(0));
  assert.ok(validateBreathPerMin(300));
  assert.ok(validateBreathPerMin(null));
});

test('기록이 없으면 상태 줄에 안 나옴 (안 세는 집 화면은 예전 그대로)', () => {
  const r = breathSignal([], cat, NOW);
  assert.equal(r.used, false);
  const db: PetDb = { pets: [{ id: 'c1', name: '나비', species: 'cat', breed: '', sex: 'F', neutered: true, birthDate: '', createdAt: 1 }], visits: [], labs: [], vaccines: [], weights: [], logs: [], schedules: [], feeders: [] };
  assert.ok(!statusItems(db, 'c1', NOW).some((i) => i.key === 'breath'));
});

test('30회 초과 한 번은 경고 없이 다시 세기 안내만 (건강한 고양이도 가끔 30 이상)', () => {
  const r = breathSignal([br(3, 22), br(0, 34)], cat, NOW);
  assert.equal(r.level, 'ok');
  assert.equal(r.key, 'recheck');
  assert.match(r.message, /한 번 더 세/);
});

test('다시 세도 30회 초과 (이어진 2번, 48시간 안) → 병원 연락 권장', () => {
  const r = breathSignal([br(1, 33, '22:00'), br(0, 36, '01:00')], cat, NOW);
  assert.equal(r.level, 'vet');
  assert.equal(r.key, 'repeat-high');
  assert.match(r.message, /동물병원에 연락/);
  assert.doesNotMatch(r.message, /진단|심장병|심부전/);
});

test('높았다가 다시 세서 정상이면 경고 안 함', () => {
  const r = breathSignal([br(1, 33, '22:00'), br(0, 24, '01:00')], cat, NOW);
  assert.equal(r.level, 'ok');
});

test('높은 두 번이 48시간보다 멀면 이어진 재측정으로 보지 않음', () => {
  const r = breathSignal([br(5, 33), br(0, 34)], cat, NOW);
  assert.notEqual(r.level, 'vet');
});

test('수의사가 정한 기준이 있으면 30 대신 그 숫자', () => {
  const pet = { id: 'c1', breathVetMax: 40 };
  assert.equal(breathMax(pet), 40);
  assert.equal(breathSignal([br(1, 35), br(0, 36)], pet, NOW).level, 'ok');
  assert.equal(breathSignal([br(1, 41), br(0, 42)], pet, NOW).level, 'vet');
  // 이상한 값이면 기본 30
  assert.equal(breathMax({ breathVetMax: 5 }), 30);
  assert.equal(breathMax({ breathVetMax: 33.5 }), 30);
});

test('숨쉬기 힘들어 보임 체크 → 숫자와 상관없이 바로 병원 (24시간), 지나면 지켜보기', () => {
  const now = breathSignal([br(0, 22, '20:00', { breathHard: true })], cat, NOW);
  assert.equal(now.level, 'vet');
  assert.match(now.message, /바로 동물병원/);
  const noNumber = breathSignal([br(0, undefined, '20:00', { breathHard: true })], cat, NOW);
  assert.equal(noNumber.level, 'vet');
  assert.equal(breathSignal([br(3, 22, '20:00', { breathHard: true })], cat, NOW).level, 'watch');
});

test('평소값: 첫 기록 뒤 14일 + 6번이 모여야 생김 (중앙값)', () => {
  assert.equal(breathBaseline([br(5, 20), br(4, 21), br(3, 20), br(2, 22), br(1, 20), br(0, 21)], 'c1', NOW).ready, false); // 6번이지만 6일
  const b = breathBaseline(baseline20(), 'c1', NOW);
  assert.equal(b.ready, true);
  assert.equal(b.value, 20);
  assert.equal(b.count, 6);
  // 기간이 지나도 5번뿐이면 아직
  assert.equal(breathBaseline(baseline20().slice(0, 5), 'c1', NOW).ready, false);
});

test('평소값이 생긴 뒤: 20% 넘게 높은 날 3일 연속 → 병원 연락 권장', () => {
  const r = breathSignal([...baseline20(), br(2, 25), br(1, 26), br(0, 25)], cat, NOW);
  assert.equal(r.level, 'vet');
  assert.equal(r.key, 'rise-3days');
  assert.match(r.message, /3일 연속 평소\(분당 20회\)/);
});

test('평소보다 높은 날이 7일 중 2일 → 지켜보기, 1일 → 경고 없음', () => {
  assert.equal(breathSignal([...baseline20(), br(4, 25), br(0, 26)], cat, NOW).level, 'watch');
  const one = breathSignal([...baseline20(), br(0, 26)], cat, NOW);
  assert.equal(one.level, 'ok');
  assert.equal(one.key, 'normal');
  assert.match(one.message, /평소 20회/);
});

test('하루에 여러 번 세면 그날 중앙값 (한 번 튄 값에 덜 흔들림)', () => {
  // 3일 모두 한 번씩 26이 있지만 같은 날 다시 센 값이 정상 → 3일 연속으로 보지 않음
  const logs = [...baseline20(), br(2, 26, '20:00'), br(2, 20, '21:00'), br(2, 20, '22:00'), br(1, 26), br(0, 26)];
  assert.notEqual(breathSignal(logs, cat, NOW).key, 'rise-3days');
});

test('평소값 만드는 중 안내 (n/6번)', () => {
  const r = breathSignal([br(2, 22), br(0, 21)], cat, NOW);
  assert.equal(r.key, 'building');
  assert.match(r.message, /2\/6번/);
});

test('고른 주기에 따라 셀 때 안내 (주기를 안 고르면 없음)', () => {
  assert.equal(breathDue([br(5, 20)], { id: 'c1' }, NOW), null);
  assert.match(breathDue([br(2, 20)], { id: 'c1', breathPlan: 'daily' }, NOW)!, /2일/);
  assert.equal(breathDue([br(0, 20)], { id: 'c1', breathPlan: 'daily' }, NOW), null);
  assert.equal(breathDue([br(3, 20)], { id: 'c1', breathPlan: 'heart' }, NOW), null);
  assert.match(breathDue([], { id: 'c1', breathPlan: 'heart' }, NOW)!, /아직/);
  // 건강한 아이는 평소값이 생기면 더 묻지 않음
  assert.equal(breathDue(baseline20(), { id: 'c1', breathPlan: 'healthy' }, NOW), null);
  // 이상한 주기 값은 무시
  assert.equal(breathDue([], { id: 'c1', breathPlan: 'weird' as never }, NOW), null);
});

test('세는 법: 고양이는 그르릉 중 무효, 강아지는 헐떡임·코 짧은 아이 안내', () => {
  assert.ok(breathHowTo('cat').some((t) => /그르릉/.test(t)));
  assert.ok(breathHowTo('dog').some((t) => /헐떡/.test(t)));
  assert.ok(breathHowTo('dog').some((t) => /코 짧은/.test(t)));
  assert.ok(!breathHowTo('cat').some((t) => /헐떡/.test(t)));
});

test('저장 형식 검사: 숨 기록 통과, 숫자도 힘듦도 없으면·범위 밖이면 거부', () => {
  assert.ok(isLog(br(0, 24, '21:00', { breathSec: 30, breathCount: 12 })));
  assert.ok(isLog(br(0, undefined, '21:00', { breathHard: true })));
  assert.ok(!isLog(br(0, undefined)));
  assert.ok(!isLog(br(0, 999)));
  assert.ok(!isLog(br(0, 24, '21:00', { breathSec: 45 })));
  assert.ok(!isLog(br(0, 24, '21:00', { breathHard: 'yes' as never })));
});

test('생활일지·타임라인 한 줄 + 빨간 글씨', () => {
  const l = br(0, 24, '21:00', { breathSec: 30, breathCount: 12 });
  assert.equal(breathDetail(l), '분당 24회 (30초 12번)');
  assert.equal(logDetail(l), '분당 24회 (30초 12번)');
  assert.equal(isAbnormalLog(l), false);
  assert.equal(isAbnormalLog(br(0, 34)), true);
  assert.equal(isAbnormalLog(br(0, 20, '21:00', { breathHard: true })), true);
  assert.equal(LOG_LABEL.breath, '숨 세기');
  const pet: Pet = { id: 'c1', name: '나비', species: 'cat', breed: '', sex: 'F', neutered: true, birthDate: '', createdAt: 1 };
  const m = filteredTimeline(pet, { vaccines: [], visits: [], weights: [], logs: [l] }, ['breath'], NOW);
  assert.equal(m.length, 1);
  assert.match(m[0].title, /숨 세기 · 분당 24회/);
  assert.ok(filterOrderFor('cat').includes('breath') && filterOrderFor('dog').includes('breath'));
});

test('기록 창 종류 칩: 숨 세기는 새로 고르지 않음 (숨 세기 화면으로만), 고칠 때는 숨만', () => {
  for (const sp of ['dog', 'cat', 'other'] as const) {
    assert.ok(!logKindsFor(sp).includes('breath'));
    assert.deepEqual(logKindsFor(sp, 'breath'), ['breath']);
  }
});

test('상태 줄·병원 요약: 숨을 세는 아이만 줄이 생김, 힘듦은 날짜와 함께', () => {
  const pet: Pet = { id: 'c1', name: '나비', species: 'cat', breed: '', sex: 'F', neutered: true, birthDate: '', createdAt: 1 };
  const db: PetDb = { pets: [pet], visits: [], labs: [], vaccines: [], weights: [], logs: [br(1, 33, '22:00'), br(0, 36, '01:00'), br(0, undefined, '02:00', { breathHard: true })], schedules: [], feeders: [] };
  const item = statusItems(db, 'c1', NOW).find((i) => i.key === 'breath');
  assert.equal(item?.level, 'vet');
  const b = buildVetBrief(db, pet, NOW);
  assert.equal(b.breath?.count, 2);
  assert.equal(b.breath?.over, 2);
  assert.equal(b.breath?.hard.length, 1);
  const txt = vetBriefText(b);
  assert.match(txt, /자는 동안 숨: 2번 · 중앙값 분당 34.5회/);
  assert.match(txt, /숨쉬기 힘들어 보임/);
  // 숨을 안 세는 아이 요약에는 줄이 없음
  assert.doesNotMatch(vetBriefText(buildVetBrief({ ...db, logs: [] }, pet, NOW)), /자는 동안 숨/);
});

test('다른 아이 기록은 섞지 않음', () => {
  assert.equal(breathSignal([br(1, 33, '22:00', {}, 'd1'), br(0, 36, '01:00', {}, 'd1')], cat, NOW).used, false);
});

test('첫 탭은 시계 시작 신호 (세지 않음), 다음 탭부터 1번씩, －1은 0 아래로 안 감', async () => {
  const { breathTap, breathUntap, TAP_START } = await import('../src/logic/breath.ts');
  let s = breathTap(TAP_START);
  assert.deepEqual(s, { started: true, count: 0 });
  s = breathTap(breathTap(breathTap(s)));
  assert.equal(s.count, 3);
  assert.equal(breathUntap(breathUntap(breathUntap(breathUntap(s)))).count, 0);
  assert.equal(breathUntap(TAP_START).started, false);
});

test('끝 진동: 진동을 쓸 수 있으면 부탁하고, 없거나 막히면 조용히 넘어감', async () => {
  const { vibrateEnd } = await import('../src/components/vibrate.ts');
  let got: unknown = null;
  assert.equal(vibrateEnd({ vibrate: (p) => ((got = p), true) }), true);
  assert.deepEqual(got, [400, 150, 400]);
  assert.equal(vibrateEnd({}), false);
  assert.equal(vibrateEnd(undefined), false);
  assert.equal(vibrateEnd({ vibrate: () => { throw new Error('blocked'); } }), false);
});
