import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, type GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AiError } from '../src/ai.ts';
import {
  GEMINI_RETRY_JITTER_MS,
  GEMINI_UNKNOWN_QUOTA_PAUSE_MS,
  classifyGemini429,
  geminiAiCall,
  nextPacificMidnight,
  upstreamMessage,
  type UpstreamErrorLog,
} from '../src/aiEngines.ts';

// 테스트에서는 재시도 대기 없이
GEMINI_RETRY_JITTER_MS[0] = 0;
GEMINI_RETRY_JITTER_MS[1] = 0;

const PER_DAY =
  'got status: 429. {"error":{"code":429,"message":"You exceeded your current quota. Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20","details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"},{"retryDelay":"12s"}]}}';
const PER_MINUTE =
  'got status: 429. {"error":{"code":429,"message":"You exceeded your current quota.","details":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"},{"@type":"RetryInfo","retryDelay":"34s"}]}}';

function fakeClient(fails: (number | [number, string])[]): { client: GoogleGenAI; calls: () => number } {
  let n = 0;
  const client = {
    models: {
      generateContent: async () => {
        const f = fails[n++];
        if (f) {
          const [status, message] = Array.isArray(f) ? f : [f, `got status: ${f}. {"error":{"message":"busy key=abc123"}}`];
          throw new ApiError({ message, status });
        }
        return { text: '{"ok":true}', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  } as unknown as GoogleGenAI;
  return { client, calls: () => n };
}
const args = { route: 'bcs' as const, system: 's', text: 't', images: [], schema: z.object({ ok: z.boolean() }) };
const isAi = (code: string) => (e: unknown) => e instanceof AiError && e.code === code;

test('Gemini 혼잡(503)이면 한 번만 다시 시도해서 성공', async () => {
  const logs: UpstreamErrorLog[] = [];
  const f = fakeClient([503]);
  const out = await geminiAiCall(f.client, 'm', (e) => logs.push(e))(args);
  assert.deepEqual(out, { ok: true });
  assert.equal(f.calls(), 2);
  assert.deepEqual(logs.map((l) => l.status), [503]);
  assert.ok(!logs[0].message.includes('abc123'));
});

test('혼잡이 이어지면 두 번째 시도에서 멈춤 (예전엔 세 번)', async () => {
  const busy = fakeClient([503, 503, 503, 503]);
  await assert.rejects(geminiAiCall(busy.client, 'm')(args), isAi('upstream_busy'));
  assert.equal(busy.calls(), 2);
  const gw = fakeClient([504, 504]);
  await assert.rejects(geminiAiCall(gw.client, 'm')(args), isAi('upstream_busy'));
  assert.equal(gw.calls(), 1, '시간 초과(504)는 다시 시도하지 않음');
  const bad = fakeClient([400]);
  await assert.rejects(geminiAiCall(bad.client, 'm')(args), isAi('upstream_error'));
  assert.equal(bad.calls(), 1);
});

test('하루 한도 초과(429)는 다시 시도하지 않고, 하루가 바뀔 때까지 Google 을 부르지 않음', async () => {
  let t = Date.UTC(2026, 11, 22, 15, 28); // 12/23 00:28 KST (사고 시각)
  const f = fakeClient([[429, PER_DAY]]);
  const call = geminiAiCall(f.client, 'm', undefined, { now: () => t });
  await assert.rejects(call(args), (e) => {
    assert.ok(e instanceof AiError && e.code === 'quota_exhausted');
    // 태평양 시간 자정 = 12/23 08:00 UTC = 한국 오후 5시
    assert.equal(e.retryAt, Date.UTC(2026, 11, 23, 8, 0));
    return true;
  });
  assert.equal(f.calls(), 1, '429 는 한 번만');
  // 앱에서 열 번 더 눌러도 Google 호출 없음
  for (let i = 0; i < 10; i++) await assert.rejects(call(args), isAi('quota_exhausted'));
  assert.equal(f.calls(), 1);
  assert.equal(call.blocked?.()?.code, 'quota_exhausted');
  // 한도가 다시 차면 정상
  t = Date.UTC(2026, 11, 23, 8, 0, 1);
  assert.equal(call.blocked?.(), null);
  assert.deepEqual(await call(args), { ok: true });
  assert.equal(f.calls(), 2);
});

test('분당 한도(429)는 혼잡으로 안내하고 Google 이 알려 준 시간만 쉼', async () => {
  let t = 1_000_000;
  const f = fakeClient([[429, PER_MINUTE]]);
  const call = geminiAiCall(f.client, 'm', undefined, { now: () => t });
  await assert.rejects(call(args), (e) => e instanceof AiError && e.code === 'upstream_busy' && e.retryAt === t + 34_000);
  assert.equal(f.calls(), 1);
  await assert.rejects(call(args), isAi('upstream_busy'));
  assert.equal(f.calls(), 1);
  t += 35_000;
  assert.deepEqual(await call(args), { ok: true });
});

test('종류를 모르는 429 는 한도 초과로 안내, 15분 뒤 다시 확인 (다시 쓸 시각은 모름)', () => {
  const r = classifyGemini429('{"error":{"code":429,"message":"You exceeded your current quota"}}', 0);
  assert.deepEqual(r, { code: 'quota_exhausted', pauseUntil: GEMINI_UNKNOWN_QUOTA_PAUSE_MS });
});

test('태평양 시간 자정: 겨울은 한국 오후 5시, 여름(서머타임)은 오후 4시, 바뀌는 날도 정확', () => {
  assert.equal(nextPacificMidnight(Date.UTC(2026, 11, 22, 15, 28)), Date.UTC(2026, 11, 23, 8, 0));
  assert.equal(nextPacificMidnight(Date.UTC(2026, 6, 1, 3, 0)), Date.UTC(2026, 6, 1, 7, 0));
  // 2026-11-01 서머타임 끝나는 날(25시간): 11/01 12:00 PDT → 11/02 00:00 PST = 08:00 UTC
  assert.equal(nextPacificMidnight(Date.UTC(2026, 10, 1, 19, 0)), Date.UTC(2026, 10, 2, 8, 0));
  // 2026-03-08 서머타임 시작하는 날(23시간): 03/08 12:00 PDT → 03/09 00:00 PDT = 07:00 UTC
  assert.equal(nextPacificMidnight(Date.UTC(2026, 2, 8, 19, 0)), Date.UTC(2026, 2, 9, 7, 0));
  // 자정 바로 전
  assert.equal(nextPacificMidnight(Date.UTC(2026, 11, 23, 7, 59, 59)), Date.UTC(2026, 11, 23, 8, 0));
});

test('오류 문장에서 키·긴 토큰은 지움', () => {
  assert.equal(upstreamMessage('x key=SECRET y'), 'x key=… y');
  assert.equal(upstreamMessage('a ' + 'A'.repeat(60) + ' b'), 'a … b');
});
