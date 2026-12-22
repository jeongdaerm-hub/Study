/**
 * 대변 점수표 1~7 (Fecal Score) — 대장 FEAT-16, 02팀 N2, 03-01 검토 반영 (2026-12-22)
 *  - 기존 배변 6종(정상·딱딱함·무름·설사·혈변·안 봄)과 건강 신호 규칙은 그대로. 점수는 고른 칸 아래 '보조'로만
 *  - 기본값(03-01): 딱딱함 1 · 정상 2 · 무름 4 · 설사 6. 고를 수 있는 범위: 딱딱함 1 / 정상 2~3 / 무름 4~5 / 설사 6~7
 *  - 혈변·안 봄은 점수 없음 (피는 굳기와 별개, 혈변 경고 규칙 그대로)
 *  - 고양이: 삽으로 떴을 때 모양 유지·모래 묻는 정도로 판단, '잘 모르겠음' 고를 수 있음
 *  - 점수를 직접 안 고른 기록(원탭 '배변 정상' 등)은 요약에서 기본값으로 봄 (저장된 기록은 바꾸지 않음)
 * 근거: 퓨리나 대변 점수표(1~7, 2가 이상적), 로얄캐닌 고양이 대변 점수표
 */
import type { DailyLog, PoopStatus, Species } from '../types.ts';

export const POOP_SCORE_DEFAULT: Partial<Record<PoopStatus, number>> = { hard: 1, normal: 2, soft: 4, diarrhea: 6 };
export const POOP_SCORE_RANGE: Partial<Record<PoopStatus, number[]>> = { hard: [1], normal: [2, 3], soft: [4, 5], diarrhea: [6, 7] };

/** 점수를 고를 수 있는 배변 상태인지 (혈변·안 봄은 아님) */
export const scoreable = (p: PoopStatus | undefined): boolean => !!p && !!POOP_SCORE_RANGE[p];

/** 강아지(일반) 설명: 퓨리나 점수표를 보호자 말로 */
const DESC: Record<number, string> = {
  1: '아주 딱딱하고 마른 알갱이',
  2: '단단하지만 딱딱하진 않고 마디가 보임 (가장 좋아요)',
  3: '통나무 모양, 겉이 촉촉하고 집으면 모양 유지 (정상)',
  4: '아주 촉촉·질척, 집으면 모양이 무너짐',
  5: '아주 촉촉하고 무더기 모양',
  6: '질감은 있지만 모양이 없음',
  7: '물 같음, 웅덩이',
};
/** 고양이: 모래 위라 '삽으로 떴을 때' 기준 (로얄캐닌 고양이 점수표 방식) */
const DESC_CAT: Record<number, string> = {
  1: '아주 딱딱한 알갱이, 모래가 거의 안 묻음',
  2: '떠도 통 모양 유지, 모래가 거의 안 묻음 (가장 좋아요)',
  3: '모양은 있는데 모래가 조금 붙음 (정상)',
  4: '모양은 있는데 모래가 많이 붙고 무름',
  5: '떠지긴 하지만 퍼짐',
  6: '떠지지 않고 퍼짐',
  7: '모래가 젖어 뭉친 것만 보임',
};

export function poopScoreText(score: number, species?: Species): string {
  return (species === 'cat' ? DESC_CAT : DESC)[score] ?? '';
}

export const POOP_SCORE_HINT = '2~3점이 정상이에요. 통 모양에 겉만 촉촉한 3점까지는 \'정상\'을 골라 주세요.';
export const POOP_SCORE_HINT_CAT = '모래에 덮여 모양이 안 보이면 삽으로 떴을 때 모양이 유지되는지, 모래가 얼마나 붙는지로 골라 주세요. 모르겠으면 \'잘 모르겠음\'도 괜찮아요.';

export const isPoopScore = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7;

/** 저장할 점수: 고른 상태의 범위 안일 때만 (상태를 바꾸면 범위 밖 점수는 버림) */
export function cleanPoopScore(p: PoopStatus, score: number | null | undefined): number | undefined {
  if (!isPoopScore(score)) return undefined;
  return POOP_SCORE_RANGE[p]?.includes(score) ? score : undefined;
}

/** 요약에 쓸 점수: 고른 점수, 없으면 상태의 기본값. 잘 모르겠음·혈변·안 봄은 없음 */
export function effectiveScore(l: Pick<DailyLog, 'kind' | 'poop' | 'poopScore' | 'poopScoreUnsure'>): number | undefined {
  if (l.kind !== 'poop' || !l.poop || l.poopScoreUnsure) return undefined;
  const picked = cleanPoopScore(l.poop, l.poopScore);
  return picked ?? POOP_SCORE_DEFAULT[l.poop];
}

/** 생활일지 한 줄에 붙일 말: 직접 고른 점수만 ('5점'), 잘 모르겠음은 '점수 모름' */
export function poopScoreLabel(l: Pick<DailyLog, 'poop' | 'poopScore' | 'poopScoreUnsure'>): string {
  if (l.poopScoreUnsure) return '점수 모름';
  if (l.poop && cleanPoopScore(l.poop, l.poopScore) !== undefined) return `${l.poopScore}점`;
  return '';
}

/**
 * 기간 안 대변 점수 요약 (병원 요약용): 평균 · 가장 높은 점수 · 점수 있는 횟수
 * 기간 안에 점수를 직접 고른 기록이 하나도 없으면 없음 (점수를 안 쓰는 집 요약은 예전 그대로)
 */
export function poopScoreSummary(logs: DailyLog[], petId: string, from: string, to: string) {
  const poops = logs.filter((l) => l.petId === petId && l.kind === 'poop' && l.date >= from && l.date <= to);
  if (!poops.some((l) => l.poopScoreUnsure || (l.poop && cleanPoopScore(l.poop, l.poopScore) !== undefined))) return undefined;
  const xs = poops.map(effectiveScore).filter((v): v is number => v !== undefined);
  if (!xs.length) return undefined;
  return { count: xs.length, avg: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10, highest: Math.max(...xs) };
}
