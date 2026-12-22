/** 생활일지 한 줄 설명 (생활일지 목록과 타임라인이 같은 말을 쓰도록 한곳에) */
import type { DailyLog } from '../types.ts';
import { DOSE_LABEL, PEE_LABEL, POOP_LABEL, VOMIT_LABEL } from '../labels.ts';
import { moodDetail } from './mood.ts';
import { soundDetail } from './sound.ts';

export function logDetail(l: DailyLog): string {
  if (l.kind === 'meal') return [l.food, l.amount ? `${l.amount}g` : ''].filter(Boolean).join(' · ');
  if (l.kind === 'water') return l.amount ? `${l.amount}ml` : '';
  if (l.kind === 'poop' && l.poop) return POOP_LABEL[l.poop];
  if (l.kind === 'pee' && l.pee) return PEE_LABEL[l.pee];
  if (l.kind === 'vomit' && l.vomit) return VOMIT_LABEL[l.vomit];
  if (l.kind === 'mood') return moodDetail(l);
  if (l.kind === 'sound') return soundDetail(l);
  if (l.kind === 'medicine') return [l.supplement ? '🌿 영양제' : '', l.medicine, l.dose ? DOSE_LABEL[l.dose] : ''].filter(Boolean).join(' · ');
  return '';
}

/** 빨간 글씨로 보일 기록: 정상이 아닌 배변·소변, 모든 구토 */
export const isAbnormalLog = (l: DailyLog) => (l.kind === 'poop' && l.poop !== 'normal') || (l.kind === 'pee' && !!l.pee && l.pee !== 'normal') || l.kind === 'vomit';
