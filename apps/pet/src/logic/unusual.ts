/**
 * F1 평소와 다름: 이 아이 자신의 최근 2주 평균과 비교해서 달라진 것만 알려 줌
 *  - 비교: 최근 3일(오늘 제외, 기록한 날만) 평균 vs 그 전 14일(기록한 날만) 평균
 *  - 기록을 안 한 날은 '안 먹음'이 아니라 '모름'으로 보고 계산에서 뺌
 *  - 오알림 막기: 평소 기록이 7일 이상, 최근 기록이 2일 이상일 때만, 그리고 차이가 충분히 클 때만
 *  - 자동 급식기 기록은 '준 양'이라 실제로 먹은 양과 달라서 식사 계산에서 뺌
 *  - 참고 정보이고 진단이 아님
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, WeightEntry } from '../types.ts';
import { urineCount, type Level } from './logs.ts';

export const RECENT_DAYS = 3;
export const BASE_DAYS = 14;
export const MIN_BASE_DAYS = 7;
export const MIN_RECENT_DAYS = 2;

export type UnusualKey = 'water' | 'mealG' | 'mealCount' | 'urine' | 'weight';

export interface Unusual {
  key: UnusualKey;
  level: Level;
  icon: string;
  /** 최근 평균 */
  recent: number;
  /** 평소(2주) 평균 */
  base: number;
  /** 평소 대비 % (+ 많음, - 적음) */
  pct: number;
  unit: string;
  text: string;
}

export interface UnusualResult {
  items: Unusual[];
  /** 비교할 만큼 기록이 있던 항목 */
  checked: UnusualKey[];
}

interface Rule {
  key: UnusualKey;
  icon: string;
  label: string;
  unit: string;
  /** 하루 값 (기록이 없으면 undefined) */
  day: (logs: DailyLog[]) => number | undefined;
  /** 이만큼 늘면 */
  up: number;
  /** 이만큼 줄면 */
  down: number;
  /** 차이가 이보다 작으면 무시 (작은 숫자 흔들림) */
  minDiff: number;
}

const amountSum = (list: DailyLog[]) => list.reduce((a, l) => a + (typeof l.amount === 'number' && l.amount > 0 ? l.amount : 0), 0);
const manualMeals = (logs: DailyLog[]) => logs.filter((l) => l.kind === 'meal' && !l.feederId);

const RULES: Rule[] = [
  {
    key: 'water',
    icon: '💧',
    label: '물',
    unit: 'ml',
    day: (logs) => {
      const w = amountSum(logs.filter((l) => l.kind === 'water'));
      return w > 0 ? w : undefined;
    },
    up: 50,
    down: 40,
    minDiff: 30,
  },
  {
    key: 'mealG',
    icon: '🍚',
    label: '식사량',
    unit: 'g',
    day: (logs) => {
      const g = amountSum(manualMeals(logs));
      return g > 0 ? g : undefined;
    },
    up: 50,
    down: 30,
    minDiff: 10,
  },
  {
    key: 'mealCount',
    icon: '🍚',
    label: '식사 횟수',
    unit: '회',
    day: (logs) => {
      const n = manualMeals(logs).length;
      return n > 0 ? n : undefined;
    },
    up: 60,
    down: 40,
    minDiff: 1,
  },
  {
    // 소변 횟수: 늘면 신장·당뇨, 줄면 비뇨기 문제 신호로 흔히 언급됨 (고양이)
    key: 'urine',
    icon: '🚽',
    label: '소변 횟수',
    unit: '회',
    day: (logs) => {
      const urines = logs.filter((l) => l.kind === 'urine');
      if (!urines.length) return undefined;
      return urines.reduce((a, l) => a + urineCount(l), 0);
    },
    up: 50,
    down: 40,
    minDiff: 1,
  },
];

const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const fmt = (n: number, unit: string) => (unit === '회' ? `${round1(n)}회` : `${Math.round(n)}${unit}`);

