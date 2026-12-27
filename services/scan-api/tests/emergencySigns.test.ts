/** 앱 응급 규칙(redFlags)과 AI 지시문의 응급 목록이 같은지 (COO 배정 2번 · 04 검증 기준 1·4) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RED_FLAG_KEYS } from '../../../apps/pet/src/ai/redFlags.ts';
import { askSystem, EMERGENCY_SIGNS } from '../src/ai.ts';

test('앱 응급 규칙과 AI 응급 목록의 항목이 1:1', () => {
  assert.equal(new Set(RED_FLAG_KEYS).size, RED_FLAG_KEYS.length);
  assert.deepEqual([...RED_FLAG_KEYS].sort(), Object.keys(EMERGENCY_SIGNS).sort());
});

test('AI 지시문: 응급 목록 전부가 emergency 줄 바로 아래에, 예전 신호도 그대로', () => {
  for (const sp of ['cat', 'dog'] as const) {
    const all = askSystem(sp).split('\n');
    const at = all.findIndex((l) => l.includes('urgency=emergency'));
    for (const sign of Object.values(EMERGENCY_SIGNS)) assert.ok(all[at + 1].includes(sign), sign);
    for (const old of ['입 벌리고 숨쉼', '소변을 보려 힘주는데 안 나옴(특히 수컷 고양이)', '경련', '의식이 흐림·쓰러짐', '피를 토하거나 피 섞인 설사', '백합, 초콜릿, 자일리톨, 포도, 사람 약, 부동액', '심한 출혈', '큰 사고', '배가 갑자기 부풀어 오름(강아지)'])
      assert.ok(all[at + 1].includes(old), old);
  }
});

test('고양이 24시간 안 먹음은 emergency 유지, 심한 설사는 적어도 soon', () => {
  const all = askSystem('cat').split('\n');
  const at = all.findIndex((l) => l.includes('urgency=emergency'));
  assert.match(all[at + 1], /24시간 넘게 아무것도 안 먹음\(고양이\)/);
  assert.ok(all.some((l) => /심한 설사.*헤어볼 제외.*적어도 soon/.test(l)));
});
