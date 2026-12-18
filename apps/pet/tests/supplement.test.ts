import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doseKindLabel, doseLog, isDoseType, recentGiven, doseForOccurrence, dosesOf } from '../src/logic/doses.ts';
import { isLog, isSchedule } from '../src/logic/validate.ts';
import { medicinesFor } from '../src/logic/handover.ts';
import { scheduledMedicines } from '../src/logic/emergency.ts';
import { SCHEDULE_EMOJI, SCHEDULE_LABEL } from '../src/labels.ts';
import type { PetDb, Schedule } from '../src/types.ts';

const NOW = new Date(2026, 11, 18, 9, 0);
const sup: Schedule = {
  id: 'v1', petId: 'A', title: '관절 영양제', type: 'supplement', memo: '',
  dateTime: new Date(2026, 11, 18, 8, 30).toISOString(), repeat: 'daily', remindBefore: 0, done: false,
};
const med: Schedule = { ...sup, id: 'm1', title: '심장약', type: 'medicine' };

test('영양제: 종류 이름·아이콘이 있고 줬어요·건너뜀 대상', () => {
  assert.equal(SCHEDULE_LABEL.supplement, '영양제');
  assert.ok(SCHEDULE_EMOJI.supplement);
  assert.equal(isDoseType('supplement'), true);
  assert.equal(isDoseType('medicine'), true);
  assert.equal(isDoseType('hospital'), false);
});

test('영양제 일정은 검증 통과 (가족 동기화·백업에서 안 버려짐), 예전 일정도 그대로 통과', () => {
  assert.ok(isSchedule(sup));
  assert.ok(isSchedule(med));
  assert.equal(isSchedule({ ...sup, type: 'nope' }), false);
});

test('영양제 줬어요 기록: 투약 기록과 같은 모양 + 영양제 표시', () => {
  const l = doseLog(sup, 'given', NOW, 'x');
  assert.equal(l.kind, 'medicine');
  assert.equal(l.supplement, true);
  assert.equal(l.medicine, '관절 영양제');
  assert.equal(doseKindLabel(l), '영양제');
  assert.ok(isLog(l));
  const m = doseLog(med, 'given', NOW, 'y');
  assert.equal(m.supplement, undefined, '약 기록에는 영양제 표시가 없음 (예전과 같음)');
  assert.equal(doseKindLabel(m), '투약');
  assert.equal(isLog({ ...m, supplement: 'yes' }), false);
});

test('영양제도 같은 회차 중복 확인·완료 되돌리기가 됨', () => {
  const l = doseLog(sup, 'given', NOW, 'x');
  assert.equal(recentGiven([l], sup, NOW)?.id, 'x');
  assert.equal(doseForOccurrence([l], sup)?.id, 'x');
  assert.equal(dosesOf([l], med).length, 0, '다른 이름 약과 섞이지 않음');
});

test('돌봄 인수인계·응급 카드에 영양제도 같이 나옴', () => {
  const both = medicinesFor([sup, med], 'A', { from: '2026-12-18', to: '2026-12-20' });
  assert.deepEqual(both.map((s) => s.id).sort(), ['m1', 'v1']);
  const db = { pets: [], visits: [], labs: [], vaccines: [], weights: [], logs: [], schedules: [sup, med], feeders: [] } as PetDb;
  assert.deepEqual(scheduledMedicines(db, 'A', NOW).sort(), ['관절 영양제', '심장약']);
});
