/**
 * F8 나이별 체크리스트: 생일로 생애 단계를 정하고, 그 단계에서 흔히 권하는 관리 항목을 보여 줌
 *  - 참고 안내일 뿐 진단이 아님 (화면·글에 항상 고지)
 *  - 기준: AAHA 2019 반려견 생애 단계 가이드라인, AAHA/AAFP 2021 반려묘 생애 단계 가이드라인을 단순화
 *    · 강아지: 퍼피(1살 전) · 성견(1~6살) · 노령견(7살~). 대형견은 더 일찍 노령기로 보기도 함
 *    · 고양이: 키튼(1살 전) · 성묘(1~6살) · 중년묘(7~10살) · 노령묘(11살~)
 *  - 이미 있는 기록(진료·검사·접종·체중·일정)으로 했는지 자동 확인, 기록으로 알 수 없는 건 '살펴보기'
 */
import { toDateKey } from '@daro/app-core/logic.ts';
import type { PetDb, Pet, Species } from '../types.ts';
import { costCategory } from './costBook.ts';
import { isParasitePrevention } from './health.ts';

export type LifeStage = 'baby' | 'adult' | 'mature' | 'senior';
export type CheckStatus = 'done' | 'todo' | 'watch';

export interface AgeCheck {
  key: string;
  label: string;
  /** 왜·얼마나 자주 */
  detail: string;
  status: CheckStatus;
  /** done 이면 근거 기록 ('2026-03-05 건강검진') */
  evidence?: string;
  /** 기록할 곳 안내 */
  where?: string;
}

export interface AgeChecklist {
  stage: LifeStage;
  stageLabel: string;
  /** '3살 2개월' 기준 개월 수 */
  months: number;
  items: AgeCheck[];
  done: number;
  total: number;
  /** 다음 단계 */
  next?: { label: string; dateKey: string; days: number };
}

export const DISCLAIMER = '나이에 따라 흔히 권하는 관리 안내예요. 진단이 아니고, 아이 상태에 따라 주기가 달라질 수 있으니 수의사와 상의하세요.';

const STAGE_LABEL: Record<Species, Record<LifeStage, string>> = {
  dog: { baby: '퍼피', adult: '성견', mature: '성견', senior: '노령견' },
  cat: { baby: '키튼', adult: '성묘', mature: '중년묘', senior: '노령묘' },
  other: { baby: '어린 시기', adult: '어른 시기', mature: '어른 시기', senior: '나이 든 시기' },
};

/** 단계가 시작되는 나이 (개월) */
const STAGE_START: Record<Species, [LifeStage, number][]> = {
  dog: [
    ['baby', 0],
    ['adult', 12],
    ['senior', 84],
  ],
  cat: [
    ['baby', 0],
    ['adult', 12],
    ['mature', 84],
    ['senior', 132],
  ],
  other: [
    ['baby', 0],
    ['adult', 12],
  ],
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 생일 → 만 개월 수 (모르면 undefined) */
export function ageMonths(birthDate: string, today = new Date()): number | undefined {
  const m = DATE_RE.exec(birthDate ?? '');
  if (!m) return undefined;
  const b = new Date(+m[1], +m[2] - 1, +m[3]);
  if (b > today) return undefined;
  let months = (today.getFullYear() - b.getFullYear()) * 12 + (today.getMonth() - b.getMonth());
  if (today.getDate() < b.getDate()) months -= 1;
  return Math.max(0, months);
}

/** 단계가 바뀌는 날 목록 (타임라인용): [{ label: '성견', dateKey }] */
export function stageChanges(species: Species, birthDate: string): { label: string; dateKey: string }[] {
  if (!DATE_RE.test(birthDate ?? '')) return [];
  const list = STAGE_START[species] ?? STAGE_START.other;
  return list.slice(1).map(([s, m]) => ({ label: STAGE_LABEL[species]?.[s] ?? STAGE_LABEL.other[s], dateKey: addMonthsKey(birthDate, m) }));
}

export function lifeStage(species: Species, months: number): LifeStage {
  const list = STAGE_START[species] ?? STAGE_START.other;
  let stage: LifeStage = 'baby';
  for (const [s, start] of list) if (months >= start) stage = s;
  return stage;
}

const addMonthsKey = (birthDate: string, months: number) => {
  const [y, m, d] = birthDate.split('-').map(Number);
  return toDateKey(new Date(y, m - 1 + months, d));
};
const daysBetween = (a: string, b: string) => {
  const t = (k: string) => {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
  };
  return Math.round((t(b) - t(a)) / 86_400_000);
};
const monthsAgoKey = (today: Date, months: number) => toDateKey(new Date(today.getFullYear(), today.getMonth() - months, today.getDate()));
const daysAgoKey = (today: Date, days: number) => toDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days));

/** 기간 안 가장 최근 기록 */
function latest<T extends { date: string }>(list: T[], since: string, todayKey: string): T | undefined {
  return list.filter((x) => x.date >= since && x.date <= todayKey).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
}

