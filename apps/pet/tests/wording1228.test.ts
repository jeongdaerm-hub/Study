/** 2026-12-28 문구: 대변 '변 안 눔'·혈변 안내, 달력 고양이 안 먹음 줄 (저장값·경고 규칙은 그대로) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POOP_BLOOD_HINT, POOP_LABEL } from '../src/labels.ts';
import { DAY_SCORE_URGENT, DAY_SCORE_URGENT_CAT, dayScoreUrgentLines } from '../src/logic/dayScore.ts';
import { poopSignal } from '../src/logic/logs.ts';
import type { DailyLog } from '../src/types.ts';

test("대변: 저장값 none 은 그대로, 화면 글만 '변 안 눔', 혈변 칩 글도 그대로", () => {
  assert.deepEqual(Object.keys(POOP_LABEL), ['normal', 'hard', 'soft', 'diarrhea', 'blood', 'none']);
  assert.equal(POOP_LABEL.none, '변 안 눔');
  assert.equal(POOP_LABEL.blood, '혈변');
  assert.equal(POOP_BLOOD_HINT, '혈변: 피가 보이거나 까맣고 끈적한 변도 여기에 골라 주세요');
});

test("예전에 '안 봄'으로 저장한 기록(none)도 같은 규칙으로 읽힘", () => {
  const log = (date: string, poop: DailyLog['poop']): DailyLog => ({ id: `${date}-${poop}`, petId: 'p', date, kind: 'poop', poop }) as DailyLog;
  const today = new Date(2026, 11, 28, 12);
  const sig = poopSignal([log('2026-12-28', 'none'), log('2026-12-27', 'none')], 'p', today);
  assert.equal(sig.level, 'vet');
  assert.equal(poopSignal([log('2026-12-28', 'normal')], 'p', today).level, 'ok');
});

test('달력: 1점이면 바로 갈 상황, 고양이는 3점 이하에서 안 먹음 줄도, 강아지·기타는 고양이 줄 없음', () => {
  assert.deepEqual(dayScoreUrgentLines('dog', 1), [DAY_SCORE_URGENT]);
  assert.deepEqual(dayScoreUrgentLines('cat', 1), [DAY_SCORE_URGENT, DAY_SCORE_URGENT_CAT]);
  assert.deepEqual(dayScoreUrgentLines('cat', 3), [DAY_SCORE_URGENT_CAT]);
  assert.deepEqual(dayScoreUrgentLines('cat', 4), []);
  assert.deepEqual(dayScoreUrgentLines('dog', 2), []);
  assert.deepEqual(dayScoreUrgentLines('other', 1), [DAY_SCORE_URGENT]);
  assert.deepEqual(dayScoreUrgentLines('cat', undefined), []);
  assert.doesNotMatch(DAY_SCORE_URGENT_CAT, /다로|진단/);
});
