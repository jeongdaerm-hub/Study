import { toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, FeederPlan, FeederSlot } from '../types.ts';

/**
 * 자동 급식기 → 식사 기록 자동 생성 (순수 함수, 단위 테스트 대상)
 *
 *  - 켜진 급식기의 급식 시간이 지나면 '식사' 기록을 만듦
 *  - 기록 ID 는 급식기·날짜·시간으로 정해짐 → 가족 폰 두 대가 동시에 만들어도 하나
 *  - generatedUntil(어디까지 만들었는지) 이후의 급식만 만듦 → 지운 기록은 다시 안 생김
 *  - 앱을 오래 안 열었어도 최근 14일까지만 채움
 */
export const MAX_BACKFILL_DAYS = 14;
export const MAX_SLOTS = 12;

export const feederLogId = (planId: string, date: string, time: string) => `feed-${planId}-${date}-${time.replace(':', '')}`;

export const dailyGrams = (p: Pick<FeederPlan, 'slots'>) => p.slots.reduce((sum, s) => sum + s.grams, 0);

export const sortSlots = (slots: FeederSlot[]) => [...slots].sort((a, b) => a.time.localeCompare(b.time));

/** 'HH:mm' → 그날의 그 시각 (기기 현지 시간) */
function at(dateKey: string, time: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

export interface FeederRun {
  /** 새로 만든 식사 기록 */
  logs: DailyLog[];
  /** generatedUntil 이 바뀐 급식기 */
  plans: FeederPlan[];
}

export function runFeeders(plans: readonly FeederPlan[], existing: readonly DailyLog[], now: Date): FeederRun {
  const have = new Set(existing.map((l) => l.id));
  const out: FeederRun = { logs: [], plans: [] };
  const floor = new Date(now.getTime() - MAX_BACKFILL_DAYS * 86_400_000);

  for (const p of plans) {
    if (!p.enabled || p.slots.length === 0) continue;
    const from = new Date(Math.max(new Date(p.generatedUntil).getTime(), floor.getTime()));
    let last: Date | null = null;
    for (let day = new Date(from.getFullYear(), from.getMonth(), from.getDate()); day <= now; day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)) {
      const key = toDateKey(day);
      for (const slot of sortSlots(p.slots)) {
        const t = at(key, slot.time);
        if (t <= from || t > now) continue;
        last = t;
        const id = feederLogId(p.id, key, slot.time);
        if (have.has(id)) continue;
        have.add(id);
        out.logs.push({
          id,
          petId: p.petId,
          date: key,
          time: slot.time,
          kind: 'meal',
          amount: slot.grams,
          food: p.food || undefined,
          memo: `🤖 ${p.name}`,
          photos: [],
          feederId: p.id,
        });
      }
    }
    // 급식이 있었던 마지막 시각까지만 표시 (매분 바뀌지 않게 → 가족 동기화가 조용함)
    if (last) out.plans.push({ ...p, generatedUntil: last.toISOString() });
  }
  return out;
}
