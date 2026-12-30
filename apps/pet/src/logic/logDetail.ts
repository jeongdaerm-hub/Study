/** 생활일지 한 줄 설명 (생활일지 목록과 타임라인이 같은 말을 쓰도록 한곳에) */
import type { DailyLog, Species } from '../types.ts';
import { DOSE_LABEL, LOG_LABEL, logEmoji, peeLabel, POOP_LABEL, VOMIT_LABEL } from '../labels.ts';
import { dayScoreLabel } from './dayScore.ts';
import { moodDetail } from './mood.ts';
import { soundDetail } from './sound.ts';
import { breathDetail, BREATH_DEFAULT_MAX } from './breath.ts';
import { poopScoreLabel } from './poopScore.ts';
import { lumpDetail } from './lump.ts';

/** '어제랑 같게'로 옮긴 기록 표시 (지난 날짜를 볼 때도 맞는 말이 되게 '전날') */
export const copiedMark = (l: Pick<DailyLog, 'copiedFrom'>): string => (l.copiedFrom ? '🔁 전날 복사' : '');

/** species: 강아지면 '정해진 곳 밖' 같은 강아지 말로 (모르면 예전 말 그대로) */
export function logDetail(l: DailyLog, species?: Species): string {
  if (l.kind === 'meal') return [l.food, l.amount ? `${l.amount}g` : '', copiedMark(l)].filter(Boolean).join(' · ');
  if (l.kind === 'water') return l.amount ? `${l.amount}ml` : '';
  if (l.kind === 'poop' && l.poop) return [POOP_LABEL[l.poop], poopScoreLabel(l)].filter(Boolean).join(' · ');
  if (l.kind === 'pee' && l.pee) return peeLabel(l.pee, species);
  if (l.kind === 'vomit' && l.vomit) return VOMIT_LABEL[l.vomit];
  if (l.kind === 'mood') return moodDetail(l, species);
  if (l.kind === 'walk') return l.walkMin ? `${l.walkMin}분` : '';
  if (l.kind === 'day') return l.dayScore ? dayScoreLabel(l.dayScore) : '';
  if (l.kind === 'sound') return soundDetail(l);
  if (l.kind === 'breath') return breathDetail(l);
  if (l.kind === 'lump') return lumpDetail(l, species);
  // 영양제는 이름표(logLabel)가 이미 '영양제'라 설명에 또 붙이지 않음 (2026-12 웹 점검 B9: '투약 · 🌿 영양제'로 보이던 문제)
  if (l.kind === 'medicine') return [l.medicine, l.dose ? DOSE_LABEL[l.dose] : '', copiedMark(l)].filter(Boolean).join(' · ');
  return '';
}

/** 기록 한 줄의 이름표: 영양제 기록은 '투약'이 아니라 '영양제' */
export const logLabel = (l: Pick<DailyLog, 'kind' | 'supplement'>): string =>
  l.kind === 'medicine' && l.supplement ? '영양제' : LOG_LABEL[l.kind] ?? '기록';

/** 기록 한 줄의 아이콘: 영양제 기록은 💊 대신 🌿 */
export const logIcon = (l: Pick<DailyLog, 'kind' | 'supplement'>, species?: Species): string =>
  l.kind === 'medicine' && l.supplement ? '🌿' : logEmoji(l.kind, species);

/** 빨간 글씨로 보일 기록: 정상이 아닌 배변·소변, 모든 구토, 달라진 점을 체크한 혹, 숨쉬기 힘들어 보였거나 분당 30회를 넘은 숨 */
export const isAbnormalLog = (l: DailyLog) =>
  (l.kind === 'poop' && l.poop !== 'normal') ||
  (l.kind === 'pee' && !!l.pee && l.pee !== 'normal') ||
  l.kind === 'vomit' ||
  (l.kind === 'lump' && !!l.lumpSigns?.length) ||
  (l.kind === 'breath' && (!!l.breathHard || (l.breathPerMin ?? 0) > BREATH_DEFAULT_MAX));
