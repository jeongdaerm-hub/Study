import { useCallback, useEffect, useRef, useState } from 'react';
import { isHostedWeb, readManualMark, saveChoice, shouldReturnToOfficial, webInfo, webUrl, writeManualMark } from './runtime.ts';

/**
 * 웹 앱 인앱 업데이트
 *  - 앱을 켤 때 / 2분 넘게 다른 앱에 있다가 다시 열 때 새 버전이 있으면: 바로 '업데이트 중 N%' → 새 버전으로 다시 시작
 *  - 쓰는 도중(30분마다 확인) 새 버전이 나오면: 화면을 막지 않고 배너 → [지금 적용] 또는 다음에 열 때 적용
 */
const RECHECK_MS = 30 * 60 * 1000;
const REOPEN_MS = 2 * 60 * 1000; // 이만큼 떠나 있다가 돌아오면 '다시 켠 것'으로 봄
const TRIED_KEY = 'daro:web-update-tried';

export interface WebUpdateState {
  installing: boolean;
  /** 0~1, 모르면 null */
  progress: number | null;
  /** 사용 중에 찾은 새 버전 */
  ready: string | null;
}

async function fetchLatestBuild(versionUrl: string): Promise<string | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetch(`${versionUrl}?t=${Date.now()}`, { cache: 'no-store', signal: ctl.signal });
    if (!res.ok) return null;
    const j = (await res.json()) as { buildId?: unknown };
    return typeof j.buildId === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(j.buildId) ? j.buildId : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 새 버전의 첫 화면·스크립트를 미리 받아 둠 (진행률 표시) → 다시 시작이 빠르고 끊기지 않음 */
async function prefetch(pageUrl: string, onProgress: (p: number | null) => void): Promise<void> {
  const html = await (await fetch(pageUrl, { cache: 'no-store' })).text();
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => new URL(m[1], pageUrl).href);
  const sameOrigin = scripts.filter((s) => new URL(s).origin === new URL(pageUrl).origin);
  let total = 0;
  let loaded = 0;
  const sizes = new Map<string, number>();
  for (const src of sameOrigin) {
    const res = await fetch(src);
    const len = Number(res.headers.get('content-length')) || 0;
    sizes.set(src, len);
    total += len;
    if (!res.body || !total) {
      await res.arrayBuffer();
      onProgress(null);
      continue;
    }
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      loaded += value.byteLength;
      // 압축 전송이면 받은 크기가 더 클 수 있어 99% 에서 멈춤
      onProgress(Math.min(0.99, loaded / total));
    }
  }
  onProgress(1);
}

export function useWebUpdate() {
  const [state, setState] = useState<WebUpdateState>({ installing: false, progress: null, ready: null });
  const lastCheck = useRef(0);
  const hiddenAt = useRef<number | null>(null);
  const w = webInfo();
  const hosted = isHostedWeb();

  const install = useCallback(
    async (buildId: string) => {
      if (!w?.channel) return;
      const page = `${webUrl(w, w.channel)}?v=${encodeURIComponent(buildId)}`;
      setState((s) => ({ ...s, installing: true, progress: 0 }));
      try {
        sessionStorage.setItem(TRIED_KEY, buildId);
      } catch {
        // 무시
      }
      await prefetch(page, (p) => setState((s) => ({ ...s, progress: p }))).catch(() => undefined);
      location.replace(page);
    },
    [w],
  );

  /** opening = 앱을 켜거나 다시 연 순간 → 새 버전이면 바로 설치 */
  const check = useCallback(async (opening: boolean) => {
    if (!hosted || !w?.channel) return;
    lastCheck.current = Date.now();
    const latest = await fetchLatestBuild(`${webUrl(w, w.channel)}version.json`);
    // 배포 전 버전을 보는 중인데 그 버전이 이미 공식으로 확정됐으면 → 공식 버전으로 돌아감 (보라 띠 사라짐)
    if (opening && w.channel === 'preview') {
      const official = await fetchLatestBuild(`${webUrl(w, 'production')}version.json`);
      let mark = readManualMark();
      if (mark === 'pending' && official) {
        writeManualMark(official); // 직접 고른 시점의 공식 버전 기억
        mark = official;
      }
      const manualOfficial = mark === 'pending' ? official : mark;
      if (shouldReturnToOfficial({ channel: w.channel, previewLatest: latest, officialLatest: official, manualOfficial })) {
        saveChoice('production');
        location.replace(`${webUrl(w, 'production')}?t=${Date.now()}`);
        return;
      }
    }
    if (!latest || latest === w.buildId) return;
    let tried: string | null = null;
    try {
      tried = sessionStorage.getItem(TRIED_KEY);
    } catch {
      tried = null;
    }
    // 켜거나 다시 연 순간이고, 이번에 이미 시도한 버전이 아니면 바로 설치 (무한 반복 방지)
    if (opening && tried !== latest) await install(latest);
    else setState((s) => ({ ...s, ready: latest }));
  }, [hosted, w, install]);

  useEffect(() => {
    if (!hosted) return;
    void check(true);
    const onVisible = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
      hiddenAt.current = null;
      if (away > REOPEN_MS) void check(true);
      else if (Date.now() - lastCheck.current > RECHECK_MS) void check(false);
    };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => void check(false), RECHECK_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [hosted, check]);

  const applyNow = useCallback(() => {
    if (state.ready) void install(state.ready);
  }, [state.ready, install]);

  return { ...state, applyNow };
}
