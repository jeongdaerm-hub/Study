/**
 * 혹 지도 (02팀 아이디어 12-27 3번, 대표 선택) — 혹 자리·크기를 적어 두고 병원에 보여 줄 때를 알려 줌
 *  - 진단하지 않음: 병명·양성/악성 추측 없이 '병원에서 봐달라고 해요'까지만
 *  - 카드가 없다고 괜찮다는 뜻이 되지 않게: 병원에 안 보여 준 혹은 작아도 항상 '병원에 한번 보여 주세요'로 남음. '양호'라고 쓰지 않음
 *  - 저장: 생활일지 kind 'lump' 한 줄씩 (숨 세기와 같은 방식. 서버 표·함수를 안 바꿈)
 *  - AI 로 보내지 않음 (ai/facts.ts 에서 뺌)
 *
 * 기준과 출처 (2026-12-27 원문 확인. 자세히: docs/lump-map.md)
 *  - 1cm(완두콩 크기) '이고' 한 달 → 세포 검사 대상 (Ettinger, Today's Veterinary Practice 2017 'See Something, Do Something')
 *  - 1cm 보다 작은 혹도 검사 없이 1cm 를 넘게 두지 않기 · 커지거나, 모습이 달라지거나, 불편해하면 크기와 상관없이 진료 (같은 글)
 *  - 새 혹은 모두 병원에 보여 주기 · 피·진물·통증·빠른 변화는 연락 (PDSA)
 *  - 젖꼭지 근처 혹은 미루지 않기 (Cornell Feline Health Center) · 커졌다 작아졌다 해도 덜 중요한 게 아님 (Illinois 수의대)
 *  - 고양이 주사 자리: 3개월 넘게 남음 · 2cm 초과 · 한 달 뒤에도 커짐 (ABCD 지침, JFMS 2015)
 *  - 앱이 정한 값(출처 없음, 03-01 확인 필요): '커졌다' = 2mm 이상(어림이 섞이면 5mm 이상), 한 달 = 30일, 석 달 = 90일, 다시 재기 = 14일
 */
import type { DailyLog, LumpSign, LumpView, Pet, Species } from '../types.ts';
import type { Level } from './logs.ts';
import { logTime } from './pee.ts';
import { onBody, placeLabel } from './bodyMap.ts';

export const LUMP_MM = { min: 1, max: 500 } as const;
export const PEA_MM = 10;
export const MONTH_DAYS = 30;
export const SHOT_DAYS = 90;
export const GROW_MM = 2;
export const GROW_ROUGH_MM = 5;
export const REMEASURE_DAYS = 14;

/** 바로 연락할 변화를 앞에 */
export const LUMP_SIGNS: LumpSign[] = ['fast', 'open', 'pain', 'look', 'bother', 'updown'];
const URGENT_SIGNS: LumpSign[] = ['fast', 'open', 'pain'];
export const LUMP_SIGN_LABEL: Record<LumpSign, string> = {
  fast: '며칠 새 부쩍 커졌어요',
  open: '피·진물이 나거나 짓물렀어요',
  pain: '만지면 아파해요',
  look: '색·모양·단단함이 달라졌어요',
  bother: '자꾸 핥거나 긁어요·움직이기 불편해해요',
  updown: '커졌다 작아졌다 해요',
};

export const LUMP_SIZE_PRESETS = [
  { mm: 5, label: '쌀알 (약 0.5cm)' },
  { mm: 10, label: '완두콩 (약 1cm)' },
  { mm: 20, label: '포도알 (약 2cm)' },
  { mm: 40, label: '탁구공 (약 4cm)' },
] as const;

