/**
 * 자는 동안 숨 세기 (수면 호흡수, Sleeping Respiratory Rate · SRR) — 대장 FEAT-06, 02팀 N1, 03-01 검토 반영 (2026-12-22)
 *  - 깊이 잠들었을 때 30초(또는 60초) 동안 가슴이 오르내린 횟수를 탭으로 세고 분당 횟수로 바꿈. 폰 안에서만 계산
 *  - 진단이 아니라 '병원에 연락해 볼 신호'까지만
 *
 * 판정 (03-01 반려동물 전문팀 검토, 강아지·고양이 공통)
 *  - 숨쉬기 힘들어 보임(입 벌리고 숨쉼 등) 체크 → 숫자와 상관없이 바로 병원 (24시간 안)
 *  - 분당 30회 초과 1번 → 경고 없이 '몇 시간 안에 다시 세 보기' 안내만
 *  - 다시 세도 30회 초과 (이어진 2번, 48시간 안) → 병원 연락 권장
 *  - 평소값: 처음 2~3주 동안 6번 이상 잰 값의 중앙값 (첫 기록 뒤 14일이 지나고 6번이 모이면 그날까지로 정함)
 *  - 평소값이 생긴 뒤: 평소보다 20% 넘게 높은 날이 3일 연속 → 병원 연락 권장, 최근 7일 중 2일 → 지켜보기
 *  - 한 번만 높은 값으로는 절대 경고하지 않음 (건강한 고양이도 14%는 한 번쯤 30 이상, JFMS 2013)
 *  - 수의사가 정해 준 기준이 있으면 30 대신 그 숫자
 * 근거: VCA 'Home Breathing Rate Evaluation', 텍사스A&M 수의대 심장과 안내, 미주리대 수의대 집 모니터링(3일 연속 20~30%),
 *       ACVIM 2020 고양이 심근증 지침(<30), Veterinary Practice News 2026 HCM 60초 체크
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { BreathPlan, DailyLog, Pet } from '../types.ts';
import type { Level, Signal } from './logs.ts';
import { logTime } from './pee.ts';

export const BREATH_DEFAULT_MAX = 30;
/** 평소값을 만들 최소 횟수·최소 기간 */
export const BASELINE_MIN_COUNT = 6;
export const BASELINE_MIN_DAYS = 14;
/** 평소 대비 몇 배를 넘으면 '높은 날' */
export const BASELINE_RISE = 1.2;
/** 세는 시간 (초) */
export const BREATH_SECONDS = [30, 60] as const;
/** 저장할 수 있는 분당 횟수 범위 (잘못 누른 값 막기) */
export const BREATH_PER_MIN_RANGE = { min: 4, max: 150 } as const;
/** 수의사 기준으로 받을 수 있는 범위 */
export const VET_MAX_RANGE = { min: 15, max: 60 } as const;

const HOUR = 3_600_000;
/** YYYY-MM-DD → 그날 0시 (폰 시간대) */
const localDay = (k: string) => new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))).getTime();

export const BREATH_PLAN_LABEL: Record<BreathPlan, string> = {
  healthy: '건강해요',
  heart: '심장병 진단 (증상 없음)',
  daily: '심부전 약 먹는 중 · 수의사가 매일 하래요',
};
export const BREATH_PLAN_GUIDE: Record<BreathPlan, string> = {
  healthy: '처음 2~3주 동안 일주일에 2~3번 세면 이 아이 평소값이 생겨요. 그 뒤로는 가끔 세도 돼요. 모든 아이가 꼭 셀 필요는 없어요.',
  heart: '수의사 안내대로, 보통 일주일에 1~2번 세요.',
  daily: '하루 한 번, 깊이 잠들었을 때 세요.',
};
/** 다음 숨 세기까지 (일). healthy 는 평소값 만드는 동안만 */
const PLAN_EVERY_DAYS: Record<BreathPlan, number> = { healthy: 3, heart: 7, daily: 1 };

