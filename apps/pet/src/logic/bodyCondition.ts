/**
 * 체형 점수(BCS) + 하루 칼로리 참고 (아이디어 ④)
 *  - 체형 점수: 9점 척도 (WSAVA·AAHA), 5 = 이상적
 *  - 이상 체중 추정: 5점보다 1점 높을 때마다 약 10% 무거운 것으로 봄 (흔히 쓰는 어림셈, 추정)
 *  - 하루 칼로리: RER = 70 × 체중(kg)^0.75, 여기에 생애 단계·중성화·체형별 배수
 *      고양이: 중성화 1.2 / 중성화 안 함 1.4 / 살찌기 쉬움(6점) 1.0 / 감량(7점↑) 이상 체중 RER × 0.8 / 1살 미만 2.5
 *      강아지: 중성화 1.6 / 중성화 안 함 1.8 / 살찌기 쉬움(6점) 1.4 / 감량(7점↑) 이상 체중 RER × 1.0 / 4개월 미만 3.0, 1살 미만 2.0
 *    (Merck 수의 매뉴얼 '하루 유지 에너지' 표, AAHA 2021 영양·체중 관리 지침)
 *  - 계산은 출발점일 뿐이라 수의사와 맞춰 가야 함 (화면에 항상 안내). 진단 아님
 */
import { toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet, WeightEntry } from '../types.ts';
import { ageMonths } from './lifeStage.ts';
import { sortByDate } from './weight.ts';

export type BcsScore = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

/** 체형 점수 (Pet.bodyCondition 를 검사한 뒤의 모양). by: 직접 보고 고름 / 사진 AI 가 추정 */
export interface BodyCondition {
  score: BcsScore;
  /** YYYY-MM-DD */
  date: string;
  by: 'self' | 'photo';
}

export const BCS_LABEL: Record<BcsScore, string> = {
  1: '매우 마름',
  2: '많이 마름',
  3: '마름',
  4: '조금 마름',
  5: '이상적',
  6: '조금 통통',
  7: '과체중',
  8: '비만',
  9: '고도 비만',
};

/** 점수별로 손으로 만져 보고 눈으로 볼 것 (고양이·강아지 공통으로 줄인 설명) */
export const BCS_GUIDE: Record<BcsScore, string> = {
  1: '갈비뼈·척추·골반뼈가 멀리서도 보이고 만져지는 지방이 없어요.',
  2: '갈비뼈와 척추가 쉽게 보이고, 근육도 줄어 보여요.',
  3: '갈비뼈가 지방 없이 바로 만져지고, 허리가 아주 잘록해요.',
  4: '갈비뼈가 아주 얇은 지방 아래 쉽게 만져지고, 허리가 뚜렷해요.',
  5: '갈비뼈가 얇은 지방 아래 만져지고, 위에서 보면 허리가 들어가 있어요. 옆에서 보면 배가 살짝 올라가요.',
  6: '갈비뼈가 조금 두꺼운 지방 아래 만져지고, 허리가 덜 보여요.',
  7: '갈비뼈를 꾹 눌러야 만져지고, 허리가 거의 없어요. 배가 둥글게 나와요.',
  8: '갈비뼈가 잘 안 만져지고, 허리가 없어요. 배와 허리 둘레에 지방이 뚜렷해요.',
  9: '갈비뼈가 만져지지 않고, 배·얼굴·다리까지 지방이 두꺼워요.',
};

/** 고르기 목록에 점수마다 바로 보이는 한 줄 (누르기 전에 뜻을 알 수 있게) */
export const BCS_SHORT: Record<BcsScore, string> = {
  1: '뼈가 멀리서도 보여요',
  2: '갈비뼈·척추가 쉽게 보여요',
  3: '갈비뼈가 바로 만져져요',
  4: '갈비뼈가 쉽게 만져져요',
  5: '갈비뼈가 살짝 만져지고 허리가 들어가요',
  6: '허리가 덜 보여요',
  7: '갈비뼈를 꾹 눌러야 만져져요',
  8: '갈비뼈가 잘 안 만져져요',
  9: '배·얼굴·다리까지 두툼해요',
};

export const BCS_DISCLAIMER = '체형 점수와 칼로리는 기록을 돕는 참고 계산이에요. 진단이 아니고, 줄이거나 늘리는 양은 수의사와 함께 정해 주세요.';

