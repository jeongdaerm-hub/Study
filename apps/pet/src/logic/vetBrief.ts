/**
 * F2 병원 갈 때 한 장 요약: 진료실에서 '언제부터, 얼마나'를 바로 말할 수 있게
 *  - 최근 N일(기본 14일)의 이상 배변·구토·메모, 식사·음수 평균, 체중 변화
 *  - 알러지·먹는 약(응급 카드와 같은 칸), 최근 검사에서 범위 밖 수치, 최근 진료
 *  - 기록을 바꾸지 않고 읽기만 함
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { PetDb, Pet } from '../types.ts';
import { peeLabel, POOP_LABEL, VOMIT_LABEL } from '../labels.ts';
import { abnormalItems, labFlag } from './health.ts';
import { sortByDate, weightTrend } from './weight.ts';
import { petLine, scheduledMedicines, text } from './emergency.ts';
import { doseSummary, recentlyGiven } from './doses.ts';
import { findUnusual } from './unusual.ts';
import { countText, dayScoreBrief, hardDaysLine, type DayBrief } from './dayScore.ts';
import { recentConcerns } from './mood.ts';
import { alertSoundCount } from './sound.ts';
import { moodSignLabel } from '../labels.ts';
import { breathSummary } from './breath.ts';
import { lumpBrief, type LumpBrief } from './lump.ts';
import { poopScoreLabel, poopScoreSummary } from './poopScore.ts';

export interface BriefEvent {
  date: string;
  time: string;
  what: string;
  memo: string;
}

export interface VetBrief {
  name: string;
  line: string;
  from: string;
  to: string;
  days: number;
  weight: { latest?: { kg: number; date: string }; start?: { kg: number; date: string }; monthPct?: number };
  /** 사람이 남긴 식사 기록 (자동 급식기 기록 제외) */
  meals: { days: number; perDayG?: number; perDayCount?: number };
  /** 자동 급식기가 만든 기록 수 (실제로 먹은 양과 다를 수 있음) */
  autoMeals: number;
  /** '어제랑 같게'로 옮긴 식사 기록 수 (평균에는 들어 있음, 실제로 먹은 양과 다를 수 있음). 없으면 칸도 없음 */
  copiedMeals?: number;
  water: { days: number; perDayMl?: number };
  poopCount: number;
  poopIssues: BriefEvent[];
  /** 대변 점수 (1~7, 2~3 정상). 점수 안 고른 기록은 상태 기본값으로. 배변 기록이 없으면 없음 */
  poopScore?: { count: number; avg: number; highest: number };
  /** 자는 동안 숨 (센 기록이 있을 때만) */
  breath?: ReturnType<typeof breathSummary>;
  /** 소변 본 횟수 (힘주기만 한 기록 제외)와 정상이 아닌 소변 */
  peeCount: number;
  peeIssues: BriefEvent[];
  /** 산책 (강아지): 기록한 날 수 · 하루 평균 횟수 · 하루 평균 분 (분을 적은 날만) */
  walks: { days: number; perDayCount?: number; perDayMin?: number };
  vomits: BriefEvent[];
  /** 혹 지도 (없어진 혹은 뺌, 기간과 상관없이 지금 있는 혹). 적은 혹이 없으면 칸도 없음 */
  lumps?: LumpBrief[];
  notes: BriefEvent[];
  allergies: string;
  conditions: string;
  medicines: string[];
  /** 영양제: 약과 따로 (2026-12 웹 점검 U10) */
  supplements: string[];
  /** 기간 안 투약 기록: 줬어요 / 건너뜀 */
  doses: { given: number; skipped: number; list: BriefEvent[] };
  /** 평소(2주)와 달라진 것 (오늘 기준) */
  unusual: string[];
  /** 기간 안 보호자가 체크한 살펴볼 행동 (예: '숨어 있어요 3일') */
  behaviors: string[];
  /** 보호자가 매긴 하루 점수 (매긴 날이 있을 때만) */
  dayScores?: DayBrief;
  lab?: { date: string; title: string; out: string[] };
  visits: { date: string; hospital: string; reason: string; diagnosis: string }[];
}

/** 빈칸 빼고, 대소문자·앞뒤 공백 무시하고 중복 없이 */
const uniq = (xs: string[]) => xs.filter((x, i) => x && xs.findIndex((y) => y.trim().toLowerCase() === x.trim().toLowerCase()) === i);

const byTime = (a: BriefEvent, b: BriefEvent) => (a.date + a.time < b.date + b.time ? 1 : -1);