export const BREATH_DISCLAIMER = '기록 기반 참고 정보예요. 진단이 아니에요. 걱정되면 숫자와 상관없이 동물병원에 연락하세요.';
export const BREATH_EMERGENCY = '숨쉬기 힘들어 보이거나, 입을 벌리고 숨쉬거나, 잇몸·혀가 파랗거나, 쓰러지면 숫자와 상관없이 바로 동물병원(밤이면 24시 병원)에 연락하세요.';

/** 세는 법 (종에 따라 다시 재야 할 때가 다름) */
export function breathHowTo(species: Pet['species'] | undefined): string[] {
  const common = [
    '깊이 잠들었을 때 세요 (꿈꾸며 움찔하거나 막 잠든 때는 피해요).',
    '가슴(배)이 한 번 올라갔다 내려오면 1번이에요.',
  ];
  if (species === 'cat') return [...common, '그르릉(골골송) 소리를 내는 중이면 숫자가 맞지 않아요. 멈춘 뒤 다시 세 주세요.'];
  if (species === 'dog') return [...common, '헐떡이는 중이거나 더운 곳에 있으면 맞지 않아요. 시원한 곳에서 깊이 잠든 뒤 다시 세 주세요.', '퍼그·불독 같은 코 짧은 아이는 평소값이 높을 수 있어서 평소값과 비교가 더 중요해요.'];
  return common;
}

/** 센 횟수 → 분당 횟수 */
export const perMinute = (count: number, sec: number): number => Math.round((count * 60) / sec);

export function validateBreathPerMin(n: number | null): string | null {
  if (n === null || !Number.isFinite(n)) return '분당 숨 횟수를 숫자로 입력해 주세요.';
  if (n < BREATH_PER_MIN_RANGE.min || n > BREATH_PER_MIN_RANGE.max) return `분당 숨 횟수는 ${BREATH_PER_MIN_RANGE.min} ~ ${BREATH_PER_MIN_RANGE.max} 사이로 입력해 주세요. 다시 세 보세요.`;
  return null;
}

/** 수의사 기준: 범위 안의 정수일 때만 씀 (이상한 값이면 기본 30) */
export function breathMax(pet: Pick<Pet, 'breathVetMax'> | undefined): number {
  const v = pet?.breathVetMax;
  return typeof v === 'number' && Number.isInteger(v) && v >= VET_MAX_RANGE.min && v <= VET_MAX_RANGE.max ? v : BREATH_DEFAULT_MAX;
}

const isPlan = (v: unknown): v is BreathPlan => v === 'healthy' || v === 'heart' || v === 'daily';
export const breathPlanOf = (pet: Pick<Pet, 'breathPlan'> | undefined): BreathPlan | undefined => (isPlan(pet?.breathPlan) ? pet!.breathPlan : undefined);

const median = (xs: number[]): number => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round(((a[m - 1] + a[m]) / 2) * 10) / 10;
};

/** 숫자를 센 숨 기록 (시간순, 오래된 것 먼저) */
export function breathCounts(logs: DailyLog[], petId: string, now = new Date()): DailyLog[] {
  const t = now.getTime();
  return logs
    .filter((l) => l.petId === petId && l.kind === 'breath' && typeof l.breathPerMin === 'number' && Number.isFinite(l.breathPerMin) && logTime(l) <= t)
    .sort((a, b) => logTime(a) - logTime(b));
}

export interface Baseline {
  ready: boolean;
  /** 평소값 (분당 회, 중앙값) */
  value?: number;
  /** 평소값 만들 때 쓴 횟수 (준비 중이면 지금까지 센 횟수) */
  count: number;
  firstDate?: string;
  /** 평소값을 정한 날 (이 날 다음부터 평소값과 비교) */
  readyDate?: string;
}

/**
 * 평소값: 첫 기록 뒤 14일이 지나고 6번 이상 모인 첫 날까지의 값으로 정함 (그 뒤로는 바뀌지 않음)
 */
