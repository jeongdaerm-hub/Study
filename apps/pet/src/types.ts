import type { Recurring } from '@daro/app-core';

/* ───────── 반려동물 ───────── */
export type Species = 'dog' | 'cat' | 'other';
export type Sex = 'M' | 'F' | 'U';

export interface Pet {
  id: string;
  name: string;
  species: Species;
  breed: string;
  sex: Sex;
  neutered: boolean;
  /** YYYY-MM-DD (모르면 빈 문자열) */
  birthDate: string;
  /** 프로필 사진 */
  photo?: string;
  createdAt: number;
  /* ── 응급 카드 (모두 선택, 없으면 빈칸) ── */
  /** 알러지 (예: 닭고기, 페니실린) */
  allergies?: string;
  /** 지병·주의할 점 (예: 심장병, 마취 주의) */
  conditions?: string;
  /** 지금 먹는 약 */
  medicines?: string;
  /** 주치 병원 이름 */
  vetName?: string;
  /** 주치 병원 전화 */
  vetPhone?: string;
  /** 돌봄 인수인계 (여행·출장 때 맡기는 동안). 없으면 안 씀 */
  handover?: CareHandover;
  /** 체형 점수 (9점 척도, 5 = 이상적). 마지막으로 고른 값 */
  bodyCondition?: { score: number; date: string; by: 'self' | 'photo' };
  /** 먹는 사료 열량 (kcal/kg, 봉지 뒷면). 하루 몇 g 인지 계산용 */
  foodKcalPerKg?: number;
  /** 보여 줄 순서 (1 = 맨 앞). 없으면 등록 순서. 가족 공유로 같이 맞춰짐 */
  order?: number;
  /* ── 자는 동안 숨 세기 (모두 선택, 없으면 안 씀) ── */
  /** 숨 세기 주기: 보호자가 고름 (지병 칸 글자로 자동 판단하지 않음: '심장사상충'도 걸려서) */
  breathPlan?: BreathPlan;
  /** 수의사가 정해 준 '이 숫자 넘으면 연락' 기준 (분당 회). 없으면 30 */
  breathVetMax?: number;
  /** 숨 세기 알림으로 만든 일정 ID */
  breathScheduleId?: string;
}

/** 숨 세기 주기: healthy 건강함(처음 2~3주 주 2~3번) · heart 심장병 진단, 증상 없음(주 1~2번) · daily 심부전 약 먹는 중 또는 수의사가 매일 하라고 함 */
export type BreathPlan = 'healthy' | 'heart' | 'daily';

/* ───────── 돌봄 인수인계 ───────── */
/** 맡은 사람이 매일 할 일 한 줄 */
export interface HandoverItem {
  id: string;
  label: string;
  /** HH:mm (선택) */
  time?: string;
}

/** 돌봄 인수인계: 기간 · 맡은 사람 · 매일 할 일 · 부탁할 점 (반려동물 정보에 함께 저장 → 가족 공유로 같이 보임) */
export interface CareHandover {
  id: string;
  /** YYYY-MM-DD (포함) */
  from: string;
  /** YYYY-MM-DD (포함) */
  to: string;
  /** 맡아 주는 사람 (예: 엄마) */
  caregiver: string;
  /** 부탁할 점 */
  notes: string;
  items: HandoverItem[];
  createdAt: number;
  /** [끝내기]를 누른 시각. 있으면 끝난 인수인계 (다음에 다시 쓰기용으로 남김) */
  endedAt?: number;
}

/* ───────── 건강수첩 ───────── */
/** 진료 기록 */
export interface VisitRecord {
  id: string;
  petId: string;
  date: string;
  hospital: string;
  reason: string;
  diagnosis: string;
  treatment: string;
  /** 원 단위 (선택) */
  cost?: number;
  photos: string[];
}

/** 검사 수치 1건 */
export interface LabItem {
  name: string;
  value: number;
  unit: string;
  /** 검사지에 적힌 참고 범위 */
  refMin?: number;
  refMax?: number;
}

export interface LabResult {
  id: string;
  petId: string;
  date: string;
  title: string;
  items: LabItem[];
  memo: string;
  /** 검사지·검진 결과지 사진 (이 폰에만 저장) */
  photos?: string[];
}

/** 예방접종 */
export interface Vaccination {
  id: string;
  petId: string;
  name: string;
  date: string;
  /** 다음 접종 예정일 (선택) → 일정 자동 등록 */
  nextDate?: string;
  hospital: string;
  /** 자동 생성된 일정 ID */
  scheduleId?: string;
}

/* ───────── 체중 ───────── */
export interface WeightEntry {
  id: string;
  petId: string;
  date: string;
  kg: number;
}

