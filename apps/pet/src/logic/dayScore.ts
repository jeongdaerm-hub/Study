/**
 * 좋은 날·힘든 날: 보호자가 하루를 1~5점으로 매기고, 생활일지 달력에 색과 숫자로 쌓아 봄
 *  - 생활일지 한 줄(kind 'day')로 저장 → 서버 표를 바꾸지 않고 가족 공유 그대로 (가족이 같이 매겨도 하루 한 줄)
 *  - 다른 아이나 정해진 기준이 아니라 '이 아이의 평소'와 비교. 진단이 아니고, 점수로 무엇을 결정하라고 하지 않음
 *  - 힘든 날이 좋은 날보다 많아지면 '병원에 상담해 보세요'까지만
 *  - 안 매긴 날은 '모름' (좋은 날로도 힘든 날로도 세지 않음). AI 로 보내지 않음
 * 기준과 출처: docs/day-score.md
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, DayScore, Species } from '../types.ts';
import type { Signal } from './logs.ts';

export const DAY_SCORES: DayScore[] = [1, 2, 3, 4, 5];
export const isDayScore = (x: unknown): x is DayScore => (DAY_SCORES as unknown[]).includes(x);

export type DayBand = 'good' | 'mid' | 'hard';
/** 4·5 좋은 날, 3 보통, 1·2 힘든 날 */
export const dayBand = (n: DayScore): DayBand => (n >= 4 ? 'good' : n === 3 ? 'mid' : 'hard');

/** 버튼 아래 짧은 이름 */
export const DAY_SCORE_SHORT: Record<DayScore, string> = { 1: '많이 힘듦', 2: '힘든 편', 3: '반반', 4: '좋은 편', 5: '아주 좋음' };
/** 점수마다 어떤 하루인지 (이 아이의 평소와 비교) */
export const DAY_SCORE_TEXT: Record<DayScore, string> = {
  5: '잘 먹고 편안해 보였고, 좋아하는 일을 평소처럼 했어요',
  4: '거의 평소 같았고, 한두 가지만 평소보다 덜 했어요',
  3: '편한 때와 힘든 때가 반반이고, 좋아하는 일도 평소의 절반쯤 했어요',
  2: '힘들어 보인 때가 더 많았고, 좋아하는 일을 거의 안 했어요',
  1: '하루 대부분 힘들어 보였고, 먹는 것도 좋아하는 일도 관심이 없었어요',
};
export const dayScoreLabel = (n: DayScore) => `${n}점 ${DAY_SCORE_SHORT[n]}`;

/** 좋아하는 일 예시 (강아지·고양이가 다름) */
export function favoriteHint(species: Species | undefined): string {
  const eg = species === 'dog' ? '예) 산책, 공놀이, 반겨 주기' : species === 'cat' ? '예) 창밖 보기, 사냥놀이, 곁에 와서 앉기' : '예) 좋아하는 간식, 놀이, 곁에 있기';
  return `좋아하는 일 3~5가지를 정해 두고, 오늘 그걸 했는지로 매기면 날마다 기준이 덜 흔들려요. ${eg}`;
}

export const DAY_SCORE_NOTE = '보호자가 본 느낌을 모아 보는 참고 기록이에요. 진단이 아니에요. 점수가 괜찮아도 평소와 달라 걱정되면 병원에 물어보세요.';
/** 1점을 골랐을 때 (점수와 상관없이 바로 갈 상황을 먼저 알려 줌) */
export const DAY_SCORE_URGENT = '숨쉬기 힘들어하거나, 일어나지 못하거나, 많이 아파 보이면 점수와 상관없이 바로 병원에 연락하세요.';
/** 고양이는 아파도 숨겨서 점수가 덜 낮게 나올 수 있음 → 하루 넘게 안 먹는 건 점수와 따로 알림 (03-01 12-28, AAFP 통증 지침·앱 redFlags notEating 과 같은 기준) */
export const DAY_SCORE_URGENT_CAT = '고양이가 하루 넘게 거의 안 먹으면 점수와 상관없이 오늘 안에 병원에 상담하세요.';

/** 고른 점수에 붙일 병원 안내 줄: 1점이면 바로 갈 상황, 고양이는 3점 이하에서 안 먹음 기준도 */
export function dayScoreUrgentLines(species: Species | undefined, score: DayScore | undefined): string[] {
  if (score === undefined) return [];
  const out: string[] = [];
  if (score === 1) out.push(DAY_SCORE_URGENT);
  if (species === 'cat' && score <= 3) out.push(DAY_SCORE_URGENT_CAT);
  return out;
}

/** 칸 색 (배경·글자). 빨강·초록 대신 파랑↔주황이라 색을 구분하기 어려워도 다르게 보이고, 칸마다 숫자도 함께 보임 */
export const DAY_COLORS: Record<'light' | 'dark', Record<DayScore, { bg: string; fg: string }>> = {
  light: {
    5: { bg: '#0B5CAD', fg: '#FFFFFF' },
    4: { bg: '#BFDDF7', fg: '#0B3A66' },
    3: { bg: '#E3E3E7', fg: '#3A3A3A' },
    2: { bg: '#FBD3A8', fg: '#6B3400' },
    1: { bg: '#A84A00', fg: '#FFFFFF' },
  },
  dark: {
    5: { bg: '#8CC4FF', fg: '#06223F' },
    4: { bg: '#1F4E7A', fg: '#E3F1FF' },
    3: { bg: '#4A4A50', fg: '#F2F2F2' },
    2: { bg: '#6E4313', fg: '#FFE8CF' },
    1: { bg: '#FFB066', fg: '#3A1D00' },
  },
};

