import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFacts } from '../src/ai/facts.ts';
import { detectRedFlags } from '../src/ai/redFlags.ts';
import type { DailyLog, Pet, PetDb } from '../src/types.ts';

const NOW = new Date(2026, 11, 19, 10, 0);
const key = (n: number) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const pet: Pet = { id: 'A', name: '다로', species: 'cat', breed: '먼치킨', sex: 'M', neutered: true, birthDate: '2022-03-01', createdAt: 0, bodyCondition: { score: 6, date: '2026-12-19', by: 'self' } };
const L = (n: number, kind: DailyLog['kind'], extra: Partial<DailyLog> = {}): DailyLog => ({ id: `${n}${kind}${Math.random()}`, petId: 'A', date: key(n), time: '09:00', kind, memo: '', photos: [], ...extra });
const db = (logs: DailyLog[]): PetDb =>
  ({ pets: [pet], visits: [], labs: [], vaccines: [], weights: [{ id: 'w', petId: 'A', date: key(1), kg: 4.8 }], logs, schedules: [], feeders: [] }) as unknown as PetDb;

test('AI 에 보낼 기록 줄: 이름·메모 원문은 빼고, 병원 권장 표시, 체형·칼로리 포함', () => {
  const f = buildFacts(db([L(0, 'poop', { poop: 'blood' }), L(1, 'note', { memo: '동생이 다로 데리고 감 010-1234' }), L(1, 'water', { amount: 200 })]), pet, NOW);
  const all = f.join('\n');
  assert.doesNotMatch(all, /다로/);
  assert.doesNotMatch(all, /010-1234/);
  assert.match(all, /\[병원 권장\] 상태: 최근 7일 내 혈변/);
  assert.match(all, /체형 점수: 6\/9 조금 통통/);
  assert.match(all, /하루 칼로리 참고: 약 \d+kcal/);
  assert.ok(f.length <= 60 && f.every((l) => l.length <= 240));
});

test('질문 응급 신호', () => {
  assert.deepEqual(detectRedFlags('소변을 보려고 화장실에 가는데 오줌이 안 나와요').map((x) => x.key), ['urine']);
  assert.ok(detectRedFlags('입 벌리고 숨을 쉬어요').some((x) => x.key === 'breath'));
  assert.ok(detectRedFlags('백합 잎을 씹었어요').some((x) => x.key === 'toxin'));
  assert.ok(detectRedFlags('갑자기 경련을 했어요').some((x) => x.key === 'seizure'));
  assert.deepEqual(detectRedFlags('요즘 물을 많이 마셔요'), []);
  assert.deepEqual(detectRedFlags('사료를 바꿔도 될까요?'), []);
});
