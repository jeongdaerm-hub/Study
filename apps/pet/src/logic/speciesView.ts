/**
 * 고른 반려동물의 종에 맞춰 보여 줄 것 (강아지 · 고양이 · 기타)
 *  - 강아지: 빠른 기록에 🦮 산책, 산책 요약 줄
 *  - 고양이·기타: 지금까지와 똑같이 (빼거나 바꾸지 않음)
 * 산책 기준: 대부분의 강아지는 하루 최소 1~2번 산책 (PDSA). 품종·나이·건강에 따라 달라서 경고 없이 참고로만
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, LogKind, Species } from '../types.ts';
import { LOG_LABEL } from '../labels.ts';
import type { Signal } from './logs.ts';

/** 홈 '빠른 기록' 버튼 순서 */
export function quickKinds(species: Species | undefined): LogKind[] {
  return species === 'dog' ? ['meal', 'water', 'walk', 'poop', 'pee', 'vomit'] : ['meal', 'water', 'poop', 'pee', 'vomit'];
}

/** 기록 창 '종류' 칩: 산책은 강아지만 (다른 종이라도 이미 있는 산책 기록을 고칠 때는 보임). 소리는 '소리 듣기', 숨은 '숨 세기'로만 생김 */
export function logKindsFor(species: Species | undefined, editingKind?: LogKind): LogKind[] {
  return (Object.keys(LOG_LABEL) as LogKind[]).filter((k) => {
    // 하루 점수는 생활일지의 점수 칸으로만 매김
    if (k === 'day') return false;
    if (k === 'sound') return editingKind === 'sound';
    if (editingKind === 'sound') return false;
    // 숨 세기는 '자는 동안 숨 세기' 화면으로만 생김 (고칠 때는 메모·사진만)
    if (k === 'breath') return editingKind === 'breath';
    if (editingKind === 'breath') return false;
    // 혹은 '혹 지도' 화면으로만 생기고 거기서 고침
    if (k === 'lump') return editingKind === 'lump';
    if (editingKind === 'lump') return false;
    if (k === 'walk') return species === 'dog' || editingKind === 'walk';
    return true;
  });
}

/** 그날 산책: 횟수 · 적어 둔 분 합계 */
export function walkDay(logs: DailyLog[], petId: string, date: string): { count: number; min: number } {
  let count = 0;
  let min = 0;
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== 'walk' || l.date !== date) continue;
    count++;
    min += l.walkMin ?? 0;
  }
  return { count, min: Math.round(min) };
}

export const walkText = (d: { count: number; min: number }) => `${d.count}번${d.min ? ` · ${d.min}분` : ''}`;

/** 상태 줄 (강아지만, 최근 7일 산책 기록이 있을 때만). 판정이 아니라 참고 */
export function walkSignal(logs: DailyLog[], petId: string, species: Species | undefined, now = new Date()): (Signal & { used: boolean }) | null {
  if (species !== 'dog') return null;
  const today = toDateKey(now);
  const from = toDateKey(addDays(now, -6));
  const week = logs.filter((l) => l.petId === petId && l.kind === 'walk' && l.date >= from && l.date <= today);
  if (!week.length) return null;
  const d = walkDay(logs, petId, today);
  const days = new Set(week.map((l) => l.date)).size;
  const avg = Math.round((week.length / Math.max(days, 1)) * 10) / 10;
  if (!d.count) return { level: 'ok', message: `오늘 산책 기록은 아직 없어요 (최근 7일 기록한 날 하루 평균 ${avg}번)`, used: true };
  return { level: 'ok', message: `오늘 산책 ${walkText(d)}`, used: true };
}
