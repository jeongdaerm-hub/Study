/**
 * 웹 ↔ 앱 껍데기(WebView) 연결 — 웹 쪽
 *  - 웹 화면이 폰 기능(알림 예약 등)이 필요할 때 껍데기 앱에 부탁하고 결과를 받음
 *  - 껍데기 밖(일반 브라우저)에서는 hasNativeBridge() = false → 기능만 꺼짐
 */
export const BRIDGE_VERSION = 1;

export type BridgeType =
  | 'notify.init'
  | 'notify.schedule'
  | 'notify.cancel'
  | 'shell.info'
  | 'open.external'
  | 'app.exit'
  | 'file.save'
  | 'file.begin'
  | 'file.part'
  | 'file.end';

const BRIDGE_TYPES: BridgeType[] = [
  'notify.init', 'notify.schedule', 'notify.cancel', 'shell.info', 'open.external', 'app.exit', 'file.save', 'file.begin', 'file.part', 'file.end',
];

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

/**
 * 나눠 보내기 (file.begin → file.part × N → file.end)
 *  - 큰 파일도 조각(약 0.5MB)씩 넘김 → 한 번에 큰 요청을 보내지 않음
 *  - 폴더는 file.begin 에서 먼저 고름
 */
export const PART_CHARS = 500_000;
/** 조각 요청 한도: 따옴표·역슬래시가 두 배로 늘어나도 들어가게 */
const MAX_PART_MESSAGE = PART_CHARS * 2 + 1_000;
/** 나눠 보내는 파일 전체 한도 */
export const MAX_STREAM_TEXT = 300_000_000;

/**
 * 조각 보내기 (웹 쪽): file.begin 으로 받은 token 으로 순서대로 보내고 마침
 *  - call 은 바꿔 끼울 수 있음 (테스트)
 */
export async function sendInParts(
  text: string,
  token: string,
  call: (type: 'file.part' | 'file.end', payload: unknown) => Promise<unknown>,
  onProgress?: (done: number, total: number) => void,
  size = PART_CHARS,
): Promise<void> {
  const parts = splitParts(text, size);
  for (let i = 0; i < parts.length; i++) {
    await call('file.part', { token, index: i, data: parts[i] });
    onProgress?.(i + 1, parts.length);
  }
  await call('file.end', { token, parts: parts.length, length: text.length });
}