export function breathBaseline(logs: DailyLog[], petId: string, now = new Date()): Baseline {
  const list = breathCounts(logs, petId, now);
  if (!list.length) return { ready: false, count: 0 };
  const firstDate = list[0].date;
  const minReady = toDateKey(addDays(new Date(logTime(list[0])), BASELINE_MIN_DAYS));
  for (let i = BASELINE_MIN_COUNT - 1; i < list.length; i++) {
    const d = list[i].date < minReady ? minReady : list[i].date;
    if (d > toDateKey(now)) break;
    const used = list.filter((l) => l.date <= d);
    if (used.length >= BASELINE_MIN_COUNT) return { ready: true, value: median(used.map((l) => l.breathPerMin!)), count: used.length, firstDate, readyDate: d };
  }
  return { ready: false, count: list.length, firstDate };
}

/** 하루 값: 그날 센 값들의 중앙값 (한 번 튄 값에 덜 흔들리게) */
function dayValues(list: DailyLog[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const l of list) by.set(l.date, [...(by.get(l.date) ?? []), l.breathPerMin!]);
  return new Map([...by].map(([d, xs]) => [d, median(xs)]));
}

export type BreathSignal = Signal & { used: boolean; key: 'hard' | 'repeat-high' | 'rise-3days' | 'rise-2days' | 'hard-week' | 'recheck' | 'building' | 'normal' | 'none' };

export function breathSignal(logs: DailyLog[], pet: Pick<Pet, 'id' | 'breathVetMax'>, now = new Date()): BreathSignal {
  const nowMs = now.getTime();
  const today = toDateKey(now);
  const all = logs.filter((l) => l.petId === pet.id && l.kind === 'breath' && logTime(l) <= nowMs);
  const recent30 = all.some((l) => l.date >= toDateKey(addDays(now, -29)));
  const max = breathMax(pet);
  const out = (key: BreathSignal['key'], level: Level, message: string): BreathSignal => ({ key, level, message, used: true });

  if (all.some((l) => l.breathHard && nowMs - logTime(l) <= 24 * HOUR)) {
    return out('hard', 'vet', `숨쉬기 힘들어 보인 기록이 있어요. 응급일 수 있으니 바로 동물병원(밤이면 24시 병원)에 연락하세요.`);
  }

  const list = breathCounts(logs, pet.id, now);
  const last = list[list.length - 1];
  const prev = list[list.length - 2];
  if (last && prev && last.breathPerMin! > max && prev.breathPerMin! > max && logTime(last) - logTime(prev) <= 48 * HOUR && nowMs - logTime(last) <= 7 * 24 * HOUR) {
    return out('repeat-high', 'vet', `자는 동안 숨이 분당 ${last.breathPerMin}회로, 다시 세도 ${max}회를 넘었어요. 동물병원에 연락해 보세요.`);
  }

  const base = breathBaseline(logs, pet.id, now);
  if (base.ready && base.value) {
    const days = dayValues(list.filter((l) => l.date > base.readyDate! && l.date >= toDateKey(addDays(now, -6))));
    const high = [...days].filter(([, v]) => v > base.value! * BASELINE_RISE).map(([d]) => d).sort();
    const highSet = new Set(high);
    const run3 = high.some((d) => {
      const dt = new Date(localDay(d));
      return highSet.has(toDateKey(addDays(dt, -1))) && highSet.has(toDateKey(addDays(dt, -2)));
    });
    if (run3) return out('rise-3days', 'vet', `3일 연속 평소(분당 ${base.value}회)보다 20% 넘게 높았어요. 동물병원에 연락해 보세요.`);
  }

  if (all.some((l) => l.breathHard && l.date >= toDateKey(addDays(now, -6)))) {
    return out('hard-week', 'watch', '이번 주에 숨쉬기 힘들어 보인 적이 있어요. 다시 그러면 바로 동물병원에 연락하세요.');
  }
  if (base.ready && base.value) {
    const days = dayValues(list.filter((l) => l.date > base.readyDate! && l.date >= toDateKey(addDays(now, -6))));
    const high = [...days].filter(([, v]) => v > base.value! * BASELINE_RISE);
    if (high.length >= 2) return out('rise-2days', 'watch', `이번 주 ${high.length}일, 평소(분당 ${base.value}회)보다 20% 넘게 높았어요. 깊이 잠들었을 때 다시 세 주세요.`);
  }
  // 한 번만 높으면 경고 없이 다시 세기 안내만
  if (last && last.breathPerMin! > max && nowMs - logTime(last) <= 7 * 24 * HOUR) {
    return out('recheck', 'ok', `최근 숨이 분당 ${last.breathPerMin}회였어요. 한 번은 높게 나올 수 있어요. 몇 시간 안에 깊이 잠들었을 때 한 번 더 세 보세요.`);
  }

  if (!recent30) return { key: 'none', level: 'ok', message: '최근 30일 숨 세기 기록이 없어요.', used: false };
  if (!base.ready) return out('building', 'ok', `자는 동안 숨: ${last ? `분당 ${last.breathPerMin}회` : '기록 있음'} · 평소값 만드는 중 (${Math.min(base.count, BASELINE_MIN_COUNT)}/${BASELINE_MIN_COUNT}번, 2~3주)`);
  return out('normal', 'ok', `자는 동안 숨: ${last ? `분당 ${last.breathPerMin}회` : '기록 있음'} (평소 ${base.value}회)`);
}

