/**
 * 영양제 자동 기록: 집에서 거의 매번 주는 영양제(예: 아침·저녁 유산균)는
 * 정한 시각이 되면 생활일지에 '🌿 영양제 · 줬어요'를 자동으로 남기고, 못 준 날만 사람이 그 기록을 지움.
 *  - 기록 ID 를 일정·회차로 정해서(autodose-일정ID-시각) 가족 폰 두 대가 같이 만들어도 한 줄만 남음
 *  - 기록을 만든 회차는 일정이 다음 회차로 넘어가서, 지운 기록이 다시 생기지 않음
 *  - 자동 기록을 켜기 전 회차와 너무 오래된 회차(7일 넘게 앱을 안 열었을 때)는 만들지 않음
 *  - 시간 전에 [줬어요]를 직접 누르면 그 회차는 이미 끝나서 자동 기록이 또 생기지 않음
 */
import { nextOccurrence } from '@daro/app-core/logic.ts';
import type { DailyLog, Schedule } from '../types.ts';
import { doseForOccurrence, doseLog } from './doses.ts';

/** 앱을 오래 안 열었을 때 거슬러 올라가 만드는 기간 */
export const AUTO_DOSE_BACKFILL_DAYS = 7;
export const AUTO_DOSE_MEMO = '⏰ 시간 되어 자동 기록 (못 줬으면 지워 주세요)';

export const autoDoseLogId = (scheduleId: string, dueIso: string) => `autodose-${scheduleId}-${new Date(dueIso).getTime()}`;

/** 자동 기록 대상: 영양제 일정이고 켜져 있고 끝나지 않은 것 */
export const isAutoDose = (s: Schedule): boolean => s.type === 'supplement' && s.autoGiven === true && !s.done;

/** 회차 하나 → 자동 '줬어요' 기록 (날짜·시간은 예정 시각) */
export function autoDoseLog(s: Schedule, dueIso: string): DailyLog {
  const at = new Date(dueIso);
  return { ...doseLog({ ...s, dateTime: dueIso }, 'given', at, autoDoseLogId(s.id, dueIso)), memo: AUTO_DOSE_MEMO, autoDose: true };
}

export interface AutoDoseResult {
  /** 새로 만들 기록 */
  logs: DailyLog[];
  /** 다음 회차로 넘어간(또는 끝난) 일정 */
  schedules: Schedule[];
}

/** 시간이 지난 회차를 자동 기록하고 일정을 다음 회차로 (앱 켤 때·1분마다·앞으로 돌아올 때) */
export function runAutoDoses(schedules: Schedule[], logs: DailyLog[], now: Date): AutoDoseResult {
  const out: AutoDoseResult = { logs: [], schedules: [] };
  const have = new Set(logs.map((l) => l.id));
  const from = now.getTime() - AUTO_DOSE_BACKFILL_DAYS * 86_400_000;
  for (const s of schedules) {
    if (!isAutoDose(s)) continue;
    if (new Date(s.dateTime).getTime() > now.getTime()) continue;
    const since = s.autoSince ? new Date(s.autoSince).getTime() : 0;
    let iso: string | null = s.dateTime;
    let guard = 0;
    while (iso && new Date(iso).getTime() <= now.getTime() && guard++ < 1000) {
      const t = new Date(iso).getTime();
      const id = autoDoseLogId(s.id, iso);
      const already = have.has(id) || !!doseForOccurrence(logs, { ...s, dateTime: iso });
      if (t >= since && t >= from && !already) {
        out.logs.push(autoDoseLog(s, iso));
        have.add(id);
      }
      iso = nextOccurrence(iso, s.repeat);
    }
    out.schedules.push(iso ? { ...s, dateTime: iso, done: false } : { ...s, done: true });
  }
  return out;
}

/**
 * 자동 기록을 새로 켜는데 첫 회차 시각이 이미 지났는지 (2026-12 웹 점검 U9)
 *  - 켠 순간 이후 회차만 자동으로 적으므로, 지난 회차(대개 오늘 아침 분)는 말없이 건너뛰어짐
 *  - 이때 저장하면서 '오늘 이미 줬어요?'를 물어봐서 기록이 빠지지 않게
 */
export function autoStartsAfterDue(opts: { autoOn: boolean; wasAuto: boolean; when: Date; now: Date }): boolean {
  return opts.autoOn && !opts.wasAuto && opts.when.getTime() <= opts.now.getTime();
}

/** 홈 '오늘 할 일'에 보일 오늘 자동 기록 (못 줬으면 바로 지우게 · 2026-12 웹 점검 U3) */
export function todayAutoDoses(logs: DailyLog[], petId: string, todayKey: string): DailyLog[] {
  return logs
    .filter((l) => l.petId === petId && l.autoDose === true && l.kind === 'medicine' && l.date === todayKey && l.dose === 'given')
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}
