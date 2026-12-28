import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INVITE_SHARE_NOTE } from '../src/family/inviteText.ts';

test('초대 코드 상자에 "가족에게만" 안내가 보임 (01 12-26 확정 문구)', () => {
  assert.equal(INVITE_SHARE_NOTE, '코드를 아는 사람은 누구나 가족 기록과 사진을 볼 수 있어요. 가족에게만 보내 주세요.');
  const panel = readFileSync(new URL('../src/family/FamilyPanel.tsx', import.meta.url), 'utf8');
  const box = panel.slice(panel.indexOf('초대 코드 (7일 동안'), panel.indexOf('</View>', panel.indexOf('초대 코드 (7일 동안')));
  assert.ok(box.includes('{INVITE_SHARE_NOTE}'), '코드 상자 안에 있어야 함');
});
