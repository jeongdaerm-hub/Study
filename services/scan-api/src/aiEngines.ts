/**
 * AI 도우미(ai.ts)를 실제 AI 에 연결: Claude 또는 Google Gemini (사진 인식과 같은 키를 씀)
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ApiError, FinishReason, GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AiError, type AiCall } from './ai.ts';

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

/** Gemini: JSON 스키마 응답 */
export function geminiAiCall(client: GoogleGenAI, model = AI_GEMINI_DEFAULT_MODEL): AiCall {
  return async ({ system, text, images, schema, signal }) => {
    const { $schema: _drop, ...json } = z.toJSONSchema(schema) as Record<string, unknown>;
    let res;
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
          httpOptions: { timeout: 90_000 },
        },
      });
    } catch (e) {
      if (e instanceof ApiError) throw new AiError(e.status === 429 || e.status === 503 ? 'upstream_busy' : 'upstream_error');
      throw e;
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
}

export const geminiAiCallFromKey = (apiKey: string, model = AI_GEMINI_DEFAULT_MODEL) => geminiAiCall(new GoogleGenAI({ apiKey }), model);
