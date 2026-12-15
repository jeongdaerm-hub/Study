/**
 * 웹 ↔ 앱 껍데기(WebView) 연결 — 웹 쪽
 *  - 웹 화면이 폰 기능(알림 예약 등)이 필요할 때 껍데기 앱에 부탁하고 결과를 받음
 *  - 껍데기 밖(일반 브라우저)에서는 hasNativeBridge() = false → 기능만 꺼짐
 */
export const BRIDGE_VERSION = 1;

export type BridgeType = 'notify.init' | 'notify.schedule' | 'notify.cancel' | 'shell.info' | 'open.external' | 'app.exit' | 'file.save';

/** 일반 요청의 최대 길이 */
const MAX_MESSAGE = 20_000;
/** 파일 저장(file.save) 요청만 크게 허용: 사진이 든 백업 파일 */
export const MAX_SAVE_TEXT = 30_000_000;

/**
 * 파일 저장(file.save) 한 번에 보낼 수 있는 크기인지 (웹 쪽)
 *  - 요청은 JSON 으로 감싸져 따옴표 등이 늘어남 → 감싼 길이로 검사
 *  - 넘치면 껍데기가 요청을 받지 않으므로 보내기 전에 알려 줘야 함
 */
export function fitsFileSave(text: string): boolean {
  return text.length <= MAX_SAVE_TEXT && JSON.stringify(text).length <= MAX_SAVE_TEXT;
}

export interface BridgeRequest {
  v: typeof BRIDGE_VERSION;
  id: string;
  type: BridgeType;
  payload?: unknown;
}

export interface BridgeReply {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface RNWebViewGlobal {
  ReactNativeWebView?: { postMessage: (msg: string) => void };
  __daroBridge?: { reply: (r: BridgeReply) => void };
  DaroShell?: { version?: string; platform?: string; features?: unknown };
}

const g = globalThis as unknown as RNWebViewGlobal;
const TIMEOUT_MS = 10_000;
const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
let seq = 0;

export function hasNativeBridge(): boolean {
  return typeof g.ReactNativeWebView?.postMessage === 'function';
}

/** 껍데기 앱이 지원하는 기능 (예: 'app.exit'). 옛날 껍데기는 목록이 없음 */
export function shellSupports(feature: BridgeType): boolean {
  const f = g.DaroShell?.features;
  return Array.isArray(f) && f.includes(feature);
}

/** 껍데기 앱 정보 (껍데기가 페이지 로드 전에 넣어 줌) */
export function shellInfo(): { version: string; platform: string } | null {
  const s = g.DaroShell;
  return s && typeof s.version === 'string' ? { version: s.version, platform: String(s.platform ?? '') } : null;
}

function install() {
  if (g.__daroBridge) return;
  g.__daroBridge = {
    reply: (r: BridgeReply) => {
      const p = r && typeof r.id === 'string' ? pending.get(r.id) : undefined;
      if (!p) return;
      pending.delete(r.id);
      clearTimeout(p.timer);
      if (r.ok) p.resolve(r.result);
      else p.reject(new Error(typeof r.error === 'string' ? r.error : '앱 기능을 사용하지 못했어요.'));
    },
  };
}

/** timeoutMs: 사용자가 폴더를 고르는 등 오래 걸리는 기능은 길게 */
export function callNative<T = unknown>(type: BridgeType, payload?: unknown, timeoutMs = TIMEOUT_MS): Promise<T> {
  if (!hasNativeBridge()) return Promise.reject(new Error('앱 밖에서는 쓸 수 없는 기능이에요.'));
  install();
  const id = `b${++seq}-${Date.now()}`;
  const msg: BridgeRequest = { v: BRIDGE_VERSION, id, type, payload };
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('앱이 응답하지 않아요.'));
    }, timeoutMs);
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
    g.ReactNativeWebView!.postMessage(JSON.stringify(msg));
  });
}

/** 받은 문자열이 올바른 요청인지 (껍데기 쪽 검사, 순수 함수) */
export function parseBridgeRequest(raw: unknown): BridgeRequest | null {
  if (typeof raw !== 'string' || raw.length > MAX_SAVE_TEXT + 1_000) return null;
  try {
    const m = JSON.parse(raw) as Partial<BridgeRequest>;
    const types: BridgeType[] = ['notify.init', 'notify.schedule', 'notify.cancel', 'shell.info', 'open.external', 'app.exit', 'file.save'];
    if (m.v !== BRIDGE_VERSION || typeof m.id !== 'string' || m.id.length > 64 || !types.includes(m.type as BridgeType)) return null;
    if (m.type !== 'file.save' && raw.length > MAX_MESSAGE) return null; // 큰 요청은 파일 저장만
    return m as BridgeRequest;
  } catch {
    return null;
  }
}

/** 응답을 웹에 넣는 JS 한 줄 (JSON 으로만 값 전달 → 코드 주입 불가) */
export function replyScript(r: BridgeReply): string {
  const json = JSON.stringify(r).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029').replace(/</g, '\\u003c');
  return `window.__daroBridge&&window.__daroBridge.reply(${json});true;`;
}

/** 웹이 보낸 알림 예약 내용 검사 (껍데기 쪽): 형식이 이상하면 null */
export function sanitizeReminder(x: unknown): {
  title: string;
  body: string;
  dateTime: string;
  remindBefore: number;
  repeat: 'none' | 'daily' | 'weekly' | 'monthly';
  done: boolean;
  channelId?: string;
} | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  const str = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;
  if (!str(o.title, 120) || !str(o.body, 400) || !str(o.dateTime, 40)) return null;
  if (Number.isNaN(Date.parse(o.dateTime as string))) return null;
  if (typeof o.remindBefore !== 'number' || !Number.isFinite(o.remindBefore) || o.remindBefore < 0 || o.remindBefore > 60 * 24 * 31) return null;
  if (!['none', 'daily', 'weekly', 'monthly'].includes(o.repeat as string)) return null;
  if (o.channelId !== undefined && !(typeof o.channelId === 'string' && /^[a-z0-9_-]{1,40}$/.test(o.channelId))) return null;
  return {
    title: o.title as string,
    body: o.body as string,
    dateTime: o.dateTime as string,
    remindBefore: o.remindBefore,
    repeat: o.repeat as 'none' | 'daily' | 'weekly' | 'monthly',
    done: o.done === true,
    channelId: o.channelId as string | undefined,
  };
}

/** 껍데기가 열어도 되는 주소인지: 우리 웹 앱 주소로 시작해야 함 */
export function isAllowedAppUrl(url: string, allowedPrefix: string): boolean {
  if (!allowedPrefix.startsWith('https://') || !allowedPrefix.endsWith('/')) return false;
  return url === allowedPrefix.slice(0, -1) || url.startsWith(allowedPrefix);
}

/** 웹이 보낸 파일 저장 요청 검사 (껍데기 쪽): JSON 파일 이름·크기만 허용 */
export function sanitizeSaveFile(x: unknown): { name: string; text: string } | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  if (typeof o.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.json$/.test(o.name) || o.name.includes('..')) return null;
  if (typeof o.text !== 'string' || o.text.length === 0 || o.text.length > MAX_SAVE_TEXT) return null;
  return { name: o.name, text: o.text };
}