/* ───────── 화면 문구 (03-01 의료 문구 · 01 화면 확인용으로 한곳에) ───────── */
export const LUMP_TEXT = {
  show: '병원에서 봐달라고 해요.',
  urgent: '기다리지 말고 오늘 병원에 연락해 보세요.',
  unseen: '아직 병원에 안 보여 준 혹이에요. 작아도 새로 생긴 혹은 병원에 한번 보여 주세요.',
  unseenMonth: '한 달 넘게 있는 혹이에요. 작아도 병원에 한번 보여 주세요.',
  seen: '병원에 보여 준 혹이에요. 그 뒤에 커지거나 달라지면 다시 알려 드려요.',
  gone: '없어졌다고 적은 혹이에요. 다시 만져지면 이어서 적고 병원에 보여 주세요.',
  month1cm: '1cm(완두콩 크기) 이상인 혹이 한 달 넘게 있어요.',
  over1cm: '1cm(완두콩 크기)보다 커요. 한 달을 기다리지 말고 보여 주세요.',
  monthNoSize: '한 달 넘게 있는데 크기를 아직 몰라요.',
  nipple: '젖꼭지 근처 혹은 작아도 미루지 않는 게 좋아요.',
  shot: '주사 맞은 자리의 혹이 석 달 넘게 있어요.',
  emergency: '숨쉬기 힘들어하거나, 얼굴·목이 갑자기 붓거나, 쓰러지거나, 피가 안 멈추면 적지 말고 바로 동물병원(밤이면 24시 병원)에 연락하세요.',
  disclaimer: '혹이 무엇인지는 겉으로 보거나 만져서는 알 수 없어요. 이 화면은 진단이 아니라 기록이고, 알림이 없어도 괜찮다는 뜻이 아니에요.',
  howTo: '자로 가장 긴 쪽을 재 주세요. 누르거나 짜지 마세요.',
  noAi: '혹 기록과 사진은 AI에 보내지 않아요. 혹은 건강수첩 → 혹 지도에서 확인해 주세요.',
} as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;
const dayNo = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))) / DAY;
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 저장 형식 검사 (validate.isLog 가 씀). 나중에 변화 종류가 늘어도 기록을 버리지 않게 lumpSigns 는 글자 배열이면 받음 */
export function isLumpFields(x: Record<string, unknown>): boolean {
  const unit = (v: unknown) => typeof v === 'number' && v >= 0 && v <= 1;
  const flag = (v: unknown) => v === undefined || typeof v === 'boolean';
  return (
    typeof x.lumpId === 'string' &&
    x.lumpId.length > 0 &&
    x.lumpId.length <= 64 &&
    (x.lumpView === 'left' || x.lumpView === 'right' || x.lumpView === 'belly') &&
    unit(x.lumpX) &&
    unit(x.lumpY) &&
    (x.lumpMm === undefined || (typeof x.lumpMm === 'number' && x.lumpMm >= LUMP_MM.min && x.lumpMm <= LUMP_MM.max)) &&
    (x.lumpSince === undefined || (typeof x.lumpSince === 'string' && DATE_RE.test(x.lumpSince))) &&
    (x.lumpSigns === undefined || (Array.isArray(x.lumpSigns) && x.lumpSigns.length <= 20 && x.lumpSigns.every((v) => typeof v === 'string'))) &&
    [x.lumpRough, x.lumpNipple, x.lumpShot, x.lumpVet, x.lumpGone].every(flag)
  );
}

export const signsOf = (l: Pick<DailyLog, 'lumpSigns'>): LumpSign[] => LUMP_SIGNS.filter((s) => l.lumpSigns?.includes(s));

/** 12 → '1.2cm' */
export const cmText = (mm: number): string => `${Math.round(mm) / 10}cm`;
export const sizeText = (l: Pick<DailyLog, 'lumpMm' | 'lumpRough'>): string => (l.lumpMm ? `${l.lumpRough ? '약 ' : ''}${cmText(l.lumpMm)}` : '');

/** 크기 입력 (cm, 선택): 비우면 mm 없음 */
export function parseLumpCm(input: string): { mm?: number; error?: string } {
  const t = input.trim().replace(',', '.').replace(/\s*cm$/i, '');
  if (!t) return {};
  const mm = /^\d{1,3}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 10) : NaN;
  if (!(mm >= LUMP_MM.min && mm <= LUMP_MM.max)) return { error: `크기는 ${LUMP_MM.min / 10} ~ ${LUMP_MM.max / 10}cm 사이 숫자로 입력해 주세요.` };
  return { mm };
}