/* ───────── 생활일지 ───────── */
/**
 * walk: 산책 (강아지). breath: 자는 동안 숨 세기.
 * lump: 혹 지도 (혹 하나를 잴 때마다 한 줄, 같은 혹은 lumpId 가 같음).
 * day: 하루 점수 (좋은 날·힘든 날, 하루 한 줄)
 * 예전 앱은 산책·숨·혹·하루 점수 기록을 읽지 않고 건너뜀 (지우지 않음 → 업데이트 뒤 가족 기록 다시 받기로 들어옴)
 */
export type LogKind = 'meal' | 'water' | 'poop' | 'pee' | 'vomit' | 'note' | 'medicine' | 'mood' | 'sound' | 'walk' | 'breath' | 'lump' | 'day';

/** lump: 몸 그림 방향 (왼쪽 옆모습 · 오른쪽 옆모습 · 배 쪽) */
export type LumpView = 'left' | 'right' | 'belly';
/** lump: 보호자가 눈·손으로 확인한 변화 (병명 추측 없음) */
export type LumpSign = 'fast' | 'open' | 'pain' | 'look' | 'bother' | 'updown';

/** day: 보호자가 매긴 하루 (1 많이 힘듦 ~ 5 아주 좋음, 이 아이의 평소와 비교) */
export type DayScore = 1 | 2 | 3 | 4 | 5;

/** sound: 폰 안에서 구분한 소리 종류 (녹음 파일은 저장·전송 안 함) */
export type SoundType = 'meow' | 'purr' | 'hiss' | 'growl' | 'bark' | 'whimper' | 'howl';

/** mood: 보호자가 본 기분·행동 (긍정 3개 + 살펴볼 것) */
export type MoodSign =
  | 'play'
  | 'affection'
  | 'relaxed'
  | 'hiding'
  | 'vocal'
  | 'restless'
  | 'lethargic'
  | 'irritable'
  | 'hunched'
  | 'overgroom'
  | 'undergroom'
  | 'litter'
  | 'panting'
  | 'trembling';

/** mood: 표정 체크 5칸 (고양이 찡그림 척도 Feline Grimace Scale 항목을 보호자용 말로) */
export type FaceUnit = 'ears' | 'eyes' | 'muzzle' | 'whiskers' | 'head';
/** 0 없음 · 1 조금/잘 모르겠음 · 2 뚜렷 */
export type FaceScore = 0 | 1 | 2;
export type FaceScores = Record<FaceUnit, FaceScore>;
/** 투약: 줬어요 / 건너뜀 */
export type DoseStatus = 'given' | 'skipped';
export type PoopStatus = 'normal' | 'hard' | 'soft' | 'diarrhea' | 'blood' | 'none';
export type VomitType = 'food' | 'foam' | 'hairball' | 'blood' | 'other';
/** 소변: 정상 / 조금만 / 힘주는데 안 나옴(막힘 신호) / 피 섞임 / 화장실 밖 */
export type PeeStatus = 'normal' | 'small' | 'strain' | 'blood' | 'outside';

