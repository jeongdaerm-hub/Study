import { GoogleGenAI, ApiError, FinishReason } from '@google/genai';
import { z } from 'zod';
import { scanInstructions } from '@daro/health-scan';
import { ScanSchema } from './schema.ts';
import { ScanError, type Extractor } from './extract.ts';

/**
 * Google Gemini 로 사진 판독 (무료 등급으로 쓸 수 있는 엔진)
 * - Claude 엔진과 같은 지시문·같은 결과 모양(JSON 스키마)을 사용
 * - 받은 결과는 handler 에서 sanitizeScan 으로 다시 검증 (AI 출력은 믿지 않음)
 * - 무료 등급은 Google 이 서비스 개선에 입력을 쓸 수 있음 → 앱 안내 문구에 표시
 */
export const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash';

/** Gemini 가 받는 JSON 스키마 ($schema 같은 메타 키는 빼고 보냄) */
export function scanJsonSchema(): Record<string, unknown> {
  const { $schema: _drop, ...schema } = z.toJSONSchema(ScanSchema) as Record<string, unknown>;
  return schema;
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

export function geminiExtractor(client: GoogleGenAI, model = GEMINI_DEFAULT_MODEL): Extractor {
  const schema = scanJsonSchema();
  return async (images, { todayKey, signal }) => {
    let res;
    try {
      res = await client.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              ...images.map((img) => ({ inlineData: { mimeType: img.mediaType, data: img.data } })),
              { text: '첨부한 반려동물 건강 서류 사진을 규칙에 따라 기록으로 변환해 주세요.' },
            ],
          },
        ],
        config: {
          systemInstruction: scanInstructions(todayKey),
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
          maxOutputTokens: 16000,
          abortSignal: signal,
          httpOptions: { timeout: 120_000 },
        },
      });
    } catch (e) {
      if (e instanceof ApiError) {
        // 429 는 한도 초과: 분당 한도만 '혼잡', 하루 한도·종류 모름은 '오늘 한도 다 씀'으로 구분 (ai 함수와 같은 기준)
        if (e.status === 429) throw new ScanError(/PerMinute|per[_ ]minute/i.test(e.message) && !/PerDay|per[_ ]day/i.test(e.message) ? 'upstream_busy' : 'quota_exhausted');
        throw new ScanError(e.status === 503 ? 'upstream_busy' : 'upstream_error');
      }
      throw e;
    }
    if (res.promptFeedback?.blockReason) throw new ScanError('refused');
    const reason = res.candidates?.[0]?.finishReason;
    if (reason && REFUSED.has(reason)) throw new ScanError('refused');
    if (reason === FinishReason.MAX_TOKENS) throw new ScanError('too_long');
    const text = (res.text ?? '').trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    if (!text) throw new ScanError('unreadable');
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ScanError('unreadable');
    }
  };
}

/** API 키 → Gemini 판독기 (호출하는 쪽이 SDK 를 직접 가져오지 않아도 되게) */
export function geminiExtractorFromKey(apiKey: string, model = GEMINI_DEFAULT_MODEL): Extractor {
  return geminiExtractor(new GoogleGenAI({ apiKey }), model);
}
