import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGate, createKeyedQueue, replayRows } from '../src/logic/serial.ts';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

test('createGate: 저장 버튼 연타 → 한 번만 실행', async () => {
  const gate = createGate();
  let runs = 0;
  const save = () =>
    gate.run(async () => {
      runs++;
      await tick(5);
      return 'ok';
    });
  const results = await Promise.all([save(), save(), save()]);
  assert.equal(runs, 1);
  assert.deepEqual(results, ['ok', undefined, undefined]);
  assert.equal(gate.busy, false);
  await save(); // 끝난 뒤에는 다시 저장 가능
  assert.equal(runs, 2);
});

test('createGate: 실패해도 잠금이 풀림', async () => {
  const gate = createGate();
  await assert.rejects(gate.run(async () => { throw new Error('disk full'); }));
  assert.equal(gate.busy, false);
  assert.equal(await gate.run(() => 1), 1);
});

test('createKeyedQueue: 같은 키는 순서대로, 늦게 끝나는 옛 쓰기가 새 값을 덮지 않음', async () => {
  const q = createKeyedQueue();
  const stored: string[] = [];
  let latest = 'v1';
  // 첫 쓰기는 느리고 두 번째는 빠름 → 줄 세우지 않으면 v1 이 마지막에 남음
  const w1 = q.run('logs', async () => { const v = latest; await tick(10); stored.push(v); });
  latest = 'v2';
  const w2 = q.run('logs', async () => { stored.push(latest); });
  await Promise.all([w1, w2]);
  // 두 쓰기 모두 실행되고, 마지막에 남는 값은 항상 최신 값
  assert.equal(stored.length, 2);
  assert.equal(stored.at(-1), 'v2');
});

test('createKeyedQueue: 앞 작업이 실패해도 다음 작업은 실행, 다른 키는 따로', async () => {
  const q = createKeyedQueue();
  const order: string[] = [];
  const a = q.run('a', async () => { await tick(5); throw new Error('x'); });
  const b = q.run('a', async () => { order.push('a2'); return 2; });
  const c = q.run('b', async () => { order.push('b1'); });
  await assert.rejects(a);
  assert.equal(await b, 2);
  await c;
  assert.deepEqual(order, ['b1', 'a2']);
});

test('replayRows: 기다리는 동안 새로 생긴 기록은 유지하고 변경분만 적용', () => {
  type R = { id: string; v: number };
  const fresh: R[] = [{ id: 'new-local', v: 1 }, { id: 'a', v: 1 }, { id: 'b', v: 1 }];
  const out = replayRows<R>(fresh, [
    { id: 'a', row: { id: 'a', v: 2 } },
    { id: 'b', row: null },
    { id: 'c', row: { id: 'c', v: 1 } },
  ]);
  assert.deepEqual(out, [{ id: 'c', v: 1 }, { id: 'a', v: 2 }, { id: 'new-local', v: 1 }]);
  assert.deepEqual(replayRows(fresh, []), fresh);
  assert.notEqual(replayRows(fresh, []), fresh); // 새 배열
});
