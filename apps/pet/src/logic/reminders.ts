import { nextOccurrence, toDateKey } from '@daro/app-core/logic.ts';
import type { Pet, Schedule } from '../types.ts';
import { SCHEDULE_EMOJI } from '../labels.ts';

/**
 * 일정 알림 정리 (React 없이 테스트하는 순수 로직)
 *  - each   : 일정마다 알림 (기본). 똑같은 일정이 두 개 있어도 알림은 하나만
 *  - summary: 하루 한 번, 정한 시각에 그날 일정을 모아서 알림 1개
 */
export type NotifyMode = 'each' | 'summary';
export interface NotifySettings {
  mode: NotifyMode;
  /** 요약 알림 시각 (0~23시) */
  summaryHour: number;
}
export const DEFAULT_NOTIFY: NotifySettings = { mode: 'each', summaryHour: 8 };
export const SUMMARY_HOURS = [7, 8, 9, 20] as const;

export function readNotifySettings(v: unknown): NotifySettings {
  const o = (v ?? {}) as Partial<NotifySettings>;
  const mode = o.mode === 'summary' ? 'summary' : 'each';
  const h = Number(o.summaryHour);
  const summaryHour = Number.isInteger(h) && h >= 0 && h <= 23 ? h : DEFAULT_NOTIFY.summaryHour;
  return { mode, summaryHour };
}

const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();

/** 알림이 같은 일정인지 판단하는 열쇠: 같은 아이·종류·이름·울리는 시각·반복 */
export function duplicateKey(s: Schedule): string {
  const ring = new Date(s.dateTime).getTime() - s.remindBefore * 60_000;
  return [s.petId, s.type, norm(s.title), ring, s.repeat].join('|');
}

/**
 * 일정마다 알림 모드에서 알림을 걸 일정 (id 집합)
 * 끝난 일정은 빼고, 똑같은 일정이 여럿이면 id가 가장 앞선 하나만 (가족 두 폰이 같은 일정을 넣은 경우 등)
 */
export function reminderTargets(schedules: readonly Schedule[]): Set<string> {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const s of [...schedules].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    if (s.done) continue;
    const k = duplicateKey(s);
    if (seen.has(k)) continue;
    seen.add(k);
    out.add(s.id);
  }
  return out;
}

/** 알림 내용이 바뀌었는지 알아보는 서명 (같으면 다시 예약하지 않음) */
export function reminderSig(s: Schedule, petName: string): string {
  return JSON.stringify([s.dateTime, s.remindBefore, s.repeat, s.done, s.title, s.type, petName]);
}

export interface SummaryNotice {
  at: Date;
  title: string;
  body: string;
}

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** 그날(dateKey)에 있는 일정 회차들 (반복 일정은 펼쳐서) */
function occurrencesOn(s: Schedule, dateKey: string): Date[] {
  if (s.done) return [];
  const out: Date[] = [];
  let iso: string | null = s.dateTime;
  let guard = 0;
  while (iso && guard++ < 400) {
    const d = new Date(iso);
    const k = toDateKey(d);
    if (k === dateKey) out.push(d);
    if (k > dateKey) break;
    iso = nextOccurrence(iso, s.repeat);
  }
  return out;
}

/**
 * 하루 요약 알림: 앞으로 days일 동안, 매일 summaryHour시에 그날 일정을 모은 알림 1개
 * 일정이 없는 날은 알림 없음. 이미 지난 시각은 건너뜀
 */
export function dailySummaries(
  schedules: readonly Schedule[],
  pets: readonly Pet[],
  now: Date,
  summaryHour: number,
  days = 7,
  maxLines = 5,
): SummaryNotice[] {
  const targets = reminderTargets(schedules);
  const list = schedules.filter((s) => targets.has(s.id));
  const name = (id: string) => pets.find((p) => p.id === id)?.name ?? '';
  const out: SummaryNotice[] = [];
  for (let i = 0; i <= days; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, summaryHour, 0, 0, 0);
    if (at.getTime() <= now.getTime()) continue;
    const key = toDateKey(at);
    const items = list
      .flatMap((s) => occurrencesOn(s, key).map((d) => ({ s, d })))
      .sort((a, b) => a.d.getTime() - b.d.getTime());
    if (!items.length) continue;
    const lines = items.slice(0, maxLines).map(({ s, d }) => `${SCHEDULE_EMOJI[s.type]} ${name(s.petId)} ${s.title} ${hhmm(d)}`);
    if (items.length > maxLines) lines.push(`외 ${items.length - maxLines}개`);
    out.push({ at, title: `🐾 오늘 일정 ${items.length}개`, body: lines.join('\n') });
  }
  return out;
}