export interface Lump {
  id: string;
  /** 처음 적은 순서대로 1번, 2번… (지도 숫자와 같음) */
  no: number;
  /** 오래된 것 먼저 */
  records: DailyLog[];
  /** 자리는 가장 최근 기록을 따름 */
  view: LumpView;
  x: number;
  y: number;
  place: string;
  /** 처음 발견한 날 (적은 것 중 가장 이른 날) */
  since: string;
}

/** 이 아이의 혹 목록 (같은 lumpId 끼리 묶음) */
export function lumpsOf(logs: readonly DailyLog[], pet: Pick<Pet, 'id' | 'species'>): Lump[] {
  const by = new Map<string, DailyLog[]>();
  for (const l of logs) {
    if (l.petId !== pet.id || l.kind !== 'lump' || !isLumpFields(l as unknown as Record<string, unknown>)) continue;
    by.set(l.lumpId!, [...(by.get(l.lumpId!) ?? []), l]);
  }
  const order = (a: DailyLog, b: DailyLog) => logTime(a) - logTime(b) || (a.id < b.id ? -1 : 1);
  return [...by.entries()]
    .map(([id, list]) => ({ id, records: list.sort(order) }))
    .sort((a, b) => order(a.records[0], b.records[0]))
    .map(({ id, records }, i) => {
      const last = records[records.length - 1];
      return {
        id,
        no: i + 1,
        records,
        view: last.lumpView!,
        x: last.lumpX!,
        y: last.lumpY!,
        place: placeLabel(pet.species, last.lumpView!, last.lumpX!, last.lumpY!),
        since: records.flatMap((r) => [r.date, r.lumpSince ?? r.date]).sort()[0],
      };
    });
}

/**
 * 혹 자체의 정보(처음 발견한 날·젖꼭지 근처·주사 자리)를 고치면 같은 혹의 다른 기록도 맞춤 → 바꿀 기록만 돌려줌
 * (기록마다 따로 남으면 잘못 적은 날짜·체크를 고쳐도 알림이 그대로 남음)
 */
export function syncLumpInfo(lump: Lump, exceptId: string, info: { since: string; nipple: boolean; shot: boolean }): DailyLog[] {
  return lump.records.flatMap((r) => {
    if (r.id === exceptId) return [];
    const since = info.since > r.date ? r.date : info.since;
    if ((r.lumpSince ?? r.date) === since && !!r.lumpNipple === info.nipple && !!r.lumpShot === info.shot) return [];
    return [{ ...r, lumpSince: since, lumpNipple: info.nipple || undefined, lumpShot: info.shot || undefined }];
  });
}

export type LumpStatusKey = 'urgent' | 'show' | 'unseen' | 'seen' | 'gone';
export interface LumpStatus {
  key: LumpStatusKey;
  level: Level;
  /** 왜 알리는지 (적은 사실만) */
  reasons: string[];
  /** 보호자가 할 일 한 줄 */
  action: string;
}

/** 크기가 커진 적이 있는지: 앞선 가장 작은 값과 비교. 나중에 줄어도 그대로 남음 (줄었다고 덜 중요한 게 아님) */
function growth(list: DailyLog[]): { from: DailyLog; to: DailyLog } | null {
  let best: { from: DailyLog; to: DailyLog } | null = null;
  const sized = list.filter((r) => r.lumpMm);
  for (let j = 1; j < sized.length; j++) {
    for (let i = 0; i < j; i++) {
      const need = sized[i].lumpRough || sized[j].lumpRough ? GROW_ROUGH_MM : GROW_MM;
      const diff = sized[j].lumpMm! - sized[i].lumpMm!;
      if (diff >= need && (!best || diff > best.to.lumpMm! - best.from.lumpMm!)) best = { from: sized[i], to: sized[j] };
    }
  }
  return best;
}

