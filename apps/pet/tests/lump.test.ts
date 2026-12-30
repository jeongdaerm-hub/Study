/** 2026-12-27 혹 지도 (02팀 아이디어 3번). 기준 출처: docs/lump-map.md */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import type { DailyLog, Pet, PetDb, Species } from '../src/types.ts';
import { bodyArt, LUMP_VIEWS, onBody, placeLabel, placeOptions } from '../src/logic/bodyMap.ts';
import { LUMP_SIGN_LABEL, LUMP_TEXT, lumpBrief, lumpDetail, lumpSignal, lumpsOf, lumpStatus, parseLumpCm, remeasureHint, sizeText, syncLumpInfo, validateSpot } from '../src/logic/lump.ts';
import { isLog } from '../src/logic/validate.ts';
import { overallLevel, statusItems, statusTarget } from '../src/logic/dashboard.ts';
import { buildVetBrief, vetBriefText } from '../src/logic/vetBrief.ts';
import { buildFacts } from '../src/ai/facts.ts';
import { dayScoreLog } from '../src/logic/dayScore.ts';
import { filteredTimeline, filterOrderFor } from '../src/logic/timeline.ts';
import { logKindsFor } from '../src/logic/speciesView.ts';
import { buildBackup, parseBackup } from '../src/logic/backup.ts';
import { planMerge } from '../src/logic/mergePets.ts';