/** 하루 기록·체중으로 평소와 달라진 것 찾기 */
export function findUnusual(logs: DailyLog[], weights: WeightEntry[], petId: string, now = new Date()): UnusualResult {
  const mine = logs.filter((l) => l.petId === petId);
  const byDate = new Map<string, DailyLog[]>();
  for (const l of mine) byDate.set(l.date, [...(byDate.get(l.date) ?? []), l]);
  const dates = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => toDateKey(addDays(now, -(from + i))));
  const recentDates = dates(1, RECENT_DAYS);
  const baseDates = dates(RECENT_DAYS + 1, RECENT_DAYS + BASE_DAYS);

  const items: Unusual[] = [];
  const checked: UnusualKey[] = [];
  let mealGChecked = false;
  for (const r of RULES) {
    // 식사량(g)을 비교할 수 있으면 횟수는 안 봄 (같은 이야기를 두 번 하지 않게)
    if (r.key === 'mealCount' && mealGChecked) continue;
    const vals = (ds: string[]) => ds.map((d) => r.day(byDate.get(d) ?? [])).filter((x): x is number => x !== undefined);
    const rv = vals(recentDates);
    const bv = vals(baseDates);
    if (rv.length < MIN_RECENT_DAYS || bv.length < MIN_BASE_DAYS) continue;
    const base = avg(bv);
    if (base <= 0) continue;
    checked.push(r.key);
    if (r.key === 'mealG') mealGChecked = true;
    const recent = avg(rv);
    const pct = Math.round(((recent - base) / base) * 100);
    if (Math.abs(recent - base) < r.minDiff) continue;
    if (pct >= r.up || pct <= -r.down) {
      items.push({
        key: r.key,
        level: 'watch',
        icon: r.icon,
        recent: round1(recent),
        base: round1(base),
        pct,
        unit: r.unit,
        text: `최근 ${RECENT_DAYS}일 ${r.label} 하루 평균 ${fmt(recent, r.unit)}, 평소(2주) ${fmt(base, r.unit)}보다 ${Math.abs(pct)}% ${pct > 0 ? '많아요' : '적어요'}.`,
      });
    }
  }

  // 체중: 최근 기록 vs 그 전 2주 기록 평균 (2개 이상), 5% 넘게 다르면
  const ws = weights
    .filter((w) => w.petId === petId && typeof w.kg === 'number' && w.kg > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const latest = ws[ws.length - 1];
  if (latest) {
    const from = toDateKey(addDays(new Date(Number(latest.date.slice(0, 4)), Number(latest.date.slice(5, 7)) - 1, Number(latest.date.slice(8, 10))), -BASE_DAYS));
    const prior = ws.filter((w) => w !== latest && w.date < latest.date && w.date >= from);
    if (prior.length >= 2) {
      checked.push('weight');
      const base = avg(prior.map((w) => w.kg));
      const pct = round1(((latest.kg - base) / base) * 100);
      if (Math.abs(pct) >= 5) {
        items.push({
          key: 'weight',
          level: 'watch',
          icon: '⚖️',
          recent: latest.kg,
          base: Math.round(base * 100) / 100,
          pct,
          unit: 'kg',
          text: `체중 ${latest.kg}kg (${latest.date}), 그 전 2주 평균 ${Math.round(base * 100) / 100}kg보다 ${Math.abs(pct)}% ${pct > 0 ? '늘었어요' : '줄었어요'}.`,
        });
      }
    }
  }
  return { items, checked };
}

const LABEL: Record<UnusualKey, string> = { water: '물', mealG: '식사', mealCount: '식사', urine: '소변', weight: '체중' };

/** 평소와 비슷할 때 한 줄 (비교할 기록이 있을 때만) */
export function usualLine(r: UnusualResult): string | undefined {
  if (r.items.length || !r.checked.length) return undefined;
  const names = [...new Set(r.checked.map((k) => LABEL[k]))];
  return `${names.join('·')} 평소(2주)와 비슷해요.`;
}
