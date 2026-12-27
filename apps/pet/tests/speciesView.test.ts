import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet, PetDb } from '../src/types.ts';
import { logKindsFor, quickKinds, walkDay, walkSignal } from '../src/logic/speciesView.ts';
import { makeQuickLog, quickFromSearch, quickText, isOneTapKind } from '../src/logic/quickLog.ts';
import { isLog } from '../src/logic/validate.ts';
import { MOOD_SIGN_LABEL, moodSignLabel, PEE_LABEL, peeLabel, vomitTypesFor } from '../src/labels.ts';
import { peeSignal } from '../src/logic/pee.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { filterOrderFor, FILTER_ORDER, filteredTimeline } from '../src/logic/timeline.ts';
import { logDetail } from '../src/logic/logDetail.ts';
import { moodDetail, moodSignals } from '../src/logic/mood.ts';
import { detectRedFlags } from '../src/ai/redFlags.ts';
import { buildSample } from '../src/data/sample.ts';

const NOW = new Date(2026, 11, 22, 13, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const log = (petId: string, daysAgo: number, kind: DailyLog['kind'], extra: Partial<DailyLog> = {}, time = '09:00'): DailyLog => ({
  id: `l${seq++}`, petId, date: day(daysAgo), time, kind, memo: '', photos: [], ...extra,
});
const pet = (id: string, species: Pet['species'], sex: Pet['sex'] = 'M'): Pet => ({ id, name: id === 'd' ? '초코' : '다로', species, breed: '', sex, neutered: true, birthDate: '', createdAt: 0 });
const db = (pets: Pet[], logs: DailyLog[]): PetDb => ({ pets, logs, visits: [], labs: [], vaccines: [], weights: [], schedules: [], feeders: [] });

test('빠른 기록: 강아지만 산책이 생기고 고양이·기타는 예전 5개 그대로', () => {
  assert.deepEqual(quickKinds('cat'), ['meal', 'water', 'poop', 'pee', 'vomit']);
  assert.deepEqual(quickKinds('other'), ['meal', 'water', 'poop', 'pee', 'vomit']);
  assert.deepEqual(quickKinds(undefined), ['meal', 'water', 'poop', 'pee', 'vomit']);
  assert.deepEqual(quickKinds('dog'), ['meal', 'water', 'walk', 'poop', 'pee', 'vomit']);
});

test('기록 창 종류: 산책은 강아지만, 고양이도 이미 있는 산책 기록은 고칠 수 있음, 소리는 소리 기록 고칠 때만', () => {
  assert.ok(!logKindsFor('cat').includes('walk'));
  assert.ok(logKindsFor('dog').includes('walk'));
  assert.ok(logKindsFor('cat', 'walk').includes('walk'));
  for (const sp of ['cat', 'dog'] as const) {
    assert.ok(!logKindsFor(sp).includes('sound'));
    assert.deepEqual(logKindsFor(sp, 'sound'), ['sound']);
    // 예전 종류는 하나도 빠지지 않음
    for (const k of ['meal', 'water', 'poop', 'pee', 'vomit', 'note', 'medicine', 'mood'] as const) assert.ok(logKindsFor(sp).includes(k), `${sp} ${k}`);
  }
});

test('산책 원탭: 지금 시각으로 저장, 형식 검사 통과, 위젯 주소도 받음', () => {
  const l = makeQuickLog([], 'd', 'walk', NOW, 'w1');
  assert.equal(l.kind, 'walk');
  assert.equal(l.time, '13:00');
  assert.equal(l.walkMin, undefined);
  assert.ok(isLog(l));
  assert.equal(quickText(l), '🦮 13:00 산책');
  assert.equal(quickText({ ...l, walkMin: 35 }), '🦮 13:00 산책 · 35분');
  assert.ok(isOneTapKind('walk'));
  assert.equal(quickFromSearch('?quick=walk'), 'walk');
  // 예전 원탭은 그대로
  assert.equal(quickFromSearch('?quick=pee'), 'pee');
});

test('산책 기록 형식 검사: 분은 1~600, 숫자만', () => {
  assert.ok(isLog(log('d', 0, 'walk', { walkMin: 30 })));
  assert.ok(isLog(log('d', 0, 'walk')));
  assert.ok(!isLog(log('d', 0, 'walk', { walkMin: 0 })));
  assert.ok(!isLog(log('d', 0, 'walk', { walkMin: 601 })));
  assert.ok(!isLog(log('d', 0, 'walk', { walkMin: '30' as unknown as number })));
  assert.ok(!isLog({ ...log('d', 0, 'walk'), kind: 'run' }));
});

test('그날 산책 합계와 상태 줄: 강아지만, 기록이 있을 때만, 경고 없이 참고', () => {
  const logs = [log('d', 0, 'walk', { walkMin: 30 }, '07:30'), log('d', 0, 'walk', {}, '19:00'), log('d', 1, 'walk', { walkMin: 20 }), log('c', 0, 'walk', { walkMin: 99 })];
  assert.deepEqual(walkDay(logs, 'd', day(0)), { count: 2, min: 30 });
  assert.equal(walkSignal(logs, 'd', 'cat', NOW), null);
  assert.equal(walkSignal([], 'd', 'dog', NOW), null);
  const s = walkSignal(logs, 'd', 'dog', NOW)!;
  assert.equal(s.level, 'ok');
  assert.match(s.message, /오늘 산책 2번 · 30분/);
  const none = walkSignal([log('d', 2, 'walk')], 'd', 'dog', NOW)!;
  assert.equal(none.level, 'ok');
  assert.match(none.message, /아직 없어요/);

  const dogItems = statusItems(db([pet('d', 'dog')], logs), 'd', NOW);
  assert.ok(dogItems.some((i) => i.key === 'walk' && i.level === 'ok'));
  const catItems = statusItems(db([pet('c', 'cat')], logs), 'c', NOW);
  assert.ok(!catItems.some((i) => i.key === 'walk'), '고양이 상태엔 산책 줄 없음');
});

test('문구: 고양이·기타는 예전 그대로, 강아지만 실내 배변·짖음 기준', () => {
  for (const sp of ['cat', 'other', undefined] as const) {
    assert.equal(peeLabel('outside', sp), PEE_LABEL.outside);
    assert.equal(moodSignLabel('litter', sp), MOOD_SIGN_LABEL.litter);
    assert.equal(moodSignLabel('vocal', sp), MOOD_SIGN_LABEL.vocal);
  }
  assert.equal(peeLabel('outside', 'dog'), '정해진 곳 밖 (실수)');
  assert.equal(peeLabel('normal', 'dog'), PEE_LABEL.normal);
  assert.equal(moodSignLabel('litter', 'dog'), '배변 실수');
  assert.equal(moodSignLabel('vocal', 'dog'), '평소보다 많이 짖거나 낑낑');
  assert.equal(moodSignLabel('play', 'dog'), MOOD_SIGN_LABEL.play);
  assert.equal(logDetail(log('d', 0, 'pee', { pee: 'outside' }), 'dog'), '정해진 곳 밖 (실수)');
  assert.equal(logDetail(log('c', 0, 'pee', { pee: 'outside' })), '화장실 밖');
  assert.equal(logDetail(log('d', 0, 'walk', { walkMin: 25 }), 'dog'), '25분');
  assert.equal(moodDetail(log('d', 0, 'mood', { signs: ['vocal'] }), 'dog'), '평소보다 많이 짖거나 낑낑');
  assert.equal(moodDetail(log('c', 0, 'mood', { signs: ['vocal'] })), '평소보다 많이 울어요');
});

test('구토 종류: 강아지는 헤어볼 숨김, 예전 헤어볼 기록을 고칠 땐 보임, 고양이는 그대로', () => {
  assert.ok(vomitTypesFor('cat').includes('hairball'));
  assert.ok(!vomitTypesFor('dog').includes('hairball'));
  assert.ok(vomitTypesFor('dog', 'hairball').includes('hairball'));
  assert.equal(vomitTypesFor('dog').length, vomitTypesFor('cat').length - 1);
});

test('소변 경고: 수컷 강아지 힘주기는 결석 응급 안내, 고양이 문구는 예전 그대로', () => {
  const strain = [log('x', 0, 'pee', { pee: 'strain' }, '11:30')];
  const md = peeSignal(strain.map((l) => ({ ...l, petId: 'd' })), { id: 'd', species: 'dog', sex: 'M' }, NOW);
  assert.equal(md.level, 'vet');
  assert.match(md.message, /수컷 강아지는 결석/);
  const fd = peeSignal(strain.map((l) => ({ ...l, petId: 'd' })), { id: 'd', species: 'dog', sex: 'F' }, NOW);
  assert.doesNotMatch(fd.message, /수컷/);
  const mc = peeSignal(strain.map((l) => ({ ...l, petId: 'c' })), { id: 'c', species: 'cat', sex: 'M' }, NOW);
  assert.equal(mc.message, '소변을 못 보고 힘주기만 했어요. 수컷 고양이는 요도가 막혔을 수 있어서 바로 병원(응급)에 가 보세요.');
  const out = [log('d', 1, 'pee', { pee: 'outside' })];
  assert.match(peeSignal(out, { id: 'd', species: 'dog', sex: 'M' }, NOW).message, /정해진 곳이 아닌 데/);
  assert.match(peeSignal(out.map((l) => ({ ...l, petId: 'c' })), { id: 'c', species: 'cat', sex: 'M' }, NOW).message, /화장실 밖에/);
});

test('기분 신호 문구도 강아지 말로 (고양이는 그대로)', () => {
  const logs = [0, 1].map((n) => log('d', n, 'mood', { signs: ['vocal'] }));
  assert.match(moodSignals(logs, 'd', NOW, 'dog')[0].text, /많이 짖거나 낑낑/);
  assert.match(moodSignals(logs, 'd', NOW)[0].text, /많이 울어요/);
});

test('병원 갈 때 요약: 강아지 산책 줄, 산책 기록이 없으면 줄 없음', () => {
  const logs = [log('d', 0, 'walk', { walkMin: 30 }), log('d', 0, 'walk', { walkMin: 20 }), log('d', 1, 'walk')];
  const b = buildVetBrief(db([pet('d', 'dog')], logs), pet('d', 'dog'), NOW, 7);
  assert.deepEqual(b.walks, { days: 2, perDayCount: 1.5, perDayMin: 50 });
  assert.match(vetBriefText(b), /산책: 기록한 2일 평균 하루 1.5번 50분/);
  const c = buildVetBrief(db([pet('c', 'cat')], []), pet('c', 'cat'), NOW, 7);
  assert.doesNotMatch(vetBriefText(c), /산책/);
});

test('타임라인 칩: 산책은 강아지만 (다른 종도 산책 기록이 있으면 보임), 예전 칩은 그대로', () => {
  assert.ok(!filterOrderFor('cat').includes('walk'));
  assert.ok(filterOrderFor('dog').includes('walk'));
  assert.ok(filterOrderFor('cat', true).includes('walk'));
  assert.deepEqual(filterOrderFor('cat'), FILTER_ORDER.filter((f) => f !== 'walk' && f !== 'lump')); // 혹 칩은 혹을 적은 아이만 (12-27)
  const d = pet('d', 'dog');
  const shown = filteredTimeline(d, db([d], [log('d', 0, 'walk', { walkMin: 30 })]), ['walk'], NOW);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, '산책 · 30분');
});