const NOW = new Date(2026, 11, 27, 15, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const lp = (daysAgo: number, extra: Partial<DailyLog> = {}, petId = 'p1'): DailyLog => ({
  id: `l${String(seq++).padStart(4, '0')}`, petId, date: day(daysAgo), time: '10:00', kind: 'lump', memo: '', photos: [],
  lumpId: 'A', lumpView: 'left', lumpX: 188 / 320, lumpY: 116 / 220, lumpSince: day(daysAgo), ...extra,
});
const petOf = (species: Species, id = 'p1', name = '초코'): Pet => ({ id, name, species, breed: '', sex: 'F', neutered: true, birthDate: '', createdAt: 1 });
const dog = petOf('dog');
const cat = petOf('cat');
const dbOf = (pet: Pet, logs: DailyLog[]): PetDb => ({ pets: [pet], visits: [], labs: [], vaccines: [], weights: [], logs, schedules: [], feeders: [] });
const st = (logs: DailyLog[], pet = dog, now = NOW) => lumpStatus(lumpsOf(logs, pet)[0], pet.species, now);

/* ───────── 기준 ───────── */
test('1cm 이고 한 달이면 병원 카드 (원문은 둘 다). 하루 모자라면 아직 아님', () => {
  assert.equal(st([lp(30, { lumpMm: 10 })]).key, 'show');
  assert.deepEqual(st([lp(30, { lumpMm: 10 })]).reasons, [LUMP_TEXT.month1cm]);
  assert.equal(st([lp(29, { lumpMm: 10 })]).key, 'unseen');
});

test('1cm 를 넘으면 한 달을 기다리지 않고 병원 카드', () => {
  const r = st([lp(0, { lumpMm: 11 })]);
  assert.equal(r.key, 'show');
  assert.deepEqual(r.reasons, [LUMP_TEXT.over1cm]);
});

test('작고 오래된 혹: 카드는 아니어도 "병원에 한번 보여 주세요"는 남음 (괜찮다는 뜻이 되지 않게)', () => {
  const r = st([lp(200, { lumpMm: 6 })]);
  assert.equal(r.key, 'unseen');
  assert.equal(r.level, 'watch');
  assert.equal(r.action, LUMP_TEXT.unseenMonth);
  assert.match(st([lp(0, { lumpMm: 3 })]).action, /작아도/);
});

test('한 달은 "처음 발견한 날"부터: 오늘 적어도 두 달 전에 발견했으면 카드', () => {
  assert.equal(st([lp(0, { lumpMm: 12, lumpSince: day(60) })]).reasons[0], LUMP_TEXT.month1cm);
  // 시간이 지나면 같은 기록으로도 카드가 뜸
  const logs = [lp(0, { lumpMm: 10 })];
  assert.equal(st(logs).key, 'unseen');
  assert.equal(st(logs, dog, addDays(NOW, 30)).key, 'show');
});

test('크기를 모르는 채 한 달이 지나면 병원 카드', () => {
  assert.deepEqual(st([lp(31)]).reasons, [LUMP_TEXT.monthNoSize]);
  assert.equal(st([lp(3)]).key, 'unseen');
});

test('커지면 크기와 상관없이 카드: 자로 재면 2mm, 어림이 섞이면 5mm 부터', () => {
  assert.equal(st([lp(14, { lumpMm: 5 }), lp(0, { lumpMm: 7 })]).key, 'show');
  assert.match(st([lp(14, { lumpMm: 5 }), lp(0, { lumpMm: 7 })]).reasons[0], /0\.5cm.*0\.7cm로 커졌어요/);
  assert.equal(st([lp(14, { lumpMm: 5 }), lp(0, { lumpMm: 6 })]).key, 'unseen');
  assert.equal(st([lp(14, { lumpMm: 5, lumpRough: true }), lp(0, { lumpMm: 8 })]).key, 'unseen');
  assert.equal(st([lp(14, { lumpMm: 5, lumpRough: true }), lp(0, { lumpMm: 10 })]).key, 'show');
});

test('반례: 커졌다가 줄어도, 다음에 변화 체크를 안 해도 카드가 저절로 사라지지 않음', () => {
  assert.equal(st([lp(20, { lumpMm: 5 }), lp(10, { lumpMm: 9 }), lp(0, { lumpMm: 5 })]).key, 'show');
  assert.equal(st([lp(10, { lumpMm: 5, lumpSigns: ['open'] }), lp(0, { lumpMm: 5 })]).key, 'urgent');
  assert.equal(st([lp(10, { lumpMm: 12 }), lp(0, { lumpMm: 8 })]).key, 'show');
});

test('빠른 변화·피·통증은 첫날 작은 혹이라도 오늘 병원 연락, 나머지 변화는 병원 카드', () => {
  for (const v of ['fast', 'open', 'pain'] as const) {
    const r = st([lp(0, { lumpMm: 2, lumpSigns: [v] })]);
    assert.equal(r.key, 'urgent', v);
    assert.equal(r.action, LUMP_TEXT.urgent);
    assert.ok(r.reasons[0].includes(LUMP_SIGN_LABEL[v]));
  }
  for (const v of ['look', 'bother', 'updown'] as const) assert.equal(st([lp(0, { lumpMm: 2, lumpSigns: [v] })]).key, 'show', v);
});

test('젖꼭지 근처는 강아지·고양이 모두 바로 카드. 주사 자리는 고양이만 석 달', () => {
  assert.equal(st([lp(0, { lumpMm: 2, lumpNipple: true })], dog).key, 'show');
  assert.equal(st([lp(0, { lumpMm: 2, lumpNipple: true })], cat).key, 'show');
  assert.equal(st([lp(89, { lumpMm: 5, lumpShot: true })], cat).key, 'unseen');
  assert.deepEqual(st([lp(90, { lumpMm: 5, lumpShot: true })], cat).reasons, [LUMP_TEXT.shot]);
  assert.equal(st([lp(90, { lumpMm: 5, lumpShot: true })], dog).key, 'unseen');
});

test('병원에 보여 준 뒤: 그날 기준으로 그 뒤 변화만. 다시 커지거나 달라지면 또 알림', () => {
  const seen = [lp(60, { lumpMm: 15, lumpSigns: ['open'] }), lp(20, { lumpMm: 15, lumpVet: true })];
  assert.equal(st(seen).key, 'seen');
  assert.equal(st([...seen, lp(0, { lumpMm: 16 })]).key, 'seen');
  assert.equal(st([...seen, lp(0, { lumpMm: 18 })]).key, 'show');
  assert.equal(st([...seen, lp(0, { lumpMm: 15, lumpSigns: ['pain'] })]).key, 'urgent');
  // 병원 간 날 크기를 안 쟀으면 그 전 크기와 비교
  assert.equal(st([lp(60, { lumpMm: 15 }), lp(20, { lumpVet: true }), lp(0, { lumpMm: 20 })]).key, 'show');
});

test('없어짐: 카드가 닫히고, 다시 적으면 이어서 봄', () => {
  const gone = [lp(40, { lumpMm: 12 }), lp(5, { lumpGone: true })];
  assert.equal(st(gone).key, 'gone');
  assert.equal(lumpSignal(gone, dog, NOW), null);
  assert.equal(st([...gone, lp(0, { lumpMm: 12 })]).key, 'show');
});

test('문구: 병명·안심 표현이 없음 (진단 아님)', () => {
  const all = [...Object.values(LUMP_TEXT), ...Object.values(LUMP_SIGN_LABEL)].join('\n');
  assert.doesNotMatch(all, /암|종양|악성|양성|육종|지방종|비만세포|안심|정상|양호|걱정하지/);
  assert.match(LUMP_TEXT.disclaimer, /알림이 없어도 괜찮다는 뜻이 아니에요/);
  // 화면 파일에도 '양호' 배지를 쓰지 않음
  const screen = readFileSync(new URL('../src/screens/LumpMap.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(screen, /LevelBadge/);
});

test('잘못 적은 처음 발견한 날·젖꼭지 체크를 고치면 같은 혹의 다른 기록도 맞춰져 알림이 사라짐', () => {
  const a = lp(5, { lumpMm: 10, lumpSince: day(60), lumpNipple: true });
  const b = lp(0, { lumpMm: 10, lumpSince: day(60), lumpNipple: true });
  const lump = lumpsOf([a, b], dog)[0];
  assert.equal(st([a, b]).key, 'show');
  const fixedB = { ...b, lumpSince: day(5), lumpNipple: undefined };
  const others = syncLumpInfo(lump, b.id, { since: day(5), nipple: false, shot: false });
  assert.deepEqual(others.map((r) => r.id), [a.id]);
  assert.equal(st([...others, fixedB]).key, 'unseen');
  assert.deepEqual(syncLumpInfo(lump, b.id, { since: day(60), nipple: true, shot: false }), []);
});

/* ───────── 입력·저장 형식 ───────── */
test('크기 입력: cm → mm, 비우면 없음, 범위 밖·글자는 안내', () => {
  assert.equal(parseLumpCm('1.2').mm, 12);
  assert.equal(parseLumpCm('0,8').mm, 8);
  assert.equal(parseLumpCm(' 2 cm ').mm, 20);
  assert.deepEqual(parseLumpCm(''), {});
  for (const bad of ['0', '-1', '51', 'abc', '1.2.3']) assert.ok(parseLumpCm(bad).error, bad);
  assert.equal(sizeText({ lumpMm: 10, lumpRough: true }), '약 1cm');
});

test('저장 형식: 빠진 자리·이상한 값은 거르고, 모르는 변화 종류는 기록째 버리지 않음', () => {
  assert.ok(isLog(lp(0, { lumpMm: 10 })));
  assert.ok(isLog(lp(0)));
  assert.ok(isLog(lp(0, { lumpSigns: ['later-kind' as never] })));
  for (const bad of [{ lumpId: undefined }, { lumpX: 1.2 }, { lumpView: 'top' as never }, { lumpMm: 0 }, { lumpMm: 9999 }, { lumpSince: 'x' }, { lumpVet: 'y' as never }]) assert.ok(!isLog(lp(0, bad)), JSON.stringify(bad));
  // 다른 종류 기록은 예전 그대로
  assert.ok(isLog({ id: 'm', petId: 'p1', date: day(0), time: '08:00', kind: 'meal', memo: '', photos: [] }));
});

/* ───────── 몸 그림 ───────── */
test('몸 그림: 강아지·고양이 그림이 다르고, 부위마다 눌리는 자리가 있음. 몸 밖은 안 눌림', () => {
  assert.notEqual(bodyArt('dog', 'left').body[0], bodyArt('cat', 'left').body[0]);
  assert.equal(bodyArt('other', 'left'), bodyArt('cat', 'left'));
  for (const sp of ['dog', 'cat', 'other'] as const) {
    for (const v of LUMP_VIEWS) {
      const opts = placeOptions(sp, v);
      assert.equal(new Set(opts.map((o) => o.label)).size, opts.length, `${sp} ${v} 이름 겹침`);
      for (const o of opts) {
        assert.ok(onBody(sp, v, o.x, o.y));
        assert.equal(placeLabel(sp, v, o.x, o.y), o.label);
      }
      assert.ok(!onBody(sp, v, 0.01, 0.99));
    }
  }
});

test('왼쪽·오른쪽: 옆모습은 뒤집혀도 같은 부위, 배 쪽은 그림 왼쪽이 아이의 오른쪽', () => {
  const x = 127 / 320;
  assert.equal(placeLabel('dog', 'left', x, 0.8), '왼쪽 앞다리');
  assert.equal(placeLabel('dog', 'right', 1 - x, 0.8), '오른쪽 앞다리');
  assert.equal(placeLabel('cat', 'belly', 0.42, 158 / 300), '배 오른쪽');
  assert.equal(placeLabel('cat', 'belly', 0.58, 158 / 300), '배 왼쪽');
  assert.equal(placeLabel('cat', 'belly', 0.5, 158 / 300), '배 가운데');
});

test('자리를 안 찍거나 몸 밖이면 저장 안내', () => {
  assert.ok(validateSpot('dog', null));
  assert.ok(validateSpot('dog', { view: 'left', x: 0.01, y: 0.99 }));
  assert.equal(validateSpot('dog', { view: 'left', x: 0.58, y: 0.5 }), null);
});

/* ───────── 묶기·다른 화면 ───────── */
test('여러 혹·여러 아이: lumpId 로 묶고 번호는 처음 적은 순서, 다른 아이 기록은 섞이지 않음', () => {
  const logs = [lp(3, { lumpId: 'B', lumpMm: 4 }), lp(0, { lumpId: 'A', lumpMm: 6 }), lp(9, { lumpId: 'A', lumpMm: 5 }), lp(1, { lumpId: 'C' }, 'p2')];
  const list = lumpsOf(logs, dog);
  assert.deepEqual(list.map((l) => [l.id, l.no, l.records.length]), [['A', 1, 2], ['B', 2, 1]]);
  assert.equal(list[0].since, day(9));
});

test('다시 재기 안내: 14일부터, 안 쟀으면 바로', () => {
  assert.equal(remeasureHint(lumpsOf([lp(13, { lumpMm: 5 })], dog)[0], NOW), null);
  assert.match(remeasureHint(lumpsOf([lp(14, { lumpMm: 5 })], dog)[0], NOW)!, /14일/);
  assert.match(remeasureHint(lumpsOf([lp(1)], dog)[0], NOW)!, /안 쟀어요/);
});

test('홈 상태 줄: 혹을 안 적으면 예전 그대로, 적으면 줄이 생기고 종합 단계에 반영', () => {
  assert.ok(!statusItems(dbOf(dog, []), 'p1', NOW).some((i) => i.key === 'lump'));
  const items = statusItems(dbOf(dog, [lp(40, { lumpMm: 12 })]), 'p1', NOW);
  const row = items.find((i) => i.key === 'lump')!;
  assert.equal(row.level, 'vet');
  assert.match(row.text, /왼쪽 옆구리 혹: 병원에서 봐달라고 해요/);
  assert.equal(overallLevel(items), 'vet');
  assert.equal(statusTarget('lump'), 'health');
  // 병원에 보여 준 뒤에도 '양호'라고 말하지 않음
  const seen = lumpSignal([lp(40, { lumpMm: 12 }), lp(1, { lumpMm: 12, lumpVet: true })], dog, NOW)!;
  assert.match(seen.message, /지켜보는 중/);
});

test('병원 요약: 자리·처음 발견·크기 변화·변화·병원 여부. 기간보다 오래된 혹도 포함, 없으면 예전 글 그대로', () => {
  const logs = [lp(70, { lumpMm: 8 }), lp(35, { lumpMm: 12, lumpSigns: ['look'] })];
  const txt = vetBriefText(buildVetBrief(dbOf(dog, logs), dog, NOW, 14));
  assert.match(txt, /혹: 1개/);
  assert.match(txt, new RegExp(`1번 왼쪽 옆구리 · 처음 발견 ${day(70)}`));
  assert.match(txt, /0\.8cm → .*1\.2cm/);
  assert.match(txt, /아직 병원에 안 보여 줌/);
  assert.doesNotMatch(vetBriefText(buildVetBrief(dbOf(dog, []), dog, NOW, 14)), /혹/);
  assert.equal(lumpBrief([lp(9), lp(0, { lumpGone: true })], dog, NOW).length, 0);
});

test('AI 로 보내는 줄에는 혹 기록이 없음 (글·사진 모두)', () => {
  const logs = [lp(40, { lumpMm: 12, lumpSigns: ['open'], memo: '비밀메모', photos: ['idbphoto:abc'] })];
  const facts = buildFacts(dbOf(dog, logs), dog, NOW, 14).join('\n');
  assert.doesNotMatch(facts, /혹|옆구리|1\.2cm|진물|비밀메모|idbphoto/);
  // 다른 줄은 그대로
  assert.equal(facts, buildFacts(dbOf(dog, []), dog, NOW, 14).join('\n'));
});

test('혹과 하루 점수를 같이 적어도: 둘 다 화면에는 나오고, AI 로 보내는 줄에는 둘 다 없음', () => {
  const logs = [lp(40, { lumpMm: 12 }), dayScoreLog([], 'p1', day(0), 1, NOW), dayScoreLog([], 'p1', day(1), 1, NOW)];
  assert.ok(logs.every(isLog));
  const keys = statusItems(dbOf(dog, logs), 'p1', NOW).map((i) => i.key);
  assert.ok(keys.includes('lump') && keys.includes('day'));
  const brief = buildVetBrief(dbOf(dog, logs), dog, NOW, 14);
  assert.ok(brief.lumps && brief.dayScores);
  assert.deepEqual(buildFacts(dbOf(dog, logs), dog, NOW, 14), buildFacts(dbOf(dog, []), dog, NOW, 14));
});

test('생활일지·타임라인: 한 줄 설명, 칩은 혹을 적은 아이만, 혹 사진은 중요한 날에 안 섞임', () => {
  const l = lp(0, { lumpMm: 12, lumpSigns: ['open'], photos: ['idbphoto:abc'] });
  assert.equal(lumpDetail(l, 'dog'), `왼쪽 옆구리 · 1.2cm · ${LUMP_SIGN_LABEL.open}`);
  assert.ok(!filterOrderFor('dog').includes('lump'));
  assert.ok(filterOrderFor('dog', false, true).includes('lump'));
  assert.ok(!filteredTimeline(dog, dbOf(dog, [l]), ['key'], NOW).some((m) => m.kind === 'photo'));
  assert.equal(filteredTimeline(dog, dbOf(dog, [l]), ['lump'], NOW)[0].photos?.length, 1);
  assert.ok(!logKindsFor('dog').includes('lump'));
  assert.deepEqual(logKindsFor('cat', 'lump'), ['lump']);
});

test('백업·복원과 반려동물 합치기에서 혹 기록이 그대로 남음', () => {
  const l = lp(5, { lumpMm: 12, lumpSigns: ['look'], lumpNipple: true });
  const back = parseBackup(JSON.stringify(buildBackup(dbOf(dog, [l]), NOW)));
  assert.ok(back.ok);
  assert.deepEqual(back.ok && back.db.logs[0], l);
  const two: PetDb = { ...dbOf(dog, [l]), pets: [dog, petOf('dog', 'p2', '초코2')] };
  const moved = planMerge(two, 'p1', 'p2').lists.logs![0];
  assert.deepEqual({ ...moved, petId: 'p1' }, l);
});

test('이름 고정 글자 없음 + 서버 표를 안 바꿈 (생활일지 한 줄로 저장)', () => {
  for (const f of ['logic/lump.ts', 'logic/bodyMap.ts', 'components/BodyMap.tsx', 'screens/LumpMap.tsx', 'screens/LumpEditor.tsx']) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /다로(?!펫)/, f);
    assert.doesNotMatch(src, /useAi|aiClient|fetch\(/, f);
  }
});