/** 고른 주기에 따라 숨 셀 때가 됐는지 (안내 한 줄, 경고 아님). healthy 는 평소값이 생기면 더 묻지 않음 */
export function breathDue(logs: DailyLog[], pet: Pick<Pet, 'id' | 'breathPlan'>, now = new Date()): string | null {
  const plan = breathPlanOf(pet);
  if (!plan) return null;
  const list = breathCounts(logs, pet.id, now);
  if (plan === 'healthy' && breathBaseline(logs, pet.id, now).ready) return null;
  const last = list[list.length - 1];
  if (!last) return '아직 숨을 센 기록이 없어요.';
  const gap = Math.round((localDay(toDateKey(now)) - localDay(last.date)) / 86_400_000);
  return gap >= PLAN_EVERY_DAYS[plan] ? `마지막으로 센 지 ${gap}일 됐어요.` : null;
}

/** 생활일지 한 줄 설명: '분당 24회 (30초 12번)' */
export function breathDetail(l: Pick<DailyLog, 'breathPerMin' | 'breathSec' | 'breathCount' | 'breathHard'>): string {
  const parts: string[] = [];
  if (typeof l.breathPerMin === 'number') parts.push(`분당 ${l.breathPerMin}회${l.breathSec && l.breathCount !== undefined ? ` (${l.breathSec}초 ${l.breathCount}번)` : ''}`);
  if (l.breathHard) parts.push('숨쉬기 힘들어 보임');
  return parts.join(' · ');
}

/** 병원 요약용: 기간 안 숨 기록 */
export function breathSummary(logs: DailyLog[], pet: Pick<Pet, 'id' | 'breathVetMax'>, from: string, to: string, now = new Date()) {
  const list = breathCounts(logs, pet.id, now).filter((l) => l.date >= from && l.date <= to);
  const hard = logs.filter((l) => l.petId === pet.id && l.kind === 'breath' && l.breathHard && l.date >= from && l.date <= to);
  const base = breathBaseline(logs, pet.id, now);
  const max = breathMax(pet);
  return {
    count: list.length,
    median: list.length ? median(list.map((l) => l.breathPerMin!)) : undefined,
    highest: list.length ? Math.max(...list.map((l) => l.breathPerMin!)) : undefined,
    over: list.filter((l) => l.breathPerMin! > max).length,
    max,
    baseline: base.ready ? base.value : undefined,
    hard: hard.map((l) => ({ date: l.date, time: l.time })),
  };
}

/**
 * 숨 세기 탭 (2026-12-22 대표 요청: 시작 버튼 누르자마자 시간이 가지 않게)
 *  - 첫 탭 = 시계 시작 (그 숨은 세지 않음: 시작한 숨부터 세면 1번 많아짐)
 *  - 그다음 탭부터 1번씩
 */
export interface TapState {
  started: boolean;
  count: number;
}
export const TAP_START: TapState = { started: false, count: 0 };
export function breathTap(s: TapState): TapState {
  return s.started ? { started: true, count: s.count + 1 } : { started: true, count: 0 };
}
/** '－1 잘못 눌렀어요' */
export const breathUntap = (s: TapState): TapState => ({ ...s, count: Math.max(0, s.count - 1) });