export function buildVetBrief(db: PetDb, pet: Pet, now = new Date(), days = 14): VetBrief {
  const to = toDateKey(now);
  const from = toDateKey(addDays(now, -(days - 1)));
  const inRange = (d: string) => d >= from && d <= to;
  const logs = db.logs.filter((l) => l.petId === pet.id && inRange(l.date));

  // 식사·음수: 기록이 있는 날만 평균 (기록 안 한 날을 0으로 치면 실제보다 적게 보임)
  const mealDays = new Map<string, { g: number; n: number }>();
  const waterDays = new Map<string, number>();
  let autoMeals = 0;
  let copiedMeals = 0;
  const poopIssues: BriefEvent[] = [];
  const vomits: BriefEvent[] = [];
  const peeIssues: BriefEvent[] = [];
  let peeCount = 0;
  const walkDays = new Map<string, { n: number; min: number }>();
  const notes: BriefEvent[] = [];
  let poopCount = 0;
  for (const l of logs) {
    const memo = text(l.memo);
    if (l.kind === 'meal') {
      if (l.feederId) {
        autoMeals++;
        continue;
      }
      if (l.copiedFrom) copiedMeals++;
      const d = mealDays.get(l.date) ?? { g: 0, n: 0 };
      d.g += l.amount ?? 0;
      d.n += 1;
      mealDays.set(l.date, d);
    } else if (l.kind === 'water') {
      waterDays.set(l.date, (waterDays.get(l.date) ?? 0) + (l.amount ?? 0));
    } else if (l.kind === 'poop') {
      if (l.poop !== 'none') poopCount++;
      if (l.poop && l.poop !== 'normal') poopIssues.push({ date: l.date, time: l.time, what: [POOP_LABEL[l.poop] ?? '이상', poopScoreLabel(l)].filter(Boolean).join(' '), memo });
    } else if (l.kind === 'pee') {
      if (l.pee !== 'strain') peeCount++;
      if (l.pee && l.pee !== 'normal') peeIssues.push({ date: l.date, time: l.time, what: peeLabel(l.pee, pet.species) ?? '이상', memo });
    } else if (l.kind === 'walk') {
      const d = walkDays.get(l.date) ?? { n: 0, min: 0 };
      d.n += 1;
      d.min += l.walkMin ?? 0;
      walkDays.set(l.date, d);
    } else if (l.kind === 'vomit') {
      vomits.push({ date: l.date, time: l.time, what: l.vomit ? VOMIT_LABEL[l.vomit] ?? '구토' : '구토', memo });
    } else if ((l.kind === 'note' || l.kind === 'mood') && memo) {
      notes.push({ date: l.date, time: l.time, what: l.kind === 'mood' ? '기분·행동' : '메모', memo });
    }
  }
  const mealList = [...mealDays.values()];
  const gramDays = mealList.filter((d) => d.g > 0);
  const waterList = [...waterDays.values()].filter((ml) => ml > 0);
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : undefined);

  const weights = sortByDate(db.weights.filter((w) => w.petId === pet.id));
  const latest = weights[weights.length - 1];
  // 기간 시작 무렵(그 전 마지막 기록 또는 기간 안 첫 기록)과 비교
  const before = weights.filter((w) => w.date < from);
  const startW = before[before.length - 1] ?? weights.find((w) => inRange(w.date));
  const trend = weightTrend(weights);

  const lab = db.labs.filter((l) => l.petId === pet.id).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  const visits = db.visits
    .filter((v) => v.petId === pet.id)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, 3)
    .map((v) => ({ date: v.date, hospital: text(v.hospital), reason: text(v.reason), diagnosis: text(v.diagnosis) }));

  return {
    name: pet.name,
    line: petLine(pet, now),
    from,
    to,
    days,
    weight: {
      latest: latest ? { kg: latest.kg, date: latest.date } : undefined,
      start: startW && startW !== latest ? { kg: startW.kg, date: startW.date } : undefined,
      monthPct: trend.monthPct,
    },
    meals: {
      days: mealList.length,
      perDayG: avg(gramDays.map((d) => d.g)),
      perDayCount: mealList.length ? Math.round((mealList.reduce((a, d) => a + d.n, 0) / mealList.length) * 10) / 10 : undefined,
    },
    autoMeals,
    ...(copiedMeals ? { copiedMeals } : {}),
    water: { days: waterList.length, perDayMl: avg(waterList) },
    poopCount,
    poopIssues: poopIssues.sort(byTime),
    poopScore: poopScoreSummary(db.logs, pet.id, from, to),
    breath: (() => {
      const b = breathSummary(db.logs, pet, from, to, now);
      return b.count || b.hard.length ? b : undefined;
    })(),
    peeCount,
    peeIssues: peeIssues.sort(byTime),
    walks: (() => {
      const list = [...walkDays.values()];
      const minDays = list.filter((d) => d.min > 0);
      return {
        days: list.length,
        perDayCount: list.length ? Math.round((list.reduce((a, d) => a + d.n, 0) / list.length) * 10) / 10 : undefined,
        perDayMin: avg(minDays.map((d) => d.min)),
      };
    })(),
    vomits: vomits.sort(byTime),
    ...(() => {
      const lumps = lumpBrief(db.logs, pet, now);
      return lumps.length ? { lumps } : {};
    })(),
    notes: notes.sort(byTime).slice(0, 10),
    allergies: text(pet.allergies),
    conditions: text(pet.conditions),
    medicines: uniq([text(pet.medicines), ...scheduledMedicines(db, pet.id, now, 'medicine'), ...recentlyGiven(db.logs, pet.id, now, days, 'medicine')]),
    supplements: uniq([...scheduledMedicines(db, pet.id, now, 'supplement'), ...recentlyGiven(db.logs, pet.id, now, days, 'supplement')]).filter(
      (x) => x.toLowerCase() !== text(pet.medicines).toLowerCase(),
    ),
    unusual: findUnusual(db.logs, db.weights, pet.id, now).items.map((u) => u.text),
    behaviors: [
      ...recentConcerns(db.logs, pet.id, now, days).map((c) => `${moodSignLabel(c.sign, pet.species)} ${c.days}일`),
      ...(() => {
        const n = alertSoundCount(db.logs, pet.id, from, to);
        return n ? [`소리 듣기에서 하악·으르렁 ${n}번`] : [];
      })(),
    ],
    dayScores: dayScoreBrief(db.logs, pet.id, from, to),
    doses: (() => {
      const d = doseSummary(db.logs, pet.id, from, to);
      return {
        given: d.given,
        skipped: d.skipped,
        list: d.list.map((l) => ({ date: l.date, time: l.time, what: `${text(l.medicine) || '약'} ${l.dose === 'skipped' ? '건너뜀' : '줬어요'}`, memo: text(l.memo) })),
      };
    })(),
    lab: lab
      ? {
          date: lab.date,
          title: text(lab.title),
          out: abnormalItems(lab).map((i) => `${i.name} ${i.value}${i.unit ? ` ${i.unit}` : ''} (${labFlag(i) === 'high' ? '높음' : '낮음'})`),
        }
      : undefined,
    visits,
  };
}

