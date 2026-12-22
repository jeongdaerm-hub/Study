import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, type GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AiError } from '../src/ai.ts';
import { GEMINI_RETRY_DELAYS_MS, geminiAiCall, upstreamMessage, type UpstreamErrorLog } from '../src/aiEngines.ts';

GEMINI_RETRY_DELAYS_MS[0] = 0;
GEMINI_RETRY_DELAYS_MS[1] = 0;

function fakeClient(fails: number[]): { client: GoogleGenAI; calls: () => number } {
  let n = 0;
  const client = {
    models: {
      generateContent: async () => {
        const status = fails[n++];
        if (status) throw new ApiError({ message: `got status: ${status}. {"error":{"message":"busy key=abc123"}}`, status });
        return { text: '{"ok":true}', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  } as unknown as GoogleGenAI;
  return { client, calls: () => n };
}
const args = { route: 'bcs' as const, system: 's', text: 't', images: [], schema: z.object({ ok: z.boolean() }) };

test('Gemini 잠깐 혼잡(503·429)이면 다시 시도해서 성공', async () => {
  const logs: UpstreamErrorLog[] = [];
  const f = fakeClient([503, 429]);
  const out = await geminiAiCall(f.client, 'm', (e) => logs.push(e))(args);
  assert.deepEqual(out, { ok: true });
  assert.equal(f.calls(), 3);
  assert.deepEqual(logs.map((l) => l.status), [503, 429]);
  assert.ok(!logs[0].message.includes('abc123'));
});

test('세 번 다 혼잡이면 upstream_busy, 다른 오류는 바로 upstream_error', async () => {
  const busy = fakeClient([503, 503, 503, 503]);
  await assert.rejects(geminiAiCall(busy.client, 'm')(args), (e) => e instanceof AiError && e.code === 'upstream_busy');
  assert.equal(busy.calls(), 3);
  const bad = fakeClient([400]);
  await assert.rejects(geminiAiCall(bad.client, 'm')(args), (e) => e instanceof AiError && e.code === 'upstream_error');
  assert.equal(bad.calls(), 1);
});

test('오류 문장에서 키·긴 토큰은 지움', () => {
  assert.equal(upstreamMessage('x key=SECRET y'), 'x key=… y');
  assert.equal(upstreamMessage('a ' + 'A'.repeat(60) + ' b'), 'a … b');
});
