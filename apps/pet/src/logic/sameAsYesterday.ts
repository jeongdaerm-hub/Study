/**
 * 어제랑 같게: 어제의 밥·약 기록을 골라서 오늘 기록으로 옮김
 *  - 밥(종류·양)과 약·영양제만. 배변·소변·구토·체중·숨·기분은 옮기지 않음
 *    (같은 값이 저절로 쌓이면 아픈 신호가 가려짐)
 *  - 약은 처음부터 골라 두지 않음 → 하나씩 눌러야 '줬어요'로 남음 (두 번 먹이기·끝난 약 기록 방지)
 *  - 일정이 있는 약은 여기서 기록하지 않고 '오늘 할 일'의 [줬어요]로 안내 (회차가 두 번 남지 않게)
 *  - 자동 급식기·영양제 자동 기록은 저절로 남으므로 뺌
 *  - 메모·사진은 어제 이야기라 옮기지 않음
 *  - 옮긴 기록에는 copiedFrom(어제 날짜)이 남음 → 화면에 '어제 복사' 표시, 사람이 고치면 표시가 사라짐
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Schedule } from '../types.ts';
import { isDoseType } from './doses.ts';

/** 어제 그 시각보다 이만큼 먼저 줬어도 옮길 수 있음 (어제 8:00, 오늘 7:20에 준 경우). 그보다 이르면 아직 안 준 것 */
export const EARLY_MIN = 60;
/** 밥은 이 시간 안에 오늘 기록이 있으면 '이미 적은 것 같아요' */
export const NEAR_MEAL_MIN = 180;

/**
 * ready   : 옮길 수 있음
 * similar : 비슷한 시간에 오늘 밥 기록이 있음 → 처음엔 안 골라 둠 (정말 또 줬으면 골라서 옮김)
 * copied  : 이미 옮겼음
 * given   : 오늘 같은 약을 이미 줌 → 못 고름
 * later   : 아직 그 시간이 안 됨 → 못 고름
 * schedule: 일정에 있는 약 → '오늘 할 일'에서
 * ended   : 끝난 약 일정 → 못 고름
 */
export type SameState = 'ready' | 'similar' | 'copied' | 'given' | 'later' | 'schedule' | 'ended';

export interface SameItem {
  /** 어제 기록 */
  from: DailyLog;
  state: SameState;
  /** 고를 수 있는지 */
  pickable: boolean;
  /** 처음부터 골라 둘지 (밥만) */
  preset: boolean;
  /** 옮기면 저장될 기록 */
  log: DailyLog;
  /** 상태 설명 한 줄 (없으면 빈칸) */
  note: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const minOf = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const nowTime = (now: Date) => `${pad(now.getHours())}:${pad(now.getMinutes())}`;
const norm = (t: string | undefined) => (t ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const isMedicine = (l: DailyLog) => l.kind === 'medicine';

/**
 * 옮긴 기록의 ID: 날짜 + 맨 처음 원본 ID
 *  - 가족 폰 두 대가 같이 눌러도 한 줄, 매일 이어서 복사해도 ID 가 길어지지 않음
 */
export const copyLogId = (sourceId: string, date: string): string => `copy-${date}-${sourceId.replace(/^copy-\d{4}-\d{2}-\d{2}-/, '')}`;

/** 어제 기록 중 옮길 만한 것: 사람이 적은 밥, 실제로 준 약·영양제 (건너뛴 약은 뺌) */
export function yesterdaySources(logs: readonly DailyLog[], petId: string, now: Date): DailyLog[] {
  const y = toDateKey(addDays(now, -1));
  return logs
    .filter((l) => l.petId === petId && l.date === y && !l.feederId && !l.autoDose)
    .filter((l) => l.kind === 'meal' || (isMedicine(l) && l.dose !== 'skipped' && !!norm(l.medicine)))
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.id < b.id ? -1 : 1));
}

/** 어제 기록 ↔ 오늘 기록을 시각이 가까운 것끼리 하나씩 짝지음 (어제 두 번 줬고 오늘 한 번 줬으면 하나만 '이미') */
function pairUp(from: DailyLog[], today: DailyLog[], within: number): Map<string, DailyLog> {
  const gap = (a: DailyLog, b: DailyLog) => Math.abs(minOf(a.time) - minOf(b.time));
  const pairs = from.flatMap((f) => today.map((t) => ({ f, t, d: gap(f, t) }))).filter((p) => p.d <= within);
  pairs.sort((a, b) => a.d - b.d || (a.f.time < b.f.time ? -1 : 1));
  const out = new Map<string, DailyLog>();
  const used = new Set<string>();
  for (const p of pairs) {
    if (out.has(p.f.id) || used.has(p.t.id)) continue;
    out.set(p.f.id, p.t);
    used.add(p.t.id);
  }
  return out;
}

