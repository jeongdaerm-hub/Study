/**
 * 반려동물 합치기: from 의 기록을 모두 to 로 옮기고 from 은 지움
 *  - to 의 정보(이름·생일·중성화 등)는 그대로
 *  - to 에 내용이 똑같은 기록이 이미 있으면 (검사·몸무게·일정·접종·진료·일지 모두) 옮기지 않고 지움
 *    검사는 같은 날 to 검사 하나에 수치가 모두 들어 있어도 겹침으로 봄 (같은 결과지를 나눠 가져온 경우)
 *  - to 에 자동 급식기가 이미 있으면 from 의 급식기는 지우고,
 *    그 급식기가 만든 식사 기록 중 to 쪽에 같은 날·같은 시간 자동 기록이 있으면 지움 (밥이 두 번 잡히지 않게)
 *  - 순수 함수: 저장은 부르는 쪽(AppData.mergePets)이 함
 */
import type { DailyLog, LabItem, LabResult, Pet, PetDb } from '../types.ts';

export type MergeCollection = 'visits' | 'labs' | 'vaccines' | 'weights' | 'logs' | 'schedules' | 'feeders';
export const MERGE_COLLECTIONS: readonly MergeCollection[] = ['visits', 'labs', 'vaccines', 'weights', 'logs', 'schedules', 'feeders'];

export interface MergePlan {
  /** 합친 뒤의 목록 (바뀐 목록만) */
  lists: Partial<{ [C in MergeCollection]: PetDb[C] }>;
  /** 옮긴 기록 수 */
  moved: number;
  /** 겹쳐서 지운 기록 수 (급식기 포함) */
  dropped: number;
  /** 지우는 기록의 사진 (정리용) */
  droppedPhotos: string[];
}

/** 내용 비교용 키: 저장 위치·알림·사진 같은 이 폰 전용 값은 빼고 비교 */
const IGNORE = new Set(['id', 'petId', 'notificationId', 'photos', 'photo', 'photoIds', 'photoId', 'scheduleId', 'createdAt', 'updatedAt', 'feederId']);
export function contentKey(x: object): string {
  const o = x as Record<string, unknown>;
  return JSON.stringify(
    Object.keys(o)
      .filter((k) => !IGNORE.has(k) && o[k] !== undefined)
      .sort()
      .map((k) => [k, o[k]]),
  );
}
const autoKey = (l: DailyLog) => `${l.date}|${l.time}`;
/** 검사 수치 비교: 이름·값만 (단위는 사진 인식에 따라 uL/μL 처럼 달라질 수 있음) */
const labItemKey = (i: LabItem) => `${i.name.trim().toLowerCase()}=${i.value}`;
/** from 검사의 모든 수치가 to 의 같은 날 검사 하나에 이미 들어 있으면 겹침 (한 장을 여러 검사로 나눠 가져온 경우 포함) */
function labCovered(l: LabResult, toLabs: readonly LabResult[]): boolean {
  if (!l.items.length) return false;
  return toLabs.some((t) => {
    if (t.date !== l.date) return false;
    const have = new Set(t.items.map(labItemKey));
    return l.items.every((i) => have.has(labItemKey(i)));
  });
}

export function countRecords(db: PetDb, petId: string): number {
  return MERGE_COLLECTIONS.reduce((n, c) => n + (db[c] as { petId: string }[]).filter((x) => x.petId === petId).length, 0);
}

export function planMerge(db: PetDb, fromId: string, toId: string): MergePlan {
  if (fromId === toId) throw new Error('same_pet');
  if (!db.pets.some((p) => p.id === fromId) || !db.pets.some((p) => p.id === toId)) throw new Error('no_pet');

  const lists: MergePlan['lists'] = {};
  let moved = 0;
  let dropped = 0;
  const droppedPhotos: string[] = [];
  const drop = (x: { photos?: string[] }) => {
    dropped++;
    droppedPhotos.push(...(x.photos ?? []));
  };

  // 급식기: to 에 이미 있으면 from 의 급식기는 지움
  const toHasFeeder = db.feeders.some((f) => f.petId === toId);
  const droppedFeeders = new Set(toHasFeeder ? db.feeders.filter((f) => f.petId === fromId).map((f) => f.id) : []);
  const toAuto = new Set(db.logs.filter((l) => l.petId === toId && l.feederId).map(autoKey));
  const toKeys = new Map<MergeCollection, Set<string>>(
    MERGE_COLLECTIONS.map((c) => [c, new Set((db[c] as { petId: string }[]).filter((x) => x.petId === toId).map(contentKey))]),
  );

  // 겹쳐서 지우는 일정 → to 쪽 같은 일정 (접종 기록이 가리키는 일정을 이어 줌)
  const sameSchedule = new Map<string, string>();
  for (const s of db.schedules.filter((x) => x.petId === fromId)) {
    const twin = db.schedules.find((t) => t.petId === toId && contentKey(t) === contentKey(s));
    if (twin) sameSchedule.set(s.id, twin.id);
  }

  const toLabs = db.labs.filter((l) => l.petId === toId);

  for (const c of MERGE_COLLECTIONS) {
    const list = db[c] as { id: string; petId: string; photos?: string[] }[];
    if (!list.some((x) => x.petId === fromId)) continue;
    const next: typeof list = [];
    for (const x of list) {
      if (x.petId !== fromId) {
        next.push(x);
        continue;
      }
      let isDup = false;
      if (c === 'feeders') isDup = droppedFeeders.has(x.id);
      else {
        const l = x as unknown as DailyLog;
        // 없어지는 급식기가 만든 식사 기록: to 쪽에 같은 날·시간 자동 기록이 있으면 겹침
        if (c === 'logs' && l.feederId && droppedFeeders.has(l.feederId)) isDup = toAuto.has(autoKey(l));
        else isDup = toKeys.get(c)!.has(contentKey(x)) || (c === 'labs' && labCovered(x as unknown as LabResult, toLabs));
      }
      if (isDup) {
        drop(x);
        continue;
      }
      moved++;
      const sid = (x as { scheduleId?: string }).scheduleId;
      next.push(c === 'vaccines' && sid && sameSchedule.has(sid) ? ({ ...x, petId: toId, scheduleId: sameSchedule.get(sid)! } as typeof x) : { ...x, petId: toId });
    }
    (lists as Record<string, unknown>)[c] = next;
  }
  return { lists, moved, dropped, droppedPhotos };
}

/** 응급 카드 칸: 합칠 대상에 비어 있는 칸만 옮겨 온 반려동물 것으로 채움 (적어 둔 내용은 그대로) */
export const EMERGENCY_FIELDS = ['allergies', 'conditions', 'medicines', 'vetName', 'vetPhone'] as const;
export function fillEmergencyInfo(to: Pet, from: Pet): Pet {
  const out: Pet = { ...to };
  for (const k of EMERGENCY_FIELDS) {
    const mine = typeof to[k] === 'string' ? to[k].trim() : '';
    const theirs = typeof from[k] === 'string' ? from[k].trim() : '';
    if (!mine && theirs) out[k] = theirs;
  }
  return out;
}