test('AI 질문 응급 안내: 강아지는 수컷 강아지 결석 문구, 고양이는 예전 그대로', () => {
  assert.match(detectRedFlags('소변을 힘주는데 안 나와요', 'dog')[0].message, /수컷 강아지/);
  assert.match(detectRedFlags('소변을 힘주는데 안 나와요', 'cat')[0].message, /수컷 고양이/);
  assert.match(detectRedFlags('소변을 힘주는데 안 나와요')[0].message, /수컷 고양이/);
});

test('샘플 데이터: 강아지는 초코(산책 기록 포함), 실제 이름과 헷갈리는 다로는 없음, 전부 형식 통과', () => {
  const s = buildSample(NOW);
  assert.deepEqual(s.pets.map((p) => p.name), ['초코', '나비']);
  assert.ok(!JSON.stringify(s).includes('다로'));
  const dogId = s.pets.find((p) => p.species === 'dog')!.id;
  assert.ok(s.logs.some((l) => l.petId === dogId && l.kind === 'walk'));
  assert.ok(s.logs.every(isLog));
});

test('발자국 자리 아이콘·탭 제목: 강아지는 🐶, 고양이는 예전 🐾, 제목은 이름의', async () => {
  const { pawFor, logEmoji, petTitle, LOG_EMOJI } = await import('../src/labels.ts');
  assert.equal(pawFor('cat'), '🐾');
  assert.equal(pawFor('other'), '🐾');
  assert.equal(pawFor(undefined), '🐾');
  assert.equal(pawFor('dog'), '🐶');
  assert.equal(logEmoji('mood', 'dog'), '🐶');
  assert.equal(logEmoji('mood', 'cat'), LOG_EMOJI.mood);
  assert.equal(logEmoji('meal', 'dog'), LOG_EMOJI.meal);
  assert.equal(petTitle('초코', '생활일지'), '초코의 생활일지');
  assert.equal(petTitle('다로', '건강수첩'), '다로의 건강수첩');
  assert.equal(petTitle('  ', '체중관리'), '체중관리');
  const logs = [0, 1].map((n) => log('d', n, 'mood', { signs: ['hiding'] }));
  assert.equal(moodSignals(logs, 'd', NOW, 'dog')[0].icon, '🐶');
  assert.equal(moodSignals(logs, 'd', NOW, 'cat')[0].icon, '🐾');
});