export interface DailyLog {
  id: string;
  petId: string;
  date: string;
  /** HH:mm */
  time: string;
  kind: LogKind;
  /** meal: g, water: ml */
  amount?: number;
  /** meal: 사료/간식 이름 */
  food?: string;
  poop?: PoopStatus;
  /** poop: 대변 점수 1~7 (퓨리나 점수표, 2~3 정상). 선택. 혈변·안 봄은 없음. 예전 앱은 이 칸을 모르고 그냥 둠 */
  poopScore?: number;
  /** poop: 고양이 등 모래에 덮여 점수를 모르겠음 */
  poopScoreUnsure?: boolean;
  /** pee: 소변 상태 (예전 앱은 소변 기록을 읽지 않고 건너뜀) */
  pee?: PeeStatus;
  vomit?: VomitType;
  memo: string;
  photos: string[];
  /** 자동 급식기가 만든 식사 기록이면 급식기 ID */
  feederId?: string;
  /** medicine: 약 이름 */
  medicine?: string;
  /** medicine: 줬어요 / 건너뜀 */
  dose?: DoseStatus;
  /** medicine: 약이 아니라 영양제면 true (없으면 약) */
  supplement?: boolean;
  /** medicine: 일정에서 기록했으면 그 일정 ID */
  scheduleId?: string;
  /** medicine: 일정의 예정 시각 (ISO). 같은 회차를 두 번 기록하지 않게 */
  dueAt?: string;
  /** note: 돌봄 인수인계 체크로 만든 기록이면 '인수인계ID:할일ID' */
  careItem?: string;
  /** medicine: 영양제 일정의 '시간 되면 자동 기록'으로 생긴 기록이면 true (못 준 날은 지우면 됨) */
  autoDose?: boolean;
  /** mood: 오늘 본 기분·행동 */
  signs?: MoodSign[];
  /** mood: 표정 체크 (고양이, 선택) */
  face?: FaceScores;
  /** day: 하루 점수 */
  dayScore?: DayScore;
  /** sound: 소리 종류별 들린 횟수 (이어진 소리는 한 번) */
  sounds?: Partial<Record<SoundType, number>>;
  /** sound: 실제로 들은 시간 (분, 소수) */
  listenMin?: number;
  /** walk: 산책한 시간 (분, 선택) */
  walkMin?: number;
  /** breath: 분당 숨 횟수 (센 횟수 × 60 ÷ 센 초) */
  breathPerMin?: number;
  /** breath: 센 시간 (초). 숫자로 바로 적었으면 없음 */
  breathSec?: number;
  /** breath: 그 시간 동안 센 횟수 */
  breathCount?: number;
  /** breath: 숨쉬기 힘들어 보였음 (입 벌리고 숨쉼·배로 힘들게 쉼 등) → 숫자와 상관없이 바로 병원 */
  breathHard?: boolean;
  /** meal·medicine: '어제랑 같게'로 옮긴 기록이면 원래 날짜 (YYYY-MM-DD). 사람이 고쳐 저장하면 없어짐. 예전 앱은 이 칸을 모르고 그냥 둠 */
  copiedFrom?: string;
  /* ── lump: 혹 지도 (서버 표를 바꾸지 않게 생활일지 한 줄로 저장) ── */
  /** 어느 혹인지 (같은 혹을 다시 재면 같은 값) */
  lumpId?: string;
  lumpView?: LumpView;
  /** 그 그림 안의 자리 (왼쪽 위 0,0 ~ 오른쪽 아래 1,1) */
  lumpX?: number;
  lumpY?: number;
  /** 가장 긴 쪽 길이 (mm). 못 쟀으면 없음 */
  lumpMm?: number;
  /** 자로 잰 게 아니라 '완두콩만 해요' 같은 어림이면 true */
  lumpRough?: boolean;
  /** 처음 발견한 날 (YYYY-MM-DD) */
  lumpSince?: string;
  lumpSigns?: LumpSign[];
  /** 젖꼭지 근처 */
  lumpNipple?: boolean;
  /** 주사 맞은 자리 (고양이) */
  lumpShot?: boolean;
  /** 이날 병원에 보여 줌 → 그 뒤의 변화만 다시 봄 */
  lumpVet?: boolean;
  /** 이날 보니 없어짐 (떼어 냄 포함) */
  lumpGone?: boolean;
}

/* ───────── 자동 급식기 ───────── */
export interface FeederSlot {
  /** HH:mm */
  time: string;
  /** 1회 급식량 (g) */
  grams: number;
  /** 급식 요일 (0=일 … 6=토). 없으면 매일 */
  days?: number[];
  /** 이 시간의 사료 (예: 건식, 습식 캔). 없으면 급식기 기본 사료 */
  food?: string;
  /** 이 시간에 폰 알림 (사람이 직접 줘야 하는 습식 등) */
  remind?: boolean;
}

/** 예외 일정: 이 기간에는 평소 급식 대신 이 급식만 (여행·맡길 때) */
export interface FeederOverride {
  id: string;
  /** YYYY-MM-DD (포함) */
  from: string;
  /** YYYY-MM-DD (포함) */
  to: string;
  /** 예: '여행 — 엄마가 봐줌, 습식 X' */
  note: string;
  /** 비어 있으면 이 기간 급식 없음 */
  slots: FeederSlot[];
}

export interface FeederPlan {
  id: string;
  petId: string;
  /** 예: '거실 급식기' */
  name: string;
  /** 사료 이름 (선택) */
  food: string;
  slots: FeederSlot[];
  /** 예외 일정 (선택) */
  overrides?: FeederOverride[];
  enabled: boolean;
  /** 여기까지의 급식은 기록을 만들었음 (ISO). 지운 기록이 다시 생기지 않게 */
  generatedUntil: string;
  createdAt: number;
}

/* ───────── 일정·알림 ───────── */
/** supplement(영양제): 투약처럼 줬어요·건너뜀을 기록하는 일정. 예전 앱은 이 일정만 건너뛰고 나머지는 그대로 읽음 */
export type ScheduleType = 'vaccine' | 'medicine' | 'supplement' | 'hospital' | 'grooming' | 'etc';

export interface Schedule extends Recurring {
  id: string;
  petId: string;
  title: string;
  type: ScheduleType;
  memo: string;
  notificationId?: string;
  /** 영양제: 시간이 되면 '줬어요'를 생활일지에 자동으로 남김 (못 준 날은 사람이 그 기록을 지움) */
  autoGiven?: boolean;
  /** autoGiven 을 켠 시각 (ISO). 그 전 회차는 자동 기록하지 않음 */
  autoSince?: string;
}

/** 저장소 전체 */
export interface PetDb {
  pets: Pet[];
  visits: VisitRecord[];
  labs: LabResult[];
  vaccines: Vaccination[];
  weights: WeightEntry[];
  logs: DailyLog[];
  schedules: Schedule[];
  feeders: FeederPlan[];
}

export type Collection = keyof PetDb;
