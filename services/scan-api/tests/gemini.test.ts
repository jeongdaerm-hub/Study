import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GoogleGenAI } from '@google/genai';
import { geminiExtractor, scanJsonSchema } from '../src/gemini.ts';
import { ScanError } from '../src/extract.ts';
import { sanitizeScan } from '@daro/health-scan';

const img = [{ mediaType: 'image/jpeg' as const, data: 'AAAA' }];
const okResult = {
  documentType: 'checkup', petName: '다로', visits: [], labs: [], vaccines: [], medicines: [], weights: [], followUps: [], notes: '',
};

/** 실제 SDK 가 보내는 HTTP 요청을 가로채서 응답을 흉내 냄 */
async function withFetch<T>(reply: (url: string, body: any) => { status?: number; json: unknown }, run: () => Promise<T>) {
  const real = globalThis.fetch;
  const seen: { url: string; body: any; headers: Headers }[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input.url;
    const body = JSON.parse(init?.body ?? (await input.text()));
    seen.push({ url, body, headers: new Headers(init?.headers ?? input.headers) });
    const r = reply(url, body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    return { result: await run(), seen };
  } finally {
    globalThis.fetch = real;
  }
}
const candidate = (text: string, finishReason = 'STOP') => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason }] });
/** 가짜 키 (실제 요청은 위에서 가로챔) */
const FAKE = 'fake';
const client = () => new GoogleGenAI({ apiKey: FAKE });

test('Gemini 요청 모양: 사진(inlineData)·지시문·JSON 스키마·키 헤더', async () => {
  const { result, seen } = await withFetch(() => ({ json: candidate(JSON.stringify(okResult)) }), () =>
    geminiExtractor(client())(img, { todayKey: '2026-12-09' }),
  );
  assert.deepEqual(result, okResult);
  assert.equal(seen.length, 1);
  const { url, body, headers } = seen[0];
  assert.match(url, /generativelanguage\.googleapis\.com\/.+\/models\/gemini-3\.8-flash:generateContent/);
  assert.equal(headers.get('x-goog-api-key'), FAKE);
  assert.deepEqual(body.contents[0].parts[0], { inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } });
  assert.match(body.systemInstruction.parts[0].text, /2026-12-09/);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(body.generationConfig.responseJsonSchema.type, 'object');
  assert.equal('$schema' in body.generationConfig.responseJsonSchema, false);
});

test('Gemini 응답 → 오류 코드', async () => {
  const run = (json: unknown, status = 200) =>
    withFetch(() => ({ json, status }), () => geminiExtractor(client())(img, { todayKey: '2026-12-09' })).then(
      () => 'ok',
      (e) => (e instanceof ScanError ? e.code : String(e)),
    );
  assert.equal(await run(candidate('', 'SAFETY')), 'refused');
  assert.equal(await run({ promptFeedback: { blockReason: 'OTHER' } }), 'refused');
  assert.equal(await run(candidate('{"a":', 'MAX_TOKENS')), 'too_long');
  assert.equal(await run(candidate('읽을 수 없어요')), 'unreadable');
  assert.equal(await run(candidate('')), 'unreadable');
  // 429: 하루 한도·종류 모름은 '오늘 한도 다 씀', 분당 한도만 '혼잡'
  assert.equal(await run({ error: { code: 429, message: 'quota', status: 'RESOURCE_EXHAUSTED' } }, 429), 'quota_exhausted');
  assert.equal(await run({ error: { code: 429, message: 'quota GenerateRequestsPerDayPerProjectPerModel-FreeTier', status: 'RESOURCE_EXHAUSTED' } }, 429), 'quota_exhausted');
  assert.equal(await run({ error: { code: 429, message: 'quota GenerateRequestsPerMinutePerProjectPerModel-FreeTier', status: 'RESOURCE_EXHAUSTED' } }, 429), 'upstream_busy');
  assert.equal(await run({ error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } }, 503), 'upstream_busy');
  assert.equal(await run({ error: { code: 400, message: 'bad', status: 'INVALID_ARGUMENT' } }, 400), 'upstream_error');
  assert.equal(await run(candidate('```json\n' + JSON.stringify(okResult) + '\n```')), 'ok', '코드 블록으로 감싸도 읽음');
});

test('결과 스키마 → 검증기 통과 모양', () => {
  const s = scanJsonSchema() as { properties: Record<string, unknown>; required: string[] };
  assert.ok(s.properties.visits && s.properties.labs);
  assert.ok(sanitizeScan(okResult, '2026-12-09'));
});
