/** 생활일지 한 줄 설명 (생활일지 목록과 타임라인이 같은 말을 쓰도록 한곳에) */
import type { DailyLog, Species } from '../types.ts';
import { DOSE_LABEL, peeLabel, POOP_LABEL, VOMIT_LABEL } from '../labels.ts';
import { moodDetail } from './mood.ts';
import { soundDetail } from './sound.ts';

/** species: 강아지면 '정해진 곳 밖' 같은 강아지 말로 (모르면 예전 말 그대로) */
export function logDetail(l: DailyLog, species?: Species): string {
  if (l.kind === 'meal') return [l.food, l.amount ? `${l.amount}g` : ''].filter(Boolean).join(' · ');
  if (l.kind === 'water') return l.amount ? `${l.amount}ml` : '';
  if (l.kind === 'poop' && l.poop) return POOP_LABEL[l.poop];
  if (l.kind === 'pee' && l.pee) return peeLabel(l.pee, species);
  if (l.kind === 'vomit' && l.vomit) return VOMIT_LABEL[l.vomit];
  if (l.kind === 'mood') return moodDetail(l, species);
  if (l.kind === 'walk') return l.walkMin ? `${l.walkMin}분` : '';
  if (l.kind === 'sound') return soundDetail(l);
  if (l.kind === 'medicine') return [l.supplement ? '🌿 영양제' : '', l.medicine, l.dose ? DOSE_LABEL[l.dose] : ''].filter(Boolean).join(' · ');
  return '';
}

/** 빨간 글씨로 보일 기록: 정상이 아닌 배변·소변, 모든 구토 */
export const isAbnormalLog = (l: DailyLog) => (l.kind === 'poop' && l.poop !== 'normal') || (l.kind === 'pee' && !!l.pee && l.pee !== 'normal') || l.kind === 'vomit';
