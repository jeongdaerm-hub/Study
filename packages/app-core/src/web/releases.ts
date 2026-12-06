/**
 * 공식 버전 기록 (releases.json, 웹 배포가 자동으로 만듦) 읽기 — 순수 함수 포함
 */
export interface ReleaseEntry {
  n: number;
  build: string;
  commit: string;
  notes: string;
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
          at: typeof r.at === 'string' ? r.at : '',
          archived: r.archived !== false,
        }))
        .sort((a, b) => b.n - a.n)
    : [];
  const current = typeof o?.current === 'string' && /^r\d+$/.test(o.current) ? o.current : null;
  return { current, releases };
}

export async function fetchReleaseLog(productionUrl: string): Promise<ReleaseLog | null> {
  try {
    const res = await fetch(`${productionUrl}releases.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return parseReleaseLog(await res.json());
  } catch {
    return null;
  }
}
