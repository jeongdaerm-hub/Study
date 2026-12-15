/**
 * 기록 속 사진 주소 일괄 처리 (순수 로직)
 *  - 옮기기(migration): data URI → IndexedDB 참조
 *  - 백업: 참조 → data URI (다른 폰에서도 열리게)
 */
import type { PetDb } from '../types.ts';

/** 사진이 들어갈 수 있는 목록 */
const WITH_PHOTOS = ['visits', 'labs', 'logs'] as const;

/**
 * 모든 사진 주소에 fn 적용. null 이면 그 사진은 뺌. 바뀐 항목만 새 객체 (나머지는 그대로)
 * 같은 주소는 한 번만 처리
 */
export async function mapPhotos(db: PetDb, fn: (uri: string) => Promise<string | null>): Promise<PetDb> {
  const memo = new Map<string, Promise<string | null>>();
  const f = (u: string) => {
    let p = memo.get(u);
    if (!p) memo.set(u, (p = fn(u)));
    return p;
  };
  const pets = await Promise.all(
    db.pets.map(async (p) => {
      if (typeof p.photo !== 'string') return p;
      const next = await f(p.photo);
      if (next === p.photo) return p;
      const { photo: _old, ...rest } = p;
      return next === null ? rest : { ...rest, photo: next };
    }),
  );
  const out: PetDb = { ...db, pets };
  for (const c of WITH_PHOTOS) {
    (out[c] as unknown[]) = await Promise.all(
      (db[c] as { photos?: string[] }[]).map(async (x) => {
        if (!Array.isArray(x.photos) || !x.photos.length) return x;
        const next = (await Promise.all(x.photos.map(f))).filter((u): u is string => u !== null);
        return next.length === x.photos.length && next.every((u, i) => u === x.photos![i]) ? x : { ...x, photos: next };
      }),
    );
  }
  return out;
}

/** 기록 속 사진 수 (같은 주소는 한 번) → 내보내기 진행 표시용 */
export function countPhotos(db: PetDb): number {
  const all = new Set<string>();
  for (const p of db.pets) if (typeof p.photo === 'string') all.add(p.photo);
  for (const c of WITH_PHOTOS) for (const x of db[c] as { photos?: string[] }[]) for (const u of x.photos ?? []) all.add(u);
  return all.size;
}