/** 글을 조각으로 (빈 글도 조각 하나) */
export function splitParts(text: string, size = PART_CHARS): string[] {
  if (!text) return [''];
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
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
/** 화면에 보여 줄 단계 이름 */
const STEP_NAMES: Partial<Record<BridgeType, string>> = {
  'shell.info': '앱 연결 확인',
  'file.save': '파일 저장',
  'file.begin': '저장 시작',
  'file.part': '파일 보내기',
  'file.end': '저장 마무리',
};
const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
let seq = 0;

export function hasNativeBridge(): boolean {
  return typeof g.ReactNativeWebView?.postMessage === 'function';
}

/** 껍데기 앱이 지원하는 기능 (예: 'app.exit'). 옛날 껍데기는 목록이 없음 */
/** 껍데기 기능 이름: 부탁 종류 + 'file.share'(나눠 보낸 파일을 공유 창으로 저장) + 'mic'(웹 화면에서 마이크 사용 가능) */
export type ShellFeature = BridgeType | 'file.share' | 'mic';
export function shellSupports(feature: ShellFeature): boolean {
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
      // 어느 단계에서 멈췄는지 함께 알려 줌 (폰에서 원인 찾기용)
      reject(new Error(`앱이 응답하지 않아요. (${STEP_NAMES[type] ?? type} 단계)`));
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
    if (m.v !== BRIDGE_VERSION || typeof m.id !== 'string' || m.id.length > 64 || !BRIDGE_TYPES.includes(m.type as BridgeType)) return null;
    // 큰 요청은 파일 저장만: file.save(한 번에) / file.part(조각)
    const limit = m.type === 'file.save' ? Infinity : m.type === 'file.part' ? MAX_PART_MESSAGE : MAX_MESSAGE;
    if (raw.length > limit) return null;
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

/**
 * 홈 화면 위젯 → 앱 (껍데기 쪽): 위젯 버튼은 'daro://quick/meal' 을 달고 앱을 엶
 *  - 영문 소문자 1~16자만 받음 (어떤 기록인지는 웹이 다시 확인)
 *  - 다른 모양이면 null (아무것도 안 함)
 */
export function quickFromShellUrl(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 100) return null;
  const m = /^daro:\/\/quick\/([a-z]{1,16})\/?$/.exec(url);
  return m ? m[1] : null;
}

/** 앱을 처음 열 때: 웹 주소에 ?quick=… 붙이기 (주소에 이미 ? 가 있으면 & 로) */
export function startUrlWithQuick(start: string, quick: string | null): string {
  if (!quick || !/^[a-z]{1,16}$/.test(quick)) return start;
  const hash = start.indexOf('#');
  const base = hash >= 0 ? start.slice(0, hash) : start;
  const tail = hash >= 0 ? start.slice(hash) : '';
  return `${base}${base.includes('?') ? '&' : '?'}quick=${quick}${tail}`;
}

/** 앱이 열려 있을 때: 웹에 원탭 기록 부탁 (웹에 받는 곳이 없으면 아무 일 없음) */
export function quickScript(quick: string): string {
  if (!/^[a-z]{1,16}$/.test(quick)) return 'true;';
  const arg = JSON.stringify(quick).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029').replace(/</g, '\\u003c');
  return `(function(){var f=window.__daroQuick;if(typeof f==='function'){try{f(${arg});}catch(e){}}})();true;`;
}

/**
 * 웹이 보낸 요청이 우리 화면에서 왔는지 (껍데기 쪽)
 *  - 요즘 안드로이드 WebView(react-native-webview 14, WebMessageListener)는 요청과 함께
 *    페이지 주소가 아니라 '출처'만 줌 (예: https://jeongdaerm-hub.github.io) → 주소 검사만 하면 모든 요청이 막힘
 *  - 그래서 출처가 우리 출처와 같으면, 지금 열린 페이지 주소(pageUrl)가 우리 앱 주소인지로 확인
 *  - 옛 방식(페이지 주소를 줌)은 지금처럼 주소로 확인
 */
export function isAllowedMessageSource(sourceUrl: string, pageUrl: string | null, allowedPrefix: string): boolean {
  if (isAllowedAppUrl(sourceUrl, allowedPrefix)) return true;
  const origin = /^https:\/\/[^/?#]+/.exec(allowedPrefix)?.[0];
  if (!origin) return false;
  const src = sourceUrl.endsWith('/') ? sourceUrl.slice(0, -1) : sourceUrl;
  return src === origin && !!pageUrl && isAllowedAppUrl(pageUrl, allowedPrefix);
}

const isSaveName = (n: unknown): n is string => typeof n === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.json$/.test(n) && !n.includes('..');

/**
 * 나눠 보내기 시작 요청 검사 (껍데기 쪽): 파일 이름 + 어디로 보낼지
 *  - folder: 폴더 선택 창에서 고른 폴더에 씀 (이전 웹은 to 를 안 보냄 → folder)
 *  - share: 앱 임시 폴더에 쓴 뒤 안드로이드 공유 창으로 넘김 (폴더 선택 창이 안 열리는 폰 대비)
 */
export type SaveTo = 'folder' | 'share';
export function sanitizeSaveBegin(x: unknown): { name: string; to: SaveTo } | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || !isSaveName(o.name)) return null;
  if (o.to !== undefined && o.to !== 'folder' && o.to !== 'share') return null;
  return { name: o.name, to: o.to === 'share' ? 'share' : 'folder' };
}

