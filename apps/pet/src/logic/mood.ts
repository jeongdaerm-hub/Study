/**
 * 마음 신호 (AI 마음 읽기 A단계): 보호자가 남긴 기분·행동 체크와 표정 체크를 모아서
 * '이 아이의 평소'와 달라진 것만 알려 줌. 폰 안에서만 계산하고 밖으로 보내지 않음.
 *  - 최근 = 오늘 포함 3일, 평소 = 그 전 14일. 체크를 남긴 날만 셈 (안 남긴 날은 '모름')
 *  - 살펴볼 행동이 최근 3일 중 2일 이상이면 알림, 평소에도 자주 있었으면 '계속 이어짐'으로 알림
 *  - 평소 자주 있던 좋은 행동(놀이 등)이 최근 3일 없으면 알림
 *  - 표정 체크(고양이 찡그림 척도 Feline Grimace Scale 를 보호자 말로 바꾼 것)는 오늘·어제 것만
 *  - 판정·진단이 아니라 참고 정보
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, FaceScores, FaceUnit, MoodSign, Species } from '../types.ts';
import type { Level } from './logs.ts';
import { moodSignLabel, pawFor } from '../labels.ts';

export const MOOD_RECENT_DAYS = 3;
export const MOOD_BASE_DAYS = 14;
/** 평소와 비교하려면 평소 기간에 체크한 날이 이만큼은 있어야 함 */
export const MOOD_MIN_BASE_DAYS = 5;

export const POSITIVE_SIGNS: MoodSign[] = ['play', 'affection', 'relaxed'];
export const CONCERN_SIGNS: MoodSign[] = [
  'hiding',
  'vocal',
  'restless',
  'lethargic',
  'irritable',
  'hunched',
  'overgroom',
  'undergroom',
  'litter',
  'panting',
  'trembling',
];

export const MOOD_DISCLAIMER = '보호자가 본 것을 모아 보여 주는 참고 정보예요. 진단이 아니에요. 걱정되면 병원에 물어보세요.';

/** 종마다 고를 수 있는 행동 (강아지: 그루밍 안 함 빼고, 고양이: 쉴 때 헐떡임 빼고) */
export function signsFor(species: Species): MoodSign[] {
  const all = [...POSITIVE_SIGNS, ...CONCERN_SIGNS];
  if (species === 'dog') return all.filter((s) => s !== 'undergroom');
  if (species === 'cat') return all.filter((s) => s !== 'panting');
  return all;
}

export const FACE_UNITS: FaceUnit[] = ['ears', 'eyes', 'muzzle', 'whiskers', 'head'];
export const FACE_LABEL: Record<FaceUnit, string> = { ears: '귀', eyes: '눈', muzzle: '입 주변', whiskers: '수염', head: '머리 위치' };
/** 0 · 1 · 2 일 때 모습 (보호자용 쉬운 말) */
export const FACE_HINT: Record<FaceUnit, [string, string, string]> = {
  ears: ['앞을 향해 서 있음', '조금 옆으로 벌어짐', '옆으로 납작하게 벌어짐'],
  eyes: ['동그랗게 뜸', '조금 가늘게 뜸', '찡그리듯 가늘게 감음'],
  muzzle: ['둥글고 편안함', '조금 긴장', '팽팽하게 긴장 (갸름해짐)'],
  whiskers: ['느슨하게 아래로 휨', '조금 곧게 섬', '곧게 펴져 앞으로 뻗음'],
  head: ['어깨선보다 위', '어깨선과 같은 높이', '어깨선 아래로 숙임'],
};
export const FACE_SCORE_LABEL = ['없음', '조금·모르겠음', '뚜렷'] as const;
export const FACE_GUIDE =
  '고양이 찡그림 척도(Feline Grimace Scale)를 보호자용 쉬운 말로 바꾼 체크예요. 깨어 있고 편하게 앉아 있을 때 정면 얼굴을 보고 골라 주세요. 수의사의 평가를 대신하지 않아요.';

export const isFaceScores = (x: unknown): x is FaceScores =>
  typeof x === 'object' &&
  x !== null &&
  FACE_UNITS.every((u) => {
    const v = (x as Record<string, unknown>)[u];
    return v === 0 || v === 1 || v === 2;
  });

/** 표정 체크 5칸을 다 골랐을 때만 저장용 값으로 (하나라도 안 고르면 null: 안 고른 칸을 '없음'으로 보지 않게) */
export function completeFace(f: Partial<FaceScores>): FaceScores | null {
  const out: Partial<FaceScores> = {};
  for (const u of FACE_UNITS) {
    const v = f[u];
    if (v !== 0 && v !== 1 && v !== 2) return null;
    out[u] = v;
  }
  return out as FaceScores;
}

export function faceTotal(f: FaceScores): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const u of FACE_UNITS) {
    total += f[u];
    if (f[u] > 0) count++;
  }
  return { total, count };
}

export interface MoodSignal {
  key: string;
  level: Level;
  icon: string;
  text: string;
  /** 살펴볼 행동 쪽 신호면 true (식사·물 변화와 겹치는지 볼 때 씀) */
  concern: boolean;
}

const quoteFor = (species?: Species) => (s: MoodSign) => `'${moodSignLabel(s, species)}'`;

