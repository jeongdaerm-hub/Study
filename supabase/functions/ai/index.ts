/**
 * 다로펫 AI 도우미 — Supabase Edge Function (가족 공유 서버에 함께 올림)
 *
 *   GET  /functions/v1/ai/health   → { ok, ready, engine }
 *   POST /functions/v1/ai/bcs      사진으로 체형 점수 추정
 *   POST /functions/v1/ai/report   한 주 리포트
 *   POST /functions/v1/ai/ask      기록 기반 질문
 *
 * 보안 (사진 인식 scan 함수와 같은 방식)
 *  - AI 키는 Supabase 함수 비밀값(ANTHROPIC_API_KEY / GEMINI_API_KEY)에만
 *  - 앱 로그인(익명 포함) 토큰을 Supabase 인증 서버에 확인한 사용자만
 *  - 사용자 ID 기준 분당·일간 제한 + DB 하루 사용량(take_scan_quota: 사진 인식과 같은 하루 한도를 함께 씀)
 *  - 허용된 웹 출처만 브라우저 호출 허용, 사진·질문·결과는 저장·로그하지 않음
 */
import Anthropic from '@anthropic-ai/sdk';
import { AiError, createAiHandler } from '../../../services/scan-api/src/ai.ts';
import { claudeAiCall, geminiAiCallFromKey } from '../../../services/scan-api/src/aiEngines.ts';
import { DEFAULT_MODEL } from '../../../services/scan-api/src/extract.ts';
import type { GateResult } from '../../../services/scan-api/src/handler.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const int = (v: string, d: number) => (/^\d+$/.test(v) ? Number(v) : d);

const KEY = env('ANTHROPIC_API_KEY');
const GEMINI_KEY = env('GEMINI_API_KEY');
const ENGINE = KEY ? 'claude' : GEMINI_KEY ? 'gemini' : 'none';
const SUPABASE_URL = env('SUPABASE_URL').replace(/\/$/, '');
const ORIGINS = (env('ALLOWED_ORIGINS') || 'https://jeongdaerm-hub.github.io')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const handle = createAiHandler({
  call:
    ENGINE === 'claude'
      ? claudeAiCall(new Anthropic({ apiKey: KEY }), env('AI_MODEL') || DEFAULT_MODEL)
      : ENGINE === 'gemini'
        ? geminiAiCallFromKey(GEMINI_KEY, env('AI_MODEL') || undefined)
        : () => Promise.reject(new AiError('upstream_error')),
  allowedOrigins: ORIGINS,
  allowHeaders: ['Authorization', 'apikey', 'x-client-info'],
  perMinute: int(env('AI_RATE_PER_MINUTE'), 5),
  perDay: int(env('AI_RATE_PER_DAY'), 30),
  health: () => ({ ready: ENGINE !== 'none', engine: ENGINE }),
  log: (e) => console.info(JSON.stringify(e)),
});

const TOKEN = /^Bearer [A-Za-z0-9._-]{20,4096}$/;

async function userIdOf(req: Request): Promise<string | null> {
  const auth = req.headers.get('authorization') ?? '';
  const apikey = req.headers.get('apikey') ?? '';
  if (!SUPABASE_URL || !TOKEN.test(auth) || !/^[A-Za-z0-9._-]{20,512}$/.test(apikey)) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
    if (!res.ok) return null;
    const j = (await res.json()) as { id?: unknown };
    return typeof j.id === 'string' ? j.id : null;
  } catch {
    return null;
  }
}

async function takeQuota(req: Request): Promise<GateResult> {
  const auth = req.headers.get('authorization') ?? '';
  const apikey = req.headers.get('apikey') ?? '';
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/take_scan_quota`, {
      method: 'POST',
      headers: { Authorization: auth, apikey, 'Content-Type': 'application/json' },
      body: '{}',
    });
    if (!res.ok) return 'unavailable';
    const v = await res.json();
    if (v === 'ok') return null;
    if (v === 'user_limit' || v === 'global_limit') return 'daily_limit';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

Deno.serve(async (req) => {
  const path = new URL(req.url).pathname.replace(/^\/(functions\/v1\/)?ai/, '') || '/';
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (path === '/health' || req.method === 'OPTIONS') return handle(req, path, ip);
  const origin = req.headers.get('origin');
  if (origin && !ORIGINS.includes(origin)) return handle(req, path, ip); // 403
  const user = await userIdOf(req);
  if (!user) {
    return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), {
      status: 401,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
      },
    });
  }
  return handle(req, path, ip, `u:${user}`, () => takeQuota(req));
});
