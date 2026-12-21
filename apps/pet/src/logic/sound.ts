/**
 * 소리 기록 (AI 마음 읽기 C단계): 폰 안에서 소리 종류만 구분한 결과를 세고, 평소와 비교
 *  - 소리 구분은 YAMNet(소리 521종 구분 모델)을 폰 안에서 돌림. 녹음 파일은 저장·전송 안 함
 *  - 이 파일은 계산만 함 (브라우저·마이크와 무관해서 테스트 가능)
 *  - '울음 번역'이 아니라 '어떤 소리가 몇 번 들렸는지'만 셈. 참고 정보, 진단 아님
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, SoundType, Species } from '../types.ts';
import type { Level } from './logs.ts';
import { SOUND_LABEL } from '../labels.ts';

/** 소리 엔진 버전 (apps/pet/package.json 의 @mediapipe/tasks-audio 와 같아야 함, 테스트로 확인) */
export const MEDIAPIPE_AUDIO_VERSION = '1.3.0';
/** 모델 파일 SHA-256 (web-static/ml/yamnet-1/yamnet.tflite) */
export const YAMNET_SHA256 = '4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf';

export const SOUND_TYPES: SoundType[] = ['meow', 'purr', 'hiss', 'growl', 'bark', 'whimper', 'howl'];

/** YAMNet 이름 → 우리 소리 종류 (사람 소리 'Whimper' 는 빼고 'Whimper (dog)' 만) */
export const YAMNET_MAP: Record<string, SoundType> = {
  Meow: 'meow',
  Caterwaul: 'meow',
  Purr: 'purr',
  Hiss: 'hiss',
  Growling: 'growl',
  Bark: 'bark',
  'Bow-wow': 'bark',
  Yip: 'bark',
  'Whimper (dog)': 'whimper',
  Howl: 'howl',
};
/** 이 점수 이상일 때만 들렸다고 봄 */
export const SOUND_MIN_SCORE = 0.25;

export const LISTEN_MINUTES = [1, 10, 30] as const;
export const SOUND_PRIVACY = '소리는 폰 안에서만 종류를 구분해요. 녹음 파일은 저장하지도, 밖으로 보내지도 않아요.';
export const SOUND_DISCLAIMER = '어떤 소리가 몇 번 들렸는지 세는 참고 정보예요. 울음의 뜻을 번역하거나 진단하지 않아요.';

/** 종마다 '울음' 으로 볼 소리 */
export function vocalTypes(species: Species): SoundType[] {
  if (species === 'cat') return ['meow'];
  if (species === 'dog') return ['bark', 'whimper', 'howl'];
  return ['meow', 'bark', 'whimper', 'howl'];
}
const ALERT_TYPES: SoundType[] = ['hiss', 'growl'];

/** 한 구간(약 1초)의 분류 결과에서 가장 점수가 높은 반려동물 소리 */
export function pickSound(categories: { categoryName: string; score: number }[]): SoundType | null {
  let best: { t: SoundType; score: number } | null = null;
  for (const c of categories) {
    const t = YAMNET_MAP[c.categoryName];
    if (!t || c.score < SOUND_MIN_SCORE) continue;
    if (!best || c.score > best.score) best = { t, score: c.score };
  }
  return best?.t ?? null;
}

/** 구간마다 들어오는 결과를 세는 계수기: 이어진 같은 소리는 한 번 */
export class SoundCounter {
  counts: Partial<Record<SoundType, number>> = {};
  seconds = 0;
  private last: SoundType | null = null;
  add(sound: SoundType | null, windowSec: number) {
    this.seconds += windowSec;
    if (sound && sound !== this.last) this.counts[sound] = (this.counts[sound] ?? 0) + 1;
    this.last = sound;
  }
  get minutes() {
    return Math.round((this.seconds / 60) * 10) / 10;
  }
}

