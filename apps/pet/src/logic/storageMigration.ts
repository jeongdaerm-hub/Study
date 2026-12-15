/**
 * 기록 속 사진(data URI)을 IndexedDB 로 옮기기 (같은 저장 키 그대로)
 *  - 예전: 사진이 기록 안에 data URI 로 → localStorage(약 5MB)를 빨리 채움
 *  - 지금: 사진은 IndexedDB, 기록에는 참조(idbphoto:)만
 *  - 저장 키를 새로 만들지 않는 이유: 배포 전(preview) 화면과 공식 화면이 같은 저장소를 쓰므로,
 *    키를 나누면 두 버전이 서로 다른 기록을 보게 됨 → 기록은 한 곳에만 둠
 *  - 안전장치
 *    1) 사진은 IndexedDB 에 넣고 다시 읽어 같을 때만 참조로 바꿈 (못 옮긴 사진은 data URI 그대로)
 *    2) 목록 단위로 저장. 저장에 실패한 목록은 원래 내용 그대로 쓰고, 이번에 넣은 사진은 정리
 *    3) 매번 열 때 data URI 가 남아 있으면 다시 시도 (예전 버전에서 넣은 사진 포함)
 */
import { isDataUri } from '@daro/app-core/logic.ts';
import type { Collection, PetDb } from '../types.ts';
import { mapPhotos } from './photoRefs.ts';

export interface MigrationIO {
  /** 목록 저장 (성공하면 true) */
  save(c: Collection, list: unknown[]): Promise<boolean>;
  /** data URI → 사진 참조 (실패 시 null) */
  putPhoto(dataUri: string): Promise<string | null>;
  /** 저장에 실패한 목록의 사진 참조 정리 (열 때마다 쌓이지 않게) */
  removePhotos(refs: string[]): Promise<void>;
}

export interface MoveResult {
  db: PetDb;
  /** 옮긴 사진 수 */
  moved: number;
  /** data URI 로 남은 사진 수 */
  kept: number;
}

const PHOTO_COLLECTIONS: Collection[] = ['pets', 'visits', 'labs', 'logs'];

export async function movePhotosOut(db: PetDb, io: MigrationIO): Promise<MoveResult> {
  let moved = 0;
  let kept = 0;
  const out: PetDb = { ...db };
  for (const c of PHOTO_COLLECTIONS) {
    const created: string[] = [];
    let keptHere = 0;
    const only = { ...emptyOf(db), [c]: db[c] } as PetDb;
    const next = (
      await mapPhotos(only, async (u) => {
        if (!isDataUri(u)) return u;
        const ref = await io.putPhoto(u);
        if (ref) created.push(ref);
        else keptHere++;
        return ref ?? u;
      })
    )[c];
    if (!created.length) {
      kept += keptHere;
      continue; // 바뀐 것 없음 → 저장하지 않음
    }
    let saved = false;
    try {
      saved = await io.save(c, next as unknown[]);
    } catch {
      saved = false;
    }
    if (saved) {
      (out[c] as unknown[]) = next as unknown[];
      moved += created.length;
      kept += keptHere;
    } else {
      await io.removePhotos(created).catch(() => undefined);
      kept += keptHere + created.length;
    }
  }
  return { db: out, moved, kept };
}

function emptyOf(db: PetDb): PetDb {
  return Object.fromEntries(Object.keys(db).map((k) => [k, []])) as unknown as PetDb;
}