/**
 * 혹 하나의 상태. 병원에 보여 준 뒤에는 그날 기록을 기준으로 '그 뒤의 변화'만 봄
 *  - 변화 체크·커짐은 병원에 보여 줄 때까지 남음 (다음에 체크를 안 해도 저절로 사라지지 않음)
 */
export function lumpStatus(lump: Lump, species: Species | undefined, now = new Date()): LumpStatus {
  const { records } = lump;
  const last = records[records.length - 1];
  if (last.lumpGone) return { key: 'gone', level: 'ok', reasons: [], action: LUMP_TEXT.gone };

  const vetAt = records.map((r) => !!r.lumpVet).lastIndexOf(true);
  const after = records.slice(vetAt + 1); // 병원에 보여 준 뒤 (안 보여 줬으면 전부)
  const reasons: string[] = [];

  const flagged = after.filter((r) => signsOf(r).length);
  const seenSigns = new Set<LumpSign>();
  for (const r of [...flagged].reverse()) {
    const fresh = signsOf(r).filter((v) => !seenSigns.has(v));
    fresh.forEach((v) => seenSigns.add(v));
    if (fresh.length) reasons.push(`${md(r.date)} 기록: ${fresh.map((v) => LUMP_SIGN_LABEL[v]).join(', ')}`);
  }
  const urgent = URGENT_SIGNS.some((v) => seenSigns.has(v));

  // 병원에 보여 준 날 잰 크기부터 비교 (그날 안 쟀으면 그 전 마지막 크기)
  const sizedBefore = records.slice(0, vetAt + 1).filter((r) => r.lumpMm);
  const g = growth([...sizedBefore.slice(-1), ...after]);
  if (g) reasons.push(`${md(g.from.date)} ${sizeText(g.from)} → ${md(g.to.date)} ${sizeText(g.to)}로 커졌어요.`);

  if (vetAt < 0) {
    const days = dayNo(keyOf(now)) - dayNo(lump.since);
    const sizes = after.flatMap((r) => (r.lumpMm ? [r.lumpMm] : []));
    const max = sizes.length ? Math.max(...sizes) : undefined;
    if (records.some((r) => r.lumpNipple)) reasons.push(LUMP_TEXT.nipple);
    if (max !== undefined && max >= PEA_MM && days >= MONTH_DAYS) reasons.push(LUMP_TEXT.month1cm);
    else if (max !== undefined && max > PEA_MM) reasons.push(LUMP_TEXT.over1cm);
    else if (max === undefined && days >= MONTH_DAYS) reasons.push(LUMP_TEXT.monthNoSize);
    if (species !== 'dog' && records.some((r) => r.lumpShot) && days >= SHOT_DAYS) reasons.push(LUMP_TEXT.shot);
    if (!reasons.length) return { key: 'unseen', level: 'watch', reasons, action: days >= MONTH_DAYS ? LUMP_TEXT.unseenMonth : LUMP_TEXT.unseen };
  }
  if (!reasons.length) return { key: 'seen', level: 'ok', reasons, action: LUMP_TEXT.seen };
  return { key: urgent ? 'urgent' : 'show', level: 'vet', reasons, action: urgent ? LUMP_TEXT.urgent : LUMP_TEXT.show };
}

/** '12/3' */
export const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;

/** 다시 잴 때 안내 (경고 아님). 없어진 혹은 묻지 않음 */
export function remeasureHint(lump: Lump, now = new Date()): string | null {
  const last = lump.records[lump.records.length - 1];
  if (last.lumpGone) return null;
  const sized = lump.records.filter((r) => r.lumpMm);
  if (!sized.length) return '크기를 아직 안 쟀어요.';
  const gap = dayNo(keyOf(now)) - dayNo(sized[sized.length - 1].date);
  return gap >= REMEASURE_DAYS ? `마지막으로 잰 지 ${gap}일 됐어요. 다시 재 보세요.` : null;
}

