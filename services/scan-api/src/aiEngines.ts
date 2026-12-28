/**
 * AI 도우미(ai.ts)를 실제 AI 에 연결: Claude 또는 Google Gemini (사진 인식과 같은 키를 씀)
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ApiError, FinishReason, GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AiError, type AiCall, type AiRoute } from './ai.ts';

/** 사진 인식(extract.ts·gemini.ts)과 같은 기본 모델. 서버 비밀값 AI_MODEL 로 바꿀 수 있음 */
export const AI_DEFAULT_MODEL = 'claude-opus-5-5';
export const AI_GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash';

/** Claude: 구조화 출력, 안전 분류기가 거절하면 서버가 대체 모델로 다시 시도 */
export function claudeAiCall(client: Anthropic, model = AI_DEFAULT_MODEL): AiCall {
  return async ({ system, text, images, schema, signal }) => {
    let msg;
    try {
      msg = await client.beta.messages.parse(
        {
          model,
          max_tokens: 4000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'medium', format: betaZodOutputFormat(schema as z.ZodObject) },
          system,
          messages: [
            {
              role: 'user',
              content: [
                ...images.map((img) => ({
                  type: 'image' as const,
                  source: { type: 'base64' as const, media_type: img.mediaType, data: img.data },
                })),
                { type: 'text' as const, text },
              ],
            },
          ],
        },
        { signal, timeout: 90_000 },
      );
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) throw new AiError('upstream_busy');
      if (e instanceof Anthropic.APIError) throw new AiError('upstream_error');
      throw e;
    }
    if (msg.stop_reason === 'refusal') throw new AiError('refused');
    if (msg.stop_reason === 'max_tokens') throw new AiError('too_long');
    if (!msg.parsed_output) throw new AiError('unreadable');
    return msg.parsed_output;
  };
}

const REFUSED = new Set<string>([
  FinishReason.SAFETY,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.BLOCKLIST,
  FinishReason.SPII,
  FinishReason.RECITATION,
  FinishReason.IMAGE_SAFETY,
  FinishReason.IMAGE_PROHIBITED_CONTENT,
]);

/**
 * 재시도 규칙 (2026-12-23 사고 뒤 정리)
 *  - 실패한 시도도 Google 무료 한도(프로젝트 전체 하루 횟수)를 먹는 것으로 보여서 재시도를 줄임
 *  - 429 한도 초과: 다시 시도하지 않음. 하루 한도면 Google 하루가 바뀔 때(미국 태평양 시간 자정)까지
 *    이 서버는 Google 을 부르지 않고 바로 'quota_exhausted' 로 답함 (차단기)
 *  - 503·500 혼잡: 2~5초 사이 무작위로 쉬고 딱 한 번만 다시 시도
 *  - 504·시간 초과: 다시 시도하지 않음 (이미 오래 기다림)
 */
