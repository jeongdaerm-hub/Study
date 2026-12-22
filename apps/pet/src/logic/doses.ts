/**
 * F5 투약 실제 기록: 알림만 있고 '줬는지'가 안 남던 문제
 *  - 투약 일정에서 [줬어요]/[건너뜀] → 생활일지에 투약 기록(시간 포함)으로 남김
 *  - 가족이 방금 준 약을 또 주지 않게: 최근에 준 기록을 찾아 알려 줌
 *  - 기록은 생활일지(logs)에 들어가서 가족 공유·백업이 그대로 됨 (서버 변경 없음)
 */
import { toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, DoseStatus, Schedule, ScheduleType } from '../types.ts';

/** 줬어요·건너뜀을 기록하는 일정: 투약과 영양제 */
export const isDoseType = (t: ScheduleType): boolean => t === 'medicine' || t === 'supplement';

/** 기록 한 줄의 이름표: '영양제' / '투약' */
export const doseKindLabel = (l: Pick<DailyLog, 'supplement'>): string => (l.supplement ? '영양제' : '투약');

const pad = (n: number) => String(n).padStart(2, '0');
const at = (l: DailyLog) => {
  const [y, m, d] = l.date.split('-').map(Number);
  const [h, mi] = l.time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
};
const name = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/** 일정 한 회차에 대한 투약 기록 */
export function doseLog(s: Schedule, status: DoseStatus, now: Date, id: string): DailyLog {
  return {
    id,
    petId: s.petId,
    date: toDateKey(now),
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    kind: 'medicine',
    medicine: s.title.trim(),
    dose: status,
    scheduleId: s.id,
    dueAt: s.dateTime,
    ...(s.type === 'supplement' ? { supplement: true } : {}),
    memo: '',
    photos: [],
  };
}

/** 이 일정(또는 같은 이름 약)의 투약 기록, 최근 것부터 */
export function dosesOf(logs: DailyLog[], s: Pick<Schedule, 'id' | 'petId' | 'title'>): DailyLog[] {
  return logs
    .filter((l) => l.kind === 'medicine' && l.petId === s.petId && (l.scheduleId === s.id || (!!l.medicine && name(l.medicine) === name(s.title))))
    .sort((a, b) => at(b) - at(a));
}

/** 가장 최근 투약 기록 */
export const lastDose = (logs: DailyLog[], s: Pick<Schedule, 'id' | 'petId' | 'title'>): DailyLog | undefined => dosesOf(logs, s)[0];

/**
 * 또 주기 전에 확인할 기록: 같은 회차를 이미 줬거나, 최근 몇 시간 안에 준 기록
 * (가족 중 다른 사람이 먼저 준 경우)
 */
export function recentGiven(logs: DailyLog[], s: Schedule, now: Date, withinMin = 180): DailyLog | undefined {
  return dosesOf(logs, s).find(
    (l) => l.dose !== 'skipped' && ((l.scheduleId === s.id && l.dueAt === s.dateTime) || (now.getTime() - at(l) >= 0 && now.getTime() - at(l) <= withinMin * 60_000)),
  );
}

/** '완료'를 되돌릴 때 지울 기록: 이 회차에 남긴 투약 기록 */
export function doseForOccurrence(logs: DailyLog[], s: Schedule): DailyLog | undefined {
  return logs.find((l) => l.kind === 'medicine' && l.scheduleId === s.id && l.dueAt === s.dateTime);
}

/** '오늘 09:12 줬어요' / '12-15 08:00 건너뜀' */
export function doseText(l: DailyLog, today = new Date()): string {
  const day = l.date === toDateKey(today) ? '오늘' : l.date.slice(5);
  return `${day} ${l.time} ${l.dose === 'skipped' ? '건너뜀' : '줬어요'}`;
}

export interface DoseSummary {
  given: number;
  skipped: number;
  list: DailyLog[];
}

/** 기간 안 투약 기록 (병원 요약용) */
export function doseSummary(logs: DailyLog[], petId: string, from: string, to: string): DoseSummary {
  const list = logs.filter((l) => l.petId === petId && l.kind === 'medicine' && l.date >= from && l.date <= to).sort((a, b) => at(b) - at(a));
  return { given: list.filter((l) => l.dose !== 'skipped').length, skipped: list.filter((l) => l.dose === 'skipped').length, list };
}

/** 약/영양제 나눠 보기: 'all' = 둘 다 (예전과 같음) */
export type DoseWhich = 'all' | 'medicine' | 'supplement';
const isWhich = (supplement: boolean, which: DoseWhich) => which === 'all' || (which === 'supplement') === supplement;

/** 최근 N일 동안 실제로 준 약 이름 (응급 카드용, 중복 없이). which 로 약·영양제만 고를 수 있음 */
export function recentlyGiven(logs: DailyLog[], petId: string, now: Date, days = 7, which: DoseWhich = 'all'): string[] {
  const from = toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)));
  const out: string[] = [];
  for (const l of doseSummary(logs, petId, from, toDateKey(now)).list) {
    const n = (l.medicine ?? '').trim();
    if (!isWhich(!!l.supplement, which)) continue;
    if (l.dose !== 'skipped' && n && !out.some((x) => name(x) === name(n))) out.push(n);
  }
  return out;
}