type ScoreLog = DailyLog & { dayScore: DayScore };
const isScoreLog = (l: DailyLog, petId: string): l is ScoreLog => l.petId === petId && l.kind === 'day' && isDayScore(l.dayScore);

/** 날짜 → 그날 점수 기록. 하루에 두 줄이면 (반려동물 합치기 등) 나중 시간 것 */
export function dayScoreMap(logs: readonly DailyLog[], petId: string): Map<string, ScoreLog> {
  const m = new Map<string, ScoreLog>();
  for (const l of logs) {
    if (!isScoreLog(l, petId)) continue;
    const prev = m.get(l.date);
    if (!prev || l.time > prev.time || (l.time === prev.time && l.id > prev.id)) m.set(l.date, l);
  }
  return m;
}

/** 저장할 기록. 이미 매긴 날이면 그 줄을 고치고, 처음이면 '아이+날짜' ID (가족 폰 두 대가 같이 매겨도 한 줄) */
export function dayScoreLog(logs: readonly DailyLog[], petId: string, date: string, score: DayScore, now = new Date()): DailyLog {
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    id: dayScoreMap(logs, petId).get(date)?.id ?? `day-${petId}-${date}`,
    petId,
    date,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    kind: 'day',
    dayScore: score,
    memo: '',
    photos: [],
  };
}

/** 그날 점수를 지울 때 지울 줄 (겹친 줄이 있으면 모두: 하나만 지우면 옛 점수가 다시 보임) */
export const dayScoreIds = (logs: readonly DailyLog[], petId: string, date: string): string[] =>
  logs.filter((l) => l.petId === petId && l.kind === 'day' && l.date === date).map((l) => l.id);

export interface DayCount {
  good: number;
  mid: number;
  hard: number;
  /** 매긴 날 수 */
  scored: number;
}

/** from ~ to (포함) 사이 좋은 날·보통·힘든 날 수 */
export function countDays(scores: ReadonlyMap<string, ScoreLog>, from: string, to: string): DayCount {
  const c: DayCount = { good: 0, mid: 0, hard: 0, scored: 0 };
  for (const [date, l] of scores) {
    if (date < from || date > to) continue;
    c[dayBand(l.dayScore)]++;
    c.scored++;
  }
  return c;
}
export const countText = (c: DayCount) => `좋은 날 ${c.good}일 · 보통 ${c.mid}일 · 힘든 날 ${c.hard}일`;

/** 'YYYY-MM' 에서 n 달 옮김 */
export function moveMonth(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  return toDateKey(new Date(y, m - 1 + n, 1)).slice(0, 7);
}

/** 달력 칸: 일요일부터 한 주씩, 그 달이 아닌 칸은 null */
export function monthWeeks(ym: string): (string | null)[][] {
  const [y, m] = ym.split('-').map(Number);
  const cells: (string | null)[] = Array.from({ length: new Date(y, m - 1, 1).getDay() }, () => null);
  const last = new Date(y, m, 0).getDate();
  for (let d = 1; d <= last; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

/** 그 달 (오늘까지) 날 수 요약 */
export const monthCount = (scores: ReadonlyMap<string, ScoreLog>, ym: string): DayCount => countDays(scores, `${ym}-01`, `${ym}-31`);

export const DAY_RECENT_DAYS = 14;
/** 힘든 날이 이만큼은 있어야 '더 많다'고 말함 (앱이 정한 값: 하루 이틀로 걱정시키지 않게) */
export const DAY_MIN_HARD = 3;

/**
 * 상태 줄 (최근 2주에 하루라도 매긴 아이만)
 *  - 이틀 이어서 1점 (오늘·어제, 오늘을 아직 안 매겼으면 어제·그제) → 상담
 *  - 힘든 날이 3일 이상이고 좋은 날보다 많음 → 상담
 */
export function dayScoreSignal(logs: readonly DailyLog[], petId: string, now = new Date()): Signal | null {
  const scores = dayScoreMap(logs, petId);
  const key = (n: number) => toDateKey(addDays(now, -n));
  const c = countDays(scores, key(DAY_RECENT_DAYS - 1), key(0));
  if (!c.scored) return null;
  const at = (n: number) => scores.get(key(n))?.dayScore;
  const start = at(0) === undefined ? 1 : 0;
  if (at(start) === 1 && at(start + 1) === 1) return { level: 'watch', message: "이틀 이어서 '많이 힘든 날'이었어요. 병원에 상담해 보세요." };
  if (c.hard >= DAY_MIN_HARD && c.hard > c.good) {
    return { level: 'watch', message: `최근 2주 힘든 날 ${c.hard}일, 좋은 날 ${c.good}일이에요. 더 편하게 도울 방법이 있는지 병원에 상담해 보세요.` };
  }
  return { level: 'ok', message: `최근 2주 ${countText(c)}` };
}

export interface DayBrief extends DayCount {
  /** 힘든 날 (최근 것 먼저) */
  hardDays: { date: string; score: DayScore }[];
}
/** 병원 요약용. 매긴 날이 없으면 없음 */
export function dayScoreBrief(logs: readonly DailyLog[], petId: string, from: string, to: string): DayBrief | undefined {
  const scores = dayScoreMap(logs, petId);
  const c = countDays(scores, from, to);
  if (!c.scored) return undefined;
  const hardDays = [...scores.values()]
    .filter((l) => l.date >= from && l.date <= to && dayBand(l.dayScore) === 'hard')
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((l) => ({ date: l.date, score: l.dayScore }));
  return { ...c, hardDays };
}
/** '힘든 날: 12-26(2점), 12-20(1점)' (없으면 빈칸) */
export const hardDaysLine = (b: DayBrief): string => (b.hardDays.length ? `힘든 날: ${b.hardDays.map((h) => `${h.date.slice(5)}(${h.score}점)`).join(', ')}` : '');
