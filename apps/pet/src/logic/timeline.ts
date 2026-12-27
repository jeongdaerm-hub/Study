/**
 * F7 생애주기 타임라인: 이미 있는 기록에서 '그날'들을 뽑아 시간순으로
 *  - 태어난 날 · 생일 · 생애 단계가 바뀐 날 · 다로펫에 처음 등록한 날
 *  - 접종은 이름별 첫 접종만, 진료는 수술·응급만 (매번 다 넣으면 길어져서)
 *  - 체중은 첫 기록 + 앞선 표시보다 10% 넘게 달라진 때 + 가장 최근
 *  - 사진은 생활일지 사진 (날짜별로 묶음, 누르면 크게). 영수증·검사지 사진은 넣지 않음
 *  - '1년 전 오늘': 지난해들의 같은 월·일 사건
 *  - 읽기만 함 (DB 변경 없음)
 *  - 종류별로 골라 보기: '⭐ 중요한 날'(위 목록, 처음 열면 이것) + 생활일지 종류(배변·구토 등)를 날짜 상관없이 모아 봄
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, LogKind, Pet, PetDb, Species } from '../types.ts';
import { LOG_EMOJI, LOG_LABEL, logEmoji } from '../labels.ts';
import { isAbnormalLog, logDetail, logIcon, logLabel } from './logDetail.ts';
import { costCategory } from './costBook.ts';
import { isParasitePrevention } from './health.ts';
import { stageChanges } from './lifeStage.ts';
import { text } from './emergency.ts';

export type MomentKind = 'birth' | 'birthday' | 'stage' | 'joined' | 'vaccine' | 'visit' | 'weight' | 'photo' | 'log';

export interface Moment {
  key: string;
  date: string;
  kind: MomentKind;
  icon: string;
  title: string;
  sub?: string;
  /** 그날 사진 전부 (화면에는 MAX_PHOTOS_PER_DAY장까지 작게, 누르면 전부 크게) */
  photos?: string[];
  /** 생활일지 기록일 때: 시간('09:30')과 이상 여부(빨간 글씨) */
  time?: string;
  alert?: boolean;
}

export interface TimelineYear {
  year: string;
  moments: Moment[];
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const isKey = (k: unknown): k is string => typeof k === 'string' && DATE_RE.test(k);
export const WEIGHT_STEP = 0.1;
export const MAX_PHOTOS_PER_DAY = 4;

/** 타임라인 (최근 것 먼저) */
export function buildTimeline(pet: Pet, db: Pick<PetDb, 'vaccines' | 'visits' | 'weights' | 'logs'>, today = new Date()): Moment[] {
  const todayKey = toDateKey(today);
  const out: Moment[] = [];
  const add = (m: Moment) => {
    if (isKey(m.date) && m.date <= todayKey) out.push(m);
  };
  const mine = <T extends { petId: string }>(l: T[]) => l.filter((x) => x.petId === pet.id);

  // 태어난 날 · 생일
  if (isKey(pet.birthDate) && pet.birthDate <= todayKey) {
    add({ key: 'birth', date: pet.birthDate, kind: 'birth', icon: '🐣', title: `${pet.name} 태어난 날` });
    const [y, m, d] = pet.birthDate.split('-').map(Number);
    for (let n = 1; n <= 40; n++) {
      // 2/29 생일은 평년엔 2/28
      const dt = new Date(y + n, m - 1, d);
      if (dt.getMonth() !== m - 1) dt.setDate(0);
      const k = toDateKey(dt);
      if (k > todayKey) break;
      add({ key: `bday-${n}`, date: k, kind: 'birthday', icon: '🎂', title: `${n}살 생일` });
    }
    for (const s of stageChanges(pet.species, pet.birthDate)) add({ key: `stage-${s.label}`, date: s.dateKey, kind: 'stage', icon: '🌱', title: `${s.label}이 됐어요` });
  }

  // 다로펫 첫 등록
  if (typeof pet.createdAt === 'number' && pet.createdAt > 0) {
    add({ key: 'joined', date: toDateKey(new Date(pet.createdAt)), kind: 'joined', icon: '📱', title: '다로펫에 함께 기록 시작' });
  }

  // 이름별 첫 접종 (구충·예방약은 매달이라 빼고)
  const firstShot = new Map<string, { date: string; name: string; id: string }>();
  for (const v of mine(db.vaccines)) {
    if (!isKey(v.date) || isParasitePrevention(v.name)) continue;
    const name = text(v.name);
    const key = name.toLowerCase();
    if (!name) continue;
    const prev = firstShot.get(key);
    if (!prev || v.date < prev.date) firstShot.set(key, { date: v.date, name, id: v.id });
  }
  for (const f of firstShot.values()) add({ key: `vac-${f.id}`, date: f.date, kind: 'vaccine', icon: '💉', title: `첫 ${f.name}` });

  // 수술·응급 진료
  for (const v of mine(db.visits)) {
    const c = costCategory(v);
    if (c !== 'surgery' && c !== 'emergency') continue;
    add({ key: `visit-${v.id}`, date: v.date, kind: 'visit', icon: c === 'surgery' ? '🏥' : '🚑', title: text(v.reason) || (c === 'surgery' ? '수술' : '응급 진료'), sub: text(v.hospital) || undefined });
  }

  // 체중: 첫 기록, 10% 넘게 달라진 때, 가장 최근
  const ws = mine(db.weights)
    .filter((w) => isKey(w.date) && typeof w.kg === 'number' && w.kg > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (ws.length) {
    let mark = ws[0];
    add({ key: `w-${mark.id}`, date: mark.date, kind: 'weight', icon: '⚖️', title: `첫 체중 ${mark.kg}kg` });
    for (const w of ws.slice(1)) {
      const diff = (w.kg - mark.kg) / mark.kg;
      if (Math.abs(diff) >= WEIGHT_STEP) {
        add({ key: `w-${w.id}`, date: w.date, kind: 'weight', icon: '⚖️', title: `체중 ${mark.kg}kg → ${w.kg}kg`, sub: `${diff > 0 ? '+' : ''}${Math.round(diff * 100)}%` });
        mark = w;
      }
    }
    const last = ws[ws.length - 1];
    if (last.id !== mark.id && last.id !== ws[0].id) add({ key: `w-${last.id}`, date: last.date, kind: 'weight', icon: '⚖️', title: `최근 체중 ${last.kg}kg` });
  }

  // 생활일지 사진: 날짜별로 묶음
  const byDay = new Map<string, string[]>();
  for (const l of mine(db.logs)) {
    // 혹 사진은 추억이 아니라 진료용이라 '중요한 날'에 넣지 않음 (혹 칩·혹 지도에서 봄)
    if (l.kind === 'lump') continue;
    if (!isKey(l.date) || !Array.isArray(l.photos)) continue;
    const ps = l.photos.filter((p) => typeof p === 'string' && p);
    if (!ps.length) continue;
    byDay.set(l.date, [...(byDay.get(l.date) ?? []), ...ps]);
  }
  for (const [date, photos] of byDay) {
    add({ key: `photo-${date}`, date, kind: 'photo', icon: '📷', title: photos.length > 1 ? `사진 ${photos.length}장` : '사진', photos });
  }

  const rank: Record<MomentKind, number> = { birth: 0, birthday: 1, stage: 2, joined: 3, vaccine: 4, visit: 5, weight: 6, photo: 7, log: 8 };
  return out.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : rank[a.kind] - rank[b.kind]));
}

