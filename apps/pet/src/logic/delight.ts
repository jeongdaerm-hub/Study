/**
 * 감성 다듬기 (2026-12 디자인 점검 D5·U4): 다시 열고 싶게 만드는 작은 반응
 *  - 오늘 기록 진행 고리: 매일 남기면 좋은 기록(식사·음수·배변·소변, 강아지는 산책) 중 몇 가지를 남겼는지
 *  - 연속 기록: 직접 남긴 기록이 이어진 날 수 (자동 급식기·자동 영양제 기록은 빼고 셈)
 *  - 최근 사료: 식사 입력 때 최근에 먹인 사료를 칩으로 (다시 타이핑하지 않게)
 * 압박이 아니라 칭찬: 다 못 채워도 경고나 빨간색은 쓰지 않음
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, LogKind, Species } from '../types.ts';
import { quickKinds } from './speciesView.ts';

/** 오늘 채우면 좋은 기록 종류 (구토는 목표가 아니라서 뺌) */
export function dailyKinds(species: Species | undefined): LogKind[] {
  return quickKinds(species).filter((k) => k !== 'vomit');
}

/** 사람이 직접 남긴 기록인지 (자동 급식기·자동 영양제는 아님) */
const byHand = (l: DailyLog) => !l.feederId && !l.autoDose;

export interface DayProgress {
  done: LogKind[];
  total: LogKind[];
}

/** 그날 기록 진행: 종류마다 한 번이라도 있으면 채운 것 (자동 급식기 식사도 식사로 인정) */
export function dayProgress(logs: DailyLog[], petId: string, species: Species | undefined, date: string): DayProgress {
  const total = dailyKinds(species);
  const have = new Set(logs.filter((l) => l.petId === petId && l.date === date).map((l) => l.kind));
  return { done: total.filter((k) => have.has(k)), total };
}

export interface Streak {
  /** 이어진 날 수 (오늘 기록이 없으면 어제까지) */
  days: number;
  /** 오늘 직접 남긴 기록이 있는지 */
  today: boolean;
}

/** 연속 기록 일수. 오늘 아직 안 남겼어도 어제까지 이어졌으면 끊긴 걸로 보지 않음 */
export function recordStreak(logs: DailyLog[], petId: string, now = new Date()): Streak {
  const dates = new Set(logs.filter((l) => l.petId === petId && byHand(l)).map((l) => l.date));
  const todayKey = toDateKey(now);
  const today = dates.has(todayKey);
  let days = 0;
  let d = today ? now : addDays(now, -1);
  // 3년 넘게 이어지는 경우는 없다고 보고 멈춤 (무한 반복 방지)
  while (days < 1100 && dates.has(toDateKey(d))) {
    days++;
    d = addDays(d, -1);
  }
  return { days, today };
}

/** 홈에 보여 줄 한 줄 (압박 없이 칭찬 위주) */
export function progressLine(p: DayProgress, st: Streak): string {
  const all = p.total.length > 0 && p.done.length === p.total.length;
  if (all) return st.days >= 2 ? `오늘 기록 다 채웠어요 · ${st.days}일째 이어서 기록 중` : '오늘 기록 다 채웠어요';
  if (st.today) return st.days >= 2 ? `${st.days}일째 이어서 기록 중이에요` : '오늘 첫 기록 고마워요';
  if (st.days >= 1) return `어제까지 ${st.days}일 이어서 기록했어요 · 오늘도 남겨 볼까요?`;
  return '오늘 첫 기록을 남겨 볼까요?';
}

export interface RecentFood {
  food: string;
  amount?: number;
}

/** 최근에 먹인 사료·간식 (이름 같으면 하나, 최근 것 먼저, 최대 n개) */
export function recentFoods(logs: DailyLog[], petId: string, n = 4): RecentFood[] {
  const meals = logs
    .filter((l) => l.petId === petId && l.kind === 'meal' && l.food && l.food.trim())
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
  const out: RecentFood[] = [];
  const seen = new Set<string>();
  for (const l of meals) {
    const food = l.food!.trim();
    if (seen.has(food)) continue;
    seen.add(food);
    out.push({ food, amount: l.amount });
    if (out.length >= n) break;
  }
  return out;
}
