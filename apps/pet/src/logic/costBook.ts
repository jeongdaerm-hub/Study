/**
 * F3 진료비 가계부: 진료 기록에 적어 둔 진료비로 월별·항목별·병원별 합계
 *  - 새로 입력할 것 없이 기존 진료 기록(cost)만 사용 (서버 변경 없음)
 *  - 항목은 진료 사유·진단·처치 글자로 자동 분류 (참고용)
 */
import { toDateKey } from '@daro/app-core/logic.ts';
import type { VisitRecord } from '../types.ts';

export type CostCategory = 'emergency' | 'dental' | 'surgery' | 'vaccine' | 'checkup' | 'test' | 'medicine' | 'treatment';

export const COST_CATEGORY_LABEL: Record<CostCategory, string> = {
  emergency: '응급·입원',
  dental: '치과',
  surgery: '수술',
  vaccine: '예방접종·구충',
  checkup: '건강검진',
  test: '검사',
  medicine: '약·처방',
  treatment: '진료·치료',
};

/** 위에서부터 먼저 맞는 항목으로 (예: '건강검진 혈액검사' → 건강검진) */
const RULES: [CostCategory, RegExp][] = [
  ['emergency', /응급|야간|입원/],
  ['dental', /치과|스케일링|치석|발치|구강|잇몸|치아/],
  ['surgery', /수술|중성화|마취|봉합/],
  ['vaccine', /접종|백신|광견병|구충|심장사상충|사상충/],
  ['checkup', /검진|정기 ?검사/],
  ['test', /검사|혈액|엑스레이|x-?ray|초음파|\bct\b|mri|소변|분변/i],
  ['medicine', /처방|투약|연고|안약|약 ?처방|약값|약만/],
];

export function costCategory(v: Pick<VisitRecord, 'reason' | 'diagnosis' | 'treatment'>): CostCategory {
  const t = [v.reason, v.diagnosis, v.treatment].filter((x) => typeof x === 'string').join(' ');
  return RULES.find(([, re]) => re.test(t))?.[0] ?? 'treatment';
}

/** 진료비로 쓸 수 있는 값만 (잘못 들어온 값은 0) */
export const costOf = (v: Pick<VisitRecord, 'cost'>): number =>
  typeof v.cost === 'number' && Number.isFinite(v.cost) && v.cost > 0 ? Math.round(v.cost) : 0;

export interface CostBucket {
  key: string;
  label: string;
  total: number;
  count: number;
}

export interface CostBook {
  year: number | 'all';
  total: number;
  /** 진료비가 적힌 진료 수 */
  count: number;
  avg: number;
  /** 진료비를 안 적은 진료 수 */
  missing: number;
  /** 연도를 고르면 1~12월, 전체면 연도별 */
  periods: CostBucket[];
  byCategory: CostBucket[];
  byHospital: CostBucket[];
  top: VisitRecord[];
  /** 같은 기간 작년 합계 (연도를 골랐을 때) */
  prevTotal?: number;
  years: number[];
}

const sum = (list: VisitRecord[]) => list.reduce((a, v) => a + costOf(v), 0);
const desc = (a: CostBucket, b: CostBucket) => b.total - a.total || b.count - a.count;

function group(list: VisitRecord[], keyOf: (v: VisitRecord) => string, labelOf: (k: string) => string): CostBucket[] {
  const m = new Map<string, CostBucket>();
  for (const v of list) {
    const k = keyOf(v);
    const b = m.get(k) ?? { key: k, label: labelOf(k), total: 0, count: 0 };
    b.total += costOf(v);
    b.count += 1;
    m.set(k, b);
  }
  return [...m.values()].sort(desc);
}

/**
 * @param petIds 이 반려들의 진료만 (가족이 여러 마리면 전부 넘기면 됨)
 * @param year 연도, 또는 'all'
 */
export function buildCostBook(visits: VisitRecord[], petIds: string[], year: number | 'all', now = new Date()): CostBook {
  const mine = visits.filter((v) => petIds.includes(v.petId) && typeof v.date === 'string' && /^\d{4}-\d{2}/.test(v.date));
  const inYear = (v: VisitRecord, y: number) => v.date.startsWith(`${y}-`);
  const scoped = year === 'all' ? mine : mine.filter((v) => inYear(v, year));
  const paid = scoped.filter((v) => costOf(v) > 0);

  const years = [...new Set([now.getFullYear(), ...mine.filter((v) => costOf(v) > 0).map((v) => Number(v.date.slice(0, 4)))])].sort((a, b) => b - a);

  let periods: CostBucket[];
  if (year === 'all') {
    periods = group(paid, (v) => v.date.slice(0, 4), (k) => `${k}년`).sort((a, b) => (a.key < b.key ? -1 : 1));
  } else {
    periods = Array.from({ length: 12 }, (_, i) => {
      const key = `${year}-${String(i + 1).padStart(2, '0')}`;
      const list = paid.filter((v) => v.date.startsWith(key));
      return { key, label: `${i + 1}월`, total: sum(list), count: list.length };
    });
  }

  // 작년 같은 기간: 올해면 오늘 날짜까지만 비교
  let prevTotal: number | undefined;
  if (year !== 'all') {
    const cut = year === now.getFullYear() ? toDateKey(now).slice(5, 10) : '12-31';
    const prev = mine.filter((v) => inYear(v, year - 1) && v.date.slice(5, 10) <= cut);
    prevTotal = prev.some((v) => costOf(v) > 0) ? sum(prev) : undefined;
  }

  const total = sum(paid);
  return {
    year,
    total,
    count: paid.length,
    avg: paid.length ? Math.round(total / paid.length) : 0,
    missing: scoped.length - paid.length,
    periods,
    byCategory: group(paid, (v) => costCategory(v), (k) => COST_CATEGORY_LABEL[k as CostCategory]),
    byHospital: group(paid, (v) => (typeof v.hospital === 'string' && v.hospital.trim()) || '', (k) => k || '병원 미입력'),
    top: [...paid].sort((a, b) => costOf(b) - costOf(a) || (a.date < b.date ? 1 : -1)).slice(0, 5),
    prevTotal,
    years,
  };
}

export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** 카톡·메모로 보낼 글 */
export function costBookText(b: CostBook, who: string): string {
  const L: string[] = [];
  L.push(`💰 ${who} 진료비 ${b.year === 'all' ? '전체' : `${b.year}년`}`);
  L.push(`합계 ${won(b.total)} · 진료 ${b.count}회 · 1회 평균 ${won(b.avg)}`);
  if (b.prevTotal !== undefined) L.push(`작년 같은 기간 ${won(b.prevTotal)}`);
  if (b.missing) L.push(`(진료비를 안 적은 진료 ${b.missing}회는 빠짐)`);
  const periods = b.periods.filter((p) => p.total > 0);
  if (periods.length) {
    L.push('', b.year === 'all' ? '[연도별]' : '[월별]');
    periods.forEach((p) => L.push(`${p.label} ${won(p.total)} (${p.count}회)`));
  }
  if (b.byCategory.length) {
    L.push('', '[항목별, 기록 내용으로 자동 분류]');
    b.byCategory.forEach((c) => L.push(`${c.label} ${won(c.total)} (${c.count}회)`));
  }
  if (b.byHospital.length) {
    L.push('', '[병원별]');
    b.byHospital.slice(0, 5).forEach((c) => L.push(`${c.label} ${won(c.total)} (${c.count}회)`));
  }
  return L.join('\n');
}
