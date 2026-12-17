import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doseLog, dosesOf, lastDose, recentGiven, doseForOccurrence, doseText, doseSummary, recentlyGiven } from '../src/logic/doses.ts';
import { isLog } from '../src/logic/validate.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { buildEmergencyCard } from '../src/logic/emergency.ts';
import type { DailyLog, Pet, PetDb, Schedule } from '../src/types.ts';

const NOW = new Date(2026, 11, 17, 10, 0);
const sch: Schedule = {
  id: 's1', petId: 'A', title: '심장약', type: 'medicine', memo: '',
  dateTime: new Date(2026, 11, 17, 9, 0).toISOString(), repeat: 'daily', done: false,
} as Schedule;
const ml = (id: string, date: string, time: string, extra: Partial<DailyLog> = {}): DailyLog => ({
  id, petId: 'A', date, time, kind: 'medicine', medicine: '심장약', dose: 'given', memo: '', photos: [], ...extra,
});

test('doseLog: 일정 회차 정보와 시간이 기록에 남음', () => {
  const l = doseLog(sch, 'given', NOW, 'x');
  assert.equal(l.kind, 'medicine');
  assert.equal(l.date, '2026-12-17');
  assert.equal(l.time, '10:00');
  assert.equal(l.scheduleId, 's1');
  assert.equal(l.dueAt, sch.dateTime);
  assert.equal(l.dose, 'given');
  assert.ok(isLog(l), '검증 통과 (가족 동기화·백업에서 버려지지 않음)');
});

test('isLog: medicine 종류 허용, 잘못된 dose 값은 거부', () => {
  assert.ok(isLog(ml('a', '2026-12-17', '09:00')));
  assert.ok(isLog(ml('b', '2026-12-17', '09:00', { dose: 'skipped' })));
  assert.equal(isLog({ ...ml('c', '2026-12-17', '09:00'), dose: 'maybe' }), false);
  assert.ok(isLog({ id: 'd', petId: 'A', date: '2026-12-17', time: '08:00', kind: 'meal', memo: '', photos: [] }), '예전 기록은 그대로 통과');
});

test('dosesOf/lastDose: 같은 일정 또는 같은 약 이름, 최근 것부터, 다른 반려는 제외', () => {
  const logs = [
    ml('old', '2026-12-15', '09:00', { scheduleId: 'zz' }),
    ml('new', '2026-12-16', '09:05'),
    ml('other', '2026-12-17', '09:00', { petId: 'B' }),
    { ...ml('meal', '2026-12-17', '08:00'), kind: 'meal' as const },
  ];
  assert.deepEqual(dosesOf(logs, sch).map((l) => l.id), ['new', 'old']);
  assert.equal(lastDose(logs, sch)?.id, 'new');
});

test('recentGiven: 3시간 안에 준 기록 또는 같은 회차 기록을 찾음, 건너뜀은 제외', () => {
  assert.equal(recentGiven([ml('a', '2026-12-17', '08:30')], sch, NOW)?.id, 'a');
  assert.equal(recentGiven([ml('b', '2026-12-17', '06:00')], sch, NOW), undefined, '4시간 전은 아님');
  assert.equal(recentGiven([ml('c', '2026-12-17', '09:30', { dose: 'skipped' })], sch, NOW), undefined);
  assert.equal(recentGiven([ml('d', '2026-12-16', '23:00', { scheduleId: 's1', dueAt: sch.dateTime })], sch, NOW)?.id, 'd');
});

test('doseForOccurrence: 완료 되돌릴 때 이 회차 기록만 찾음', () => {
  const logs = [ml('x', '2026-12-16', '09:00', { scheduleId: 's1', dueAt: 'yesterday' }), ml('y', '2026-12-17', '09:10', { scheduleId: 's1', dueAt: sch.dateTime })];
  assert.equal(doseForOccurrence(logs, sch)?.id, 'y');
});

test('doseText', () => {
  assert.equal(doseText(ml('a', '2026-12-17', '09:12'), NOW), '오늘 09:12 줬어요');
  assert.equal(doseText(ml('b', '2026-12-15', '08:00', { dose: 'skipped' }), NOW), '12-15 08:00 건너뜀');
});

test('doseSummary/recentlyGiven', () => {
  const logs = [ml('a', '2026-12-17', '09:00'), ml('b', '2026-12-16', '09:00', { dose: 'skipped' }), ml('c', '2026-12-01', '09:00', { medicine: '구충제' }), ml('d', '2026-12-14', '09:00', { medicine: '유산균' })];
  const s = doseSummary(logs, 'A', '2026-12-10', '2026-12-17');
  assert.equal(s.given, 2);
  assert.equal(s.skipped, 1);
  assert.deepEqual(recentlyGiven(logs, 'A', NOW), ['심장약', '유산균']);
});

test('병원 요약·응급 카드에 투약 기록이 들어감', () => {
  const pet: Pet = { id: 'A', name: '다로', species: 'cat', breed: '', sex: 'M', neutered: true, birthDate: '2020-12-05', createdAt: 1, medicines: '심장약' };
  const db: PetDb = {
    pets: [pet], visits: [], labs: [], vaccines: [], weights: [], schedules: [], feeders: [],
    logs: [ml('a', '2026-12-17', '09:00'), ml('b', '2026-12-16', '09:00', { dose: 'skipped' }), ml('c', '2026-12-15', '09:00', { medicine: '유산균' })],
  };
  const b = buildVetBrief(db, pet, NOW, 14);
  assert.equal(b.doses.given, 2);
  assert.equal(b.doses.skipped, 1);
  assert.deepEqual(b.medicines, ['심장약', '유산균'], '적어 둔 약과 실제로 준 약, 중복 없이');
  const t = vetBriefText(b);
  assert.match(t, /투약 기록: 줬어요 2회, 건너뜀 1회/);
  assert.match(t, /심장약 건너뜀/);
  const card = buildEmergencyCard(db, pet, NOW);
  assert.deepEqual(card.scheduledMeds, ['유산균'], '적어 둔 약과 겹치는 이름은 빼고');
  const none = buildVetBrief({ ...db, logs: [] }, pet, NOW, 14);
  assert.doesNotMatch(vetBriefText(none), /투약 기록/, '기록 없으면 줄도 없음');
});
