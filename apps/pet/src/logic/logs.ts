import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, PoopStatus } from '../types.ts';

export type Level = 'ok' | 'watch' | 'vet';
export interface Signal {
  level: Level;
  message: string;
}

const ABNORMAL: PoopStatus[] = ['hard', 'soft', 'diarrhea', 'blood', 'none'];
const SEVERITY: Record<PoopStatus, number> = { normal: 0, hard: 1, soft: 1, none: 1, diarrhea: 2, blood: 3 };

/**
 * 배변 신호 (최근 7일)
 * - 오늘·어제 중 하루에 설사 3회 이상, 7점(물 같은 변) 2회 이상, 또는 설사+구토 → 오늘 안에 병원 상담
 *   (2026-12-26 COO 배정 1번 · 03-01 근거 VCA·Merck). 혈변도 있으면 혈변 안내를 앞에 함께 보여 줌
 *   헤어볼 구토는 '설사+구토'로 세지 않음 (고양이에게 흔한 일, 03-01 12-27 판정). 종류를 안 적은 구토는 셈
 * - 혈변 1회라도 → 병원 권장
 * - 이상 배변 2일 연속 → 병원 권장
 * - 이상 배변 있음 → 관찰
 * - 같은 날 실제 배변(정상 포함) 기록이 있으면 그날의 '변 안 눔(none)'은 무시 (01 12-26 P3: 과잉 경고 방지)
 *
 * viewingPast: 생활일지에서 지난 날짜를 보는 중 (today 자리에 그 날짜가 옴). '오늘 안에' 같은 말을 쓰지 않음
 */
export function poopSignal(logs: DailyLog[], petId: string, today = new Date(), viewingPast = false): Signal {
  const byDate = new Map<string, PoopStatus>();
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== 'poop' || !l.poop) continue;
    const prev = byDate.get(l.date);
    // 하루 중 가장 나쁜 상태. 단 실제 배변이 하나라도 있으면 '변 안 눔'보다 우선
    if (!prev || prev === 'none' || (l.poop !== 'none' && SEVERITY[l.poop] > SEVERITY[prev])) byDate.set(l.date, l.poop);
  }
  const recent: (PoopStatus | undefined)[] = [];
  for (let i = 0; i < 7; i++) recent.push(byDate.get(toDateKey(addDays(today, -i))));

  const blood = recent.includes('blood');
  const urgent = sameDayDiarrheaSignal(logs, petId, today, viewingPast);
  if (urgent) return blood ? { ...urgent, message: `최근 7일 내 혈변이 있었고, ${urgent.message}` } : urgent;
  if (blood) return { level: 'vet', message: '최근 7일 내 혈변이 있었어요. 병원 진료를 권장해요.' };
  for (let i = 0; i < recent.length - 1; i++) {
    const a = recent[i];
    const b = recent[i + 1];
    if (a && b && ABNORMAL.includes(a) && ABNORMAL.includes(b)) {
      return { level: 'vet', message: '이상 배변이 2일 연속이에요. 병원 상담을 권장해요.' };
    }
  }
  if (recent.some((s) => s && ABNORMAL.includes(s))) return { level: 'watch', message: '최근 이상 배변이 있었어요.' };
  if (recent.every((s) => !s)) return { level: 'ok', message: '최근 배변 기록이 없어요.' };
  return { level: 'ok', message: '배변 상태 양호' };
}

export const SAME_DAY_DIARRHEA_COUNT = 3;
export const SAME_DAY_SCORE7_COUNT = 2;

/** 오늘·어제 중 하루라도 심한 설사 신호가 있으면 병원 상담 (없으면 undefined) */
export function sameDayDiarrheaSignal(logs: DailyLog[], petId: string, today = new Date(), viewingPast = false): Signal | undefined {
  const days = [
    { date: toDateKey(today), when: viewingPast ? '이날' : '오늘' },
    { date: toDateKey(addDays(today, -1)), when: viewingPast ? '전날' : '어제' },
  ];
  for (const { date, when } of days) {
    const dayLogs = logs.filter((l) => l.petId === petId && l.date === date);
    const diarrhea = dayLogs.filter((l) => l.kind === 'poop' && l.poop === 'diarrhea');
    const score7 = diarrhea.filter((l) => l.poopScore === 7 && !l.poopScoreUnsure).length;
    let reason: string | undefined;
    if (diarrhea.length && dayLogs.some((l) => l.kind === 'vomit' && l.vomit !== 'hairball')) reason = `${when} 설사와 구토가 함께 있었어요.`;
    else if (diarrhea.length >= SAME_DAY_DIARRHEA_COUNT) reason = `${when} 설사가 ${diarrhea.length}번 있었어요.`;
    else if (score7 >= SAME_DAY_SCORE7_COUNT) reason = `${when} 물 같은 설사(7점)가 ${score7}번 있었어요.`;
    if (reason) {
      const action = viewingPast ? '지금도 이어지면 바로 병원에 상담하세요.' : '탈수될 수 있으니 오늘 안에 병원에 상담하세요.';
      return { level: 'vet', message: `${reason} ${action}` };
    }
  }
  return undefined;
}

/**
 * 구토 신호
 * - 피 섞인 구토 (7일) → 병원
 * - 오늘·어제 합쳐 2회 이상 → 병원
 * - 7일간 3회 이상 → 관찰 (헤어볼 제외)
 */
export function vomitSignal(logs: DailyLog[], petId: string, today = new Date()): Signal {
  const week = new Set(Array.from({ length: 7 }, (_, i) => toDateKey(addDays(today, -i))));
  const twoDays = new Set([toDateKey(today), toDateKey(addDays(today, -1))]);
  const v = logs.filter((l) => l.petId === petId && l.kind === 'vomit' && week.has(l.date));
  if (v.some((l) => l.vomit === 'blood')) return { level: 'vet', message: '피 섞인 구토가 있었어요. 바로 병원에 문의하세요.' };
  const recent = v.filter((l) => twoDays.has(l.date)).length;
  if (recent >= 2) return { level: 'vet', message: `최근 이틀간 구토 ${recent}회. 병원 상담을 권장해요.` };
  const nonHairball = v.filter((l) => l.vomit !== 'hairball').length;
  if (nonHairball >= 3) return { level: 'watch', message: `이번 주 구토 ${nonHairball}회. 식사·컨디션을 지켜봐 주세요.` };
  if (v.length) return { level: 'ok', message: `이번 주 구토 ${v.length}회` };
  return { level: 'ok', message: '최근 7일 구토 없음' };
}

export interface DaySummary {
  mealCount: number;
  mealG: number;
  waterMl: number;
  poopCount: number;
  vomitCount: number;
}

export function daySummary(logs: DailyLog[], petId: string, date: string): DaySummary {
  const s: DaySummary = { mealCount: 0, mealG: 0, waterMl: 0, poopCount: 0, vomitCount: 0 };
  for (const l of logs) {
    if (l.petId !== petId || l.date !== date) continue;
    if (l.kind === 'meal') {
      s.mealCount++;
      s.mealG += l.amount ?? 0;
    } else if (l.kind === 'water') s.waterMl += l.amount ?? 0;
    else if (l.kind === 'poop' && l.poop !== 'none') s.poopCount++;
    else if (l.kind === 'vomit') s.vomitCount++;
  }
  return s;
}

/** 하루 음수량 참고치: 체중(kg) × 50ml */
export const recommendedWaterMl = (kg?: number) => (kg ? Math.round(kg * 50) : undefined);
