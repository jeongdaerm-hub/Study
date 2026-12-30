import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, DayScore, Pet, PetDb } from '../src/types.ts';
import {
  countDays, DAY_COLORS, DAY_SCORE_NOTE, DAY_SCORE_SHORT, DAY_SCORE_TEXT, DAY_SCORE_URGENT, DAY_SCORES,
  dayScoreBrief, dayScoreIds, dayScoreLog, dayScoreMap, dayScoreSignal, favoriteHint, monthCount, monthWeeks, moveMonth,
} from '../src/logic/dayScore.ts';
import { isLog } from '../src/logic/validate.ts';
import { logKindsFor } from '../src/logic/speciesView.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { buildFacts } from '../src/ai/facts.ts';
import { moodSignals } from '../src/logic/mood.ts';
import { logDetail, isAbnormalLog } from '../src/logic/logDetail.ts';
import { planMerge } from '../src/logic/mergePets.ts';

const NOW = new Date(2026, 11, 28, 13, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
const cat: Pet = { id: 'c1', name: '나비', species: 'cat', breed: '', sex: 'F', neutered: true, birthDate: '', createdAt: 1 };
const dog: Pet = { ...cat, id: 'd1', name: '초코', species: 'dog' };
const score = (n: number, v: DayScore, petId = 'c1', extra: Partial<DailyLog> = {}): DailyLog => ({ ...dayScoreLog([], petId, day(n), v, NOW), ...extra });
const dbOf = (logs: DailyLog[], pets = [cat, dog]): PetDb => ({ pets, visits: [], labs: [], vaccines: [], weights: [], logs, schedules: [], feeders: [] });

test('하루 한 줄: 다시 매기면 같은 ID 로 바뀌고, 가족 폰 두 대가 매겨도 ID 가 같음', () => {
  const a = dayScoreLog([], 'c1', day(0), 2, NOW);
  const b = dayScoreLog([a], 'c1', day(0), 5, NOW);
  assert.equal(a.id, b.id);
  assert.equal(b.dayScore, 5);
  assert.equal(dayScoreLog([], 'c1', day(0), 4, NOW).id, a.id);
  assert.notEqual(dayScoreLog([], 'd1', day(0), 4, NOW).id, a.id);
  assert.ok(a.id.length <= 64, '서버 ID 길이 한도');
});

test('저장 검사: 1~5 정수만, 점수 없는 하루 점수 기록은 거절', () => {
  for (const n of DAY_SCORES) assert.ok(isLog(score(0, n)));
  for (const bad of [0, 6, 2.5, '3', null, undefined]) assert.ok(!isLog({ ...score(0, 3), dayScore: bad }), String(bad));
  // 다른 기록에는 영향 없음
  assert.ok(isLog({ id: 'm', petId: 'c1', date: day(0), time: '08:00', kind: 'meal', memo: '', photos: [] }));
});

test('겹친 줄(반려동물 합치기)은 나중 것 하나만 보이고, 지우기는 모두 지움', () => {
  const logs = [score(0, 1, 'c1', { id: 'x', time: '09:00' }), score(0, 4, 'c1', { id: 'y', time: '20:00' })];
  assert.equal(dayScoreMap(logs, 'c1').get(day(0))?.dayScore, 4);
  assert.deepEqual(dayScoreIds(logs, 'c1', day(0)), ['x', 'y']);
  assert.equal(dayScoreLog(logs, 'c1', day(0), 3, NOW).id, 'y');
  const merged = planMerge(dbOf([score(0, 1, 'c1'), score(0, 5, 'd1', { time: '20:00' })]), 'c1', 'd1');
  assert.equal(dayScoreMap(merged.lists.logs!, 'd1').get(day(0))?.dayScore, 5);
});

test('달력 칸: 일요일 시작, 윤년 2월, 연도 넘기기', () => {
  const dec = monthWeeks('2026-12'); // 2026-12-01 은 화요일
  assert.deepEqual(dec[0], [null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  assert.ok(dec.every((w) => w.length === 7));
  assert.equal(dec.flat().filter(Boolean).length, 31);
  assert.equal(monthWeeks('2028-02').flat().filter(Boolean).length, 29);
  assert.equal(moveMonth('2026-12', 1), '2027-01');
  assert.equal(moveMonth('2026-01', -1), '2025-12');
});

test('세기: 다른 아이 기록은 안 섞이고, 안 매긴 날은 어느 쪽으로도 안 셈', () => {
  const m = dayScoreMap([score(0, 5), score(1, 4), score(2, 3), score(3, 2), score(4, 1), score(0, 1, 'd1')], 'c1');
  assert.deepEqual(countDays(m, day(13), day(0)), { good: 2, mid: 1, hard: 2, scored: 5 });
  assert.equal(monthCount(m, '2026-11').scored, 0);
});

test('상태 줄: 안 매기는 집은 예전 그대로, 매기는 아이만 한 줄', () => {
  assert.equal(dayScoreSignal([], 'c1', NOW), null);
  assert.ok(!statusItems(dbOf([]), 'c1', NOW).some((i) => i.key === 'day'));
  assert.equal(dayScoreSignal([score(20, 1)], 'c1', NOW), null, '2주보다 오래된 점수');
  const items = statusItems(dbOf([score(0, 4)]), 'c1', NOW);
  assert.equal(items.find((i) => i.key === 'day')?.level, 'ok');
});

test('상담 안내 경계: 힘든 날 3일 이상이면서 좋은 날보다 많을 때만', () => {
  const lv = (xs: DailyLog[]) => dayScoreSignal(xs, 'c1', NOW)?.level;
  assert.equal(lv([score(0, 2), score(1, 2)]), 'ok', '2일은 아직');
  assert.equal(lv([score(0, 2), score(1, 2), score(2, 2)]), 'watch');
  assert.equal(lv([score(0, 2), score(1, 2), score(2, 2), score(3, 4), score(4, 4), score(5, 5)]), 'ok', '같으면 아직');
  assert.equal(lv([score(0, 2), score(1, 2), score(2, 2), score(3, 3), score(4, 3), score(5, 3), score(6, 3)]), 'watch', '보통은 좋은 날로 안 셈');
});

test('상담 안내: 이틀 이어서 1점 (오늘을 아직 안 매겼으면 어제·그제), 하루 건너뛰면 아님', () => {
  const lv = (xs: DailyLog[]) => dayScoreSignal(xs, 'c1', NOW)?.level;
  const good = [3, 4, 5, 6, 7].map((n) => score(n, 5));
  assert.equal(lv([score(0, 1), score(1, 1), ...good]), 'watch');
  assert.equal(lv([score(1, 1), score(2, 1), ...good]), 'watch');
  assert.equal(lv([score(0, 1), score(2, 1), ...good]), 'ok');
  assert.equal(lv([score(0, 4), score(1, 1), score(2, 1), ...good]), 'ok', '오늘 나아졌으면 멈춤');
});

test('다른 계산에 안 섞임: 기분·행동 신호, 기록 창 종류 칩, 빨간 글씨', () => {
  const base = Array.from({ length: 8 }, (_, i): DailyLog => ({ id: `p${i}`, petId: 'c1', date: day(3 + i), time: '10:00', kind: 'mood', signs: ['play'], memo: '', photos: [] }));
  assert.deepEqual(moodSignals([...base, score(0, 5), score(1, 5)], 'c1', NOW, 'cat'), moodSignals(base, 'c1', NOW, 'cat'));
  for (const sp of ['dog', 'cat', 'other'] as const) assert.ok(!logKindsFor(sp).includes('day'));
  assert.equal(isAbnormalLog(score(0, 1)), false);
  assert.equal(logDetail(score(0, 2)), '2점 힘든 편');
});

test('병원 요약에는 들어가고, 안 매긴 집 글은 예전과 같고, AI 로는 안 보냄', () => {
  const logs = [score(0, 2), score(1, 1), score(2, 5)];
  const t = vetBriefText(buildVetBrief(dbOf(logs), cat, NOW, 14));
  assert.match(t, /보호자가 매긴 하루 \(1~5점\): 좋은 날 1일 · 보통 0일 · 힘든 날 2일 \(14일 중 3일 매김\)/);
  assert.match(t, /힘든 날: 12-28\(2점\), 12-27\(1점\)/);
  assert.ok(!vetBriefText(buildVetBrief(dbOf([]), cat, NOW, 14)).includes('매긴'));
  assert.equal(dayScoreBrief([], 'c1', day(13), day(0)), undefined);
  assert.deepEqual(buildFacts(dbOf(logs), cat, NOW), buildFacts(dbOf([]), cat, NOW));
});

test('문구: 이름을 박지 않고, 마지막 결정을 권하거나 병명을 말하지 않음', () => {
  const all = [DAY_SCORE_NOTE, DAY_SCORE_URGENT, ...Object.values(DAY_SCORE_TEXT), ...Object.values(DAY_SCORE_SHORT), favoriteHint('dog'), favoriteHint('cat'), favoriteHint('other'),
    dayScoreSignal([score(0, 1), score(1, 1)], 'c1', NOW)!.message, dayScoreSignal([score(0, 2), score(1, 2), score(2, 2)], 'c1', NOW)!.message].join(' ');
  assert.doesNotMatch(all, /다로|안락사|보내 ?줄|이별|마지막|말기|시한/);
  assert.notEqual(favoriteHint('dog'), favoriteHint('cat'));
});

test('색: 밝은·어두운 화면 모두 글자 대비 4.5:1 이상, 다섯 칸 배경이 서로 다름', () => {
  const lum = (h: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const tone of Object.values(DAY_COLORS)) {
    assert.equal(new Set(Object.values(tone).map((c) => c.bg)).size, 5);
    for (const [n, c] of Object.entries(tone)) {
      const [hi, lo] = [lum(c.bg), lum(c.fg)].sort((a, b) => b - a);
      assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `${n}점 ${c.bg}/${c.fg}`);
    }
  }
});
