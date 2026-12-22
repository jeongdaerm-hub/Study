import { darkTheme, defaultTheme, type Theme } from '@daro/app-core';

/** 화면 모드: 시스템 설정 따라가기 / 밝게 / 어둡게 (이 기기에만 저장) */
export type ThemeMode = 'system' | 'light' | 'dark';
const KEY = 'daro.themeMode';

type WebGlobal = {
  localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  sessionStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  matchMedia?: (q: string) => { matches: boolean };
  document?: {
    documentElement?: { style: Record<string, string> };
    body?: { style: Record<string, string> } | null;
    querySelector?: (s: string) => { setAttribute(n: string, v: string): void } | null;
    head?: { appendChild(n: unknown): void };
    createElement?: (t: string) => { setAttribute(n: string, v: string): void };
  };
  location?: { reload(): void };
};
const g = globalThis as unknown as WebGlobal;

export function readThemeMode(): ThemeMode {
  try {
    const v = g.localStorage?.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function systemPrefersDark(): boolean {
  try {
    return !!g.matchMedia?.('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

const mode = readThemeMode();
/** 지금 화면이 어두운 모드인지 (앱을 열 때 정해짐) */
export const isDark = mode === 'dark' || (mode === 'system' && systemPrefersDark());

// 주황은 대비 4.5:1 이상이 되도록 진하게 (2026-12 디자인 점검 D1)
const brandLight = { primary: '#B85500', primarySoft: '#FFF4E5', primaryText: '#7A4100' };

/** 다로펫 브랜드 테마 (ThemeProvider + 화면 정적 스타일 공용) */
export const color: Theme = isDark ? { ...darkTheme } : { ...defaultTheme, ...brandLight };

// 웹: 페이지 바탕색과 기본 컨트롤(스크롤바·날짜 선택) 색을 모드에 맞춤
try {
  const doc = g.document;
  if (doc?.documentElement) {
    doc.documentElement.style.backgroundColor = color.bg;
    doc.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    if (doc.body) doc.body.style.backgroundColor = color.bg;
    let meta = doc.querySelector?.('meta[name="color-scheme"]');
    if (!meta && doc.createElement && doc.head) {
      meta = doc.createElement('meta');
      meta.setAttribute('name', 'color-scheme');
      doc.head.appendChild(meta);
    }
    meta?.setAttribute('content', isDark ? 'dark' : 'light');
  }
} catch {
  /* 웹이 아니면 무시 */
}

/** 새로고침 뒤 설정 화면으로 돌아오라는 표시 (이 탭에서만, 한 번 읽으면 지움) */
const RETURN_KEY = 'daro.returnToSettings';

/** 화면 모드를 바꾸느라 새로고침했으면 true (설정 화면에서 다시 시작) · 2026-12 웹 점검 U6 */
export function takeReturnToSettings(): boolean {
  try {
    const v = g.sessionStorage?.getItem(RETURN_KEY) === '1';
    if (v) g.sessionStorage?.removeItem(RETURN_KEY);
    return v;
  } catch {
    return false;
  }
}

/** 화면 모드 저장 후 새로고침해서 바로 적용 (기록 데이터는 건드리지 않음). 새로고침 뒤에도 설정 화면 그대로 */
export function saveThemeMode(next: ThemeMode): void {
  try {
    g.localStorage?.setItem(KEY, next);
  } catch {
    /* 저장 못 하면 그대로 */
  }
  try {
    g.sessionStorage?.setItem(RETURN_KEY, '1');
  } catch {
    /* 못 남기면 예전처럼 홈에서 시작 */
  }
  try {
    g.location?.reload();
  } catch {
    /* 웹이 아니면 다음 실행 때 적용 */
  }
}