export function isBcsScore(n: unknown): n is BcsScore {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 9;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 저장된 체형 점수 읽기 (이상한 값이면 없음으로) */
export function readBodyCondition(pet: Pet): BodyCondition | undefined {
  const b = pet.bodyCondition as Partial<BodyCondition> | undefined;
  if (!b || typeof b !== 'object') return undefined;
  if (!isBcsScore(b.score) || typeof b.date !== 'string' || !DATE_RE.test(b.date)) return undefined;
  return { score: b.score, date: b.date, by: b.by === 'photo' ? 'photo' : 'self' };
}

/** 이상 체중 추정 (kg, 소수 첫째 자리). 1점 차이 ≈ 10% */
export function idealWeight(kg: number, score: BcsScore): number {
  const ratio = 1 + 0.1 * (score - 5);
  return Math.round((kg / ratio) * 10) / 10;
}

/** 쉴 때 하루 에너지 (kcal) */
export const rer = (kg: number) => 70 * Math.pow(kg, 0.75);

export type CalorieGoal = 'keep' | 'lose' | 'gain' | 'grow';

export interface CalorieAdvice {
  /** 하루 권장 열량 (kcal, 10 단위 반올림) */
  kcal: number;
  /** 계산에 쓴 체중 (감량·증량이면 이상 체중) */
  basisKg: number;
  factor: number;
  goal: CalorieGoal;
  /** 어떻게 계산했는지 한 줄 */
  how: string;
  warnings: string[];
}

/** 하루 칼로리 참고값. 강아지·고양이만, 체중이 없으면 undefined */
export function calorieAdvice(pet: Pet, kg: number | undefined, score: BcsScore | undefined, now = new Date()): CalorieAdvice | undefined {
  if (!kg || kg <= 0 || (pet.species !== 'cat' && pet.species !== 'dog')) return undefined;
  const months = ageMonths(pet.birthDate, now);
  const cat = pet.species === 'cat';
  const warnings: string[] = [];
  let factor: number;
  let goal: CalorieGoal = 'keep';
  let basisKg = kg;
  let why: string;

  if (months !== undefined && months < 12) {
    goal = 'grow';
    factor = cat ? 2.5 : months < 4 ? 3.0 : 2.0;
    why = cat ? '1살 미만 아기 고양이' : months < 4 ? '4개월 미만 강아지' : '1살 미만 강아지';
    warnings.push('자라는 시기라 체중이 늘면 다시 계산해 주세요.');
  } else if (score !== undefined && score >= 7) {
    goal = 'lose';
    basisKg = idealWeight(kg, score);
    factor = cat ? 0.8 : 1.0;
    why = `감량 (이상 체중 약 ${basisKg}kg 기준)`;
    warnings.push(cat ? '고양이는 갑자기 굶기면 간에 무리(지방간)가 올 수 있어요. 한 번에 확 줄이지 말고 수의사와 속도를 정해 주세요.' : '한 번에 확 줄이지 말고 수의사와 속도를 정해 주세요.');
  } else if (score !== undefined && score <= 3) {
    goal = 'gain';
    basisKg = idealWeight(kg, score);
    factor = cat ? (pet.neutered ? 1.2 : 1.4) : pet.neutered ? 1.6 : 1.8;
    why = `증량 (이상 체중 약 ${basisKg}kg 기준)`;
    warnings.push('마른 이유가 병일 수 있어요. 먹는 양을 늘리기 전에 병원에서 확인해 주세요.');
  } else if (score === 6) {
    factor = cat ? 1.0 : 1.4;
    why = '조금 통통 (살찌기 쉬운 체질 기준)';
  } else {
    factor = cat ? (pet.neutered ? 1.2 : 1.4) : pet.neutered ? 1.6 : 1.8;
    why = `${pet.neutered ? '중성화한' : '중성화 안 한'} 성${cat ? '묘' : '견'}`;
  }
  if (score === undefined) warnings.push('체형 점수를 고르면 감량·증량이 필요한지까지 반영해요.');
  if (months === undefined) warnings.push('생일을 적으면 나이(아기·성체)에 맞춰 계산해요.');
  const kcal = Math.round((rer(basisKg) * factor) / 10) * 10;
  return { kcal, basisKg, factor, goal, how: `${why}: 70 × ${basisKg}kg^0.75 × ${factor}`, warnings };
}

/** 사료 열량(kcal/kg)으로 하루 그램 */
export function gramsPerDay(kcal: number, foodKcalPerKg: number | undefined): number | undefined {
  if (!foodKcalPerKg || foodKcalPerKg < 500 || foodKcalPerKg > 9000) return undefined;
  return Math.round((kcal / foodKcalPerKg) * 1000);
}

/** 최근 7일(오늘 제외) 직접 적은 식사량 하루 평균 (g, 적은 날만). 자동 급식기 기록은 뺌 */
export function recentMealG(logs: DailyLog[], petId: string, now = new Date()): { perDayG: number; days: number } | undefined {
  const byDay = new Map<string, number>();
  for (let i = 1; i <= 7; i++) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    byDay.set(toDateKey(d), 0);
  }
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== 'meal' || l.feederId || !byDay.has(l.date)) continue;
    if (typeof l.amount === 'number' && l.amount > 0) byDay.set(l.date, (byDay.get(l.date) ?? 0) + l.amount);
  }
  const days = [...byDay.values()].filter((g) => g > 0);
  if (days.length < 3) return undefined;
  return { perDayG: Math.round(days.reduce((a, b) => a + b, 0) / days.length), days: days.length };
}

/** 가장 최근 체중 */
export const latestKg = (weights: WeightEntry[], petId: string): number | undefined =>
  sortByDate(weights.filter((w) => w.petId === petId)).at(-1)?.kg;