/** 연도별 묶기 */
export function groupByYear(moments: Moment[]): TimelineYear[] {
  const out: TimelineYear[] = [];
  for (const m of moments) {
    const y = m.date.slice(0, 4);
    const last = out[out.length - 1];
    if (last && last.year === y) last.moments.push(m);
    else out.push({ year: y, moments: [m] });
  }
  return out;
}

export interface OnThisDay {
  yearsAgo: number;
  moment: Moment;
}

/** N년 전 오늘 (같은 월·일, 지난해들). 생일은 매년 같아서 빼고 (생일은 따로 보임) */
export function onThisDay(moments: Moment[], today = new Date()): OnThisDay[] {
  const todayKey = toDateKey(today);
  const md = todayKey.slice(5);
  const y = Number(todayKey.slice(0, 4));
  return moments
    .filter((m) => m.date.slice(5) === md && m.date < todayKey && m.kind !== 'birthday')
    .map((m) => ({ yearsAgo: y - Number(m.date.slice(0, 4)), moment: m }))
    .filter((x) => x.yearsAgo >= 1)
    .sort((a, b) => a.yearsAgo - b.yearsAgo);
}

/** 홈 한 줄: '📅 1년 전 오늘: 첫 종합백신' (없으면 undefined) */
export function onThisDayLine(list: OnThisDay[]): string | undefined {
  const first = list[0];
  if (!first) return undefined;
  const more = list.length > 1 ? ` 외 ${list.length - 1}개` : '';
  return `${first.yearsAgo}년 전 오늘: ${first.moment.title}${more}`;
}

