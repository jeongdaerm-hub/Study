import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, PoopStatus } from '../types.ts';
import { LIMITS } from './validate.ts';

export type Level = 'ok' | 'watch' | 'vet';
export interface Signal {
  level: Level;
  message: string;
}

const ABNORMAL: PoopStatus[] = ['hard', 'soft', 'diarrhea', 'blood', 'none'];
const SEVERITY: Record<PoopStatus, number> = { normal: 0, hard: 1, soft: 1, none: 1, diarrhea: 2, blood: 3 };

/**
 * 배변 신호 (최근 7일)
 * - 혈변 1회라도 → 병원 권장
 * - 이상 배변 2일 연속 → 병원 권장
 * - 이상 배변 있음 → 관찰
 */
export function poopSignal(logs: DailyLog[], petId: string, today = new Date()): Signal {
  const byDate = new Map<string, PoopStatus>();
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== 'poop' || !l.poop) continue;
    const prev = byDate.get(l.date);
    if (!prev || SEVERITY[l.poop] > SEVERITY[prev]) byDate.set(l.date, l.poop); // 하루 중 가장 나쁜 상태
  }
  const recent: (PoopStatus | undefined)[] = [];
  for (let i = 0; i < 7; i++) recent.push(byDate.get(toDateKey(addDays(today, -i))));

  if (recent.includes('blood')) return { level: 'vet', message: '최근 7일 내 혈변이 있었어요. 병원 진료를 권장해요.' };
  for (let i = 0; i < recent.length - 1; i++) {
    const a = recent[i];
    const b = recent[i + 1];
    if (a && b && ABNORMAL.includes(a) && ABNORMAL.includes(b)) {
      return { level: 'vet', message: '이상 배변이 2일 연속이에요. 병원 상담을 권장해요.' };
    }
  }
  if (recent.some((s) => s && ABNORMAL.includes(s))) return { level: 'watch', message: '최근 이상 배변이 있었어요.' };
  if (recent.every((s) => !s)) return { level: 'ok', message: '최근 배변 기록이 없어요.' };
  return { level: 'ok', message: '배변 상태 양호' };
}

/** 소변 기록 한 건이 몇 번(덩어리)인지: 힘만 주고 안 나온 기록은 0, 이상한 값은 1 */
export function urineCount(l: DailyLog): number {
  if (l.kind !== 'urine' || l.urine === 'straining') return 0;
  const n = l.amount;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= LIMITS.urineCount ? n : 1;
}

/**
 * 소변 신호 (고양이 비뇨기 문제를 빨리 알아채기)
 * - 힘주는데 안 나옴 (오늘·어제) → 병원 권장: 요도가 막히면 응급
 * - 피 섞임 (7일) → 병원 권장
 * - 찔끔·자주 2일 이상, 또는 화장실 밖 소변 (7일) → 관찰
 * - 최근 30일 소변 기록이 아예 없으면 null (소변을 안 적는 집에는 줄을 안 보여 줌)
 * ※ 기록 기반 참고 정보, 진단 아님
 */
export function urineSignal(logs: DailyLog[], petId: string, today = new Date()): Signal | null {
  const mine = logs.filter((l) => l.petId === petId && l.kind === 'urine');
  const month = toDateKey(addDays(today, -29));
  const todayKey = toDateKey(today);
  if (!mine.some((l) => l.date >= month && l.date <= todayKey)) return null;
  const twoDays = new Set([todayKey, toDateKey(addDays(today, -1))]);
  const week = new Set(Array.from({ length: 7 }, (_, i) => toDateKey(addDays(today, -i))));
  const w = mine.filter((l) => week.has(l.date));
  if (w.some((l) => l.urine === 'straining' && twoDays.has(l.date))) {
    return { level: 'vet', message: '소변을 보려 힘주는데 안 나온 기록이 있어요. 소변이 막히면 응급이라 바로 병원에 연락하세요.' };
  }
  if (w.some((l) => l.urine === 'blood')) return { level: 'vet', message: '최근 7일 내 피 섞인(붉은) 소변이 있었어요. 병원 진료를 권장해요.' };
  const smallDays = new Set(w.filter((l) => l.urine === 'small').map((l) => l.date)).size;
  if (smallDays >= 2) return { level: 'watch', message: `이번 주 ${smallDays}일 찔끔·자주 소변을 봤어요. 계속되면 병원에 물어보세요.` };
  if (w.some((l) => l.urine === 'outside')) return { level: 'watch', message: '이번 주 화장실 밖 소변이 있었어요. 비뇨기 불편이나 스트레스 신호일 수 있어 지켜봐 주세요.' };
  if (w.some((l) => l.urine === 'straining')) return { level: 'watch', message: '이번 주 힘주는데 안 나온 기록이 있었어요. 다시 그러면 바로 병원에 연락하세요.' };
  if (!w.length) return { level: 'ok', message: '최근 7일 소변 기록이 없어요.' };
  return { level: 'ok', message: '소변 상태 양호' };
}

/**
 * 구토 신호
 * - 피 섞인 구토 (7일) → 병원
 * - 오늘·어제 합쳐 2회 이상 → 병원
 * - 7일간 3회 이상 → 관찰 (헤어볼 제외)
 */
export function vomitSignal(logs: DailyLog[], petId: string, today = new Date()): Signal {
  const week = new Set(Array.from({ length: 7 }, (_, i) => toDateKey(addDays(today, -i))));
  const twoDays = new Set([toDateKey(today), toDateKey(addDays(today, -1))]);
  const v = logs.filter((l) => l.petId === petId && l.kind === 'vomit' && week.has(l.date));
  if (v.some((l) => l.vomit === 'blood')) return { level: 'vet', message: '피 섞인 구토가 있었어요. 바로 병원에 문의하세요.' };
  const recent = v.filter((l) => twoDays.has(l.date)).length;
  if (recent >= 2) return { level: 'vet', message: `최근 이틀간 구토 ${recent}회. 병원 상담을 권장해요.` };
  const nonHairball = v.filter((l) => l.vomit !== 'hairball').length;
  if (nonHairball >= 3) return { level: 'watch', message: `이번 주 구토 ${nonHairball}회. 식사·컨디션을 지켜봐 주세요.` };
  if (v.length) return { level: 'ok', message: `이번 주 구토 ${v.length}회` };
  return { level: 'ok', message: '최근 7일 구토 없음' };
}

export interface DaySummary {
  mealCount: number;
  mealG: number;
  waterMl: number;
  poopCount: number;
  /** 소변 횟수 (덩어리 수 합) */
  urineCount: number;
  vomitCount: number;
}

export function daySummary(logs: DailyLog[], petId: string, date: string): DaySummary {
  const s: DaySummary = { mealCount: 0, mealG: 0, waterMl: 0, poopCount: 0, urineCount: 0, vomitCount: 0 };
  for (const l of logs) {
    if (l.petId !== petId || l.date !== date) continue;
    if (l.kind === 'meal') {
      s.mealCount++;
      s.mealG += l.amount ?? 0;
    } else if (l.kind === 'water') s.waterMl += l.amount ?? 0;
    else if (l.kind === 'poop' && l.poop !== 'none') s.poopCount++;
    else if (l.kind === 'urine') s.urineCount += urineCount(l);
    else if (l.kind === 'vomit') s.vomitCount++;
  }
  return s;
}

/** 하루 음수량 참고치: 체중(kg) × 50ml */
export const recommendedWaterMl = (kg?: number) => (kg ? Math.round(kg * 50) : undefined);
