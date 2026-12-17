/**
 * 가족 사진 공유: 기록에 '사진 아이디'를 함께 저장 (순수 로직)
 *  - photos/photo 는 폰마다 다른 주소라 공유하지 않음 → 대신 photoIds/photoId(사진 아이디)를 공유
 *  - 웹 사진 참조(idbphoto:아이디)만 공유. 다른 형식(data URI 등)은 지금처럼 이 폰에만
 *  - 받은 기록: photoIds 로 이 폰의 사진 목록을 맞춤 → 이 폰에 없는 사진은 가족 사진 보관함에서 받아 옴
 *  - photoIds 가 없는 기록(옛 버전이 저장)은 이 폰의 사진을 그대로 둠
 */
import type { Collection, PetDb } from '../types.ts';

const REF = 'idbphoto:';
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** 한 기록에 받을 수 있는 사진 수 (앱 최대 5장, 여유 있게) */
const MAX_IDS = 10;

const isRef = (u: unknown): u is string => typeof u === 'string' && u.startsWith(REF) && ID_RE.test(u.slice(REF.length));
const idOf = (u: string) => u.slice(REF.length);
const toRef = (id: string) => REF + id;
const same = (a: readonly string[] | undefined, b: readonly string[]) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);

/** 사진 목록을 가진 기록 */
export const PHOTO_LIST_COLLECTIONS = ['visits', 'labs', 'logs'] as const;
const hasList = (c: Collection) => (PHOTO_LIST_COLLECTIONS as readonly string[]).includes(c);

type Row = Record<string, unknown>;

/** 저장 전: 사진 아이디를 사진 목록에 맞춤 (바뀐 게 없으면 같은 객체) */
export function withPhotoIds<T>(c: Collection, item: T): T {
  const o = item as unknown as Row;
  if (hasList(c)) {
    const photos = Array.isArray(o.photos) ? (o.photos as unknown[]) : [];
    const ids = photos.filter(isRef).map(idOf);
    // 사진도 아이디도 없던 기록은 그대로 (괜히 모든 기록을 다시 보내지 않게)
    if (!ids.length && o.photoIds === undefined) return item;
    if (same(o.photoIds as string[] | undefined, ids)) return item;
    return { ...o, photoIds: ids } as T;
  }
  if (c === 'pets') {
    const photo = o.photo;
    const id = isRef(photo) ? idOf(photo) : '';
    if (!id && o.photoId === undefined) return item;
    if (o.photoId === id) return item;
    return { ...o, photoId: id } as T;
  }
  return item;
}

/** 목록 전체 (바뀐 게 없으면 같은 배열) */
export function withPhotoIdsList<T>(c: Collection, list: readonly T[]): T[] {
  let changed = false;
  const next = list.map((x) => {
    const y = withPhotoIds(c, x);
    if (y !== x) changed = true;
    return y;
  });
  return changed ? next : (list as T[]);
}

/**
 * 받은 기록: 사진 아이디대로 이 폰의 사진 목록을 맞춤
 *  - drop: 이 폰에서 빠진 사진 참조 (이 폰 저장소에서 지워도 됨)
 */
export function applyRemotePhotos(c: Collection, merged: Row, local: Row | undefined): { row: Row; drop: string[] } {
  if (hasList(c)) {
    if (!Array.isArray(merged.photoIds)) return { row: merged, drop: [] };
    const ids = (merged.photoIds as unknown[]).filter((x): x is string => typeof x === 'string' && ID_RE.test(x)).slice(0, MAX_IDS);
    const mine = Array.isArray(local?.photos) ? (local!.photos as unknown[]).filter((u): u is string => typeof u === 'string') : [];
    const keep = mine.filter((u) => !isRef(u));
    const photos = [...keep, ...ids.map(toRef)];
    const drop = mine.filter((u) => isRef(u) && !ids.includes(idOf(u)));
    return { row: { ...merged, photos }, drop };
  }
  if (c === 'pets') {
    if (typeof merged.photoId !== 'string') return { row: merged, drop: [] };
    const mine = typeof local?.photo === 'string' ? (local.photo as string) : undefined;
    const id = merged.photoId;
    if (id && ID_RE.test(id)) {
      const ref = toRef(id);
      return { row: { ...merged, photo: ref }, drop: mine && isRef(mine) && mine !== ref ? [mine] : [] };
    }
    // 가족이 프로필 사진을 지움: 같이 보던 사진(참조)이면 지우고, 이 폰에만 있던 사진은 둠
    if (mine && isRef(mine)) {
      const { photo: _gone, ...rest } = merged;
      return { row: rest, drop: [mine] };
    }
    return { row: merged, drop: [] };
  }
  return { row: merged, drop: [] };
}

/** 기록에 쓰인 사진 아이디 전체 (가족 보관함에 올릴 대상) */
export function referencedPhotoIds(db: PetDb): string[] {
  const out = new Set<string>();
  for (const p of db.pets) if (isRef(p.photo)) out.add(idOf(p.photo));
  for (const c of PHOTO_LIST_COLLECTIONS) for (const x of db[c] as { photos?: unknown[] }[]) for (const u of x.photos ?? []) if (isRef(u)) out.add(idOf(u));
  return [...out];
}
