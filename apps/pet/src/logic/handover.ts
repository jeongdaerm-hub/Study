/**
 * F4 돌봄 인수인계: 여행·출장 때 맡기는 사람에게 줄 기간 한정 체크리스트
 *  - 인수인계는 반려동물 정보(pets)에 함께 저장 → 가족 공유로 맡은 가족 폰에도 같이 보임 (DB 변경 없음)
 *  - 체크는 생활일지 '메모' 기록 1건 (ID 가 인수인계·할 일·날짜로 정해짐 → 두 폰이 동시에 눌러도 하나)
 *    → 주인은 생활일지에서 맡은 사람이 한 일을 그대로 볼 수 있음
 *  - 약은 일정 탭의 투약(F5)을 그대로 씀, 급식은 자동 급식기 계획·예외 일정을 그대로 보여 줌
 */
import { isDoseType } from './doses.ts';
import { addDays, REPEAT_LABEL, toDateKey } from '@daro/app-core/logic.ts';
import type { CareHandover, DailyLog, FeederPlan, FeederSlot, HandoverItem, Pet, Schedule } from '../types.ts';
import { daysLabel, slotsForDay, sortSlots } from './feeder.ts';
import { text } from './emergency.ts';

export const MAX_ITEMS = 20;
export const MAX_DAYS = 60;
export const CARE_PREFIX = '돌봄 체크: ';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);

/** 저장된 인수인계 형식 검사 (옛 버전·손상 데이터면 없는 것으로) */
export function isHandover(x: unknown): x is CareHandover {
  if (!isObj(x)) return false;
  if (typeof x.id !== 'string' || !x.id) return false;
  if (typeof x.from !== 'string' || !DATE_RE.test(x.from) || typeof x.to !== 'string' || !DATE_RE.test(x.to) || x.from > x.to) return false;
  if (typeof x.caregiver !== 'string' || typeof x.notes !== 'string' || typeof x.createdAt !== 'number') return false;
  if (x.endedAt !== undefined && typeof x.endedAt !== 'number') return false;
  if (!Array.isArray(x.items) || x.items.length > MAX_ITEMS) return false;
  return x.items.every(
    (i) => isObj(i) && typeof i.id === 'string' && !!i.id && typeof i.label === 'string' && (i.time === undefined || (typeof i.time === 'string' && TIME_RE.test(i.time))),
  );
}

/** 반려동물의 인수인계 (형식이 맞을 때만) */
export const handoverOf = (pet: Pick<Pet, 'handover'> | undefined): CareHandover | undefined =>
  pet && isHandover(pet.handover) ? pet.handover : undefined;

export type HandoverState = 'upcoming' | 'active' | 'ended';
export function handoverState(h: CareHandover, todayKey: string): HandoverState {
  if (h.endedAt || h.to < todayKey) return 'ended';
  return h.from > todayKey ? 'upcoming' : 'active';
}

const keyToDate = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** 기간의 날짜 목록 (최대 60일) */
export function handoverDays(h: Pick<CareHandover, 'from' | 'to'>): string[] {
  const out: string[] = [];
  let d = keyToDate(h.from);
  while (out.length < MAX_DAYS) {
    const k = toDateKey(d);
    if (k > h.to) break;
    out.push(k);
    d = addDays(d, 1);
  }
  return out;
}

/** 기간 일수 (끝나는 날 포함) */
export const dayCount = (from: string, to: string) => Math.round((keyToDate(to).getTime() - keyToDate(from).getTime()) / 86_400_000) + 1;

/** '12/20' 또는 '12/20~12/23' */
export const periodLabel = (h: Pick<CareHandover, 'from' | 'to'>) => {
  const f = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
  return h.from === h.to ? f(h.from) : `${f(h.from)}~${f(h.to)}`;
};

/** 할 일 순서: 시간 있는 것 먼저(시간순), 시간 없는 것은 적은 순서대로 */
export const sortItems = (items: HandoverItem[]) =>
  items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => (a.x.time && b.x.time ? a.x.time.localeCompare(b.x.time) : a.x.time ? -1 : b.x.time ? 1 : a.i - b.i))
    .map((y) => y.x);

/** 체크 기록 ID: 같은 날 같은 할 일은 하나 */
export const careLogId = (handoverId: string, itemId: string, dateKey: string) => `care-${handoverId}-${itemId}-${dateKey}`;