/** 생활일지 한 줄: '10분 듣기 · 야옹 4번 · 그르릉 1번' */
export function soundDetail(l: DailyLog): string {
  const parts = [`${l.listenMin ?? 0}분 듣기`];
  const heard = SOUND_TYPES.filter((t) => (l.sounds?.[t] ?? 0) > 0);
  if (!heard.length) parts.push('들린 소리 없음');
  for (const t of heard) parts.push(`${SOUND_LABEL[t]} ${l.sounds![t]}번`);
  return parts.join(' · ');
}

export interface SoundSignal {
  key: string;
  level: Level;
  icon: string;
  text: string;
  concern: boolean;
}

const MIN_LISTEN = 1;
const per10 = (n: number, min: number) => (min > 0 ? (n / min) * 10 : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * 최근 3일(오늘 포함) 소리 듣기 vs 그 전 14일
 *  - 울음: 최근 2번 이상, 평소 3번 이상 들었을 때만. 10분당 횟수가 평소의 2배 이상이고 2번 넘게 차이 나면 알림
 *  - 하악·으르렁: 최근 3일 합쳐 2번 이상이면 알림
 */
export function soundSignals(logs: DailyLog[], petId: string, species: Species, now = new Date()): SoundSignal[] {
  const recentKeys = new Set(Array.from({ length: 3 }, (_, i) => toDateKey(addDays(now, -i))));
  const baseKeys = new Set(Array.from({ length: 14 }, (_, i) => toDateKey(addDays(now, -(3 + i)))));
  const sessions = logs.filter((l) => l.petId === petId && l.kind === 'sound' && (l.listenMin ?? 0) >= MIN_LISTEN);
  const recent = sessions.filter((l) => recentKeys.has(l.date));
  const base = sessions.filter((l) => baseKeys.has(l.date));
  const out: SoundSignal[] = [];
  const vocal = vocalTypes(species);
  const sum = (list: DailyLog[], types: SoundType[]) => list.reduce((a, l) => a + types.reduce((b, t) => b + (l.sounds?.[t] ?? 0), 0), 0);
  const mins = (list: DailyLog[]) => list.reduce((a, l) => a + (l.listenMin ?? 0), 0);

  if (recent.length >= 2 && base.length >= 3) {
    const r = per10(sum(recent, vocal), mins(recent));
    const b = per10(sum(base, vocal), mins(base));
    if (r >= b * 2 && r - b > 2) {
      const name = species === 'dog' ? '짖음·낑낑' : '울음';
      out.push({
        key: 'sound-vocal',
        level: 'watch',
        icon: '🎙️',
        text: `최근 소리 듣기에서 ${name}이 평소보다 많아요 (10분에 ${round1(r)}번, 평소 ${round1(b)}번)`,
        concern: true,
      });
    }
  }
  const alert = sum(recent, ALERT_TYPES);
  if (alert >= 2) {
    const names = ALERT_TYPES.filter((t) => recent.some((l) => (l.sounds?.[t] ?? 0) > 0)).map((t) => SOUND_LABEL[t]);
    out.push({ key: 'sound-alert', level: 'watch', icon: '🎙️', text: `최근 3일 소리 듣기에서 ${names.join('·')} 소리가 ${alert}번 들렸어요`, concern: true });
  }
  return out;
}

/** 병원 요약용: 기간 안 하악·으르렁 횟수 */
export function alertSoundCount(logs: DailyLog[], petId: string, from: string, to: string): number {
  return logs
    .filter((l) => l.petId === petId && l.kind === 'sound' && l.date >= from && l.date <= to)
    .reduce((a, l) => a + ALERT_TYPES.reduce((b, t) => b + (l.sounds?.[t] ?? 0), 0), 0);
}

export const isSounds = (x: unknown): boolean =>
  typeof x === 'object' &&
  x !== null &&
  !Array.isArray(x) &&
  Object.entries(x as Record<string, unknown>).every(
    ([k, v]) => (SOUND_TYPES as string[]).includes(k) && typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100000,
  );
