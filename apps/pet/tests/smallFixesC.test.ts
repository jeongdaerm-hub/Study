/**
 * 2026-12 웹 점검 C 묶음(작은 고침) 회귀 테스트
 *  - B9 영양제 기록 이름표, U10 약/영양제 구분, U3 오늘 자동 기록, U9 지난 회차 안내
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logDetail, logIcon, logLabel } from '../src/logic/logDetail.ts';
import { recentlyGiven } from '../src/logic/doses.ts';
import { buildEmergencyCard, emergencyText, scheduledMedicines } from '../src/logic/emergency.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { autoDoseLog, autoStartsAfterDue, todayAutoDoses } from '../src/logic/autoDose.ts';
import { logMoments } from '../src/logic/timeline.ts';
import type { DailyLog, Pet, PetDb, Schedule } from '../src/types.ts';

const NOW = new Date(2026, 11, 17, 10, 0);
const pet: Pet = { id: 'A', name: '초코', species: 'dog', breed: '', sex: 'F', neutered: true, birthDate: '2021-03-01', createdAt: 1 };
const ml = (id: string, date: string, time: string, extra: Partial<DailyLog> = {}): DailyLog => ({
  id, petId: 'A', date, time, kind: 'medicine', medicine: '심장약', dose: 'given', memo: '', photos: [], ...extra,
});
const sup: Schedule = {
  id: 'v1', petId: 'A', title: '관절 영양제', type: 'supplement', memo: '',
  dateTime: new Date(2026, 11, 17, 8, 30).toISOString(), repeat: 'daily', remindBefore: 0, done: false,
};
const med: Schedule = { ...sup, id: 'm1', title: '심장약', type: 'medicine' };
const db = (extra: Partial<PetDb> = {}): PetDb => ({
  pets: [pet], visits: [], labs: [], vaccines: [], weights: [], logs: [], schedules: [], feeders: [], ...extra,
});

test('B9: 영양제 기록은 "투약 · 🌿 영양제"가 아니라 "영양제"로', () => {
  const s = ml('a', '2026-12-17', '08:30', { medicine: '유산균', supplement: true });
  assert.equal(logLabel(s), '영양제');
  assert.equal(logIcon(s), '🌿');
  assert.equal(logDetail(s), '유산균 · 줬어요', '설명에 영양제를 또 붙이지 않음');
  // 반대 사례: 약 기록은 예전 그대로
  const m = ml('b', '2026-12-17', '09:00');
  assert.equal(logLabel(m), '투약');
  assert.equal(logIcon(m), '💊');
  assert.equal(logDetail(m), '심장약 · 줬어요');
  // 다른 종류도 그대로
  assert.equal(logLabel({ kind: 'meal' }), '식사');
  assert.equal(logIcon({ kind: 'mood' }, 'dog'), '🐶');
});

test('B9: 타임라인에서도 영양제는 영양제로', () => {
  const logs = [ml('a', '2026-12-17', '08:30', { medicine: '유산균', supplement: true }), ml('b', '2026-12-17', '09:00')];
  const ms = logMoments('A', logs, ['medicine'], NOW, 'dog');
  const byKey = Object.fromEntries(ms.map((m) => [m.key, m]));
  assert.equal(byKey['log-a'].title, '영양제 · 유산균 · 줬어요');
  assert.equal(byKey['log-a'].icon, '🌿');
  assert.equal(byKey['log-b'].title, '투약 · 심장약 · 줬어요');
  assert.equal(byKey['log-b'].icon, '💊');
});

test('U10: 약/영양제 나눠 모으기, 기본값(all)은 예전과 같음', () => {
  const logs = [ml('a', '2026-12-17', '09:00'), ml('b', '2026-12-16', '08:30', { medicine: '유산균', supplement: true })];
  assert.deepEqual(recentlyGiven(logs, 'A', NOW), ['심장약', '유산균']);
  assert.deepEqual(recentlyGiven(logs, 'A', NOW, 7, 'medicine'), ['심장약']);
  assert.deepEqual(recentlyGiven(logs, 'A', NOW, 7, 'supplement'), ['유산균']);
  const d = db({ schedules: [sup, med] });
  assert.deepEqual(scheduledMedicines(d, 'A', NOW).sort(), ['관절 영양제', '심장약']);
  assert.deepEqual(scheduledMedicines(d, 'A', NOW, 'medicine'), ['심장약']);
  assert.deepEqual(scheduledMedicines(d, 'A', NOW, 'supplement'), ['관절 영양제']);
});

test('U10: 응급 카드·병원 요약에서 영양제는 따로 한 줄', () => {
  const d = db({ schedules: [sup, med], logs: [ml('x', '2026-12-16', '08:30', { medicine: '유산균', supplement: true })] });
  const card = buildEmergencyCard(d, pet, NOW);
  assert.deepEqual(card.scheduledMeds, ['심장약']);
  assert.deepEqual(card.supplements, ['관절 영양제', '유산균']);
  const t = emergencyText(card);
  assert.match(t, /먹는 약: 심장약\n/);
  assert.match(t, /영양제: 관절 영양제, 유산균/);
  assert.ok(!card.missing.includes('먹는 약'));
  const b = buildVetBrief(d, pet, NOW, 14);
  assert.deepEqual(b.medicines, ['심장약']);
  assert.deepEqual(b.supplements, ['관절 영양제', '유산균']);
  assert.match(vetBriefText(b), /영양제: 관절 영양제, 유산균/);
  // 반대 사례: 영양제만 있어도 '먹는 약' 칸이 비었다고 하지 않음 (예전과 같음), 영양제가 없으면 줄도 없음
  const onlySup = buildEmergencyCard(db({ schedules: [sup] }), pet, NOW);
  assert.ok(!onlySup.missing.includes('먹는 약'));
  const noSup = buildEmergencyCard(db({ schedules: [med] }), pet, NOW);
  assert.doesNotMatch(emergencyText(noSup), /영양제:/);
  assert.doesNotMatch(vetBriefText(buildVetBrief(db({ schedules: [med] }), pet, NOW, 14)), /영양제:/);
});

test('U3: 홈에 보일 오늘 자동 기록은 오늘·이 아이·줬어요만', () => {
  const today = autoDoseLog(sup, new Date(2026, 11, 17, 8, 30).toISOString());
  const yesterday = autoDoseLog(sup, new Date(2026, 11, 16, 8, 30).toISOString());
  const other = { ...today, id: 'o', petId: 'B' };
  const manual = ml('m', '2026-12-17', '08:40', { supplement: true, medicine: '관절 영양제' });
  const list = todayAutoDoses([yesterday, today, other, manual], 'A', '2026-12-17');
  assert.deepEqual(list.map((l) => l.id), [today.id]);
  assert.deepEqual(todayAutoDoses([], 'A', '2026-12-17'), []);
});

test('U9: 자동 기록을 새로 켜는데 첫 회차가 지났을 때만 물어봄', () => {
  const past = new Date(2026, 11, 17, 8, 30);
  const later = new Date(2026, 11, 17, 20, 0);
  assert.equal(autoStartsAfterDue({ autoOn: true, wasAuto: false, when: past, now: NOW }), true);
  assert.equal(autoStartsAfterDue({ autoOn: true, wasAuto: false, when: later, now: NOW }), false, '아직 안 지난 시각');
  assert.equal(autoStartsAfterDue({ autoOn: true, wasAuto: true, when: past, now: NOW }), false, '원래 켜져 있던 일정 수정');
  assert.equal(autoStartsAfterDue({ autoOn: false, wasAuto: false, when: past, now: NOW }), false, '직접 누르기');
});
