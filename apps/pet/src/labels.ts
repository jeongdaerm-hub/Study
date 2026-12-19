import type { DoseStatus, LogKind, PoopStatus, ScheduleType, Sex, Species, UrineStatus, VomitType } from './types.ts';

export const SPECIES_LABEL: Record<Species, string> = { dog: '강아지', cat: '고양이', other: '기타' };
export const SPECIES_EMOJI: Record<Species, string> = { dog: '🐶', cat: '🐱', other: '🐾' };
export const SEX_LABEL: Record<Sex, string> = { M: '남아', F: '여아', U: '모름' };

export const LOG_LABEL: Record<LogKind, string> = { meal: '식사', water: '음수', poop: '배변', urine: '소변', vomit: '구토', note: '메모', medicine: '투약' };
export const LOG_EMOJI: Record<LogKind, string> = { meal: '🍚', water: '💧', poop: '💩', urine: '🚽', vomit: '🤮', note: '📝', medicine: '💊' };

export const POOP_LABEL: Record<PoopStatus, string> = {
  normal: '정상',
  hard: '딱딱함',
  soft: '무름',
  diarrhea: '설사',
  blood: '혈변',
  none: '안 봄',
};

export const URINE_LABEL: Record<UrineStatus, string> = {
  normal: '정상',
  large: '양 많음',
  small: '찔끔·자주',
  blood: '피 섞임·붉은색',
  straining: '힘주는데 안 나옴',
  outside: '화장실 밖',
};

export const VOMIT_LABEL: Record<VomitType, string> = {
  food: '사료/음식',
  foam: '거품/노란 토',
  hairball: '헤어볼',
  blood: '피 섞임',
  other: '기타',
};

export const SCHEDULE_LABEL: Record<ScheduleType, string> = {
  vaccine: '예방접종',
  medicine: '투약',
  supplement: '영양제',
  hospital: '병원 방문',
  grooming: '미용',
  etc: '기타',
};
export const SCHEDULE_EMOJI: Record<ScheduleType, string> = {
  vaccine: '💉',
  medicine: '💊',
  supplement: '🌿',
  hospital: '🏥',
  grooming: '✂️',
  etc: '📌',
};

export const DOSE_LABEL: Record<DoseStatus, string> = { given: '줬어요', skipped: '건너뜀' };
