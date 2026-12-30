/**
 * 입력 검증 + 저장 데이터 형식 검사
 * - 사용자 입력: 범위/길이 제한 (오입력·과도한 데이터 방지)
 * - 저장 데이터: 로드 시 형식 검사 (손상·변조 데이터로 인한 크래시 방지)
 */
import type {
  DailyLog,
  FeederOverride,
  FeederPlan,
  FeederSlot,
  LabResult,
  Pet,
  Schedule,
  Vaccination,
  VisitRecord,
  WeightEntry,
} from '../types.ts';
import { toDateKey } from '@daro/app-core/logic.ts';
import { isDayScore } from './dayScore.ts';
import { CONCERN_SIGNS, isFaceScores, POSITIVE_SIGNS } from './mood.ts';
import { isSounds } from './sound.ts';
import { BREATH_PER_MIN_RANGE, BREATH_SECONDS } from './breath.ts';
import { isPoopScore } from './poopScore.ts';
import { isLumpFields } from './lump.ts';

const MOOD_SIGNS = [...POSITIVE_SIGNS, ...CONCERN_SIGNS];

export const LIMITS = {
  name: 20,
  short: 50,
  text: 1000,
  weightKg: 150,
  mealG: 5000,
  waterMl: 10000,
  cost: 100_000_000,
  labItems: 40,
  labValue: 1_000_000,
  /** 산책 한 번 (분) */
  walkMin: 600,
} as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

