/** 2026-12-22 대변 점수표 1~7 (FEAT-16 · 02팀 N2 · 03-01 검토 반영) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet, PetDb, PoopStatus } from '../src/types.ts';
import { cleanPoopScore, effectiveScore, POOP_SCORE_DEFAULT, POOP_SCORE_RANGE, poopScoreLabel, poopScoreSummary, poopScoreText, scoreable } from '../src/logic/poopScore.ts';
import { poopSignal } from '../src/logic/logs.ts';
import { isLog } from '../src/logic/validate.ts';
import { logDetail } from '../src/logic/logDetail.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';

const NOW = new Date(2026, 11, 22, 13, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const poop = (daysAgo: number, status: PoopStatus, extra: Partial<DailyLog> = {}): DailyLog => ({
  id: `p${seq++}`, petId: 'c1', date: day(daysAgo), time: '09:00', kind: 'poop', poop: status, memo: '', photos: [], ...extra,
});

test('기본값 (03-01): 딱딱함 1 · 정상 2 · 무름 4 · 설사 6, 혈변·변 안 눔(none)은 점수 없음', () => {
  assert.deepEqual(POOP_SCORE_DEFAULT, { hard: 1, normal: 2, soft: 4, diarrhea: 6 });
  assert.deepEqual(POOP_SCORE_RANGE, { hard: [1], normal: [2, 3], soft: [4, 5], diarrhea: [6, 7] });
  assert.equal(scoreable('blood'), false);
  assert.equal(scoreable('none'), false);
  assert.equal(scoreable('soft'), true);
});

test('딱딱함에는 2점을 넣을 수 없음 (2는 이상값이라 정상과 겹침), 범위 밖은 버림', () => {
  assert.equal(cleanPoopScore('hard', 2), undefined);
  assert.equal(cleanPoopScore('normal', 3), 3);
  assert.equal(cleanPoopScore('soft', 3), undefined);
  assert.equal(cleanPoopScore('blood', 4), undefined);
  assert.equal(cleanPoopScore('diarrhea', 8), undefined);
});

test('요약 점수: 고른 점수 > 상태 기본값, 잘 모르겠음·혈변은 없음 (저장된 기록은 안 바꿈)', () => {
  assert.equal(effectiveScore(poop(0, 'normal')), 2); // 원탭 '배변 정상' 같은 예전 기록
  assert.equal(effectiveScore(poop(0, 'soft', { poopScore: 5 })), 5);
  assert.equal(effectiveScore(poop(0, 'soft', { poopScore: 2 })), 4); // 범위 밖 → 기본값
  assert.equal(effectiveScore(poop(0, 'normal', { poopScoreUnsure: true })), undefined);
  assert.equal(effectiveScore(poop(0, 'blood')), undefined);
});

test('고양이는 삽으로 떴을 때 기준 설명, 강아지는 퓨리나 말', () => {
  assert.match(poopScoreText(2, 'cat'), /떠도|모래/);
  assert.match(poopScoreText(2, 'dog'), /마디/);
  assert.equal(poopScoreText(9, 'dog'), '');
});

test('기존 배변 경고 규칙은 점수와 상관없이 그대로', () => {
  // 혈변 1번 → 병원, 점수 없이도
  assert.equal(poopSignal([poop(0, 'blood')], 'c1', NOW).level, 'vet');
  // 무름 2일 연속 → 병원 (점수 4·5 상관없이)
  assert.equal(poopSignal([poop(0, 'soft', { poopScore: 4 }), poop(1, 'soft', { poopScore: 5 })], 'c1', NOW).level, 'vet');
  // 정상 3점 연속은 경고 없음
  assert.equal(poopSignal([poop(0, 'normal', { poopScore: 3 }), poop(1, 'normal', { poopScore: 3 })], 'c1', NOW).level, 'ok');
});

test('저장 형식 검사: 점수 1~7 정수·잘 모르겠음 통과, 이상한 값 거부, 예전 기록 그대로 통과', () => {
  assert.ok(isLog(poop(0, 'normal')));
  assert.ok(isLog(poop(0, 'normal', { poopScore: 3 })));
  assert.ok(isLog(poop(0, 'normal', { poopScoreUnsure: true })));
  assert.ok(!isLog(poop(0, 'normal', { poopScore: 0 })));
  assert.ok(!isLog(poop(0, 'normal', { poopScore: 2.5 })));
  assert.ok(!isLog(poop(0, 'normal', { poopScoreUnsure: 'y' as never })));
});

test('생활일지 한 줄: 직접 고른 점수만 붙음, 예전 기록은 예전 그대로', () => {
  assert.equal(logDetail(poop(0, 'soft')), '무름');
  assert.equal(logDetail(poop(0, 'soft', { poopScore: 5 })), '무름 · 5점');
  assert.equal(logDetail(poop(0, 'normal', { poopScoreUnsure: true })), '정상 · 점수 모름');
  assert.equal(poopScoreLabel(poop(0, 'hard', { poopScore: 3 })), '');
});

test('병원 요약: 점수를 직접 고른 기록이 있을 때만 줄 추가 (안 쓰는 집은 예전 그대로)', () => {
  const pet: Pet = { id: 'c1', name: '나비', species: 'cat', breed: '', sex: 'F', neutered: true, birthDate: '', createdAt: 1 };
  const db: PetDb = { pets: [pet], visits: [], labs: [], vaccines: [], weights: [], logs: [poop(0, 'normal'), poop(1, 'soft'), poop(2, 'normal')], schedules: [], feeders: [] };
  assert.equal(poopScoreSummary(db.logs, 'c1', day(13), day(0)), undefined);
  assert.doesNotMatch(vetBriefText(buildVetBrief(db, pet, NOW)), /대변 점수/);
  db.logs.push(poop(3, 'diarrhea', { poopScore: 7 }));
  const s = poopScoreSummary(db.logs, 'c1', day(13), day(0))!;
  assert.deepEqual(s, { count: 4, avg: 3.8, highest: 7 });
  const txt = vetBriefText(buildVetBrief(db, pet, NOW));
  assert.match(txt, /대변 점수\(1~7, 2~3 정상\) 평균 3.8 · 가장 높음 7 \(4회\)/);
  assert.match(txt, /설사 7점/);
});
