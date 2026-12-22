import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstPet, movePet, openingPetId, sortPets } from '../src/logic/petOrder.ts';
import { isPet } from '../src/logic/validate.ts';

const p = (id: string, createdAt: number, order?: number) => ({ id, createdAt, ...(order !== undefined ? { order } : {}) });

test('순서 안 정했으면 등록 순서대로 (저장할 때마다 앞으로 오던 예전 동작 대신)', () => {
  const pets = [p('c', 300), p('a', 100), p('b', 200)];
  assert.deepEqual(sortPets(pets).map((x) => x.id), ['a', 'b', 'c']);
  assert.equal(firstPet(pets)?.id, 'a');
  assert.equal(firstPet([]), undefined);
});

test('순서 정한 아이가 먼저, 새로 추가한 아이는 맨 뒤', () => {
  const pets = [p('a', 100, 2), p('b', 200, 1), p('new', 900)];
  assert.deepEqual(sortPets(pets).map((x) => x.id), ['b', 'a', 'new']);
});

test('한 칸 옮기기: 1·2·3…으로 다시 매기고 바뀐 아이만 돌려줌', () => {
  const pets = [p('a', 100), p('b', 200), p('c', 300)];
  const ch = movePet(pets, 'c', -1);
  assert.deepEqual(ch.map((x) => [x.id, x.order]), [['a', 1], ['c', 2], ['b', 3]]);
  const next = pets.map((x) => ch.find((c) => c.id === x.id) ?? x);
  assert.deepEqual(sortPets(next).map((x) => x.id), ['a', 'c', 'b']);
  // 한 번 더: c 를 맨 앞으로 → a·c 만 바뀜
  const ch2 = movePet(next, 'c', -1);
  assert.deepEqual(ch2.map((x) => [x.id, x.order]).sort(), [['a', 2], ['c', 1]]);
  assert.deepEqual(movePet(next, 'c', 'first').map((x) => x.id).sort(), ['a', 'c']);
});

test('끝에서 더 못 옮기면 아무것도 안 바꿈, 없는 아이도 무시', () => {
  const pets = [p('a', 100, 1), p('b', 200, 2)];
  assert.deepEqual(movePet(pets, 'a', -1), []);
  assert.deepEqual(movePet(pets, 'b', 1), []);
  assert.deepEqual(movePet(pets, 'zz', 1), []);
});

test('형식 검사: order 는 없어도 되고, 있으면 0~1000 숫자만 (예전 반려동물 그대로 통과)', () => {
  const base = { id: 'a', name: '다로', species: 'cat', sex: 'M', neutered: true, birthDate: '', createdAt: 1 };
  assert.ok(isPet(base));
  assert.ok(isPet({ ...base, order: 3 }));
  assert.ok(!isPet({ ...base, order: '3' }));
  assert.ok(!isPet({ ...base, order: -1 }));
  assert.ok(!isPet({ ...base, order: Number.NaN }));
});

test('앱을 열면 항상 순서상 1번 아이 (마지막에 보던 아이 대신)', () => {
  assert.equal(openingPetId([p('a', 100, 2), p('b', 200, 1), p('c', 50)]), 'b');
  assert.equal(openingPetId([p('c', 300), p('a', 100)]), 'a');
  assert.equal(openingPetId([]), null);
});
