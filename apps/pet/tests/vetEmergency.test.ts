import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { buildEmergencyCard, emergencyText, scheduledMedicines } from '../src/logic/emergency.ts';
import { fillEmergencyInfo } from '../src/logic/mergePets.ts';
import { closeTop } from '../src/components/backStack.ts';
import type { Pet, PetDb } from '../src/types.ts';

const NOW = new Date(2026, 11, 17, 10, 0); // 2026-12-17
const pet: Pet = { id: 'A', name: '다로', species: 'cat', breed: '먼치킨', sex: 'M', neutered: true, birthDate: '2020-12-05', createdAt: 1 };
const log = (id: string, date: string, time: string, extra: object) => ({ id, petId: 'A', date, time, memo: '', photos: [], ...extra });

function db(p: Pet = pet): PetDb {
  return {
    pets: [p, { ...pet, id: 'B', name: '나비' }],
    visits: [
      { id: 'v1', petId: 'A', date: '2026-11-25', hospital: '연희동물병원', reason: '구토', diagnosis: '위염', treatment: '', photos: [] },
      { id: 'v2', petId: 'A', date: '2026-10-18', hospital: '다른병원', reason: '검진', diagnosis: '', treatment: '', photos: [] },
    ],
    labs: [
      { id: 'l1', petId: 'A', date: '2026-11-25', title: '혈액', memo: '', items: [{ name: 'BUN', value: 40, unit: 'mg/dL', refMin: 10, refMax: 30 }, { name: 'ALT', value: 50, unit: 'U/L', refMin: 10, refMax: 100 }] },
    ],
    vaccines: [{ id: 'x1', petId: 'A', name: '광견병', date: '2026-05-29', hospital: '' }],
    weights: [
      { id: 'w0', petId: 'A', date: '2026-11-30', kg: 5.0 },
      { id: 'w1', petId: 'A', date: '2026-12-10', kg: 4.8 },
      { id: 'w2', petId: 'A', date: '2026-12-16', kg: 4.6 },
      { id: 'wb', petId: 'B', date: '2026-12-16', kg: 3 },
    ],
    logs: [
      log('m1', '2026-12-16', '08:00', { kind: 'meal', amount: 30 }),
      log('m2', '2026-12-16', '18:00', { kind: 'meal', amount: 30 }),
      log('m3', '2026-12-15', '08:00', { kind: 'meal', amount: 40 }),
      log('auto', '2026-12-16', '06:00', { kind: 'meal', amount: 10, feederId: 'f1' }),
      log('wa', '2026-12-16', '09:00', { kind: 'water', amount: 200 }),
      log('p1', '2026-12-16', '07:00', { kind: 'poop', poop: 'soft', memo: '조금 무름' }),
      log('p2', '2026-12-15', '07:00', { kind: 'poop', poop: 'normal' }),
      log('v1', '2026-12-14', '22:00', { kind: 'vomit', vomit: 'foam' }),
      log('old', '2026-11-01', '22:00', { kind: 'vomit', vomit: 'food' }),
      log('n1', '2026-12-12', '10:00', { kind: 'note', memo: '눈꼽이 많음' }),
      { ...log('nb', '2026-12-12', '10:00', { kind: 'vomit', vomit: 'blood' }), petId: 'B' },
    ],
    schedules: [
      { id: 's1', petId: 'A', title: '심장사상충 예방 투약', type: 'medicine', dateTime: '2026-12-01T01:00:00.000Z', repeat: 'monthly', remindBefore: 0, done: true, memo: '' },
      { id: 's2', petId: 'A', title: '항생제', type: 'medicine', dateTime: '2026-12-20T01:00:00.000Z', repeat: 'none', remindBefore: 0, done: false, memo: '' },
      { id: 's3', petId: 'A', title: '지난 약', type: 'medicine', dateTime: '2026-11-01T01:00:00.000Z', repeat: 'none', remindBefore: 0, done: true, memo: '' },
      { id: 's4', petId: 'A', title: '미용', type: 'grooming', dateTime: '2026-12-20T01:00:00.000Z', repeat: 'none', remindBefore: 0, done: false, memo: '' },
    ],
    feeders: [],
  } as unknown as PetDb;
}

