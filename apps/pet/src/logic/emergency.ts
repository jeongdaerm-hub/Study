/**
 * F6 응급 카드: 응급할 때 바로 보여 줄 한 장
 *  - 반려동물 정보에 적어 둔 알러지·지병·약·주치 병원 + 기록에서 뽑은 체중·투약 일정·최근 진료
 *  - 폰에 저장된 기록만 써서 인터넷이 없어도 열림
 */
import { toDateKey } from '@daro/app-core/logic.ts';
import type { Pet, PetDb } from '../types.ts';
import { SEX_LABEL, SPECIES_LABEL } from '../labels.ts';
import { ageText } from './age.ts';
import { sortByDate } from './weight.ts';
import { latestVaccines } from './health.ts';
import { isDoseType, recentlyGiven, type DoseWhich } from './doses.ts';

/** 저장된 값이 글자가 아니면(손상·옛 버전) 빈칸으로 */
export const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 반려동물 소개 한 줄: '고양이 · 먼치킨 · 6살 · 남아(중성화)' */
export function petLine(pet: Pet, today = new Date()): string {
  return [
    SPECIES_LABEL[pet.species],
    text(pet.breed),
    ageText(pet.birthDate, today),
    (SEX_LABEL[pet.sex] ?? '') + (pet.neutered ? '(중성화)' : ''),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 일정에 등록된 투약 (반복 중이거나 아직 안 끝난 것), 제목 기준 중복 없이 */
export function scheduledMedicines(db: PetDb, petId: string, now = new Date(), which: DoseWhich = 'all'): string[] {
  const today = toDateKey(now);
  const out: string[] = [];
  for (const s of db.schedules) {
    if (s.petId !== petId || !isDoseType(s.type)) continue;
    if (which !== 'all' && (which === 'supplement') !== (s.type === 'supplement')) continue;
    const active = s.repeat !== 'none' || (!s.done && toDateKey(new Date(s.dateTime)) >= today);
    const title = text(s.title);
    if (active && title && !out.includes(title)) out.push(title);
  }
  return out;
}

/** 대소문자 무시하고 중복 없이, 적어 둔 '먹는 약'과 같은 이름은 빼고 */
function uniqueExcept(list: string[], written: string): string[] {
  const w = written.toLowerCase();
  return list.filter((m, i, all) => all.findIndex((x) => x.toLowerCase() === m.toLowerCase()) === i && m.toLowerCase() !== w);
}

export interface EmergencyCard {
  name: string;
  line: string;
  weight?: { kg: number; date: string };
  allergies: string;
  conditions: string;
  medicines: string;
  /** 투약 일정 + 최근 7일 준 약 (영양제 빼고) */
  scheduledMeds: string[];
  /** 영양제 일정 + 최근 7일 준 영양제: 약과 따로 보여 줌 (수의사가 약·영양제를 구분하게 · 2026-12 웹 점검 U10) */
  supplements: string[];
  vetName: string;
  vetPhone: string;
  /** 주치 병원을 안 적었을 때: 가장 최근 진료 병원 */
  recentHospital?: string;
  lastVisit?: { date: string; hospital: string; reason: string };
  vaccines: { name: string; date: string }[];
  /** 비어 있는 칸 (채우라고 안내) */
  missing: string[];
}

export function buildEmergencyCard(db: PetDb, pet: Pet, now = new Date()): EmergencyCard {
  const weights = sortByDate(db.weights.filter((w) => w.petId === pet.id));
  const latest = weights[weights.length - 1];
  const visits = db.visits.filter((v) => v.petId === pet.id).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const last = visits[0];
  const vaccines = latestVaccines(db.vaccines.filter((v) => v.petId === pet.id))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((v) => ({ name: text(v.name), date: v.date }));

  const card: EmergencyCard = {
    name: pet.name,
    line: petLine(pet, now),
    weight: latest ? { kg: latest.kg, date: latest.date } : undefined,
    allergies: text(pet.allergies),
    conditions: text(pet.conditions),
    medicines: text(pet.medicines),
    // 일정에 등록된 투약 + 최근 7일 실제로 준 약 (적어 둔 '먹는 약'과 겹치면 뺌). 영양제는 따로
    scheduledMeds: uniqueExcept([...scheduledMedicines(db, pet.id, now, 'medicine'), ...recentlyGiven(db.logs, pet.id, now, 7, 'medicine')], text(pet.medicines)),
    supplements: uniqueExcept([...scheduledMedicines(db, pet.id, now, 'supplement'), ...recentlyGiven(db.logs, pet.id, now, 7, 'supplement')], text(pet.medicines)),
    vetName: text(pet.vetName),
    vetPhone: text(pet.vetPhone),
    lastVisit: last ? { date: last.date, hospital: text(last.hospital), reason: text(last.reason) } : undefined,
    vaccines,
    missing: [],
  };
  if (!card.vetName) card.recentHospital = visits.map((v) => text(v.hospital)).find(Boolean);
  if (!card.allergies) card.missing.push('알러지');
  if (!card.conditions) card.missing.push('지병·주의할 점');
  if (!card.medicines && !card.scheduledMeds.length && !card.supplements.length) card.missing.push('먹는 약');
  if (!card.vetPhone) card.missing.push('주치 병원 전화');
  return card;
}

/** 복사해서 메시지로 보낼 글 */
export function emergencyText(c: EmergencyCard): string {
  const lines = [`🚑 ${c.name} 응급 카드`, c.line];
  lines.push(`체중: ${c.weight ? `${c.weight.kg}kg (${c.weight.date})` : '기록 없음'}`);
  lines.push(`알러지: ${c.allergies || '적어 둔 내용 없음'}`);
  lines.push(`지병·주의: ${c.conditions || '적어 둔 내용 없음'}`);
  const meds = [c.medicines, ...c.scheduledMeds].filter(Boolean).join(', ');
  lines.push(`먹는 약: ${meds || '적어 둔 내용 없음'}`);
  if (c.supplements.length) lines.push(`영양제: ${c.supplements.join(', ')}`);
  const vet = [c.vetName || (c.recentHospital ? `${c.recentHospital}(최근 진료)` : ''), c.vetPhone].filter(Boolean).join(' ');
  lines.push(`주치 병원: ${vet || '적어 둔 내용 없음'}`);
  if (c.lastVisit) lines.push(`최근 진료: ${c.lastVisit.date} ${c.lastVisit.hospital} ${c.lastVisit.reason}`.trim());
  if (c.vaccines.length) lines.push(`접종: ${c.vaccines.map((v) => `${v.name} ${v.date}`).join(', ')}`);
  return lines.join('\n');
}
