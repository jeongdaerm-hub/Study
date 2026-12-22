import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiProgressText, uploadPercent } from '../src/logic/aiProgress.ts';

test('사진 보내는 중: 0~100% 정수로, 이상한 값은 0~100 안으로', () => {
  assert.equal(uploadPercent(0.374), 37);
  assert.equal(uploadPercent(1.2), 100);
  assert.equal(uploadPercent(-1), 0);
  assert.equal(uploadPercent(Number.NaN), 0);
  const t = aiProgressText({ step: 'upload', fraction: 0.5 }, 0);
  assert.equal(t.title, '사진 보내는 중 50%');
  assert.equal(t.percent, 50);
});

test('체형 보는 중: 경과 초를 보여주고, 30초가 넘으면 서버가 바쁠 수 있다고 안내', () => {
  const start = 1_000_000;
  const a = aiProgressText({ step: 'analyze', startedAt: start }, start + 12_400);
  assert.equal(a.title, '체형 보는 중… 12초');
  assert.equal(a.percent, undefined);
  assert.match(a.hint, /10~30초/);
  const b = aiProgressText({ step: 'analyze', startedAt: start }, start + 45_000);
  assert.match(b.hint, /바빠서/);
});

test('사진 고르는 중에는 준비 중 표시', () => {
  assert.equal(aiProgressText({ step: 'prepare' }, 0).title, '사진 준비 중…');
});
