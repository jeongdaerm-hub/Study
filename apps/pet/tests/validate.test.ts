import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanText, isDateKey, isLog, isPet, isSchedule, isWeight, parseNumber, validateAmount, validateRequired, validateWeight,
} from '../src/logic/validate.ts';

test('parseNumber: 안전한 숫자만', () => {
  assert.equal(parseNumber('5.25'), 5.25);
  assert.equal(parseNumber('1,200'), 1200);
  assert.equal(parseNumber(' 3 '), 3);
  for (const bad of ['', '-1', 'abc', '1e9', 'Infinity', 'NaN', '1.2.3', '0x10', '9999999999']) {
    assert.equal(parseNumber(bad), null, bad);
  }
});

test('validateWeight / validateAmount / validateRequired', () => {
  assert.equal(validateWeight(5.2), null);
  assert.ok(validateWeight(null));
  assert.ok(validateWeight(0));
  assert.ok(validateWeight(500));
  assert.equal(validateAmount('water', null), null);
  assert.ok(validateAmount('water', 20000));
  assert.ok(validateRequired('이름', '   ', 20));
  assert.ok(validateRequired('이름', 'a'.repeat(21), 20));
  assert.equal(validateRequired('이름', '다로', 20), null);
});

test('cleanText: 제어문자 제거 + 길이 제한', () => {
  assert.equal(cleanText('  안녕\u0000\u0007하세요  '), '안녕하세요');
  assert.equal(cleanText('줄\n바꿈'), '줄\n바꿈');
  assert.equal(cleanText('a'.repeat(2000)).length, 1000);
});

test('isDateKey', () => {
  assert.equal(isDateKey('2026-11-01'), true);
  assert.equal(isDateKey('2026-02-30'), false);
  assert.equal(isDateKey('2026-1-1'), false);
  assert.equal(isDateKey(20261101), false);
});

test('저장 데이터 형식 검사: 깨진 데이터 거부', () => {
  assert.equal(isPet({ id: 'a', name: '다로', species: 'dog', sex: 'M', neutered: true, birthDate: '', createdAt: 1 }), true);
  assert.equal(isPet({ id: 'a', name: '다로', species: 'dragon', sex: 'M', neutered: true, birthDate: '', createdAt: 1 }), false);
  assert.equal(isPet(null), false);
  assert.equal(isPet([]), false);
  assert.equal(isWeight({ id: 'w', petId: 'p', date: '2026-11-01', kg: -3 }), false);
  assert.equal(isWeight({ id: 'w', petId: 'p', date: '2026-11-01', kg: 5 }), true);
  assert.equal(isLog({ id: 'l', petId: 'p', date: '2026-11-01', time: '9:00', kind: 'meal', memo: '', photos: [] }), false);
  assert.equal(isLog({ id: 'l', petId: 'p', date: '2026-11-01', time: '09:00', kind: 'meal', memo: '', photos: [] }), true);
  assert.equal(isSchedule({ id: 's', petId: 'p', title: 't', type: 'medicine', dateTime: 'nope', repeat: 'none', remindBefore: 0, done: false }), false);
});

/* ───────── 입력 안전 (2026-12-19 웹 점검 B1·B2·B3·B6) ───────── */
import { nameKey, petDisplayName, sameNamePets, validateNotFuture, weightJump, weightJumpMessage } from '../src/logic/validate.ts';

test('validateNotFuture: 오늘까지는 통과, 내일부터 막음', () => {
  const now = new Date(2026, 11, 19, 13, 0);
  assert.equal(validateNotFuture('2026-12-19', now), null);
  assert.equal(validateNotFuture('2026-01-01', now), null);
  assert.equal(validateNotFuture('', now), null, '빈 값(생일 모름)은 통과');
  assert.match(validateNotFuture('2026-12-20', now) ?? '', /일정 탭/);
  assert.match(validateNotFuture('2030-01-01', now) ?? '', /2026-12-19/);
  assert.match(validateNotFuture('2027-05-01', now, 'birth') ?? '', /생일/);
});

test('sameNamePets: 공백·대소문자 무시, 자기 자신 제외', () => {
  const pets = [
    { id: 'a', name: '다로' },
    { id: 'b', name: '나비' },
    { id: 'c', name: 'Coco' },
  ];
  assert.deepEqual(sameNamePets(pets, ' 다 로 ').map((p) => p.id), ['a']);
  assert.deepEqual(sameNamePets(pets, '다로', 'a'), [], '자기 이름 그대로 저장은 경고 없음');
  assert.deepEqual(sameNamePets(pets, 'coco').map((p) => p.id), ['c']);
  assert.deepEqual(sameNamePets(pets, '다로2'), []);
  assert.deepEqual(sameNamePets(pets, '   '), []);
  assert.equal(nameKey(' Da Ro '), 'daro');
});

test('petDisplayName: 겹칠 때만 등록 순서 번호', () => {
  const a = { id: 'a', name: '다로', createdAt: 1 };
  const b = { id: 'b', name: '다로', createdAt: 2 };
  const c = { id: 'c', name: '나비', createdAt: 3 };
  assert.equal(petDisplayName([a, c], a), '다로');
  assert.equal(petDisplayName([b, a, c], a), '다로 1');
  assert.equal(petDisplayName([b, a, c], b), '다로 2');
  assert.equal(petDisplayName([b, a, c], c), '나비');
});

test('weightJump: 6 → 60kg 은 소수점 실수로 잡고, 평소 변화는 통과', () => {
  const w = [
    { id: 'w1', petId: 'p', date: '2026-12-18', kg: 6 },
    { id: 'w2', petId: 'p', date: '2026-12-04', kg: 6.1 },
    { id: 'x', petId: 'other', date: '2026-12-19', kg: 30 },
  ];
  const j = weightJump(w, 'p', '2026-12-19', 60);
  assert.ok(j);
  assert.equal(j!.prev.id, 'w1');
  assert.equal(j!.decimalSlip, true);
  assert.match(weightJumpMessage(j!, 60), /소수점/);
  assert.match(weightJumpMessage(j!, 60), /\+900%/);
  // 0.6 (반대로 작게) 도 잡음
  assert.equal(weightJump(w, 'p', '2026-12-19', 0.6)?.decimalSlip, true);
  // 평소 변화 (6 → 6.3, 5%) 는 묻지 않음
  assert.equal(weightJump(w, 'p', '2026-12-19', 6.3), null);
  // 30% 넘지만 10배는 아님 → 묻되 소수점 문구 없음
  const big = weightJump(w, 'p', '2026-12-19', 8);
  assert.ok(big && !big.decimalSlip);
  assert.doesNotMatch(weightJumpMessage(big!, 8), /소수점/);
});

test('weightJump: 60일 넘게 떨어진 기록(새끼 때 0.5kg 등)·자기 기록·같은 날 덮어쓸 기록은 비교 안 함', () => {
  const w = [
    { id: 'old', petId: 'p', date: '2021-01-03', kg: 0.5 },
    { id: 'me', petId: 'p', date: '2026-12-10', kg: 60 },
    { id: 'same', petId: 'p', date: '2026-12-19', kg: 3 },
  ];
  assert.equal(weightJump(w, 'p', '2026-12-19', 4.5, ['me']), null, '오래된 0.5kg 과는 비교 안 함');
  assert.ok(weightJump(w, 'p', '2026-12-19', 4.5), '자기 기록을 빼지 않으면 60kg 과 비교됨');
  assert.equal(weightJump([], 'p', '2026-12-19', 5), null, '첫 기록은 비교할 것이 없음');
});
