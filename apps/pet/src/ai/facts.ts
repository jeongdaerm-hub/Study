/**
 * AI 에게 보낼 '기록 요약 줄' 만들기 (이름·메모 원문·사진은 빼고, 앱이 이미 계산한 사실만)
 *  - 병원 요약(vetBrief)·상태 요약(dashboard)·체형 점수를 그대로 줄로 바꿈
 *  - 혹 지도 기록은 글도 사진도 보내지 않음 (겉모습으로 병명을 추측하지 않게)
 *  - 하루 점수(좋은 날·힘든 날)는 보내지 않음 (보호자의 느낌이라 AI 가 뜻을 넘겨짚지 않게)
 *  - 상태 요약에서 '병원 권장'인 줄은 [병원 권장] 표시 → AI 리포트 첫 줄에 꼭 반영
 */
import type { PetDb, Pet } from '../types.ts';
import { buildVetBrief, vetBriefText } from '../logic/vetBrief.ts';
import { statusItems } from '../logic/dashboard.ts';
import { BCS_LABEL, calorieAdvice, latestKg, readBodyCondition } from '../logic/bodyCondition.ts';

const TAG = { vet: '[병원 권장]', watch: '[관찰]', ok: '' } as const;

export function buildFacts(db: PetDb, pet: Pet, now = new Date(), days = 7): string[] {
  const b = { ...buildVetBrief(db, pet, now, days), dayScores: undefined };
  const name = pet.name.trim();
  const scrub = (s: string) => (name ? s.split(name).join('이 아이') : s);
  const out: string[] = [];
  out.push(`기간: 최근 ${days}일 (${b.from} ~ ${b.to})`);
  out.push(`정보: ${b.line}`);
  // 병원 요약 글에서 제목(이름 포함)과 메모 원문은 뺌
  let inMemo = false;
  for (const line of vetBriefText({ ...b, lumps: undefined }).split('\n').slice(1)) {
    const t = line.trim();
    if (!t || t === b.line) continue;
    if (t === '메모:') {
      inMemo = true;
      continue;
    }
    if (inMemo && t.startsWith('·')) continue;
    inMemo = false;
    out.push(scrub(t.replace(/^·\s*/, '- ')));
  }
  for (const it of statusItems(db, pet.id, now)) {
    if (it.key === 'lump' || it.key === 'day') continue;
    out.push(`${TAG[it.level] ? `${TAG[it.level]} ` : ''}상태: ${scrub(it.text)}`);
  }
  const bc = readBodyCondition(pet);
  if (bc) out.push(`체형 점수: ${bc.score}/9 ${BCS_LABEL[bc.score]} (${bc.date}${bc.by === 'photo' ? ', 사진 추정' : ''})`);
  const adv = calorieAdvice(pet, latestKg(db.weights, pet.id), bc?.score, now);
  if (adv) out.push(`하루 칼로리 참고: 약 ${adv.kcal}kcal (${adv.how})`);
  // 서버 한도: 60줄, 줄당 240자
  return [...new Set(out.map((l) => l.slice(0, 240)))].slice(0, 60);
}