const ev = (e: BriefEvent) => `${e.date.slice(5)} ${e.time} ${e.what}${e.memo ? ` - ${e.memo}` : ''}`;

/** 복사해서 병원·가족에게 보낼 글 */
/** '대변 점수(1~7, 2~3 정상) 평균 2.6 · 가장 높음 5 (12회)' */
export function poopScoreLine(p: NonNullable<VetBrief['poopScore']>): string {
  return `대변 점수(1~7, 2~3 정상) 평균 ${p.avg} · 가장 높음 ${p.highest} (${p.count}회)`;
}

/** '6번 · 중앙값 분당 22회 · 가장 높음 28회 · 30회 넘음 0번 · 평소 21회' */
export function breathLine(b: NonNullable<VetBrief['breath']>): string {
  if (!b.count) return '센 기록 없음';
  return [`${b.count}번`, `중앙값 분당 ${b.median}회`, `가장 높음 ${b.highest}회`, `${b.max}회 넘음 ${b.over}번`, b.baseline ? `평소 ${b.baseline}회` : ''].filter(Boolean).join(' · ');
}

/** '기록한 5일 평균 하루 1.8번 32분' */
export function walkLine(w: VetBrief['walks']): string {
  return `기록한 ${w.days}일 평균 하루 ${w.perDayCount}번${w.perDayMin ? ` ${w.perDayMin}분` : ''}`;
}

export const DAY_BRIEF_LABEL = '보호자가 매긴 하루 (1~5점)';

