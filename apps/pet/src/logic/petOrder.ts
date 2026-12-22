/**
 * 반려동물 보여 줄 순서 (위쪽 전환 칩 · 처음 고를 아이)
 *  - 순서를 정한 아이(order)가 먼저, 작은 번호부터
 *  - 정하지 않은 아이는 등록한 순서대로 그 뒤에
 *  - 순서는 반려동물 정보에 저장 → 가족 공유로 가족 폰에도 같은 순서 (예전 앱은 order 칸을 그냥 무시)
 * 예전엔 저장할 때마다 고친 아이가 맨 앞으로 와서 순서가 자꾸 바뀌었음
 */
import type { Pet } from '../types.ts';

type Orderable = Pick<Pet, 'id' | 'createdAt'> & { order?: number };

const ord = (p: Orderable) => (typeof p.order === 'number' && Number.isFinite(p.order) ? p.order : Number.POSITIVE_INFINITY);
const made = (p: Orderable) => (typeof p.createdAt === 'number' && Number.isFinite(p.createdAt) ? p.createdAt : 0);

export function sortPets<T extends Orderable>(pets: readonly T[]): T[] {
  return [...pets].sort((a, b) => ord(a) - ord(b) || made(a) - made(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** 보여 줄 첫 아이 */
export const firstPet = <T extends Orderable>(pets: readonly T[]): T | undefined => sortPets(pets)[0];

/**
 * 한 칸 앞(-1)/뒤(+1)로 옮기기 또는 맨 앞('first'). 바뀐 순서를 1, 2, 3…으로 다시 매기고,
 * order 가 실제로 달라진 아이만 돌려줌 (그것만 저장·가족에게 보냄)
 */
export function movePet<T extends Orderable>(pets: readonly T[], id: string, to: -1 | 1 | 'first'): T[] {
  const list = sortPets(pets);
  const i = list.findIndex((p) => p.id === id);
  if (i < 0) return [];
  const j = to === 'first' ? 0 : i + to;
  if (j < 0 || j >= list.length || j === i) return [];
  const [p] = list.splice(i, 1);
  list.splice(j, 0, p);
  return list.flatMap((x, k) => (x.order === k + 1 ? [] : [{ ...x, order: k + 1 }]));
}

/** 앱을 열 때 처음 보여 줄 아이: 마지막에 보던 아이가 아니라 항상 순서상 1번 (없으면 null) */
export const openingPetId = <T extends Orderable>(pets: readonly T[]): string | null => firstPet(pets)?.id ?? null;