/** 이 약 기록과 이어진 일정: 기록에 적힌 일정, 없으면 이름이 같은 진행 중 약 일정 */
function scheduleFor(l: DailyLog, schedules: readonly Schedule[]): Schedule | 'gone' | undefined {
  if (l.scheduleId) {
    const byId = schedules.find((s) => s.id === l.scheduleId);
    if (byId && !byId.done) return byId;
  }
  const byName = schedules.find((s) => s.petId === l.petId && isDoseType(s.type) && !s.done && norm(s.title) === norm(l.medicine));
  return byName ?? (l.scheduleId ? 'gone' : undefined);
}

const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};

/** 어제 밥·약 목록과 오늘 옮길 수 있는지 */
export function sameAsYesterday(logs: readonly DailyLog[], schedules: readonly Schedule[], petId: string, now: Date): SameItem[] {
  const from = yesterdaySources(logs, petId, now);
  if (!from.length) return [];
  const today = toDateKey(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const ids = new Set(logs.map((l) => l.id));
  const byHand = logs.filter((l) => l.petId === petId && l.date === today && !l.feederId);

  // 짝짓기: 밥은 시간이 가까운 것만, 약은 같은 이름이면 시간이 멀어도 (두 번 먹이기 방지가 먼저)
  const meals = pairUp(from.filter((l) => l.kind === 'meal'), byHand.filter((l) => l.kind === 'meal'), NEAR_MEAL_MIN);
  const doses = new Map<string, DailyLog>();
  for (const name of new Set(from.filter(isMedicine).map((l) => norm(l.medicine)))) {
    const same = (l: DailyLog) => isMedicine(l) && norm(l.medicine) === name;
    for (const [k, v] of pairUp(from.filter(same), byHand.filter((l) => same(l) && l.dose !== 'skipped'), Infinity)) doses.set(k, v);
  }

  const used = new Set<string>();
  return from.map((l): SameItem => {
    let id = copyLogId(l.id, today);
    // 같은 원본에서 나온 어제 기록이 두 줄이면 (복사한 기록의 날짜를 옮긴 경우) 뒤엣것은 자기 ID 로
    while (used.has(id)) id = `${id}b`;
    used.add(id);
    const time = minOf(l.time) > nowMin ? nowTime(now) : l.time;
    const base: DailyLog = { id, petId, date: today, time, kind: l.kind, memo: '', photos: [], copiedFrom: l.date };
    const log: DailyLog = isMedicine(l)
      ? { ...base, medicine: l.medicine!.trim(), dose: 'given', ...(l.supplement ? { supplement: true } : {}) }
      : { ...base, ...(l.amount && l.amount > 0 ? { amount: l.amount } : {}), ...(l.food ? { food: l.food } : {}) };
    const item = (state: SameState, note: string): SameItem => ({
      from: l,
      state,
      pickable: state === 'ready' || state === 'similar',
      preset: state === 'ready' && l.kind === 'meal',
      log,
      note,
    });

    if (ids.has(id)) return item('copied', '오늘 기록으로 이미 옮겼어요');
    if (isMedicine(l)) {
      const given = doses.get(l.id);
      if (given) return item('given', `오늘 ${given.time}에 이미 준 기록이 있어요`);
      const s = scheduleFor(l, schedules);
      if (s === 'gone') return item('ended', '끝난 일정의 약이라 옮기지 않아요');
      if (s) {
        return toDateKey(new Date(s.dateTime)) <= today
          ? item('schedule', "일정에 있는 약이에요. '오늘 할 일'에서 체크해 주세요")
          : item('schedule', `일정에 있는 약이에요. 다음 예정은 ${shortDate(s.dateTime)}이에요`);
      }
    }
    if (minOf(l.time) > nowMin + EARLY_MIN) return item('later', '아직 이 시간이 안 됐어요');
    const near = meals.get(l.id);
    if (near) return item('similar', `오늘 ${near.time}에 적은 밥이 있어요. 또 줬으면 골라 주세요`);
    return item('ready', '');
  });
}

/** 버튼 옆 한 줄: '밥 2개 · 약 1개' (지금 옮길 수 있는 것만) */
export function sameSummary(items: readonly SameItem[]): string {
  if (!items.length) return '어제 밥·약 기록이 없어요';
  const ready = items.filter((i) => i.state === 'ready');
  if (!ready.length) return '지금 옮길 기록이 없어요';
  const meal = ready.filter((i) => i.from.kind === 'meal').length;
  const med = ready.length - meal;
  return [meal ? `밥 ${meal}개` : '', med ? `약 ${med}개` : ''].filter(Boolean).join(' · ');
}
