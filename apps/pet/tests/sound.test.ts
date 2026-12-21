import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { addDays, toDateKey } from '@daro/app-core/logic.ts';
import {
  alertSoundCount,
  MEDIAPIPE_AUDIO_VERSION,
  pickSound,
  SoundCounter,
  soundDetail,
  soundSignals,
  YAMNET_SHA256,
} from '../src/logic/sound.ts';
import { statusItems } from '../src/logic/dashboard.ts';
import { isLog } from '../src/logic/validate.ts';
import { buildVetBrief } from '../src/logic/vetBrief.ts';
import type { DailyLog, PetDb, SoundType } from '../src/types.ts';

const NOW = new Date(2026, 11, 19, 22, 0);
const day = (n: number) => toDateKey(addDays(NOW, -n));
let seq = 0;
const S = (n: number, sounds: Partial<Record<SoundType, number>>, listenMin = 10, petId = 'A'): DailyLog => ({
  id: `s${seq++}`, petId, date: day(n), time: '23:00', kind: 'sound', sounds, listenMin, memo: '', photos: [],
});
const db = (logs: DailyLog[], species: 'cat' | 'dog' = 'cat'): PetDb => ({
  pets: [{ id: 'A', name: '다로', species, breed: '', sex: 'U', neutered: false, createdAt: '' } as unknown as PetDb['pets'][number]],
  visits: [], labs: [], vaccines: [], weights: [], logs, schedules: [], feeders: [],
});

test('pickSound: 반려동물 소리 중 점수 높은 것, 낮은 점수·사람 소리는 무시', () => {
  assert.equal(pickSound([{ categoryName: 'Animal', score: 0.9 }, { categoryName: 'Meow', score: 0.6 }, { categoryName: 'Purr', score: 0.3 }]), 'meow');
  assert.equal(pickSound([{ categoryName: 'Meow', score: 0.1 }]), null);
  assert.equal(pickSound([{ categoryName: 'Whimper', score: 0.9 }]), null, '사람 낑낑은 안 셈');
  assert.equal(pickSound([{ categoryName: 'Whimper (dog)', score: 0.5 }]), 'whimper');
  assert.equal(pickSound([{ categoryName: 'Caterwaul', score: 0.4 }]), 'meow');
});

test('SoundCounter: 이어진 같은 소리는 한 번, 끊기면 다시 셈, 들은 시간 누적', () => {
  const c = new SoundCounter();
  for (const x of ['meow', 'meow', null, 'meow', 'purr', 'purr', 'meow'] as (SoundType | null)[]) c.add(x, 1);
  assert.deepEqual(c.counts, { meow: 3, purr: 1 });
  assert.equal(c.seconds, 7);
  assert.equal(c.minutes, 0.1);
});

test('생활일지 한 줄', () => {
  assert.equal(soundDetail(S(0, { meow: 4, purr: 1, hiss: 0 })), '10분 듣기 · 야옹 4번 · 그르릉 1번');
  assert.equal(soundDetail(S(0, {}, 1)), '1분 듣기 · 들린 소리 없음');
});

test('울음이 평소의 2배 넘게 늘면 알려 줌 (고양이)', () => {
  const logs = [...[4, 6, 8, 10].map((n) => S(n, { meow: 2 })), S(0, { meow: 9 }), S(1, { meow: 7 })];
  const r = soundSignals(logs, 'A', 'cat', NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].key, 'sound-vocal');
  assert.match(r[0].text, /울음이 평소보다 많아요 \(10분에 8번, 평소 2번\)/);
});

test('강아지는 짖음·낑낑·하울링을 울음으로 봄', () => {
  const logs = [...[4, 6, 8].map((n) => S(n, { bark: 1 })), S(0, { bark: 4, whimper: 3 }), S(1, { howl: 6 })];
  const r = soundSignals(logs, 'A', 'dog', NOW);
  assert.match(r[0].text, /짖음·낑낑이 평소보다 많아요/);
});

test('평소 기록이 부족하거나 최근이 한 번뿐이면 비교 안 함', () => {
  assert.equal(soundSignals([S(4, { meow: 1 }), S(0, { meow: 20 }), S(1, { meow: 20 })], 'A', 'cat', NOW).length, 0);
  assert.equal(soundSignals([...[4, 6, 8].map((n) => S(n, { meow: 1 })), S(0, { meow: 20 })], 'A', 'cat', NOW).length, 0);
});

test('1분 미만 듣기는 계산에서 뺌', () => {
  const logs = [...[4, 6, 8].map((n) => S(n, { meow: 1 })), S(0, { meow: 9 }, 0.5), S(1, { meow: 9 }, 0.5)];
  assert.equal(soundSignals(logs, 'A', 'cat', NOW).length, 0);
});

test('하악·으르렁이 최근 3일 2번 이상이면 알려 줌', () => {
  const r = soundSignals([S(0, { hiss: 1 }), S(2, { growl: 1 })], 'A', 'cat', NOW);
  assert.equal(r[0].key, 'sound-alert');
  assert.match(r[0].text, /하악·으르렁 소리가 2번/);
  assert.equal(soundSignals([S(0, { hiss: 1 })], 'A', 'cat', NOW).length, 0);
});

test('다른 아이 기록은 섞지 않음', () => {
  assert.equal(soundSignals([S(0, { hiss: 3 }, 10, 'B')], 'A', 'cat', NOW).length, 0);
});

test('홈 상태에 소리 신호가 들어가고, 식사 변화와 같이 보이면 묶은 줄', () => {
  const meal = (n: number, g: number): DailyLog => ({ id: `m${seq++}`, petId: 'A', date: day(n), time: '09:00', kind: 'meal', amount: g, memo: '', photos: [] });
  const logs = [
    ...Array.from({ length: 14 }, (_, i) => meal(i + 4, 60)),
    meal(1, 25), meal(2, 25), meal(3, 25),
    S(0, { hiss: 1 }), S(1, { growl: 1 }),
  ];
  const items = statusItems(db(logs), 'A', NOW);
  assert.ok(items.some((i) => i.key === 'sound-alert'));
  assert.ok(items.some((i) => i.key === 'mood-combo'));
});

test('저장 형식 검사: 소리 기록 통과, 모르는 소리·음수·너무 긴 시간은 거름', () => {
  assert.equal(isLog(S(0, { meow: 3, purr: 0 })), true);
  assert.equal(isLog(S(0, { quack: 1 } as unknown as Partial<Record<SoundType, number>>)), false);
  assert.equal(isLog(S(0, { meow: -1 })), false);
  assert.equal(isLog(S(0, { meow: 1.5 })), false);
  assert.equal(isLog(S(0, {}, 9999)), false);
  assert.equal(isLog({ ...S(0, {}), sounds: [1, 2] }), false);
});

test('병원 요약: 기간 안 하악·으르렁 횟수', () => {
  const logs = [S(0, { hiss: 2 }), S(3, { growl: 1, meow: 5 }), S(30, { hiss: 9 })];
  assert.equal(alertSoundCount(logs, 'A', day(6), day(0)), 3);
  const b = buildVetBrief(db(logs), db(logs).pets[0], NOW, 7);
  assert.ok(b.behaviors.includes('소리 듣기에서 하악·으르렁 3번'));
});

test('엔진 버전은 package.json 과 같고, 모델 파일은 기록된 해시와 같음', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['@mediapipe/tasks-audio'], MEDIAPIPE_AUDIO_VERSION);
  const model = readFileSync(new URL('../web-static/ml/yamnet-1/yamnet.tflite', import.meta.url));
  assert.equal(createHash('sha256').update(model).digest('hex'), YAMNET_SHA256);
});