/** 조각 요청 검사 (껍데기 쪽) */
export function sanitizeSavePart(x: unknown): { token: string; index: number; data: string } | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || typeof o.token !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(o.token)) return null;
  if (typeof o.index !== 'number' || !Number.isInteger(o.index) || o.index < 0 || o.index > 100_000) return null;
  if (typeof o.data !== 'string' || o.data.length > PART_CHARS) return null;
  return { token: o.token, index: o.index, data: o.data };
}

/** 끝 요청 검사 (껍데기 쪽) */
export function sanitizeSaveEnd(x: unknown): { token: string; parts: number; length: number } | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || typeof o.token !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(o.token)) return null;
  if (typeof o.parts !== 'number' || !Number.isInteger(o.parts) || o.parts < 1) return null;
  if (typeof o.length !== 'number' || !Number.isInteger(o.length) || o.length < 0 || o.length > MAX_STREAM_TEXT) return null;
  return { token: o.token, parts: o.parts, length: o.length };
}

/**
 * 나눠 저장하는 파일 관리 (껍데기 쪽, 순수 로직 — 파일 자체는 F 로 받음)
 *  - 한 번에 하나만 (새로 시작하면 이전 것은 버림)
 *  - 조각은 순서대로만, 전체 길이 한도, 10분 넘게 멈추면 만료
 */
export function createSaveSessions<F>(opts: { newToken: () => string; now?: () => number; idleMs?: number }) {
  const now = opts.now ?? Date.now;
  const idleMs = opts.idleMs ?? 10 * 60_000;
  let cur: { token: string; file: F; next: number; length: number; at: number } | null = null;
  const live = (token: string) => (cur && cur.token === token && now() - cur.at <= idleMs ? cur : null);
  return {
    /** 새로 시작 → 이전에 끝나지 않은 파일(있으면) 돌려줌 (지우라고) */
    begin(file: F): { token: string; dropped: F | null } {
      const dropped = cur ? cur.file : null;
      cur = { token: opts.newToken(), file, next: 0, length: 0, at: now() };
      return { token: cur.token, dropped };
    },
    /** 조각 받기 전 확인 → 쓸 파일 (아니면 오류 문구) */
    part(token: string, index: number, size: number): { file: F } | { error: string } {
      const s = live(token);
      if (!s) return { error: '저장이 끊겼어요. 다시 시도해 주세요.' };
      if (index !== s.next) return { error: '파일 조각 순서가 맞지 않아요.' };
      if (s.length + size > MAX_STREAM_TEXT) return { error: '파일이 너무 커요.' };
      return { file: s.file };
    },
    /** 조각을 다 쓴 뒤 */
    wrote(token: string, size: number): void {
      const s = live(token);
      if (!s) return;
      s.next++;
      s.length += size;
      s.at = now();
    },
    /** 끝: 조각 수·길이가 맞으면 파일, 아니면 오류 (어느 쪽이든 세션은 닫음) */
    end(token: string, parts: number, length: number): { file: F } | { error: string; file: F | null } {
      const s = live(token);
      const file = cur && cur.token === token ? cur.file : null;
      if (cur && cur.token === token) cur = null;
      if (!s) return { error: '저장이 끊겼어요. 다시 시도해 주세요.', file };
      if (parts !== s.next || length !== s.length) return { error: '파일이 다 오지 않았어요. 다시 시도해 주세요.', file };
      return { file: s.file };
    },
    /** 실패한 파일 정리용: 지금 파일을 닫고 돌려줌 */
    abort(token: string): F | null {
      if (!cur || cur.token !== token) return null;
      const f = cur.file;
      cur = null;
      return f;
    },
  };
}

/** 웹이 보낸 파일 저장 요청 검사 (껍데기 쪽): JSON 파일 이름·크기만 허용 */
export function sanitizeSaveFile(x: unknown): { name: string; text: string } | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') return null;
  if (!isSaveName(o.name)) return null;
  if (typeof o.text !== 'string' || o.text.length === 0 || o.text.length > MAX_SAVE_TEXT) return null;
  return { name: o.name, text: o.text };
}