/** 날짜 표시: 올해면 '3/5', 아니면 '2025-03-05' 대신 '3/5' (연도 머리글 아래라) */
export const dayLabel = (k: string) => {
  const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
  return `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
};

/* ---------- 종류별로 골라 보기 ---------- */

/** 'key' = 중요한 날(원래 타임라인), 나머지는 생활일지 종류 */
export type TimelineFilter = 'key' | LogKind;

/** 칩 순서: 많이 찾는 배변·구토를 앞에 */
export const FILTER_ORDER: TimelineFilter[] = ['key', 'poop', 'vomit', 'pee', 'walk', 'meal', 'water', 'medicine', 'mood', 'sound', 'breath', 'lump', 'note'];

/** 이 아이에게 보여 줄 칩: 산책은 강아지만 (다른 종도 산책 기록이 있으면 보임), 혹은 적은 아이만 */
export function filterOrderFor(species: Species | undefined, hasWalk = false, hasLump = false): TimelineFilter[] {
  return FILTER_ORDER.filter((f) => (f !== 'walk' || species === 'dog' || hasWalk) && (f !== 'lump' || hasLump));
}
export const DEFAULT_FILTERS: TimelineFilter[] = ['key'];

export function filterLabel(f: TimelineFilter, species?: Species): string {
  if (f === 'key') return '⭐ 중요한 날';
  if (f === 'medicine') return `${LOG_EMOJI.medicine} 투약·영양제`;
  return `${logEmoji(f, species)} ${LOG_LABEL[f]}`;
}

/**
 * 칩 누르기: 처음(중요한 날만)에서 다른 칩을 누르면 그 종류만,
 * 그다음부터는 켜고 끄기(여러 개 같이 보기). 다 끄면 처음으로.
 */
export function toggleFilter(current: TimelineFilter[], f: TimelineFilter): TimelineFilter[] {
  const isDefault = current.length === 1 && current[0] === 'key';
  if (isDefault) return f === 'key' ? current : [f];
  const next = current.includes(f) ? current.filter((x) => x !== f) : [...current, f];
  if (!next.length) return [...DEFAULT_FILTERS];
  return FILTER_ORDER.filter((x) => next.includes(x));
}


const timeOf = (l: DailyLog) => (typeof l.time === 'string' ? l.time : '');

/** 생활일지 기록을 타임라인 한 줄로 (날짜 상관없이, 고른 종류만) */
export function logMoments(petId: string, logs: DailyLog[], kinds: LogKind[], today = new Date(), species?: Species): Moment[] {
  if (!kinds.length) return [];
  const todayKey = toDateKey(today);
  return logs
    .filter((l) => l.petId === petId && kinds.includes(l.kind) && isKey(l.date) && l.date <= todayKey)
    .map((l) => {
      const d = logDetail(l, species);
      const memo = typeof l.memo === 'string' ? l.memo.trim() : '';
      const photos = Array.isArray(l.photos) ? l.photos.filter((p) => typeof p === 'string' && p) : [];
      return {
        key: `log-${l.id}`,
        date: l.date,
        kind: 'log' as const,
        icon: LOG_EMOJI[l.kind] ? logIcon(l, species) : '📝',
        title: `${logLabel(l)}${d ? ` · ${d}` : ''}`,
        sub: memo || undefined,
        photos: photos.length ? photos : undefined,
        time: timeOf(l),
        alert: isAbnormalLog(l),
      };
    });
}

/** 고른 칩대로 모은 타임라인 (최근 것 먼저, 같은 날은 중요한 날 먼저, 기록은 늦은 시간 먼저) */
export function filteredTimeline(
  pet: Pet,
  db: Pick<PetDb, 'vaccines' | 'visits' | 'weights' | 'logs'>,
  filters: TimelineFilter[],
  today = new Date(),
  key: Moment[] = filters.includes('key') ? buildTimeline(pet, db, today) : [],
): Moment[] {
  const kinds = filters.filter((f): f is LogKind => f !== 'key');
  const all = [...(filters.includes('key') ? key : []), ...logMoments(pet.id, db.logs, kinds, today, pet.species)];
  const rank = (m: Moment) => (m.kind === 'log' ? 1 : 0);
  return all.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.kind === 'log' && b.kind === 'log' && a.time !== b.time) return (a.time ?? '') < (b.time ?? '') ? 1 : -1;
    return 0;
  });
}

export interface KindStats {
  kind: LogKind;
  week: number;
  month: number;
  total: number;
  /** 마지막 기록 날짜 */
  last?: string;
}

/** 종류별 횟수: 최근 7일(오늘 포함) · 30일 · 전체, 마지막 날 */
export function kindStats(petId: string, logs: DailyLog[], kind: LogKind, today = new Date()): KindStats {
  const todayKey = toDateKey(today);
  const weekFrom = toDateKey(addDays(today, -6));
  const monthFrom = toDateKey(addDays(today, -29));
  const st: KindStats = { kind, week: 0, month: 0, total: 0 };
  for (const l of logs) {
    if (l.petId !== petId || l.kind !== kind || !isKey(l.date) || l.date > todayKey) continue;
    st.total++;
    if (l.date >= monthFrom) st.month++;
    if (l.date >= weekFrom) st.week++;
    if (!st.last || l.date > st.last) st.last = l.date;
  }
  return st;
}

/** '최근 7일 1번 · 30일 3번 · 전체 12번 · 마지막 12/20(토)' (없으면 '아직 기록이 없어요') */
export function kindStatsLine(st: KindStats): string {
  if (!st.total) return '아직 기록이 없어요';
  return [`최근 7일 ${st.week}번`, `30일 ${st.month}번`, `전체 ${st.total}번`, st.last ? `마지막 ${dayLabel(st.last)}` : ''].filter(Boolean).join(' · ');
}
