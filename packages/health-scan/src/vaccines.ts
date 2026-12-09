/**
 * 백신 이름 표준화 + 일반적인 추가접종 간격
 * (간격은 '추정' 표시와 함께 제안만 하며, 사용자가 확인 후 저장)
 */
interface VaccineDef {
  name: string;
  match: RegExp;
  /** 일반적인 추가접종 간격(개월). 수의사 지시가 우선 */
  intervalMonths: number;
}

// 순서 중요: 고양이 종합백신을 개 종합백신보다 먼저 판별
const DEFS: VaccineDef[] = [
  { name: '종합백신(FVRCP)', match: /fvrcp|fvrc|고양이\s*종합|3종/i, intervalMonths: 12 },
  { name: '종합백신(DHPPL)', match: /dhpp|dhppl|da2pp|5종|6종/i, intervalMonths: 12 },
  // 그냥 '종합백신'만 적혀 있으면 종을 모름 → 가져올 때 반려동물 종류로 결정 (vaccineForSpecies)
  { name: '종합백신', match: /종합\s*백신/i, intervalMonths: 12 },
  { name: '광견병', match: /rabies|광견/i, intervalMonths: 12 },
  { name: '코로나 장염', match: /corona|코로나/i, intervalMonths: 12 },
  { name: '켄넬코프', match: /kennel|켄넬|기관지염|bordetella/i, intervalMonths: 12 },
  { name: '인플루엔자', match: /influenza|인플루엔자|신종플루/i, intervalMonths: 12 },
  { name: '백혈병(FeLV)', match: /felv|백혈병/i, intervalMonths: 12 },
  // 동물병원 수첩의 '예방(구충)' 기록 — 접종과 같은 '예방 기록'으로 관리
  // 순서 중요: 외부기생충 → 심장사상충 → 내부 구충 ('외부 구충'이 내부 구충으로 잡히지 않게)
  { name: '외부기생충 예방', match: /외부\s*(기생충|구충)|진드기|벼룩|flea|tick|프론트라인|frontline|넥스가드(?!\s*스펙트라)|nexgard(?!\s*spectra)|브라벡토|bravecto|심파리카|simparica/i, intervalMonths: 1 },
  { name: '심장사상충 예방', match: /심장사상충\s*(예방|약|투약|투여)|하트가드|heartgard|레볼루션|revolution|애드보킷|advocate|넥스가드\s*스펙트라|nexgard\s*spectra|밀베마이신|milbemycin/i, intervalMonths: 1 },
  { name: '내부 구충', match: /구충|deworm|드론탈|drontal|파나쿠어|panacur|프라지콴텔|praziquantel/i, intervalMonths: 3 },
];

export function normalizeVaccineName(raw: string): string {
  const t = raw.trim();
  const def = DEFS.find((d) => d.match.test(t));
  return def ? def.name : t;
}

export function vaccineIntervalMonths(name: string): number | null {
  const def = DEFS.find((d) => d.name === name || d.match.test(name));
  return def ? def.intervalMonths : null;
}

/** '종합백신'처럼 종을 알 수 없는 이름 → 반려동물 종류에 맞는 백신 이름 (고양이 FVRCP, 개 DHPPL) */
export function vaccineForSpecies(name: string, species?: 'dog' | 'cat' | 'other'): string {
  if (name !== '종합백신') return name;
  if (species === 'cat') return '종합백신(FVRCP)';
  if (species === 'dog') return '종합백신(DHPPL)';
  return name;
}