export function isDateKey(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** 사용자 입력 숫자 파싱: 쉼표 허용, 음수/NaN/무한대/지수표기 거부 */
export function parseNumber(input: string): number | null {
  const cleaned = input.replace(/,/g, '').trim();
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

export function validateWeight(kg: number | null): string | null {
  if (kg === null) return '체중을 숫자로 입력해 주세요.';
  if (kg <= 0 || kg > LIMITS.weightKg) return `체중은 0 ~ ${LIMITS.weightKg}kg 사이로 입력해 주세요.`;
  return null;
}

/** 산책 시간 (분, 선택): 비우면 null */
export function validateWalkMin(n: number | null): string | null {
  if (n === null) return null;
  if (n <= 0 || n > LIMITS.walkMin) return `산책 시간은 1 ~ ${LIMITS.walkMin}분 사이로 입력해 주세요.`;
  return null;
}

export function validateAmount(kind: 'meal' | 'water', n: number | null): string | null {
  if (n === null) return null; // 선택 입력
  const max = kind === 'meal' ? LIMITS.mealG : LIMITS.waterMl;
  if (n <= 0 || n > max) return `${kind === 'meal' ? '식사량' : '음수량'}은 0 ~ ${max.toLocaleString()} 사이로 입력해 주세요.`;
  return null;
}

export function validateRequired(label: string, v: string, max: number): string | null {
  const t = v.trim();
  if (!t) return `${label}을(를) 입력해 주세요.`;
  if (t.length > max) return `${label}은(는) ${max}자 이내로 입력해 주세요.`;
  return null;
}

/**
 * 미래 날짜 막기: 진료·검사·접종·체중·생활일지·생일은 '이미 있었던 일'이라 오늘보다 뒤면 오입력.
 * (폰 달력은 오늘까지만 고르게 하지만, 웹에서 키보드로 치면 넘어올 수 있어서 저장할 때 한 번 더 봄)
 * 날짜 키(YYYY-MM-DD)끼리 문자열로 비교 = 이 폰의 '오늘' 기준
 */
export function validateNotFuture(dateKey: string, now: Date = new Date(), kind: 'record' | 'birth' = 'record'): string | null {
  if (!dateKey) return null;
  const today = toDateKey(now);
  if (dateKey <= today) return null;
  return kind === 'birth'
    ? `생일이 오늘(${today})보다 뒤예요. 날짜를 다시 확인해 주세요.`
    : `날짜가 오늘(${today})보다 뒤예요. 앞으로 있을 일은 일정 탭에 넣어 주세요.`;
}

/** 같은 이름 비교용: 앞뒤·중간 공백 무시, 영문 대소문자 무시 */
export const nameKey = (name: string) => name.replace(/\s+/g, '').toLowerCase();

/** 이름이 같은 다른 반려동물 (자기 자신 빼고) */
export function sameNamePets<T extends { id: string; name: string }>(pets: readonly T[], name: string, selfId?: string): T[] {
  const k = nameKey(name);
  if (!k) return [];
  return pets.filter((p) => p.id !== selfId && nameKey(p.name) === k);
}

/**
 * 화면에 보일 반려동물 이름: 이름이 겹치면 '다로 1', '다로 2'처럼 등록 순서 번호를 붙여 구분
 * (같은 이름이 하나뿐이면 이름 그대로)
 */
export function petDisplayName<T extends { id: string; name: string; createdAt: number }>(pets: readonly T[], pet: T): string {
  const same = pets.filter((p) => nameKey(p.name) === nameKey(pet.name));
  if (same.length < 2) return pet.name;
  const order = [...same].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return `${pet.name} ${order.findIndex((p) => p.id === pet.id) + 1}`;
}

/** 체중 오타 의심 기준: 가까운 기록(60일 안) 대비 30% 넘게 다르면 저장 전에 한 번 물어봄 */
export const WEIGHT_JUMP = { ratio: 1.3, withinDays: 60 } as const;

export interface WeightJump {
  prev: WeightEntry;
  /** 새 값 ÷ 가까운 기록 */
  ratio: number;
  /** 6 → 60, 4.5 → 0.45 처럼 소수점 자리 실수로 보이면 true */
  decimalSlip: boolean;
}

/** 같은 반려동물의 날짜가 가장 가까운 기록과 비교해 크게 튀면 알려 줌 (같은 기록·같은 날 덮어쓸 기록은 빼고) */
export function weightJump(entries: readonly WeightEntry[], petId: string, dateKey: string, kg: number, excludeIds: readonly string[] = []): WeightJump | null {
  if (!isDateKey(dateKey) || !(kg > 0)) return null;
  const day = (k: string) => {
    const [y, m, d] = k.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  const t = day(dateKey);
  let best: WeightEntry | null = null;
  let bestGap = Infinity;
  for (const w of entries) {
    if (w.petId !== petId || excludeIds.includes(w.id) || w.date === dateKey || !isDateKey(w.date) || !(w.kg > 0)) continue;
    const gap = Math.abs(day(w.date) - t);
    if (gap <= WEIGHT_JUMP.withinDays && gap < bestGap) {
      best = w;
      bestGap = gap;
    }
  }
  if (!best) return null;
  const ratio = kg / best.kg;
  if (ratio < WEIGHT_JUMP.ratio && ratio > 1 / WEIGHT_JUMP.ratio) return null;
  const slip = (r: number) => Math.abs(r - 10) <= 1.5 || Math.abs(r - 100) <= 15;
  return { prev: best, ratio, decimalSlip: slip(ratio) || slip(1 / ratio) };
}

/** 체중 확인 문구 */
export function weightJumpMessage(j: WeightJump, kg: number): string {
  const pct = Math.round((j.ratio - 1) * 100);
  const change = pct > 0 ? `+${pct}%` : `${pct}%`;
  return (
    `${j.prev.date} 기록 ${j.prev.kg}kg 보다 ${change} 달라요.` +
    (j.decimalSlip ? ' 소수점 자리가 틀렸을 수 있어요.' : '') +
    `\n${kg}kg 이 맞아요?`
  );
}

/** 텍스트 정리: 제어문자 제거 + 앞뒤 공백 제거 + 길이 제한 */
export function cleanText(v: string, max: number = LIMITS.text): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}

/* ───────── 저장 데이터 형식 검사 ───────── */
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (o: Obj, k: string) => typeof o[k] === 'string';
const num = (o: Obj, k: string) => typeof o[k] === 'number' && Number.isFinite(o[k] as number);
const strArr = (o: Obj, k: string) => Array.isArray(o[k]) && (o[k] as unknown[]).every((x) => typeof x === 'string');
const oneOf = (o: Obj, k: string, vals: readonly string[]) => vals.includes(o[k] as string);
const base = (o: Obj) => str(o, 'id') && str(o, 'petId');

export const isPet = (x: unknown): x is Pet =>
  isObj(x) &&
  str(x, 'id') &&
  str(x, 'name') &&
  oneOf(x, 'species', ['dog', 'cat', 'other']) &&
  oneOf(x, 'sex', ['M', 'F', 'U']) &&
  typeof x.neutered === 'boolean' &&
  str(x, 'birthDate') &&
  num(x, 'createdAt') &&
  (x.order === undefined || (num(x, 'order') && (x.order as number) >= 0 && (x.order as number) <= 1000));

export const isVisit = (x: unknown): x is VisitRecord =>
  isObj(x) && base(x) && isDateKey(x.date) && str(x, 'hospital') && str(x, 'reason') && strArr(x, 'photos');

export const isLab = (x: unknown): x is LabResult =>
  isObj(x) &&
  base(x) &&
  isDateKey(x.date) &&
  Array.isArray(x.items) &&
  (x.items as unknown[]).every((i) => isObj(i) && str(i, 'name') && num(i, 'value') && str(i, 'unit')) &&
  (x.photos === undefined || strArr(x, 'photos'));

export const isVaccine = (x: unknown): x is Vaccination =>
  isObj(x) && base(x) && str(x, 'name') && isDateKey(x.date) && (x.nextDate === undefined || isDateKey(x.nextDate));

export const isWeight = (x: unknown): x is WeightEntry =>
  isObj(x) && base(x) && isDateKey(x.date) && num(x, 'kg') && (x.kg as number) > 0;

export const isLog = (x: unknown): x is DailyLog =>
  isObj(x) &&
  base(x) &&
  isDateKey(x.date) &&
  typeof x.time === 'string' &&
  TIME_RE.test(x.time) &&
  oneOf(x, 'kind', ['meal', 'water', 'poop', 'pee', 'vomit', 'note', 'medicine', 'mood', 'sound', 'walk', 'breath', 'lump', 'day']) &&
  (x.kind !== 'lump' || isLumpFields(x)) &&
  (x.poopScore === undefined || isPoopScore(x.poopScore)) &&
  (x.poopScoreUnsure === undefined || typeof x.poopScoreUnsure === 'boolean') &&
  (x.breathPerMin === undefined || (typeof x.breathPerMin === 'number' && Number.isFinite(x.breathPerMin) && x.breathPerMin >= BREATH_PER_MIN_RANGE.min && x.breathPerMin <= BREATH_PER_MIN_RANGE.max)) &&
  (x.breathSec === undefined || (BREATH_SECONDS as readonly unknown[]).includes(x.breathSec)) &&
  (x.breathCount === undefined || (typeof x.breathCount === 'number' && Number.isInteger(x.breathCount) && x.breathCount >= 0 && x.breathCount <= 200)) &&
  (x.breathHard === undefined || typeof x.breathHard === 'boolean') &&
  // 숨 기록은 숫자나 '숨쉬기 힘들어 보임' 중 하나는 있어야 함
  (x.kind !== 'breath' || x.breathPerMin !== undefined || x.breathHard === true) &&
  (x.walkMin === undefined || (typeof x.walkMin === 'number' && Number.isFinite(x.walkMin) && x.walkMin > 0 && x.walkMin <= LIMITS.walkMin)) &&
  (x.pee === undefined || oneOf(x, 'pee', ['normal', 'small', 'strain', 'blood', 'outside'])) &&
  (x.dayScore === undefined || isDayScore(x.dayScore)) &&
  // 하루 점수 기록은 점수가 꼭 있어야 함
  (x.kind !== 'day' || x.dayScore !== undefined) &&
  (x.sounds === undefined || isSounds(x.sounds)) &&
  (x.listenMin === undefined || (typeof x.listenMin === 'number' && Number.isFinite(x.listenMin) && x.listenMin >= 0 && x.listenMin <= 600)) &&
  (x.signs === undefined || (Array.isArray(x.signs) && x.signs.length <= MOOD_SIGNS.length && x.signs.every((v) => (MOOD_SIGNS as unknown[]).includes(v)))) &&
  (x.face === undefined || isFaceScores(x.face)) &&
  (x.dose === undefined || oneOf(x, 'dose', ['given', 'skipped'])) &&
  (x.supplement === undefined || typeof x.supplement === 'boolean') &&
  (x.copiedFrom === undefined || isDateKey(x.copiedFrom)) &&
  strArr(x, 'photos');

const isDays = (v: unknown) =>
  v === undefined ||
  (Array.isArray(v) && v.length >= 1 && v.length <= 7 && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) && new Set(v).size === v.length);

export const isFeederSlot = (x: unknown): x is FeederSlot =>
  isObj(x) &&
  typeof x.time === 'string' &&
  TIME_RE.test(x.time) &&
  typeof x.grams === 'number' &&
  Number.isFinite(x.grams) &&
  x.grams >= 0 &&
  x.grams <= LIMITS.mealG &&
  isDays(x.days) &&
  (x.food === undefined || (typeof x.food === 'string' && x.food.length <= LIMITS.short)) &&
  (x.remind === undefined || typeof x.remind === 'boolean');

export const isFeederOverride = (x: unknown): x is FeederOverride =>
  isObj(x) &&
  str(x, 'id') &&
  isDateKey(x.from) &&
  isDateKey(x.to) &&
  (x.from as string) <= (x.to as string) &&
  typeof x.note === 'string' &&
  x.note.length <= 100 &&
  Array.isArray(x.slots) &&
  x.slots.length <= 12 &&
  x.slots.every(isFeederSlot);

export const isFeeder = (x: unknown): x is FeederPlan =>
  isObj(x) &&
  base(x) &&
  str(x, 'name') &&
  typeof x.food === 'string' &&
  Array.isArray(x.slots) &&
  x.slots.length <= 12 &&
  x.slots.every(isFeederSlot) &&
  (x.overrides === undefined || (Array.isArray(x.overrides) && x.overrides.length <= 50 && x.overrides.every(isFeederOverride))) &&
  typeof x.enabled === 'boolean' &&
  typeof x.generatedUntil === 'string' &&
  !Number.isNaN(Date.parse(x.generatedUntil));

export const isSchedule = (x: unknown): x is Schedule =>
  isObj(x) &&
  base(x) &&
  str(x, 'title') &&
  oneOf(x, 'type', ['vaccine', 'medicine', 'supplement', 'hospital', 'grooming', 'etc']) &&
  str(x, 'dateTime') &&
  !Number.isNaN(new Date(x.dateTime as string).getTime()) &&
  oneOf(x, 'repeat', ['none', 'daily', 'weekly', 'monthly']) &&
  num(x, 'remindBefore') &&
  typeof x.done === 'boolean';