/** 홈 상태 줄 한 줄 (혹 기록이 없는 집은 null → 화면이 예전 그대로) */
export function lumpSignal(logs: readonly DailyLog[], pet: Pick<Pet, 'id' | 'species'>, now = new Date()): { level: Level; message: string } | null {
  const list = lumpsOf(logs, pet)
    .map((l) => ({ l, st: lumpStatus(l, pet.species, now) }))
    .filter((x) => x.st.key !== 'gone');
  if (!list.length) return null;
  const vet = list.filter((x) => x.st.level === 'vet');
  if (vet.length) {
    const top = vet.find((x) => x.st.key === 'urgent') ?? vet[0];
    const where = vet.length === 1 ? `${top.l.place} 혹` : `혹 ${vet.length}개(${vet.slice(0, 2).map((x) => x.l.place).join(', ')}${vet.length > 2 ? ' 등' : ''})`;
    return { level: 'vet', message: `${where}: ${top.st.action}` };
  }
  const unseen = list.filter((x) => x.st.key === 'unseen');
  if (unseen.length) return { level: 'watch', message: unseen.length === 1 ? `${unseen[0].l.place} 혹: ${unseen[0].st.action}` : `혹 ${unseen.length}개를 아직 병원에 안 보여 줬어요. 작아도 한번 보여 주세요.` };
  const hint = list.map((x) => remeasureHint(x.l, now)).find(Boolean);
  return { level: 'ok', message: [`병원에 보여 준 혹 ${list.length}개를 지켜보는 중이에요.`, hint].filter(Boolean).join(' ') };
}

/** 생활일지·타임라인 한 줄: '왼쪽 옆구리 · 1.2cm · 피·진물이 나거나 짓물렀어요' */
export function lumpDetail(l: DailyLog, species?: Species): string {
  if (!isLumpFields(l as unknown as Record<string, unknown>)) return '';
  return [placeLabel(species, l.lumpView!, l.lumpX!, l.lumpY!), sizeText(l), ...signsOf(l).map((v) => LUMP_SIGN_LABEL[v]), l.lumpVet ? '병원에 보여 줌' : '', l.lumpGone ? '없어짐' : ''].filter(Boolean).join(' · ');
}

/** 병원 요약용: 혹마다 한 줄 + 크기 변화 (없어진 혹은 뺌) */
export interface LumpBrief {
  no: number;
  level: Level;
  title: string;
  lines: string[];
}
export function lumpBrief(logs: readonly DailyLog[], pet: Pick<Pet, 'id' | 'species'>, now = new Date()): LumpBrief[] {
  return lumpsOf(logs, pet).flatMap((l) => {
    const st = lumpStatus(l, pet.species, now);
    if (st.key === 'gone') return [];
    const sized = l.records.filter((r) => r.lumpMm);
    const vet = [...l.records].reverse().find((r) => r.lumpVet);
    const signs = LUMP_SIGNS.filter((v) => l.records.some((r) => signsOf(r).includes(v)));
    const extra = [l.records.some((r) => r.lumpNipple) ? '젖꼭지 근처' : '', l.records.some((r) => r.lumpShot) ? '주사 맞은 자리' : ''].filter(Boolean);
    return [
      {
        no: l.no,
        level: st.level,
        title: `${l.place}${extra.length ? ` (${extra.join(', ')})` : ''} · 처음 발견 ${l.since}`,
        lines: [
          sized.length ? `크기: ${sized.slice(-6).map((r) => `${md(r.date)} ${sizeText(r)}`).join(' → ')}` : '크기: 아직 안 잼',
          signs.length ? `보호자가 본 변화: ${signs.map((v) => LUMP_SIGN_LABEL[v]).join(', ')}` : '',
          vet ? `병원에 보여 준 날: ${vet.date}` : '아직 병원에 안 보여 줌',
        ].filter(Boolean),
      },
    ];
  });
}

/** 저장 전 확인: 자리를 안 찍었으면 안내 */
export function validateSpot(species: Species | undefined, spot: { view: LumpView; x: number; y: number } | null): string | null {
  if (!spot) return '몸 그림에서 혹이 있는 자리를 눌러 주세요.';
  return onBody(species, spot.view, spot.x, spot.y) ? null : '몸 그림 위를 눌러 주세요.';
}
