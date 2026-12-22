import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calorieAdvice, gramsPerDay, idealWeight, readBodyCondition, recentMealG, rer } from '../src/logic/bodyCondition.ts';
import type { DailyLog, Pet } from '../src/types.ts';

const NOW = new Date(2026, 11, 19, 10, 0);
const cat = (extra: Partial<Pet> = {}): Pet => ({ id: 'A', name: '다로', species: 'cat', breed: '먼치킨', sex: 'M', neutered: true, birthDate: '2022-03-01', createdAt: 0, ...extra });

test('RER = 70 × kg^0.75', () => {
  assert.equal(Math.round(rer(4)), 198);
  assert.equal(Math.round(rer(10)), 394);
});

test('이상 체중: 1점에 10%, 5점이면 그대로', () => {
  assert.equal(idealWeight(5.5, 5), 5.5);
  assert.equal(idealWeight(6, 7), 5);
  assert.equal(idealWeight(3.5, 3), 4.4);
});

test('중성화한 성묘 5점: RER × 1.2', () => {
  const a = calorieAdvice(cat(), 4, 5, NOW)!;
  assert.equal(a.factor, 1.2);
  assert.equal(a.kcal, 240);
  assert.equal(a.goal, 'keep');
});

test('고양이 7점: 이상 체중 RER × 0.8, 지방간 경고', () => {
  const a = calorieAdvice(cat(), 6, 7, NOW)!;
  assert.equal(a.goal, 'lose');
  assert.equal(a.basisKg, 5);
  assert.equal(a.factor, 0.8);
  assert.equal(a.kcal, Math.round((rer(5) * 0.8) / 10) * 10);
  assert.ok(a.warnings.some((w) => /지방간/.test(w)));
});

test('강아지·아기·증량·종류 없음', () => {
  const dog = cat({ species: 'dog', neutered: false });
  assert.equal(calorieAdvice(dog, 10, 5, NOW)!.factor, 1.8);
  assert.equal(calorieAdvice(dog, 10, 8, NOW)!.factor, 1.0);
  assert.equal(calorieAdvice(cat({ birthDate: '2026-06-01' }), 2, 5, NOW)!.factor, 2.5);
  assert.equal(calorieAdvice(dog, 3, undefined, NOW) !== undefined, true);
  assert.equal(calorieAdvice({ ...dog, birthDate: '2026-10-01' }, 3, 5, NOW)!.factor, 3.0);
  const thin = calorieAdvice(cat(), 3.5, 3, NOW)!;
  assert.equal(thin.goal, 'gain');
  assert.ok(thin.warnings.some((w) => /병원/.test(w)));
  assert.equal(calorieAdvice(cat({ species: 'other' }), 3, 5, NOW), undefined);
  assert.equal(calorieAdvice(cat(), undefined, 5, NOW), undefined);
  assert.ok(calorieAdvice(cat({ birthDate: '' }), 4, undefined, NOW)!.warnings.length >= 2);
});

test('사료 그램: kcal/kg 이상한 값이면 계산 안 함', () => {
  assert.equal(gramsPerDay(240, 3800), 63);
  assert.equal(gramsPerDay(240, 380), undefined);
  assert.equal(gramsPerDay(240, undefined), undefined);
});

test('저장된 체형 점수 읽기: 이상한 값은 없음', () => {
  assert.deepEqual(readBodyCondition(cat({ bodyCondition: { score: 6, date: '2026-12-19', by: 'self' } })), { score: 6, date: '2026-12-19', by: 'self' });
  assert.equal(readBodyCondition(cat({ bodyCondition: { score: 12, date: '2026-12-19', by: 'self' } })), undefined);
  assert.equal(readBodyCondition(cat({ bodyCondition: { score: 5, date: 'x', by: 'self' } })), undefined);
  assert.equal(readBodyCondition(cat()), undefined);
});

test('최근 식사량: 직접 적은 것만, 3일 미만이면 없음', () => {
  const L = (n: number, g: number, feeder?: string): DailyLog => {
    const d = new Date(NOW); d.setDate(d.getDate() - n);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { id: `${n}${g}${feeder ?? ''}`, petId: 'A', date: key, time: '08:00', kind: 'meal', amount: g, memo: '', photos: [], feederId: feeder };
  };
  assert.equal(recentMealG([L(1, 50), L(2, 50)], 'A', NOW), undefined);
  assert.deepEqual(recentMealG([L(1, 50), L(1, 10), L(2, 60), L(3, 60), L(3, 99, 'f'), L(0, 999)], 'A', NOW), { perDayG: 60, days: 3 });
});

test('체형 고르기: 1~9점마다 이름과 한 줄 설명이 있음 (누르기 전에 뜻이 보이게)', async () => {
  const { BCS_SHORT, BCS_LABEL } = await import('../src/logic/bodyCondition.ts');
  for (let n = 1 as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; n <= 9; n = (n + 1) as typeof n) {
    assert.ok(BCS_LABEL[n], `${n}점 이름`);
    assert.ok(BCS_SHORT[n] && BCS_SHORT[n].length <= 24, `${n}점 한 줄 설명은 짧게`);
  }
});
