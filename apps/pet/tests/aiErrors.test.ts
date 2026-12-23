import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_COOLDOWN_CODES, AI_URGENT_LINE, aiCooldownText, aiFailureText, retryWhen } from '../src/ai/aiErrors.ts';

const NOW = new Date(2026, 11, 23, 0, 30); // 기기 시간 기준 밤 12시 반

test('오늘 무료 사용량 다 참 vs AI 잠깐 바쁨: 서로 다른 문장', () => {
  const quota = aiFailureText('quota_exhausted', 'report', { now: NOW });
  const busy = aiFailureText('upstream_busy', 'report', { now: NOW });
  assert.notEqual(quota, busy);
  assert.match(quota, /무료 AI 횟수가 다 찼어요/);
  assert.match(quota, /가족 모두 함께 쓰는 횟수/);
  assert.match(quota, /몇 시간 뒤에 다시 쓸 수 있어요/, '시각을 모르면 몇 시간 뒤');
  assert.match(quota, /AI 없이도 그대로 볼 수 있어요/);
  assert.match(busy, /지금 AI가 바빠서/);
  assert.match(busy, /몇 분 뒤에 한 번만 다시/);
  assert.doesNotMatch(busy, /횟수/);
});

test('다시 쓸 시각을 알면 기기 시간으로 보여 줌', () => {
  const at = new Date(2026, 11, 23, 17, 0).toISOString();
  assert.equal(retryWhen(at, NOW), '오늘 오후 5시');
  assert.match(aiFailureText('quota_exhausted', 'bcs', { retryAt: at, now: NOW }), /오늘 오후 5시쯤 다시 쓸 수 있어요/);
  const tomorrow = new Date(2026, 11, 24, 9, 30).toISOString();
  assert.equal(retryWhen(tomorrow, NOW), '내일 오전 9시 30분');
  assert.equal(retryWhen(new Date(2026, 11, 23, 12, 0).toISOString(), NOW), '오늘 오후 12시');
  assert.equal(retryWhen(new Date(2026, 11, 23, 0, 0).toISOString(), NOW), null, '지난 시각');
  assert.equal(retryWhen('엉망', NOW), null);
  assert.equal(retryWhen(new Date(2026, 11, 28).toISOString(), NOW), null, '이틀 넘게 남음');
});

test('앱 자체 하루 한도는 밤 12시 지나서, 내일이라는 고정 말 없음', () => {
  const t = aiFailureText('daily_limit', 'report');
  assert.match(t, /밤 12시가 지나면/);
  assert.doesNotMatch(t, /내일 다시/);
});

test('적은 질문·고른 사진은 그대로라고 알려 줌 (리포트는 입력이 없으니 안 붙임)', () => {
  assert.match(aiFailureText('upstream_busy', 'ask'), /적은 질문은 그대로 있어요/);
  assert.match(aiFailureText('timeout', 'bcs'), /고른 사진은 그대로 있어요/);
  assert.doesNotMatch(aiFailureText('timeout', 'report'), /그대로 있어요/);
  assert.match(aiFailureText('upstream_error', 'bcs'), /AI 쪽에 문제가 생겨/);
  assert.match(aiFailureText('뭔지모름', 'bcs'), /AI 쪽에 문제가 생겨/, '모르는 코드는 서버 문제로');
});

test('AI 질문이 실패하면 언제나 급하면 바로 병원 한 줄 (다른 화면은 안 붙임)', () => {
  for (const code of ['quota_exhausted', 'daily_limit', 'upstream_busy', 'rate_limited', 'timeout', 'upstream_error', 'network', 'refused']) {
    assert.ok(aiFailureText(code, 'ask', { now: NOW }).endsWith(`\n${AI_URGENT_LINE}`), code);
    assert.ok(!aiFailureText(code, 'report', { now: NOW }).includes(AI_URGENT_LINE), code);
  }
  assert.ok(aiCooldownText(30, 'ask').endsWith(AI_URGENT_LINE));
});

test('안심·진단처럼 들리는 말, 특정 반려동물 이름 없음', () => {
  const all = ['quota_exhausted', 'daily_limit', 'upstream_busy', 'rate_limited', 'timeout', 'upstream_error'].flatMap((c) =>
    (['ask', 'bcs', 'report'] as const).map((r) => aiFailureText(c, r, { now: NOW })),
  );
  for (const t of all) {
    assert.doesNotMatch(t, /괜찮아요|문제없어요|정상이에요|판단했|분석 결과/);
    assert.doesNotMatch(t, /다로/);
  }
});

test('바쁠 때만 쉬는 시간, 남은 초를 알려 줌', () => {
  assert.ok(AI_COOLDOWN_CODES.has('upstream_busy') && AI_COOLDOWN_CODES.has('rate_limited'));
  assert.ok(!AI_COOLDOWN_CODES.has('quota_exhausted') && !AI_COOLDOWN_CODES.has('refused'));
  assert.match(aiCooldownText(41.2, 'bcs'), /42초 뒤에 다시 누를 수 있어요/);
  assert.match(aiCooldownText(0.1, 'report'), /1초 뒤/);
});
