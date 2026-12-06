/** 웹 앱 정보 해석 (순수 함수 — 단위 테스트 대상) */
export type WebChannel = 'production' | 'preview';

export interface WebInfo {
  /** 예: https://jeongdaerm-hub.github.io */
  origin: string;
  /** 예: /Study/pet  (끝에 / 없음) */
  productionPath: string;
  previewPath: string;
  /** 이 빌드가 어느 쪽인지 (웹 빌드에만) */
  channel: WebChannel | null;
  /** 예: 3f2a1c9-202612061430 (웹 빌드에만) */
  buildId: string | null;
}

export function readWebInfo(extra: unknown): WebInfo | null {
  const w = (extra as { web?: Partial<WebInfo> } | null | undefined)?.web;
  if (!w || typeof w.origin !== 'string' || !/^https:\/\/[a-z0-9.-]+$/.test(w.origin)) return null;
  if (typeof w.productionPath !== 'string' || !/^\/[A-Za-z0-9/_-]+$/.test(w.productionPath)) return null;
  return {
    origin: w.origin,
    productionPath: w.productionPath.replace(/\/$/, ''),
    previewPath: (typeof w.previewPath === 'string' ? w.previewPath : `${w.productionPath}/preview`).replace(/\/$/, ''),
    channel: w.channel === 'preview' || w.channel === 'production' ? w.channel : null,
    buildId: typeof w.buildId === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(w.buildId) ? w.buildId : null,
  };
}

export const webUrl = (w: WebInfo, ch: WebChannel) => `${w.origin}${ch === 'preview' ? w.previewPath : w.productionPath}/`;

/** 빌드 ID → 표시용 시각 ('3f2a1c9-202612061430' → 12/06 14:30) */
export function buildTime(buildId: string | null): Date | null {
  const m = buildId?.match(/-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
}

