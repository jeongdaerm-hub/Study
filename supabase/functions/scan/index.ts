/**
 * 건강수첩 사진 인식 — Supabase Edge Function (가족 공유 서버에 함께 올림)
 *
 *   GET  /functions/v1/scan/health  → { ok, ready }   (ready = AI 키 등록됨)
 *   POST /functions/v1/scan         → services/scan-api 와 같은 요청·응답
 *
 * 보안
 *  - AI 키는 Supabase 함수 비밀값(ANTHROPIC_API_KEY / GEMINI_API_KEY)에만. 앱·저장소에 없음
 *  - 앱 로그인(익명 포함) 토큰을 Supabase 인증 서버에 확인한 사용자만 사용 가능
 *  - 사용자 ID 기준 분당·일간 요청 제한 + IP 기준 제한 (인스턴스 메모리 기준)
 *  - + DB 하루 사용량(take_scan_quota): 한 사람 하루 30회, 전체 하루 300회. 서버 재시작·여러 인스턴스에도 유지
 *    확인이 안 되면 AI 를 부르지 않음 (비용 보호)
 *  - 허용된 웹 출처(GitHub Pages)만 브라우저 호출 허용
 *  - 사진·결과는 저장·로그하지 않음 (처리 시간·건수만)
 *  - 판독·검증 로직은 services/scan-api 와 같은 코드를 그대로 사용
 */
import Anthropic from '@anthropic-ai/sdk';
import { claudeExtractor, DEFAULT_MODEL, ScanError } from '../../../services/scan-api/src/extract.ts';
import { GEMINI_DEFAULT_MODEL, geminiExtractorFromKey } from '../../../services/scan-api/src/gemini.ts';
import { createHandler, type GateResult } from '../../../services/scan-api/src/handler.ts';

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

const handle = createHandler({
  extractor:
    ENGINE === 'claude'
      ? claudeExtractor(new Anthropic({ apiKey: KEY }), env('SCAN_MODEL') || DEFAULT_MODEL)
      : ENGINE === 'gemini'
        ? geminiExtractorFromKey(GEMINI_KEY, env('SCAN_MODEL') || GEMINI_DEFAULT_MODEL)
        : () => Promise.reject(new ScanError('upstream_error')),
  allowedOrigins: ORIGINS,
  allowHeaders: ['Authorization', 'apikey', 'x-client-info'],
  perMinute: int(env('RATE_PER_MINUTE'), 5),
  perDay: int(env('RATE_PER_DAY'), 30),
  health: () => ({ ready: ENGINE !== 'none', engine: ENGINE }),
  log: (e) => console.info(JSON.stringify(e)),
});

const TOKEN = /^Bearer [A-Za-z0-9._-]{20,4096}$/;

/** 로그인 토큰 → 사용자 ID (Supabase 인증 서버에 직접 확인) */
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

/** DB 하루 사용량 1회 차감 (사용자 토큰으로 호출 → 그 사람 몫만 줄어듦). 'ok' 가 아니면 막음 */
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

/** 함수 경로(/scan, /scan/health) → 공용 핸들러 경로(/v1/scan, /health) */
function forward(req: Request, path: string): Request {
  const u = new URL(req.url);
  return new Request(new URL(path, u.origin), req);
}

Deno.serve(async (req) => {
  const path = new URL(req.url).pathname.replace(/^\/(functions\/v1\/)?scan/, '') || '/';
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';

  if (path === '/health') return handle(forward(req, '/health'), ip);
  if (path !== '/' && path !== '/v1/scan') return handle(forward(req, '/not-found'), ip);
  if (req.method !== 'POST') return handle(forward(req, '/v1/scan'), ip); // OPTIONS(CORS)·405

  const origin = req.headers.get('origin');
  if (origin && !ORIGINS.includes(origin)) return handle(forward(req, '/v1/scan'), ip); // 403 origin_not_allowed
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
  return handle(forward(req, '/v1/scan'), ip, `u:${user}`, () => takeQuota(req));
});
