/**
 * 저녁 기록 알림: 저녁에 하루 한 번 "오늘 {이름} 어땠어요?" (기본 꺼짐, 이 폰에만)
 *  - 오늘 직접 남긴 기록이 있는 아이는 빼고, 모두 남겼으면 그날은 울리지 않음
 *  - 여러 마리여도 알림은 하나
 *  - 꾸짖는 말 없음, 잠금화면에는 이름만 (건강 내용 없음)
 *  - 폰 알림은 미리 예약해 두는 방식이라 앞으로 7일 치를 걸어 두고, 기록하면 그날 것을 취소.
 *    앱을 7일 넘게 안 열면 저절로 멈춤
 *  - 안드로이드는 '알람 및 리마인더'를 허용하지 않으면 알림을 1시간쯤 늦게 줄 수 있음
 *    → 시각이 지났어도 LATE_MIN 동안은 취소하지 않음 (예전엔 7시 5분에 앱을 열면 아직 안 온 알림을 앱이 지웠음)
 */
import { toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet, WeightEntry } from '../types.ts';
import { sortPets } from './petOrder.ts';

export interface EveningSettings {
  on: boolean;
  /** 울릴 시각 (EVENING_HOURS 중 하나) */
  hour: number;
}
export const EVENING_HOURS = [19, 20, 21, 22] as const;
export const DEFAULT_EVENING: EveningSettings = { on: false, hour: 21 };
export const EVENING_DAYS = 7;
/** 정한 시각이 지나도 늦게 올 수 있어 기다려 주는 시간 (분) */
export const LATE_MIN = 120;

export function readEveningSettings(v: unknown): EveningSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<EveningSettings>;
  const hour = (EVENING_HOURS as readonly unknown[]).includes(o.hour) ? (o.hour as number) : DEFAULT_EVENING.hour;
  return { on: o.on === true, hour };
}

/** 그날 사람이 직접 남긴 기록이 있는지 (자동 급식기·영양제 자동 기록은 아님. 체중도 기록으로 침) */
export function recordedOn(logs: readonly DailyLog[], weights: readonly WeightEntry[], petId: string, date: string): boolean {
  return logs.some((l) => l.petId === petId && l.date === date && !l.feederId && !l.autoDose) || weights.some((w) => w.petId === petId && w.date === date);
}

/** '초코' / '초코·나비' / '초코·나비 외 2마리' */
export function namesLine(names: readonly string[]): string {
  const list = names.slice(0, 2).join('·');
  return names.length > 2 ? `${list} 외 ${names.length - 2}마리` : list;
}

export interface EveningNotice {
  /** 날짜 (YYYY-MM-DD) */
  key: string;
  at: Date;
  title: string;
  body: string;
  /** 시각은 지났지만 폰이 늦게 줄 수 있는 것: 이미 건 알림은 두고, 새로 걸지는 않음 */
  past?: boolean;
}

export const EVENING_BODY = '시간 될 때 한 줄만 남겨도 좋아요.';

/** 앞으로 걸어 둘 알림 (하루에 최대 하나) + 방금 지나서 늦게 올 수 있는 오늘 것(past). 꺼져 있으면 없음 */
export function eveningNotices(
  settings: EveningSettings,
  pets: readonly Pet[],
  logs: readonly DailyLog[],
  weights: readonly WeightEntry[],
  now: Date,
  days = EVENING_DAYS,
): EveningNotice[] {
  if (!settings.on || !pets.length) return [];
  const out: EveningNotice[] = [];
  const sorted = sortPets(pets);
  for (let i = 0; i < days; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, settings.hour, 0, 0, 0);
    const late = now.getTime() - at.getTime();
    if (late > LATE_MIN * 60_000) continue;
    const key = toDateKey(at);
    const left = sorted.filter((p) => !recordedOn(logs, weights, p.id, key));
    if (!left.length) continue;
    out.push({ key, at, title: `🐾 오늘 ${namesLine(left.map((p) => p.name))} 어땠어요?`, body: EVENING_BODY, ...(late >= 0 ? { past: true } : {}) });
  }
  return out;
}

/** 알림 장부: 날짜 → 이 폰이 건 알림 번호와 내용 서명 */
export type EveningBook = Record<string, { id: string; sig: string }>;
export const eveningSig = (n: EveningNotice): string => JSON.stringify([n.at.getTime(), n.title, n.body]);

/**
 * 장부와 비교해서 취소할 것·새로 걸 것 (그대로인 날은 건드리지 않음)
 *  - past(시각이 지난 오늘 것)는 이미 걸려 있으면 그대로 두고, 없으면 새로 걸지 않음
 *  - refresh: 앱을 켰을 때 한 번 모두 다시 걸기. '강제 종료'로 폰이 예약을 지웠거나 알람 허용을 새로 켠 경우를 바로잡음
 */
export function planEvening(book: EveningBook, wanted: readonly EveningNotice[], refresh = false): { cancel: string[]; add: EveningNotice[] } {
  const want = new Map(wanted.map((n) => [n.key, n]));
  const cancel = Object.keys(book).filter((k) => {
    const n = want.get(k);
    if (!n) return true;
    if (n.past) return false;
    return refresh || book[k].sig !== eveningSig(n);
  });
  const gone = new Set(cancel);
  return { cancel, add: wanted.filter((n) => !n.past && (!book[n.key] || gone.has(n.key))) };
}

/** 설정에 보여 줄 한 줄: 오늘 울리는지, 안 울리면 왜 (꺼져 있으면 빈칸) */
export function eveningStatus(settings: EveningSettings, pets: readonly Pet[], logs: readonly DailyLog[], weights: readonly WeightEntry[], now: Date): string {
  if (!settings.on) return '';
  if (!pets.length) return '반려동물을 등록하면 울려요.';
  const at = `오후 ${settings.hour - 12}시`;
  const today = toDateKey(now);
  const left = sortPets(pets).filter((p) => !recordedOn(logs, weights, p.id, today));
  if (!left.length) return '오늘은 이미 기록이 있어서 안 울려요.';
  if (now.getHours() >= settings.hour) return `오늘 ${at}는 지났어요. 다음은 내일이에요.`;
  return `오늘 ${at}에 울릴 예정이에요 (오늘 기록 없는 아이: ${namesLine(left.map((p) => p.name))}).`;
}