test('병원 요약: 최근 14일, 이 반려동물 것만, 자동 급식 기록은 평균에서 뺌', () => {
  const b = buildVetBrief(db(), pet, NOW);
  assert.equal(b.from, '2026-12-04');
  assert.equal(b.to, '2026-12-17');
  assert.deepEqual(b.meals, { days: 2, perDayG: 50, perDayCount: 1.5 }); // (60 + 40) / 2일
  assert.equal(b.autoMeals, 1);
  assert.deepEqual(b.water, { days: 1, perDayMl: 200 });
  assert.equal(b.poopCount, 2);
  assert.deepEqual(b.poopIssues.map((e) => e.what), ['무름']);
  assert.deepEqual(b.vomits.map((e) => e.date), ['2026-12-14']); // 11-01 은 기간 밖, B 의 혈토는 남의 것
  assert.deepEqual(b.notes.map((e) => e.memo), ['눈꼽이 많음']);
  assert.deepEqual(b.weight.latest, { kg: 4.6, date: '2026-12-16' });
  assert.deepEqual(b.weight.start, { kg: 5.0, date: '2026-11-30' }); // 기간 시작 전 마지막 기록
  assert.deepEqual(b.lab?.out, ['BUN 40 mg/dL (높음)']);
  assert.deepEqual(b.visits.map((v) => v.date), ['2026-11-25', '2026-10-18']);
  assert.deepEqual(b.medicines, ['심장사상충 예방 투약', '항생제']);
});

test('병원 요약 글: 핵심 줄이 들어감', () => {
  const t = vetBriefText(buildVetBrief(db(), pet, NOW, 7));
  assert.match(t, /다로 진료용 요약 \(2026-12-11 ~ 2026-12-17, 7일\)/);
  assert.match(t, /체중: 4.6kg \(2026-12-16\), 2026-12-10 4.8kg 대비 -0.2kg/);
  assert.match(t, /자동 급식기 기록 1회는 위 평균에서 뺐어요/);
  assert.match(t, /12-16 07:00 무름 - 조금 무름/);
  assert.match(t, /알러지: 적어 둔 내용 없음/);
  assert.match(t, /범위 밖 BUN 40 mg\/dL \(높음\)/);
});

test('기록이 하나도 없어도 요약이 깨지지 않음', () => {
  const empty = { pets: [pet], visits: [], labs: [], vaccines: [], weights: [], logs: [], schedules: [], feeders: [] } as PetDb;
  const b = buildVetBrief(empty, pet, NOW);
  assert.equal(b.meals.days, 0);
  assert.equal(b.weight.latest, undefined);
  assert.match(vetBriefText(b), /체중: 기록 없음/);
  const c = buildEmergencyCard(empty, pet, NOW);
  assert.deepEqual(c.missing, ['알러지', '지병·주의할 점', '먹는 약', '주치 병원 전화']);
  assert.match(emergencyText(c), /체중: 기록 없음/);
});

test('투약 일정: 반복 중이거나 아직 안 끝난 것만, 제목 중복 없이', () => {
  const d = db();
  d.schedules.push({ ...d.schedules[0], id: 's1b' });
  assert.deepEqual(scheduledMedicines(d, 'A', NOW), ['심장사상충 예방 투약', '항생제']);
});

test('응급 카드: 적어 둔 칸 + 기록에서 뽑은 체중·최근 병원', () => {
  const c = buildEmergencyCard(db(), pet, NOW);
  assert.deepEqual(c.weight, { kg: 4.6, date: '2026-12-16' });
  assert.equal(c.recentHospital, '연희동물병원');
  assert.deepEqual(c.missing, ['알러지', '지병·주의할 점', '주치 병원 전화']); // 투약 일정이 있어 '먹는 약'은 채워진 것으로 봄

  const filled: Pet = { ...pet, allergies: ' 닭고기 ', conditions: '심장 잡음', medicines: '신장 보조제', vetName: '연희동물병원', vetPhone: '02-123-4567' };
  const c2 = buildEmergencyCard(db(filled), filled, NOW);
  assert.equal(c2.allergies, '닭고기');
  assert.equal(c2.recentHospital, undefined);
  assert.deepEqual(c2.missing, []);
  const t = emergencyText(c2);
  assert.match(t, /알러지: 닭고기/);
  assert.match(t, /먹는 약: 신장 보조제, 심장사상충 예방 투약, 항생제/);
  assert.match(t, /주치 병원: 연희동물병원 02-123-4567/);
});

test('응급 카드: 저장된 값이 글자가 아니어도(손상·옛 버전) 빈칸으로', () => {
  const broken = { ...pet, allergies: 3 as unknown as string, vetPhone: null as unknown as string };
  const c = buildEmergencyCard(db(broken), broken, NOW);
  assert.equal(c.allergies, '');
  assert.equal(c.vetPhone, '');
});

test('합치기: 응급 카드 칸은 비어 있는 것만 채움', () => {
  const to: Pet = { ...pet, allergies: '닭고기' };
  const from: Pet = { ...pet, id: 'B', allergies: '소고기', vetPhone: '02-1', medicines: '  ' };
  const out = fillEmergencyInfo(to, from);
  assert.equal(out.allergies, '닭고기');
  assert.equal(out.vetPhone, '02-1');
  assert.equal(out.medicines, undefined);
  assert.equal(out.id, 'A');
});

test('뒤로 버튼: 열린 화면이 없으면 아무것도 안 닫음', () => {
  assert.equal(closeTop(), false);
});
