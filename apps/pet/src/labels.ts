import type { DoseStatus, FaceUnit, LogKind, MoodSign, SoundType, PeeStatus, PoopStatus, ScheduleType, Sex, Species, VomitType } from './types.ts';

/** 종을 모를 때(예전 기록 등)는 지금까지 쓰던 말 그대로 */
type MaybeSpecies = Species | undefined;

export const SPECIES_LABEL: Record<Species, string> = { dog: '강아지', cat: '고양이', other: '기타' };
export const SPECIES_EMOJI: Record<Species, string> = { dog: '🐶', cat: '🐱', other: '🐾' };
export const SEX_LABEL: Record<Sex, string> = { M: '남아', F: '여아', U: '모름' };

export const LOG_LABEL: Record<LogKind, string> = { meal: '식사', water: '음수', poop: '배변', pee: '소변', vomit: '구토', note: '메모', medicine: '투약', mood: '기분·행동', sound: '소리', walk: '산책', breath: '숨 세기', day: '하루 점수' };
export const LOG_EMOJI: Record<LogKind, string> = { meal: '🍚', water: '💧', poop: '💩', pee: '🚽', vomit: '🤮', note: '📝', medicine: '💊', mood: '🐾', sound: '🎙️', walk: '🦮', breath: '😴', day: '🗓️' };

export const POOP_LABEL: Record<PoopStatus, string> = {
  normal: '정상',
  hard: '딱딱함',
  soft: '무름',
  diarrhea: '설사',
  blood: '혈변',
  none: '변 안 눔', // 저장값 none 그대로, 화면 글만 (01 12-26 확정)
};
/** 배변 칩 아래 늘 보이는 한 줄: 까만 변(위·장 위쪽 출혈일 수 있음)도 혈변으로 고르게 (01 12-26 확정) */
export const POOP_BLOOD_HINT = '혈변: 피가 보이거나 까맣고 끈적한 변도 여기에 골라 주세요';

export const PEE_LABEL: Record<PeeStatus, string> = {
  normal: '정상',
  small: '조금만',
  strain: '힘주는데 안 나옴',
  blood: '피 섞임',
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

/** 기분·행동: 보호자가 눈으로 볼 수 있는 것만 (판정이 아니라 기록) */
export const MOOD_SIGN_LABEL: Record<MoodSign, string> = {
  play: '잘 놀아요',
  affection: '다가와 애교',
  relaxed: '편하게 잠',
  hiding: '숨어 있어요',
  vocal: '평소보다 많이 울어요',
  restless: '안절부절·서성임',
  lethargic: '기운 없음',
  irritable: '만지면 싫어해요',
  hunched: '웅크린 자세',
  overgroom: '한 곳을 계속 핥아요',
  undergroom: '그루밍 안 해요',
  litter: '화장실 밖 실수',
  panting: '쉴 때 헐떡임',
  trembling: '몸을 떨어요',
};

export const SOUND_LABEL: Record<SoundType, string> = {
  meow: '야옹',
  purr: '그르릉',
  hiss: '하악',
  growl: '으르렁',
  bark: '멍멍',
  whimper: '낑낑',
  howl: '하울링',
};

/* ───────── 종에 따라 바뀌는 말 (강아지는 산책·실내 배변·짖음 기준, 고양이·기타는 지금까지 그대로) ───────── */
const PEE_LABEL_DOG: Partial<Record<PeeStatus, string>> = { outside: '정해진 곳 밖 (실수)' };
const MOOD_SIGN_LABEL_DOG: Partial<Record<MoodSign, string>> = { litter: '배변 실수', vocal: '평소보다 많이 짖거나 낑낑' };

export const peeLabel = (v: PeeStatus, species?: MaybeSpecies): string => (species === 'dog' && PEE_LABEL_DOG[v]) || PEE_LABEL[v];
export const moodSignLabel = (v: MoodSign, species?: MaybeSpecies): string => (species === 'dog' && MOOD_SIGN_LABEL_DOG[v]) || MOOD_SIGN_LABEL[v];

/** 고를 수 있는 구토 종류: 헤어볼은 고양이·기타만 (강아지 예전 기록에 헤어볼이 있으면 고칠 때는 그대로 보임) */
export function vomitTypesFor(species: MaybeSpecies, current?: VomitType): VomitType[] {
  return (Object.keys(VOMIT_LABEL) as VomitType[]).filter((v) => v !== 'hairball' || species !== 'dog' || current === 'hairball');
}

/** 발자국 자리 아이콘: 강아지는 🐶, 고양이·기타는 예전 그대로 🐾 */
export const pawFor = (species?: MaybeSpecies): string => (species === 'dog' ? '🐶' : '🐾');
/** 기록 종류 아이콘 (기분·행동만 종에 따라 발자국 자리가 바뀜) */
export const logEmoji = (k: LogKind, species?: MaybeSpecies): string => (k === 'mood' ? pawFor(species) : LOG_EMOJI[k]);
/** 탭 화면 제목: '초코의 생활일지' (이름이 없으면 제목만) */
export const petTitle = (name: string | undefined, title: string): string => (name?.trim() ? `${name.trim()}의 ${title}` : title);
