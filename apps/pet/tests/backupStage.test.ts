import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupStageText, percent } from '../src/logic/backupStage.ts';

// 사용자가 요청한 '몇 %' 표시가 다시 사라지지 않게 (공유 창 방식에서 한 번 사라졌던 일 있음)
test('백업 진행 문구: 사진 모으기·파일 저장·공유 창 단계 모두 % 를 보여 줌', () => {
  assert.match(backupStageText({ stage: 'photos', done: 3, total: 10 }), /30%/);
  assert.match(backupStageText({ stage: 'send', done: 1, total: 4 }), /25%/);
  assert.match(backupStageText({ stage: 'send', done: 4, total: 4 }), /100%/);
  assert.match(backupStageText({ stage: 'share' }), /100%/);
});

test('백업 진행 %: 0개·넘침도 0~100 안', () => {
  assert.equal(percent(0, 0), 100);
  assert.equal(percent(5, 4), 100);
  assert.equal(percent(0, 7), 0);
});
