/**
 * 저장 형식 v2 → v3 (사진을 IndexedDB 로)
 *  - v2: 사진이 기록 안에 data URI 로 → localStorage 를 빨리 채움
 *  - v3: 사진은 IndexedDB, 기록에는 참조만
 *  - 안전장치
 *    1) v2 데이터는 지우지 않고 그대로 둠 (되돌리기용: 옛 버전은 v2 를 읽음)
 *    2) v3 에 다 쓰고 다시 읽어 개수가 같을 때만 '옮김 완료' 표시
 *    3) 하나라도 실패하면 이번에는 v2 를 그대로 사용 (다음 실행 때 다시 시도)
 *    4) 사진 하나를 못 옮기면 그 사진은 data URI 그대로 둠 (사진 유실 없음)
 *    5) 실패하면 이번에 IndexedDB 에 넣은 사진은 지움 (v2 기록은 data URI 를 그대로 가지고 있음)
 */
import { isDataUri } from '@daro/app-core/logic.ts';
import type { Collection, PetDb } from '../types.ts';
import { mapPhotos } from './photoRefs.ts';

export const MIGRATED_MARK = 'v3';
export type DataVersion = 2 | 3;

export interface MigrationIO {
  readMark(): Promise<string | undefined>;
  writeMark(): Promise<boolean>;
  load(v: DataVersion): Promise<PetDb>;
  /** v3 에 모든 목록 저장. 하나라도 실패하면 false */
  saveV3(db: PetDb): Promise<boolean>;
  /** data URI → 사진 참조 (실패 시 null) */
  putPhoto(dataUri: string): Promise<string | null>;
  /** 옮기기에 실패했을 때 이번에 만든 사진 참조 정리 (실행할 때마다 쌓이지 않게) */
  removePhotos(refs: string[]): Promise<void>;
}

export interface OpenResult {
  db: PetDb;
  version: DataVersion;
  /** 이번에 옮긴 사진 수 */
  moved: number;
  /** 옮기지 못하고 data URI 로 남은 사진 수 */
  kept: number;
}

const sameCounts = (a: PetDb, b: PetDb) => (Object.keys(a) as Collection[]).every((c) => a[c].length === b[c].length);

export async function openData(io: MigrationIO): Promise<OpenResult> {
  if ((await io.readMark()) === MIGRATED_MARK) return { db: await io.load(3), version: 3, moved: 0, kept: 0 };

  const v2 = await io.load(2);
  let moved = 0;
  let kept = 0;
  const created: string[] = [];
  const v3 = await mapPhotos(v2, async (u) => {
    if (!isDataUri(u)) return u;
    const ref = await io.putPhoto(u);
    if (ref) {
      moved++;
      created.push(ref);
    } else kept++;
    return ref ?? u;
  });
  const fallback = async (): Promise<OpenResult> => {
    await io.removePhotos(created).catch(() => undefined);
    return { db: v2, version: 2, moved: 0, kept: 0 };
  };
  try {
    if (!(await io.saveV3(v3))) return fallback();
    if (!sameCounts(v3, await io.load(3))) return fallback();
    if (!(await io.writeMark())) return fallback();
  } catch {
    return fallback();
  }
  return { db: v3, version: 3, moved, kept };
}