/** 체크 1건 → 생활일지 메모 기록 */
export function careLog(petId: string, h: CareHandover, item: HandoverItem, dateKey: string, now: Date): DailyLog {
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = dateKey === toDateKey(now) ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : item.time ?? '12:00';
  return {
    id: careLogId(h.id, item.id, dateKey),
    petId,
    date: dateKey,
    time,
    kind: 'note',
    memo: `${CARE_PREFIX}${item.label}${h.caregiver ? ` (${h.caregiver})` : ''}`,
    photos: [],
    careItem: `${h.id}:${item.id}`,
  };
}

export interface DayProgress {
  done: Set<string>;
  count: number;
  total: number;
}

/** 그날 체크한 할 일 */
export function dayProgress(h: CareHandover, logs: readonly DailyLog[], petId: string, dateKey: string): DayProgress {
  const ids = new Map(h.items.map((i) => [careLogId(h.id, i.id, dateKey), i.id]));
  const done = new Set<string>();
  for (const l of logs) {
    const itemId = l.petId === petId && l.date === dateKey ? ids.get(l.id) : undefined;
    if (itemId) done.add(itemId);
  }
  return { done, count: done.size, total: h.items.length };
}

/** 추천 할 일: 급식기 있으면 밥 대신 급식기 확인, 종에 따라 화장실/산책 */
export function suggestItems(pet: Pick<Pet, 'species'>, hasFeeder: boolean, makeId: () => string): HandoverItem[] {
  const out: HandoverItem[] = [];
  if (hasFeeder) out.push({ id: makeId(), label: '자동 급식기 사료 남은 양 확인' });
  else {
    out.push({ id: makeId(), label: '아침 밥 주기', time: '08:00' });
    out.push({ id: makeId(), label: '저녁 밥 주기', time: '19:00' });
  }
  out.push({ id: makeId(), label: '물 갈아 주기' });
  if (pet.species === 'cat') out.push({ id: makeId(), label: '화장실 치우기' });
  if (pet.species === 'dog') out.push({ id: makeId(), label: '산책·배변 챙기기' });
  out.push({ id: makeId(), label: '배변 상태·컨디션 보기' });
  return out;
}