const fmt = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`;
const ev = (date: string, what: string, todayKey: string) => `${date.slice(0, 4) === todayKey.slice(0, 4) ? fmt(date) : date} ${what}`;

/** 체크리스트 만들기 (생일이 없거나 잘못되면 undefined) */
export function ageChecklist(pet: Pet, db: Pick<PetDb, 'visits' | 'labs' | 'vaccines' | 'weights' | 'schedules'>, today = new Date()): AgeChecklist | undefined {
  const months = ageMonths(pet.birthDate, today);
  if (months === undefined) return undefined;
  const species: Species = pet.species in STAGE_START ? pet.species : 'other';
  const stage = lifeStage(species, months);
  const todayKey = toDateKey(today);
  const mine = <T extends { petId: string }>(l: T[]) => l.filter((x) => x.petId === pet.id);
  const visits = mine(db.visits);
  const labs = mine(db.labs);
  const vaccines = mine(db.vaccines);
  const weights = mine(db.weights);
  const schedules = mine(db.schedules);
  const items: AgeCheck[] = [];
  const isDog = species === 'dog';
  const isCat = species === 'cat';
  const older = stage === 'mature' || stage === 'senior';

  // 건강검진: 아기·어른 1년, 노령 6개월
  if (stage !== 'baby') {
    const every = stage === 'senior' ? 6 : 12;
    const since = monthsAgoKey(today, every);
    const v = latest(
      visits.filter((x) => ['checkup', 'test'].includes(costCategory(x))),
      since,
      todayKey,
    );
    const l = latest(labs, since, todayKey);
    const hit = [v && { date: v.date, what: v.reason || '진료' }, l && { date: l.date, what: l.title || '검사' }].filter(Boolean).sort((a, b) => (a!.date < b!.date ? 1 : -1))[0];
    items.push({
      key: 'checkup',
      label: `건강검진 (${every === 6 ? '6개월' : '1년'}에 1번)`,
      detail: stage === 'senior' ? '나이가 들면 병이 빨리 진행될 수 있어 6개월마다 신체검사를 권해요.' : '아픈 데가 없어도 1년에 1번 신체검사로 변화를 미리 봐요.',
      status: hit ? 'done' : 'todo',
      evidence: hit ? ev(hit.date, hit.what, todayKey) : undefined,
      where: '건강수첩 → 진료 기록 또는 검사 수치',
    });
  }

  // 혈액검사: 중년·노령
  if (older) {
    const since = monthsAgoKey(today, stage === 'senior' ? 6 : 12);
    const l = latest(labs, since, todayKey);
    items.push({
      key: 'blood',
      label: `혈액·소변 검사 (${stage === 'senior' ? '6개월' : '1년'}에 1번)`,
      detail: isCat ? '신장·갑상선 수치는 겉으로 티가 늦게 나서 검사로 먼저 봐요.' : '간·신장 수치처럼 겉으로 안 보이는 변화를 검사로 봐요.',
      status: l ? 'done' : 'todo',
      evidence: l ? ev(l.date, l.title || '검사', todayKey) : undefined,
      where: '건강수첩 → 검사 수치',
    });
  }

  // 예방접종
  const shots = vaccines.filter((x) => !isParasitePrevention(x.name));
  if (stage === 'baby') {
    const any = latest(shots, pet.birthDate, todayKey);
    items.push({
      key: 'vaccine',
      label: '기초 예방접종',
      detail: '보통 생후 6~8주부터 3~4주 간격으로 16주 무렵까지 맞고, 광견병은 3개월 이후에 맞아요. 일정은 병원과 정해요.',
      status: any ? 'done' : 'todo',
      evidence: any ? `${shots.length}회 기록 · 최근 ${ev(any.date, any.name, todayKey)}` : undefined,
      where: '건강수첩 → 예방접종·구충',
    });
  } else {
    const v = latest(shots, monthsAgoKey(today, 12), todayKey);
    const nextPlanned = shots.some((x) => x.nextDate && x.nextDate >= todayKey);
    items.push({
      key: 'vaccine',
      label: '추가 예방접종 (병원과 정한 주기대로)',
      detail: '종합백신은 1~3년, 광견병은 보통 1년마다 맞아요. 항체가 검사로 정하기도 해요.',
      status: v || nextPlanned ? 'done' : 'todo',
      evidence: v ? ev(v.date, v.name, todayKey) : nextPlanned ? '다음 접종 일정 있음' : undefined,
      where: '건강수첩 → 예방접종·구충',
    });
  }

  // 구충·심장사상충 예방: 최근 45일 기록 또는 반복 투약 일정
  if (isDog || isCat) {
    const p = latest(
      vaccines.filter((x) => isParasitePrevention(x.name)),
      daysAgoKey(today, 45),
      todayKey,
    );
    const sched = schedules.find((x) => x.type === 'medicine' && x.repeat !== 'none' && /구충|사상충|기생충/.test(x.title));
    items.push({
      key: 'parasite',
      label: isDog ? '구충·심장사상충 예방 (매달)' : '구충·기생충 예방',
      detail: isDog ? '모기로 옮는 심장사상충은 매달 예방약으로 막아요.' : '실내묘도 병원과 정한 주기로 구충해요.',
      status: p || sched ? 'done' : 'todo',
      evidence: p ? ev(p.date, p.name, todayKey) : sched ? `반복 일정: ${sched.title}` : undefined,
      where: '건강수첩 → 예방접종·구충, 또는 일정 탭 반복 투약',
    });
  }

  // 치과: 어른부터 1년
  if (stage !== 'baby') {
    const d = latest(
      visits.filter((x) => costCategory(x) === 'dental'),
      monthsAgoKey(today, 12),
      todayKey,
    );
    items.push({
      key: 'dental',
      label: '치과 검진 (1년에 1번)',
      detail: '치석·잇몸병은 흔하고 심해지면 다른 장기에도 영향을 줘요. 양치 습관도 함께 챙겨요.',
      status: d ? 'done' : 'todo',
      evidence: d ? ev(d.date, d.reason || '치과', todayKey) : undefined,
      where: '건강수첩 → 진료 기록',
    });
  }

  // 체중: 아기 2주, 그 외 한 달
  {
    const days = stage === 'baby' ? 14 : 31;
    const w = latest(weights, daysAgoKey(today, days), todayKey);
    items.push({
      key: 'weight',
      label: stage === 'baby' ? '체중 기록 (2주에 1번)' : '체중 기록 (한 달에 1번)',
      detail: stage === 'baby' ? '자라는 동안 잘 크는지 체중으로 봐요.' : '살이 찌거나 빠지는 건 병의 첫 신호일 때가 많아요.',
      status: w ? 'done' : 'todo',
      evidence: w ? ev(w.date, `${w.kg}kg`, todayKey) : undefined,
      where: '체중 탭',
    });
  }

  // 중성화: 아직이면
  if (!pet.neutered && stage !== 'senior') {
    items.push({
      key: 'neuter',
      label: '중성화 상담',
      detail: '시기와 장단점은 아이 상태에 따라 달라서 병원과 상의해요.',
      status: 'watch',
    });
  }

  // 동물등록: 강아지 (2개월 이상 의무)
  if (isDog && stage === 'baby') {
    items.push({
      key: 'register',
      label: '동물등록',
      detail: '2개월 이상 반려견은 동물등록이 의무예요. 했으면 이 항목은 넘겨도 돼요.',
      status: 'watch',
    });
  }

  // 나이 든 시기 살펴보기
  if (stage === 'senior' && isDog) {
    items.push({ key: 'observe', label: '관절·인지 변화 살펴보기', detail: '계단을 꺼리거나, 밤에 헤매거나, 부르는 소리에 반응이 느려지면 병원에 말해요.', status: 'watch' });
  }
  if (older && isCat) {
    items.push({ key: 'observe', label: '물·소변 양 변화 살펴보기', detail: '물을 많이 마시고 소변이 늘면 신장·갑상선·당뇨 신호일 수 있어요. 생활일지 음수·소변 기록이 도움돼요.', status: 'watch' });
  }

  const checkable = items.filter((i) => i.status !== 'watch');
  const done = checkable.filter((i) => i.status === 'done').length;

  // 다음 단계
  const list = STAGE_START[species];
  const idx = list.findIndex(([s]) => s === stage);
  const nextEntry = list[idx + 1];
  const next = nextEntry
    ? (() => {
        const dateKey = addMonthsKey(pet.birthDate, nextEntry[1]);
        return { label: STAGE_LABEL[species][nextEntry[0]], dateKey, days: daysBetween(todayKey, dateKey) };
      })()
    : undefined;

  return { stage, stageLabel: STAGE_LABEL[species][stage], months, items, done, total: checkable.length, next };
}

/** 단계 이름 + 나이 구간 */
export function stageRange(species: Species, stage: LifeStage): string {
  const list = STAGE_START[species] ?? STAGE_START.other;
  const i = list.findIndex(([s]) => s === stage);
  if (i < 0) return '';
  const from = list[i][1] / 12;
  const to = list[i + 1] ? list[i + 1][1] / 12 - 1 : undefined;
  if (from === 0) return '1살 전';
  return to === undefined ? `${from}살~` : `${from}~${to}살`;
}

/** 복사용 글 */
export function ageChecklistText(petName: string, c: AgeChecklist): string {
  const mark = { done: '✅', todo: '⬜', watch: '👀' } as const;
  const lines = [`🎂 ${petName} 나이별 체크리스트 (${c.stageLabel})`, ''];
  for (const i of c.items) lines.push(`${mark[i.status]} ${i.label}${i.evidence ? ` — ${i.evidence}` : ''}`);
  lines.push('', `※ ${DISCLAIMER}`);
  return lines.join('\n');
}
