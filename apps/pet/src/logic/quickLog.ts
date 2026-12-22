import { toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, LogKind } from '../types.ts';
import { LOG_EMOJI } from '../labels.ts';

/**
 * 원탭 기록 (F9): 누르는 순간 '지금 시각'으로 바로 저장
 *  - 식사·음수: 지난번과 같은 사료·양으로 (없으면 양 없이)
 *  - 배변·소변: '정상'으로
 *  - 산책(강아지): 지금 다녀왔다고 (시간은 길게 눌러 적기)
 *  - 구토·메모·투약은 내용이 중요해서 원탭 대상 아님 (예전처럼 입력 창)
 */
export const ONE_TAP_KINDS = ['meal', 'water', 'poop', 'pee', 'walk'] as const;
export type OneTapKind = (typeof ONE_TAP_KINDS)[number];

export const ONE_TAP_LABEL: Record<OneTapKind, string> = { meal: '밥 줬음', water: '물 줬음', poop: '배변 정상', pee: '소변 봄', walk: '산책 다녀옴' };

export function isOneTapKind(v: unknown): v is OneTapKind {
  return typeof v === 'string' && (ONE_TAP_KINDS as readonly string[]).includes(v);
}

/** 홈 화면 위젯·바로가기가 여는 주소의 ?quick=meal (허용된 값만) */
export function quickFromSearch(search: string): OneTapKind | null {
  if (typeof search !== 'string' || search.length > 500) return null;
  try {
    const v = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('quick');
    return isOneTapKind(v) ? v : null;
  } catch {
    return null;
  }
}

/** 주소에서 quick 만 뺀 나머지 (새로 고침해도 다시 기록되지 않게) */
export function searchWithoutQuick(search: string): string {
  try {
    const p = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    p.delete('quick');
    const rest = p.toString();
    return rest ? `?${rest}` : '';
  } catch {
    return '';
  }
}

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (l: Pick<DailyLog, 'date' | 'time'>) => `${l.date} ${l.time}`;

/** 이 반려동물의 같은 종류 마지막 기록 (급식기 자동 기록은 빼고) */
export function lastOf(logs: DailyLog[], petId: string, kind: LogKind): DailyLog | null {
  let best: DailyLog | null = null;
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== kind || l.feederId) continue;
    if (!best || stamp(l) > stamp(best)) best = l;
  }
  return best;
}

/** 원탭으로 저장할 기록 */
export function makeQuickLog(logs: DailyLog[], petId: string, kind: OneTapKind, now: Date, id: string): DailyLog {
  const base: DailyLog = { id, petId, date: toDateKey(now), time: `${pad(now.getHours())}:${pad(now.getMinutes())}`, kind, memo: '', photos: [] };
  if (kind === 'poop') return { ...base, poop: 'normal' };
  if (kind === 'pee') return { ...base, pee: 'normal' };
  if (kind === 'walk') return base;
  const last = lastOf(logs, petId, kind);
  const amount = last?.amount && last.amount > 0 ? last.amount : undefined;
  if (kind === 'meal') return { ...base, ...(amount ? { amount } : {}), ...(last?.food ? { food: last.food } : {}) };
  return { ...base, ...(amount ? { amount } : {}) };
}

/**
 * 같은 기록을 방금(기본 60초 안) 했는지: 위젯을 두 번 누르거나 화면이 다시 열려도 한 번만 저장
 */
export function recentSame(logs: DailyLog[], petId: string, kind: LogKind, now: Date, ms = 60_000): DailyLog | null {
  const nowMin = Math.floor(now.getTime() / 60_000);
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== kind || l.feederId) continue;
    const [y, mo, d] = l.date.split('-').map(Number);
    const [h, mi] = l.time.split(':').map(Number);
    if (![y, mo, d, h, mi].every(Number.isFinite)) continue;
    const t = new Date(y, mo - 1, d, h, mi).getTime();
    const diffMin = nowMin - Math.floor(t / 60_000);
    // 분 단위로만 저장되므로 '같은 분 또는 직전 분'까지를 방금으로 봄
    if (diffMin >= 0 && diffMin * 60_000 <= ms) return l;
  }
  return null;
}

/** 저장 뒤 보여 줄 한 줄: '🍚 08:12 식사 · 로얄캐닌 50g' */
export function quickText(l: DailyLog): string {
  const parts: string[] = [];
  if (l.food) parts.push(l.food);
  if (l.amount) parts.push(`${l.amount}${l.kind === 'water' ? 'ml' : 'g'}`);
  if (l.kind === 'poop' || l.kind === 'pee') parts.push('정상');
  if (l.kind === 'walk' && l.walkMin) parts.push(`${l.walkMin}분`);
  const what = l.kind === 'meal' ? '식사' : l.kind === 'water' ? '음수' : l.kind === 'poop' ? '배변' : l.kind === 'pee' ? '소변' : l.kind === 'walk' ? '산책' : '';
  return `${LOG_EMOJI[l.kind]} ${l.time} ${what}${parts.length ? ` · ${parts.join(' ')}` : ''}`;
}