export const GEMINI_RETRY_JITTER_MS: [number, number] = [2000, 5000];
/** 한 번 시도에 기다리는 최대 시간 (평소 성공은 4~14초). 두 번 시도해도 앱 대기(100초) 안에 끝남 */
export const GEMINI_ATTEMPT_TIMEOUT_MS = 40_000;
/** 주간 리포트(/report)는 글만 보내서 빨리 끝나야 함: 한 번 시도에 20초까지 (2026-12-28 COO 배정 3번) */
export const GEMINI_REPORT_ATTEMPT_TIMEOUT_MS = 20_000;
/** 길마다 한 번 시도에 기다리는 시간 */
export const geminiAttemptTimeout = (route: AiRoute) => (route === 'report' ? GEMINI_REPORT_ATTEMPT_TIMEOUT_MS : GEMINI_ATTEMPT_TIMEOUT_MS);
/** 한도 종류를 모를 때 Google 을 쉬는 시간 */
export const GEMINI_UNKNOWN_QUOTA_PAUSE_MS = 15 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Google 오류 문장에서 긴 토큰·키 모양을 지우고 짧게 */
export const upstreamMessage = (m: string) =>
  m
    .replace(/key=[^&\s"]+/gi, 'key=…')
    .replace(/[A-Za-z0-9+/_-]{40,}/g, '…')
    .slice(0, 400);
export type UpstreamErrorLog = { engine: string; model: string; status: number; attempt: number; message: string };

/** 미국 태평양 시간(America/Los_Angeles) 기준 다음 자정 = Google 무료 하루 한도가 다시 차는 때 (한국 겨울 오후 5시, 여름 오후 4시) */
export function nextPacificMidnight(now: number): number {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const parts = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return { h: Number(p.hour) % 24, m: Number(p.minute), s: Number(p.second) };
  };
  const { h, m, s } = parts(now);
  const since = ((h * 60 + m) * 60 + s) * 1000 + (now % 1000);
  let next = now - since + 86_400_000;
  // 서머타임이 바뀌는 날은 하루가 23·25시간이라 한 시간 보정
  const nh = parts(next).h;
  if (nh === 23) next += 3_600_000;
  else if (nh === 1) next -= 3_600_000;
  return next;
}

export type Gemini429 = { code: 'quota_exhausted' | 'upstream_busy'; pauseUntil: number; retryAt?: number };

/** Google 429 오류 문장으로 한도 종류 나누기 (하루 한도 / 분당 한도 / 모름) */
export function classifyGemini429(message: string, now: number): Gemini429 {
  if (/PerDay|per[_ ]day/i.test(message)) {
    const at = nextPacificMidnight(now);
    return { code: 'quota_exhausted', pauseUntil: at, retryAt: at };
  }
  if (/PerMinute|per[_ ]minute/i.test(message)) {
    const sec = Number(/retryDelay\W{0,4}(\d+(?:\.\d+)?)s/i.exec(message)?.[1] ?? '60');
    const ms = Math.min(Math.max(sec, 5), 600) * 1000;
    return { code: 'upstream_busy', pauseUntil: now + ms, retryAt: now + ms };
  }
  // 무료 등급 한도 초과인데 종류를 모름: 하루 한도로 보고 안내하되, 15분 뒤 한 번 다시 확인
  return { code: 'quota_exhausted', pauseUntil: now + GEMINI_UNKNOWN_QUOTA_PAUSE_MS };
}

export interface GeminiCallOptions {
  now?: () => number;
  random?: () => number;
}

/** Gemini: JSON 스키마 응답 (혼잡하면 한 번만 다시 시도, 한도 초과면 바로 멈춤) */
export function geminiAiCall(
  client: GoogleGenAI,
  model = AI_GEMINI_DEFAULT_MODEL,
  onUpstreamError?: (e: UpstreamErrorLog) => void,
  opts: GeminiCallOptions = {},
): AiCall {
  const now = opts.now ?? Date.now;
  const random = opts.random ?? Math.random;
  // 차단기: 한도 초과를 받은 뒤 이 시각까지는 Google 을 부르지 않음 (서버 인스턴스 메모리)
  let pause: Gemini429 | null = null;
  const blocked = (): AiError | null => {
    if (!pause) return null;
    if (now() >= pause.pauseUntil) {
      pause = null;
      return null;
    }
    return new AiError(pause.code, pause.retryAt);
  };

  const call: AiCall = async ({ route, system, text, images, schema, signal }) => {
    const pre = blocked();
    if (pre) throw pre;
    const { $schema: _drop, ...json } = z.toJSONSchema(schema) as Record<string, unknown>;
    let res;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await client.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [...images.map((img) => ({ inlineData: { mimeType: img.mediaType, data: img.data } })), { text }] }],
          config: {
            systemInstruction: system,
            responseMimeType: 'application/json',
            responseJsonSchema: json,
            maxOutputTokens: 4000,
            abortSignal: signal,
            httpOptions: { timeout: geminiAttemptTimeout(route) },
          },
        });
        break;
      } catch (e) {
        if (!(e instanceof ApiError)) {
          // 우리 쪽 시간 초과(앱이 취소한 게 아님): 혼잡으로 안내하고 다시 시도하지 않음
          if (!signal?.aborted && e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError')) throw new AiError('upstream_busy');
          throw e;
        }
        // 원인 확인용: 상태 코드와 Google 오류 문장만 (사진·질문·키는 남기지 않음)
        onUpstreamError?.({ engine: 'gemini', model, status: e.status, attempt, message: upstreamMessage(e.message) });
        if (e.status === 429) {
          pause = classifyGemini429(e.message, now());
          throw new AiError(pause.code, pause.retryAt);
        }
        const busy = e.status === 503 || e.status === 500 || e.status === 504;
        if ((e.status === 503 || e.status === 500) && attempt === 1 && !signal?.aborted) {
          const [lo, hi] = GEMINI_RETRY_JITTER_MS;
          await sleep(lo + Math.floor(random() * Math.max(0, hi - lo)));
          if (!signal?.aborted) continue;
        }
        throw new AiError(busy ? 'upstream_busy' : 'upstream_error');
      }
    }
    if (res.promptFeedback?.blockReason) throw new AiError('refused');
    const reason = res.candidates?.[0]?.finishReason;
    if (reason && REFUSED.has(reason)) throw new AiError('refused');
    if (reason === FinishReason.MAX_TOKENS) throw new AiError('too_long');
    const out = (res.text ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    if (!out) throw new AiError('unreadable');
    try {
      return JSON.parse(out) as unknown;
    } catch {
      throw new AiError('unreadable');
    }
  };
  call.blocked = blocked;
  return call;
}

export const geminiAiCallFromKey = (apiKey: string, model = AI_GEMINI_DEFAULT_MODEL, onUpstreamError?: (e: UpstreamErrorLog) => void) =>
  geminiAiCall(new GoogleGenAI({ apiKey }), model, onUpstreamError);
