import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageChecklist, ageChecklistText, ageMonths, DISCLAIMER, lifeStage, stageRange } from '../src/logic/lifeStage.ts';
import type { Pet, PetDb, Schedule } from '../src/types.ts';

const TODAY = new Date(2026, 11, 17, 10, 0);
const pet = (extra: Partial<Pet>): Pet => ({ id: 'A', name: '다로', species: 'dog', breed: '', sex: 'M', neutered: true, birthDate: '', createdAt: 1, ...extra });
const empty: Pick<PetDb, 'visits' | 'labs' | 'vaccines' | 'weights' | 'schedules'> = { visits: [], labs: [], vaccines: [], weights: [], schedules: [] };
const keys = (p: Pet, db = empty) => ageChecklist(p, db, TODAY)!.items.map((i) => i.key);

test('나이(개월): 생일 전날이면 한 달 덜, 생일 없거나 미래면 모름', () => {
  assert.equal(ageMonths('2025-12-17', TODAY), 12);
  assert.equal(ageMonths('2025-12-18', TODAY), 11);
  assert.equal(ageMonths('', TODAY), undefined);
  assert.equal(ageMonths('2027-01-01', TODAY), undefined);
  assert.equal(ageChecklist(pet({ birthDate: '' }), empty, TODAY), undefined);
});

test('단계: 강아지 퍼피·성견·노령견(7살), 고양이 키튼·성묘·중년묘(7살)·노령묘(11살)', () => {
  assert.equal(lifeStage('dog', 11), 'baby');
  assert.equal(lifeStage('dog', 12), 'adult');
  assert.equal(lifeStage('dog', 83), 'adult');
  assert.equal(lifeStage('dog', 84), 'senior');
  assert.equal(lifeStage('cat', 84), 'mature');
  assert.equal(lifeStage('cat', 131), 'mature');
  assert.equal(lifeStage('cat', 132), 'senior');
  assert.equal(lifeStage('other', 200), 'adult');
  assert.equal(stageRange('dog', 'adult'), '1~6살');
  assert.equal(stageRange('cat', 'senior'), '11살~');
  assert.equal(stageRange('dog', 'baby'), '1살 전');
});

test('퍼피: 기초 접종·체중 2주·동물등록, 검진·치과는 아직 안 나옴', () => {
  const k = keys(pet({ birthDate: '2026-09-01', neutered: false }));
  assert.ok(k.includes('vaccine') && k.includes('weight') && k.includes('register') && k.includes('neuter') && k.includes('parasite'));
  assert.ok(!k.includes('checkup') && !k.includes('dental') && !k.includes('blood'));
});

test('노령묘: 6개월 검진·혈액검사·물 살펴보기, 중성화 상담은 안 나옴', () => {
  const c = ageChecklist(pet({ species: 'cat', birthDate: '2014-01-01', neutered: false }), empty, TODAY)!;
  assert.equal(c.stageLabel, '노령묘');
  assert.ok(c.items.find((i) => i.key === 'checkup')!.label.includes('6개월'));
  const k = c.items.map((i) => i.key);
  assert.ok(k.includes('blood') && k.includes('observe') && !k.includes('neuter'));
  assert.equal(c.next, undefined);
});

test('기록으로 자동 체크: 기간 안 기록만, 다른 반려 기록은 안 셈', () => {
  const db: typeof empty = {
    visits: [
      { id: 'v1', petId: 'A', date: '2026-03-05', hospital: '연희', reason: '건강검진', diagnosis: '', treatment: '', photos: [] },
      { id: 'v2', petId: 'A', date: '2025-06-01', hospital: '연희', reason: '스케일링', diagnosis: '', treatment: '', photos: [] },
      { id: 'v3', petId: 'B', date: '2026-10-01', hospital: '연희', reason: '스케일링', diagnosis: '', treatment: '', photos: [] },
    ],
    labs: [],
    vaccines: [
      { id: 'x1', petId: 'A', name: '종합백신', date: '2026-04-01', hospital: '' },
      { id: 'x2', petId: 'A', name: '심장사상충 예방', date: '2026-12-01', hospital: '' },
    ],
    weights: [{ id: 'w1', petId: 'A', date: '2026-12-10', kg: 5.1 }],
    schedules: [],
  };
  const c = ageChecklist(pet({ birthDate: '2022-05-05' }), db, TODAY)!;
  const st = Object.fromEntries(c.items.map((i) => [i.key, i.status]));
  assert.equal(c.stageLabel, '성견');
  assert.equal(st.checkup, 'done');
  assert.equal(st.vaccine, 'done');
  assert.equal(st.parasite, 'done');
  assert.equal(st.weight, 'done');
  assert.equal(st.dental, 'todo'); // 1년 넘은 스케일링, 다른 반려 기록은 안 셈
  assert.equal(c.done, 4);
  assert.equal(c.total, 5);
  assert.equal(c.items.find((i) => i.key === 'checkup')!.evidence, '3/5 건강검진');
  assert.equal(c.next?.label, '노령견');
  assert.equal(c.next?.dateKey, '2029-05-05');
});

test('구충: 매달 반복 투약 일정이 있으면 기록 있음', () => {
  const s = { id: 's', petId: 'A', title: '심장사상충 예방 투약', type: 'medicine', memo: '', dateTime: '2026-12-01T00:00:00.000Z', repeat: 'monthly', remindBefore: 0, done: false } as Schedule;
  const c = ageChecklist(pet({ birthDate: '2022-05-05' }), { ...empty, schedules: [s] }, TODAY)!;
  assert.equal(c.items.find((i) => i.key === 'parasite')!.status, 'done');
});

test('복사 글에는 진단 아님 안내가 꼭 들어감', () => {
  const t = ageChecklistText('다로', ageChecklist(pet({ birthDate: '2022-05-05' }), empty, TODAY)!);
  assert.ok(t.startsWith('🎂 다로 나이별 체크리스트 (성견)'));
  assert.ok(t.includes(DISCLAIMER));
  assert.ok(t.includes('⬜ 건강검진'));
});