/** 날짜별로 체크한 행동 모음 (기분·행동 기록만) */
function daySigns(logs: DailyLog[], petId: string): Map<string, Set<MoodSign>> {
  const m = new Map<string, Set<MoodSign>>();
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== 'mood') continue;
    const set = m.get(l.date) ?? new Set<MoodSign>();
    for (const s of l.signs ?? []) set.add(s);
    m.set(l.date, set);
  }
  return m;
}

/** species: 강아지면 '배변 실수'·'많이 짖거나 낑낑' 같은 강아지 말로 (없으면 예전 말 그대로) */
export function moodSignals(logs: DailyLog[], petId: string, now = new Date(), species?: Species): MoodSignal[] {
  const quote = quoteFor(species);
  const days = daySigns(logs, petId);
  const recentKeys = Array.from({ length: MOOD_RECENT_DAYS }, (_, i) => toDateKey(addDays(now, -i)));
  const baseKeys = Array.from({ length: MOOD_BASE_DAYS }, (_, i) => toDateKey(addDays(now, -(MOOD_RECENT_DAYS + i))));
  const recent = recentKeys.filter((k) => days.has(k)).map((k) => days.get(k)!);
  const base = baseKeys.filter((k) => days.has(k)).map((k) => days.get(k)!);
  const hasBase = base.length >= MOOD_MIN_BASE_DAYS;
  const out: MoodSignal[] = [];

  for (const s of CONCERN_SIGNS) {
    const hit = recent.filter((d) => d.has(s)).length;
    if (hit < 2) continue;
    const baseHit = base.filter((d) => d.has(s)).length;
    const usual = hasBase && baseHit / base.length >= 0.5;
    const text = usual
      ? `${quote(s)} 체크가 2주 넘게 이어지고 있어요 (최근 3일 중 ${hit}일)`
      : `최근 3일 중 ${hit}일 ${quote(s)}${hasBase ? `, 평소(2주)엔 체크한 ${base.length}일 중 ${baseHit}일` : ''}`;
    out.push({ key: `mood-${s}`, level: 'watch', icon: pawFor(species), text, concern: true });
  }

  // 오늘 하루에 살펴볼 행동이 여러 개 (위에서 이미 알린 것 말고도)
  const today = days.get(recentKeys[0]);
  const todayConcern = today ? CONCERN_SIGNS.filter((s) => today.has(s)) : [];
  if (todayConcern.length >= 3 && !out.length) {
    out.push({
      key: 'mood-today',
      level: 'watch',
      icon: pawFor(species),
      text: `오늘 살펴볼 행동 ${todayConcern.length}개: ${todayConcern.map((s) => moodSignLabel(s, species)).join(', ')}`,
      concern: true,
    });
  }

  // 평소 자주 있던 좋은 행동이 최근에 없음
  if (hasBase && recent.length >= 2) {
    for (const s of POSITIVE_SIGNS) {
      const baseHit = base.filter((d) => d.has(s)).length;
      if (baseHit / base.length < 0.5) continue;
      if (recent.some((d) => d.has(s))) continue;
      out.push({
        key: `mood-less-${s}`,
        level: 'watch',
        icon: pawFor(species),
        text: `최근 3일 ${quote(s)} 체크가 없어요 (평소엔 체크한 ${base.length}일 중 ${baseHit}일)`,
        concern: true,
      });
    }
  }

  // 표정 체크: 오늘·어제 것 중 가장 최근
  const yesterday = toDateKey(addDays(now, -1));
  const face = logs
    .filter((l) => l.petId === petId && l.kind === 'mood' && l.face && isFaceScores(l.face) && l.date >= yesterday && l.date <= recentKeys[0])
    .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1))[0];
  if (face?.face) {
    const { total, count } = faceTotal(face.face);
    const when = face.date === recentKeys[0] ? '오늘' : '어제';
    if (total >= 4) {
      out.push({ key: 'mood-face', level: 'vet', icon: '😿', text: `${when} 표정 체크: 불편해 보이는 신호가 여러 개예요 (${count}곳). 계속되면 병원에 물어보세요`, concern: true });
    } else if (total > 0) {
      out.push({ key: 'mood-face', level: 'watch', icon: '😺', text: `${when} 표정 체크: 불편해 보이는 신호 ${count}곳, 지켜봐 주세요`, concern: true });
    } else {
      out.push({ key: 'mood-face', level: 'ok', icon: '😺', text: `${when} 표정 체크: 편안해 보여요`, concern: false });
    }
  }
  return out;
}

/** 생활일지 한 줄 요약 */
export function moodDetail(l: DailyLog, species?: Species): string {
  const parts = (l.signs ?? []).map((s) => moodSignLabel(s, species));
  if (l.face && isFaceScores(l.face)) {
    const { count } = faceTotal(l.face);
    parts.push(count ? `표정 체크 ${count}곳 신호` : '표정 체크 편안');
  }
  return parts.join(' · ');
}

/** 병원 요약용: 최근 7일 살펴볼 행동 (날 수 많은 순) */
export function recentConcerns(logs: DailyLog[], petId: string, now = new Date(), days = 7): { sign: MoodSign; days: number }[] {
  const keys = new Set(Array.from({ length: days }, (_, i) => toDateKey(addDays(now, -i))));
  const m = daySigns(logs, petId);
  const counts = new Map<MoodSign, number>();
  for (const [k, set] of m) {
    if (!keys.has(k)) continue;
    for (const s of set) if (CONCERN_SIGNS.includes(s)) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts.entries()].map(([sign, d]) => ({ sign, days: d })).sort((a, b) => b.days - a.days);
}
