import { toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, FeederOverride, FeederPlan, FeederSlot } from '../types.ts';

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

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** [1,2,3,4,5] → '평일', 없으면 '매일' */
export function daysLabel(days?: number[]): string {
  if (!days || days.length === 7) return '매일';
  const set = [...new Set(days)].sort((a, b) => a - b);
  const key = set.join(',');
  if (key === '1,2,3,4,5') return '평일';
  if (key === '0,6') return '주말';
  return set.map((d) => WEEK[d]).join('·');
}

/** 그날 적용되는 예외 일정 (여러 개면 가장 짧은 기간 = 가장 구체적인 것) */
export function overrideFor(p: Pick<FeederPlan, 'overrides'>, dateKey: string): FeederOverride | undefined {
  const hits = (p.overrides ?? []).filter((o) => o.from <= dateKey && dateKey <= o.to);
  return hits.sort((a, b) => a.to.localeCompare(b.to) || b.from.localeCompare(a.from))[0];
}

/** 그날 실제로 줄 급식 목록: 예외가 있으면 예외, 없으면 그 요일 급식 */
export function slotsForDay(p: Pick<FeederPlan, 'slots' | 'overrides'>, dateKey: string): { slots: FeederSlot[]; override?: FeederOverride } {
  const o = overrideFor(p, dateKey);
  if (o) return { slots: sortSlots(o.slots), override: o };
  const [y, m, d] = dateKey.split('-').map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  return { slots: sortSlots(p.slots.filter((x) => !x.days || x.days.includes(wd))) };
}

/** 오늘 이후의 예외 (지금 진행 중 포함), 가까운 순 */
export const upcomingOverrides = (p: Pick<FeederPlan, 'overrides'>, todayKey: string) =>
  (p.overrides ?? []).filter((o) => o.to >= todayKey).sort((a, b) => a.from.localeCompare(b.from));

/** 'HH:mm' → 그날의 그 시각 (기기 현지 시간) */
function at(dateKey: string, time: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

/** 급식 1회 → 식사 기록 (ID 가 정해져 있어 여러 번 만들어도 하나) */
export function feederLog(p: FeederPlan, dateKey: string, slot: FeederSlot, override?: FeederOverride): DailyLog {
  return {
    id: feederLogId(p.id, dateKey, slot.time),
    petId: p.petId,
    date: dateKey,
    time: slot.time,
    kind: 'meal',
    amount: slot.grams,
    food: slot.food || p.food || undefined,
    memo: override ? `🤖 ${p.name} · 예외: ${override.note || `${override.from}~${override.to}`}` : `🤖 ${p.name}`,
    photos: [],
    feederId: p.id,
  };
}

export interface FeederGap {
  /** 그 급식으로 만들 식사 기록 */
  log: DailyLog;
  /** upcoming: 아직 시간 전 · missed: 시간이 지났는데 기록 없음(급식기 등록·수정 전 시간 등) */
  state: 'upcoming' | 'missed';
}

/**
 * 그날 켜진 급식기의 급식 중 '식사 기록이 없는 것' (생활일지에 회색으로 보여 주기)
 *  - 아직 시간 전 → '예정'
 *  - 시간이 지났는데 없음 → 등록·수정 전 시간이라 자동 기록이 안 된 것 → 눌러서 추가
 */
export function feederGaps(plans: readonly FeederPlan[], logs: readonly DailyLog[], petId: string, dateKey: string, now: Date): FeederGap[] {
  const have = new Set(logs.map((l) => l.id));
  const out: FeederGap[] = [];
  for (const p of plans) {
    if (!p.enabled || p.petId !== petId) continue;
    const { slots, override } = slotsForDay(p, dateKey);
    for (const slot of slots) {
      const log = feederLog(p, dateKey, slot, override);
      if (have.has(log.id)) continue;
      out.push({ log, state: at(dateKey, slot.time) > now ? 'upcoming' : 'missed' });
    }
  }
  return out;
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
      const { slots, override } = slotsForDay(p, key);
      for (const slot of slots) {
        const t = at(key, slot.time);
        if (t <= from || t > now) continue;
        last = t;
        const id = feederLogId(p.id, key, slot.time);
        if (have.has(id)) continue;
        have.add(id);
        out.logs.push(feederLog(p, key, slot, override));
      }
    }
    // 급식이 있었던 마지막 시각까지만 표시 (매분 바뀌지 않게 → 가족 동기화가 조용함)
    if (last) out.plans.push({ ...p, generatedUntil: last.toISOString() });
  }
  return out;
}

export interface FeederReminder {
  /** 알림 시각 */
  at: Date;
  planId: string;
  petId: string;
  title: string;
  body: string;
}

/**
 * 앞으로 N일 동안 '알림' 켠 급식 시간 → 폰 알림 목록 (예외 일정 반영)
 * 맡은 가족 폰에서도 같은 알림이 울림
 */
export function feederReminders(plans: readonly FeederPlan[], petName: (petId: string) => string, now: Date, days = 7, max = 60): FeederReminder[] {
  const out: FeederReminder[] = [];
  for (const p of plans) {
    if (!p.enabled) continue;
    for (let i = 0; i <= days; i++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const key = toDateKey(day);
      const { slots, override } = slotsForDay(p, key);
      for (const slot of slots) {
        if (!slot.remind) continue;
        const t = at(key, slot.time);
        if (t <= now) continue;
        const food = slot.food || p.food;
        out.push({
          at: t,
          planId: p.id,
          petId: p.petId,
          title: `🍽️ ${petName(p.petId)} 급식 시간`,
          body: `${food ? `${food} ` : ''}${slot.grams}g${override?.note ? ` · ${override.note}` : ''}`,
        });
      }
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, max);
}