/** 인수인계 기간에 해당하는 투약 일정 (반복 중이거나 기간 안에 예정된 것) */
export function medicinesFor(schedules: readonly Schedule[], petId: string, h: Pick<CareHandover, 'from' | 'to'>): Schedule[] {
  return schedules
    .filter((s) => {
      if (s.petId !== petId || !isDoseType(s.type)) return false;
      const d = toDateKey(new Date(s.dateTime));
      if (s.repeat !== 'none') return d <= h.to;
      return !s.done && d >= h.from && d <= h.to;
    })
    .sort((a, b) => timeOf(a.dateTime).localeCompare(timeOf(b.dateTime)));
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const timeOf = (iso: string) => {
  const d = new Date(iso);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** 투약 한 줄: '08:00 심장약 (매일)' */
export function medicineLine(s: Schedule): string {
  const when = s.repeat === 'none' ? `${Number(toDateKey(new Date(s.dateTime)).slice(5, 7))}/${Number(toDateKey(new Date(s.dateTime)).slice(8, 10))} ` : '';
  const memo = text(s.memo);
  return `${when}${timeOf(s.dateTime)} ${text(s.title)} (${REPEAT_LABEL[s.repeat] ?? ''})${memo ? ` · ${memo}` : ''}`;
}

/** 급식 한 줄: '08:00 30g 습식 — 직접 줘요' */
export function slotLine(x: FeederSlot, withDays = false): string {
  const food = x.food ? ` ${x.food}` : '';
  const days = withDays && x.days && x.days.length < 7 ? ` (${daysLabel(x.days)})` : '';
  return `${x.time} ${x.grams}g${food}${days}${x.remind ? ' — 직접 줘요' : ''}`;
}

/** 그날의 자동 급식 (켜진 급식기만) */
export function feedingFor(feeders: readonly FeederPlan[], petId: string, dateKey: string) {
  return feeders
    .filter((p) => p.petId === petId && p.enabled)
    .map((p) => {
      const { slots, override } = slotsForDay(p, dateKey);
      return { plan: p, slots, override };
    });
}

/** 기간 동안의 급식기 안내 글 (평소 + 기간에 겹치는 예외) */
function feederLines(feeders: readonly FeederPlan[], petId: string, h: Pick<CareHandover, 'from' | 'to'>): string[] {
  const out: string[] = [];
  for (const p of feeders) {
    if (p.petId !== petId || !p.enabled) continue;
    const name = text(p.name) || '급식기';
    const usual = sortSlots(p.slots).map((x) => slotLine(x, true));
    out.push(`- ${name}: ${usual.length ? usual.join(', ') : '평소 급식 없음'}`);
    for (const o of (p.overrides ?? []).filter((o) => o.from <= h.to && o.to >= h.from).sort((a, b) => a.from.localeCompare(b.from))) {
      const slots = sortSlots(o.slots).map((x) => slotLine(x));
      out.push(`  · ${periodLabel(o)} 예외${o.note ? `(${text(o.note)})` : ''}: ${slots.length ? slots.join(', ') : '급식 없음'}`);
    }
  }
  if (out.length) out.push('  (급식기가 주는 건 따로 안 줘도 돼요. "직접 줘요"만 챙겨 주세요)');
  return out;
}

/** 맡는 사람에게 보낼 인수인계 글 (카톡 붙여 넣기용) */
export function handoverText(pet: Pet, h: CareHandover, ctx: { schedules: readonly Schedule[]; feeders: readonly FeederPlan[] }): string {
  const lines: string[] = [];
  lines.push(`🧳 ${pet.name} 돌봄 부탁 (${periodLabel(h)}, ${dayCount(h.from, h.to)}일)`);
  if (text(h.caregiver)) lines.push(`맡아 주는 분: ${text(h.caregiver)}`);
  lines.push('', '✅ 매일 할 일');
  for (const i of sortItems(h.items)) lines.push(`- ${i.time ? `${i.time} ` : ''}${i.label}`);
  const meds = medicinesFor(ctx.schedules, pet.id, h);
  if (meds.length) {
    lines.push('', meds.some((m) => m.type === 'supplement') ? '💊 약·영양제' : '💊 약');
    for (const m of meds) lines.push(`- ${medicineLine(m)}`);
  }
  const feed = feederLines(ctx.feeders, pet.id, h);
  if (feed.length) lines.push('', '🍚 자동 급식기', ...feed);
  if (text(h.notes)) lines.push('', '📝 부탁할 점', text(h.notes));
  const emergency = [
    text(pet.allergies) && `알러지: ${text(pet.allergies)}`,
    text(pet.conditions) && `지병·주의: ${text(pet.conditions)}`,
    (text(pet.vetName) || text(pet.vetPhone)) && `병원: ${[text(pet.vetName), text(pet.vetPhone)].filter(Boolean).join(' ')}`,
  ].filter(Boolean) as string[];
  if (emergency.length) lines.push('', '🚑 응급할 때', ...emergency);
  lines.push('', '— 다로펫에서 보냄');
  return lines.join('\n');
}

/** 홈 화면 한 줄 */
export function homeLine(h: CareHandover, logs: readonly DailyLog[], petId: string, todayKey: string): string | undefined {
  const st = handoverState(h, todayKey);
  if (st === 'ended') return undefined;
  const who = text(h.caregiver) ? ` · ${text(h.caregiver)}` : '';
  if (st === 'upcoming') return `${periodLabel(h)} 돌봄 맡김 예정${who}`;
  const p = dayProgress(h, logs, petId, todayKey);
  return `돌봄 중 (${periodLabel(h)})${who} · 오늘 ${p.count}/${p.total} 완료`;
}

/** 저장 전 확인: 문제 있으면 문구 */
export function checkHandover(h: Pick<CareHandover, 'from' | 'to' | 'items'>): string | null {
  if (!DATE_RE.test(h.from) || !DATE_RE.test(h.to)) return '기간을 골라 주세요.';
  if (h.from > h.to) return '시작일이 끝나는 날보다 늦어요.';
  if (dayCount(h.from, h.to) > MAX_DAYS) return `기간은 ${MAX_DAYS}일까지 정할 수 있어요.`;
  if (h.items.length === 0) return '매일 할 일을 하나 이상 적어 주세요.';
  if (h.items.length > MAX_ITEMS) return `할 일은 ${MAX_ITEMS}개까지 적을 수 있어요.`;
  if (h.items.some((i) => !i.label.trim())) return '비어 있는 할 일이 있어요. 적거나 지워 주세요.';
  if (h.items.some((i) => i.time !== undefined && !TIME_RE.test(i.time))) return '할 일 시간을 확인해 주세요.';
  return null;
}
