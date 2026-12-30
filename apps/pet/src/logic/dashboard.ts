import { sortByUpcoming, toDateKey } from '@daro/app-core/logic.ts';
import type { PetDb, Schedule } from '../types.ts';
import { abnormalItems, latestVaccines, vaccineStatus } from './health.ts';
import { poopSignal, vomitSignal, type Level } from './logs.ts';
import { weightTrend } from './weight.ts';
import { peeSignal } from './pee.ts';
import { findUnusual, usualLine } from './unusual.ts';
import { dayScoreSignal } from './dayScore.ts';
import { moodSignals } from './mood.ts';
import { soundSignals } from './sound.ts';
import { walkSignal } from './speciesView.ts';
import { breathSignal } from './breath.ts';
import { lumpSignal } from './lump.ts';

export interface StatusItem {
  key: string;
  level: Level;
  icon: string;
  text: string;
}

/** 오늘 할 일: 오늘 일정 + 놓친(지난·미완료) 일정 */
export function todayTasks(schedules: Schedule[], petId: string, now = new Date()): Schedule[] {
  const today = toDateKey(now);
  return sortByUpcoming(
    schedules.filter((s) => {
      if (s.petId !== petId) return false;
      const d = toDateKey(new Date(s.dateTime));
      return d === today || (!s.done && d < today);
    }),
  );
}

/** 상태 요약: 위험도 높은 순 */
export function statusItems(db: PetDb, petId: string, now = new Date()): StatusItem[] {
  const items: StatusItem[] = [];
  const poop = poopSignal(db.logs, petId, now);
  items.push({ key: 'poop', level: poop.level, icon: '💩', text: poop.message });

  const vomit = vomitSignal(db.logs, petId, now);
  items.push({ key: 'vomit', level: vomit.level, icon: '🤮', text: vomit.message });

  // 소변: 소변을 적는 아이만 (안 적는 집 화면은 예전 그대로)
  const pet = db.pets.find((p) => p.id === petId);
  if (pet) {
    const pee = peeSignal(db.logs, pet, now);
    if (pee.used || pee.level !== 'ok') items.push({ key: 'pee', level: pee.level, icon: '🚽', text: pee.message });
    // 산책: 강아지이고 산책을 적는 아이만 (참고 줄, 경고 없음)
    const walk = walkSignal(db.logs, pet.id, pet.species, now);
    if (walk) items.push({ key: 'walk', level: walk.level, icon: '🦮', text: walk.message });
    // 하루 점수: 최근 2주에 매긴 아이만 (안 매기는 집 화면은 예전 그대로)
    const day = dayScoreSignal(db.logs, pet.id, now);
    if (day) items.push({ key: 'day', level: day.level, icon: '🗓️', text: day.message });
    // 자는 동안 숨: 숨을 세는 아이만 (안 세는 집 화면은 예전 그대로)
    const breath = breathSignal(db.logs, pet, now);
    if (breath.used) items.push({ key: 'breath', level: breath.level, icon: '😴', text: breath.message });
    // 혹: 혹 지도에 적은 아이만 (안 적는 집 화면은 예전 그대로)
    const lump = lumpSignal(db.logs, pet, now);
    if (lump) items.push({ key: 'lump', level: lump.level, icon: '📍', text: lump.message });
  }

  const w = weightTrend(db.weights.filter((x) => x.petId === petId));
  items.push({ key: 'weight', level: w.level, icon: '⚖️', text: w.message });

  // 평소와 다름: 이 아이의 2주 평균과 비교 (체중은 한 달 변화 알림이 이미 떴으면 겹쳐서 안 보여 줌)
  const unusual = findUnusual(db.logs, db.weights, petId, now);
  for (const u of unusual.items) {
    if (u.key === 'weight' && w.level !== 'ok') continue;
    items.push({ key: `unusual-${u.key}`, level: u.level, icon: u.icon, text: `평소와 다름: ${u.text}` });
  }
  const usual = usualLine(unusual);
  if (usual) items.push({ key: 'usual', level: 'ok', icon: '📈', text: usual });

  // 마음 신호: 보호자가 체크한 기분·행동·표정 (참고 정보, 진단 아님)
  const species = db.pets.find((p) => p.id === petId)?.species ?? 'other';
  const mood = [...moodSignals(db.logs, petId, now, species), ...soundSignals(db.logs, petId, species, now)];
  for (const m of mood) items.push({ key: m.key, level: m.level, icon: m.icon, text: m.text });
  // 식사·물 변화와 행동 변화가 같이 보이면 한 줄로 묶어서 먼저 보여 줌
  const bodyChange = unusual.items.filter((u) => u.key !== 'weight');
  if (bodyChange.length && mood.some((m) => m.concern && m.level !== 'ok')) {
    const level: Level = mood.some((m) => m.level === 'vet') || bodyChange.some((u) => u.level === 'vet') ? 'vet' : 'watch';
    items.unshift({
      key: 'mood-combo',
      level,
      icon: '💭',
      text: `${bodyChange.map((u) => (u.key === 'water' ? '물' : '식사')).filter((v, i, a) => a.indexOf(v) === i).join('·')} 변화와 행동 변화가 같이 보여요. 불편하거나 스트레스일 수 있어요 (참고, 진단 아님)`,
    });
  }

  const vaccines = latestVaccines(db.vaccines.filter((v) => v.petId === petId));
  const overdue = vaccines.filter((v) => vaccineStatus(v, now) === 'overdue');
  const soon = vaccines.filter((v) => vaccineStatus(v, now) === 'soon');
  if (overdue.length) items.push({ key: 'vac', level: 'vet', icon: '💉', text: `접종 기한 지남: ${overdue.map((v) => v.name).join(', ')}` });
  // 곧 맞을 접종은 '할 일'이지 건강 이상이 아니라서 관찰 배지·종합 단계에 넣지 않음 (경고 피로 줄이기, 2026-12 디자인 점검 D3)
  else if (soon.length) items.push({ key: 'vac', level: 'ok', icon: '💉', text: `2주 내 접종: ${soon.map((v) => v.name).join(', ')}` });

  const lab = db.labs.filter((l) => l.petId === petId).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  if (lab) {
    const bad = abnormalItems(lab);
    if (bad.length) items.push({ key: 'lab', level: 'watch', icon: '🧪', text: `최근 검사(${lab.date}) 범위 밖: ${bad.map((i) => i.name).join(', ')}` });
  }

  const rank: Record<Level, number> = { vet: 0, watch: 1, ok: 2 };
  return items.sort((a, b) => rank[a.level] - rank[b.level]);
}

export function overallLevel(items: StatusItem[]): Level {
  if (items.some((i) => i.level === 'vet')) return 'vet';
  if (items.some((i) => i.level === 'watch')) return 'watch';
  return 'ok';
}

/** 상태 줄을 눌렀을 때 갈 탭 (검사→건강수첩, 접종→일정, 체중→체중, 나머지 생활 기록→생활일지) */
export function statusTarget(key: string): 'health' | 'schedule' | 'weight' | 'log' {
  if (key === 'lab' || key === 'lump') return 'health';
  if (key === 'vac') return 'schedule';
  if (key === 'weight') return 'weight';
  return 'log';
}
