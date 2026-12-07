/**
 * 공식 버전 기록 (releases.json, 웹 배포가 자동으로 만듦) 읽기 — 순수 함수 포함
 */
export interface ReleaseEntry {
  n: number;
  build: string;
  commit: string;
  notes: string;
  /** 승인 전에 테스트한 항목 */
  tests: string[];
  at: string;
  archived: boolean;
}

export interface ReleaseLog {
  current: string | null;
  releases: ReleaseEntry[];
}

export function parseReleaseLog(x: unknown): ReleaseLog {
  const o = x as { current?: unknown; releases?: unknown } | null;
  const releases = Array.isArray(o?.releases)
    ? (o!.releases as Record<string, unknown>[])
        .filter((r) => r && Number.isInteger(r.n) && typeof r.build === 'string')
        .map((r) => ({
          n: r.n as number,
          build: String(r.build).slice(0, 64),
          commit: typeof r.commit === 'string' ? r.commit.slice(0, 40) : '',
          notes: typeof r.notes === 'string' ? r.notes.slice(0, 200) : '',
          tests: cleanTests(r.tests),
          at: typeof r.at === 'string' ? r.at : '',
          archived: r.archived !== false,
        }))
        .sort((a, b) => b.n - a.n)
    : [];
  const current = typeof o?.current === 'string' && /^r\d+$/.test(o.current) ? o.current : null;
  return { current, releases };
}

function cleanTests(x: unknown): string[] {
  return Array.isArray(x) ? x.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.slice(0, 120)).slice(0, 15) : [];
}

/** 배포 전 버전 안내 (preview/release-notes.json): 수정 사항 한 줄 + 테스트할 것 + 확정(승인) 페이지 */
export interface PreviewNotes {
  build: string;
  notes: string;
  tests: string[];
  /** GitHub 실행 페이지 (Review deployments → Approve). github.com 주소만 허용 */
  approveUrl: string | null;
}

const APPROVE_URL = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d{1,20}$/;

export function parsePreviewNotes(x: unknown): PreviewNotes | null {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || typeof o.build !== 'string' || !o.build) return null;
  return {
    build: o.build.slice(0, 64),
    notes: typeof o.notes === 'string' ? o.notes.slice(0, 200) : '',
    tests: cleanTests(o.tests),
    approveUrl: typeof o.approveUrl === 'string' && APPROVE_URL.test(o.approveUrl) ? o.approveUrl : null,
  };
}

/** 느린 인터넷에서도 멈추지 않게: 8초 제한, 1번 더 시도. 실패하면 null */
async function getJson(url: string): Promise<unknown | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', signal: ctl.signal });
      if (res.status === 404) return null;
      if (res.ok) return await res.json();
    } catch {
      // 다음 시도
    } finally {
      clearTimeout(timer);
    }
  }
  return undefined;
}

/** null = 없음(아직 안 올라감), undefined = 연결 실패 */
export async function fetchPreviewNotes(previewUrl: string): Promise<PreviewNotes | null | undefined> {
  const j = await getJson(`${previewUrl}release-notes.json`);
  return j === undefined ? undefined : parsePreviewNotes(j);
}

/** null = 연결 실패 */
export async function fetchReleaseLog(productionUrl: string): Promise<ReleaseLog | null> {
  const j = await getJson(`${productionUrl}releases.json`);
  return j === undefined ? null : parseReleaseLog(j ?? {});
}