export function vetBriefText(b: VetBrief): string {
  const L: string[] = [`🏥 ${b.name} 진료용 요약 (${b.from} ~ ${b.to}, ${b.days}일)`, b.line, ''];
  const w = b.weight;
  if (w.latest) {
    const diff = w.start ? Math.round((w.latest.kg - w.start.kg) * 100) / 100 : undefined;
    L.push(
      `체중: ${w.latest.kg}kg (${w.latest.date})` +
        (w.start && diff !== undefined ? `, ${w.start.date} ${w.start.kg}kg 대비 ${diff > 0 ? '+' : ''}${diff}kg` : '') +
        (w.monthPct !== undefined ? `, 한 달 ${w.monthPct > 0 ? '+' : ''}${w.monthPct}%` : ''),
    );
  } else L.push('체중: 기록 없음');
  L.push(
    b.meals.days
      ? `식사: 기록한 ${b.meals.days}일 평균 하루 ${b.meals.perDayCount}회${b.meals.perDayG ? ` ${b.meals.perDayG}g` : ''}`
      : '식사: 직접 남긴 기록 없음',
  );
  if (b.autoMeals) L.push(`(자동 급식기 기록 ${b.autoMeals}회는 위 평균에서 뺐어요. 실제로 먹은 양과 다를 수 있어요)`);
  if (b.copiedMeals) L.push(`(식사 기록 중 ${b.copiedMeals}회는 전날 기록을 그대로 옮긴 거예요. 실제로 먹은 양과 다를 수 있어요)`);
  L.push(b.water.days ? `음수: 기록한 ${b.water.days}일 평균 하루 ${b.water.perDayMl}ml` : '음수: 기록 없음');
  L.push(`배변: ${b.poopCount}회, 이상 ${b.poopIssues.length}회`);
  b.poopIssues.forEach((e) => L.push(`  · ${ev(e)}`));
  if (b.poopScore) L.push(`  · ${poopScoreLine(b.poopScore)}`);
  // 소변은 적어 둔 기록이 있을 때만 (안 적는 집 요약은 예전 그대로)
  if (b.peeCount || b.peeIssues.length) {
    L.push(`소변: ${b.peeCount}회, 이상 ${b.peeIssues.length}회`);
    b.peeIssues.forEach((e) => L.push(`  · ${ev(e)}`));
  }
  if (b.walks.days) L.push(`산책: ${walkLine(b.walks)}`);
  if (b.breath) {
    L.push(`자는 동안 숨: ${breathLine(b.breath)}`);
    b.breath.hard.forEach((h) => L.push(`  · ${h.date.slice(5)} ${h.time} 숨쉬기 힘들어 보임`));
  }
  L.push(`구토: ${b.vomits.length}회`);
  b.vomits.forEach((e) => L.push(`  · ${ev(e)}`));
  if (b.lumps?.length) {
    L.push(`혹: ${b.lumps.length}개 (보호자가 만져 보고 잰 기록)`);
    b.lumps.forEach((x) => {
      L.push(`  · ${x.no}번 ${x.title}`);
      x.lines.forEach((t) => L.push(`    ${t}`));
    });
  }
  if (b.unusual.length) {
    L.push('평소와 다름 (기록 기반 참고):');
    b.unusual.forEach((u) => L.push(`  · ${u}`));
  }
  if (b.behaviors.length) L.push(`보호자가 본 행동: ${b.behaviors.join(', ')}`);
  if (b.dayScores) {
    L.push(`${DAY_BRIEF_LABEL}: ${countText(b.dayScores)} (${b.days}일 중 ${b.dayScores.scored}일 매김)`);
    if (b.dayScores.hardDays.length) L.push(`  · ${hardDaysLine(b.dayScores)}`);
  }
  if (b.notes.length) {
    L.push('메모:');
    b.notes.forEach((e) => L.push(`  · ${ev(e)}`));
  }
  L.push('');
  L.push(`알러지: ${b.allergies || '적어 둔 내용 없음'}`);
  if (b.conditions) L.push(`지병·주의: ${b.conditions}`);
  L.push(`먹는 약: ${b.medicines.join(', ') || '적어 둔 내용 없음'}`);
  if (b.supplements.length) L.push(`영양제: ${b.supplements.join(', ')}`);
  if (b.doses.given || b.doses.skipped) {
    L.push(`투약 기록: 줬어요 ${b.doses.given}회, 건너뜀 ${b.doses.skipped}회`);
    b.doses.list.slice(0, 10).forEach((e) => L.push(`  · ${ev(e)}`));
  }
  if (b.lab) L.push(`최근 검사(${b.lab.date}${b.lab.title ? ` ${b.lab.title}` : ''}): ${b.lab.out.length ? `범위 밖 ${b.lab.out.join(', ')}` : '범위 밖 수치 없음'}`);
  b.visits.forEach((v) => L.push(`진료 ${v.date} ${v.hospital}: ${[v.reason, v.diagnosis].filter(Boolean).join(' / ')}`));
  return L.join('\n');
}
