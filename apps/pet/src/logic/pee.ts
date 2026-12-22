/**
 * 소변 기록과 막힘 신호 (반려동물 기준 기능 1번)
 *  - 힘주는데 안 나옴 (24시간 안) → 바로 병원. 수컷 고양이는 요도가 막혔을 수 있는 응급
 *  - 피 섞인 소변 (7일) → 병원 권장
 *  - 조금만 2번 이상 (이틀), 화장실 밖 (7일), 1~7일 전 힘주기만 함 → 지켜보기
 *  - 평소 매일 소변을 적는 아이(최근 7일 중 5일 이상)인데 하루 넘게 기록이 없으면 → 확인해 보기
 *    (기록을 안 하는 집에서는 '모름'이라 알리지 않음)
 *  - 진단이 아니라 병원에 가 볼 신호만 알려 줌
 *  - 강아지: '화장실 밖'은 '정해진 곳 밖'으로, 수컷 강아지는 결석이 요도를 막을 수 있어 힘주기만 하면 응급 안내
 * 근거: 일리노이대 수의대 'Blocked Cats', VCA·PetMD 고양이 하부요로질환 안내, Merck 수의 매뉴얼 'Urinary Emergencies in Dogs'
 */
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet } from '../types.ts';
import type { Level, Signal } from './logs.ts';

type PetLike = Pick<Pet, 'id' | 'species' | 'sex'>;

const HOUR = 3_600_000;

/** 기록 시각 (날짜 + HH:mm, 폰 시간대) */
export function logTime(l: Pick<DailyLog, 'date' | 'time'>): number {
  const [y, mo, d] = l.date.split('-').map(Number);
  const [h, mi] = l.time.split(':').map(Number);
  return new Date(y, mo - 1, d, h || 0, mi || 0).getTime();
}

/** 그날 소변 본 횟수 (힘주기만 하고 안 나온 기록은 뺌) */
export function peeCount(logs: DailyLog[], petId: string, date: string): number {
  return logs.filter((l) => l.petId === petId && l.kind === 'pee' && l.date === date && l.pee !== 'strain').length;
}

/** 수컷 고양이(막힘이 거의 수컷에게 생김)면 true */
export const isMaleCat = (pet: PetLike) => pet.species === 'cat' && pet.sex === 'M';
/** 수컷 강아지 (결석이 요도에 걸려 막히는 일이 주로 수컷에게 생김, Merck) */
export const isMaleDog = (pet: PetLike) => pet.species === 'dog' && pet.sex === 'M';

/** 소변 힘주기 경고 (기록 창·상태 줄 같은 말) */
export function strainMessage(pet: PetLike | undefined): string {
  if (pet && isMaleCat(pet)) return '소변을 못 보고 힘주기만 했어요. 수컷 고양이는 요도가 막혔을 수 있어서 바로 병원(응급)에 가 보세요.';
  if (pet && isMaleDog(pet)) return '소변을 못 보고 힘주기만 했어요. 수컷 강아지는 결석으로 요도가 막혔을 수 있어서 바로 병원(응급)에 가 보세요.';
  return '소변을 못 보고 힘주기만 했어요. 막혔을 수 있으니 바로 병원에 문의하세요.';
}

const pad = (n: number) => String(n).padStart(2, '0');
const whenText = (t: number, now: Date) => {
  const d = new Date(t);
  const sameDay = toDateKey(d) === toDateKey(now);
  return `${sameDay ? '오늘' : `${d.getMonth() + 1}/${d.getDate()}`} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function peeSignal(logs: DailyLog[], pet: PetLike, now = new Date()): Signal & { used: boolean } {
  const nowMs = now.getTime();
  const weekFrom = toDateKey(addDays(now, -6));
  const today = toDateKey(now);
  const mine = logs.filter((l) => l.petId === pet.id && l.kind === 'pee' && l.date <= today);
  const week = mine.filter((l) => l.date >= weekFrom);
  const used = week.length > 0;
  const result = (level: Level, message: string) => ({ level, message, used: true });

  const strainRecent = week.filter((l) => l.pee === 'strain' && nowMs - logTime(l) <= 24 * HOUR && logTime(l) <= nowMs);
  if (strainRecent.length) {
    return result('vet', strainMessage(pet));
  }
  if (week.some((l) => l.pee === 'blood')) return result('vet', '최근 7일 안에 피 섞인 소변이 있었어요. 병원 진료를 권장해요.');

  const twoDays = new Set([today, toDateKey(addDays(now, -1))]);
  const small = week.filter((l) => l.pee === 'small' && twoDays.has(l.date)).length;
  if (small >= 2) {
    return result(
      'watch',
      `이틀 동안 소변이 조금만 나온 게 ${small}번이에요. 자주 들락거리거나 힘주면 막힘 신호일 수 있어요${isMaleCat(pet) ? ' (수컷 고양이는 특히)' : isMaleDog(pet) ? ' (수컷 강아지는 특히)' : ''}.`,
    );
  }
  if (week.some((l) => l.pee === 'strain')) return result('watch', '이번 주에 소변을 힘주기만 한 적이 있어요. 다시 그러면 바로 병원에 가 보세요.');
  if (week.some((l) => l.pee === 'outside')) return result('watch', `이번 주에 ${pet.species === 'dog' ? '정해진 곳이 아닌 데' : '화장실 밖에'} 소변을 봤어요. 아프거나 불편하다는 신호일 수 있어요.`);

  // 평소 매일 적는 아이인데 하루 넘게 소변 기록이 없으면
  const prevDays = new Set(mine.filter((l) => l.date < today && l.date >= toDateKey(addDays(now, -7))).map((l) => l.date));
  const done = mine.filter((l) => l.pee !== 'strain' && logTime(l) <= nowMs);
  const last = done.reduce<number | undefined>((a, l) => (a === undefined || logTime(l) > a ? logTime(l) : a), undefined);
  if (prevDays.size >= 5 && last !== undefined && nowMs - last > 24 * HOUR) {
    return result('watch', `마지막 소변 기록이 ${whenText(last, now)}이에요. 하루 넘게 소변을 안 봤다면 바로 병원에 문의하세요.`);
  }

  if (!used) return { level: 'ok', message: '최근 7일 소변 기록이 없어요.', used: false };
  const n = peeCount(logs, pet.id, today);
  return result('ok', n ? `오늘 소변 ${n}번` : `소변 상태 양호${last !== undefined ? ` (마지막 ${whenText(last, now)})` : ''}`);
}
