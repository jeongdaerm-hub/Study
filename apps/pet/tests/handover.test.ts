import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  careLog,
  careLogId,
  checkHandover,
  dayProgress,
  feedingFor,
  handoverDays,
  handoverOf,
  handoverState,
  handoverText,
  homeLine,
  isHandover,
  medicinesFor,
  sortItems,
  suggestItems,
} from '../src/logic/handover.ts';
import { isLog, isPet } from '../src/logic/validate.ts';
import type { CareHandover, FeederPlan, Pet, Schedule } from '../src/types.ts';

const H: CareHandover = {
  id: 'h1',
  from: '2026-12-20',
  to: '2026-12-22',
  caregiver: '엄마',
  notes: '습식은 반 캔만',
  items: [
    { id: 'water', label: '물 갈아 주기' },
    { id: 'pm', label: '저녁 밥', time: '19:00' },
    { id: 'am', label: '아침 밥', time: '08:00' },
  ],
  createdAt: 1,
};
const pet: Pet = {
  id: 'A',
  name: '다로',
  species: 'cat',
  breed: '',
  sex: 'M',
  neutered: true,
  birthDate: '',
  createdAt: 1,
  allergies: '닭고기',
  vetName: '연희동물병원',
  vetPhone: '02-123-4567',
  handover: H,
};

test('형식 검사: 옛 버전·손상 데이터는 없는 것으로, 반려동물 정보 자체는 그대로 통과', () => {
  assert.equal(isHandover(H), true);
  assert.equal(isHandover({ ...H, from: '2026-12-23' }), false);
  assert.equal(isHandover({ ...H, items: [{ id: 'x', label: 'a', time: '25:00' }] }), false);
  assert.equal(isHandover('x'), false);
  assert.equal(handoverOf({ handover: { ...H, items: 'bad' } as unknown as CareHandover }), undefined);
  // 인수인계가 깨져 있어도 반려동물은 그대로 살아 있어야 함
  assert.equal(isPet({ ...pet, handover: { broken: true } }), true);
  assert.equal(handoverOf(pet)?.id, 'h1');
});

test('상태: 예정 · 진행 중 · 끝남(기간 지남 또는 끝내기)', () => {
  assert.equal(handoverState(H, '2026-12-19'), 'upcoming');
  assert.equal(handoverState(H, '2026-12-20'), 'active');
  assert.equal(handoverState(H, '2026-12-22'), 'active');
  assert.equal(handoverState(H, '2026-12-23'), 'ended');
  assert.equal(handoverState({ ...H, endedAt: 5 }, '2026-12-21'), 'ended');
});

test('기간 날짜: 월말을 넘겨도 하루씩, 최대 60일', () => {
  assert.deepEqual(handoverDays({ from: '2026-12-30', to: '2027-01-02' }), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(handoverDays({ from: '2026-01-01', to: '2026-12-31' }).length, 60);
});

test('할 일 순서: 시간 있는 것 시간순, 시간 없는 것은 적은 순서', () => {
  assert.deepEqual(
    sortItems(H.items).map((i) => i.id),
    ['am', 'pm', 'water'],
  );
});

test('체크 기록: 같은 날 같은 할 일은 ID 하나 (두 폰이 눌러도 하나), 생활일지 메모로 저장 가능', () => {
  const now = new Date(2026, 11, 21, 9, 5);
  const a = careLog('A', H, H.items[0], '2026-12-21', now);
  const b = careLog('A', H, H.items[0], '2026-12-21', new Date(2026, 11, 21, 9, 6));
  assert.equal(a.id, b.id);
  assert.equal(a.id, careLogId('h1', 'water', '2026-12-21'));
  assert.equal(a.kind, 'note');
  assert.equal(a.time, '09:05');
  assert.ok(a.memo.includes('물 갈아 주기') && a.memo.includes('엄마'));
  assert.equal(isLog(a), true);
  // 지난 날을 나중에 체크하면 할 일 시간(없으면 12:00)
  assert.equal(careLog('A', H, H.items[2], '2026-12-20', now).time, '08:00');
  assert.equal(careLog('A', H, H.items[0], '2026-12-20', now).time, '12:00');
});

test('하루 진행: 그날 그 반려의 체크만 셈', () => {
  const now = new Date(2026, 11, 21, 9, 0);
  const logs = [
    careLog('A', H, H.items[0], '2026-12-21', now),
    careLog('A', H, H.items[2], '2026-12-21', now),
    careLog('A', H, H.items[1], '2026-12-20', now),
    { ...careLog('A', H, H.items[1], '2026-12-21', now), petId: 'B' },
  ];
  const p = dayProgress(H, logs, 'A', '2026-12-21');
  assert.equal(p.count, 2);
  assert.equal(p.total, 3);
  assert.ok(p.done.has('water') && p.done.has('am') && !p.done.has('pm'));
  assert.equal(homeLine(H, logs, 'A', '2026-12-21'), '돌봄 중 (12/20~12/22) · 엄마 · 오늘 2/3 완료');
  assert.equal(homeLine(H, logs, 'A', '2026-12-19'), '12/20~12/22 돌봄 맡김 예정 · 엄마');
  assert.equal(homeLine(H, logs, 'A', '2026-12-23'), undefined);
});

test('추천 할 일: 급식기 있으면 밥 대신 급식기 확인, 고양이는 화장실', () => {
  let n = 0;
  const id = () => `i${n++}`;
  const withFeeder = suggestItems({ species: 'cat' }, true, id).map((i) => i.label);
  assert.ok(withFeeder.includes('자동 급식기 사료 남은 양 확인'));
  assert.ok(!withFeeder.some((l) => l.includes('밥 주기')));
  assert.ok(withFeeder.includes('화장실 치우기'));
  const dog = suggestItems({ species: 'dog' }, false, id).map((i) => i.label);
  assert.ok(dog.includes('아침 밥 주기') && dog.includes('산책·배변 챙기기'));
});

const sched = (id: string, iso: string, extra: Partial<Schedule> = {}): Schedule =>
  ({ id, petId: 'A', title: '심장약', type: 'medicine', memo: '', dateTime: iso, repeat: 'daily', remindBefore: 0, done: false, ...extra }) as Schedule;

test('기간의 약: 반복 투약 + 기간 안 1회 투약만, 다른 반려·다른 일정은 빼고', () => {
  const list = [
    sched('1', new Date(2026, 11, 1, 8, 0).toISOString()),
    sched('2', new Date(2026, 11, 21, 20, 0).toISOString(), { repeat: 'none', title: '구충제' }),
    sched('3', new Date(2026, 11, 25, 9, 0).toISOString(), { repeat: 'none', title: '기간 밖' }),
    sched('4', new Date(2026, 11, 1, 8, 0).toISOString(), { petId: 'B' }),
    sched('5', new Date(2026, 11, 21, 8, 0).toISOString(), { type: 'grooming', title: '미용' }),
  ];
  assert.deepEqual(
    medicinesFor(list, 'A', H).map((s) => s.id),
    ['1', '2'],
  );
});

const feeder: FeederPlan = {
  id: 'f1',
  petId: 'A',
  name: '거실 급식기',
  food: '건식',
  slots: [
    { time: '08:00', grams: 30 },
    { time: '18:00', grams: 30, food: '습식', remind: true },
  ],
  overrides: [{ id: 'o1', from: '2026-12-21', to: '2026-12-21', note: '병원 검사 전 금식', slots: [] }],
  enabled: true,
  generatedUntil: '',
  createdAt: 1,
};

test('그날의 급식: 예외 일정이 있으면 예외, 꺼진 급식기는 빼고', () => {
  const d20 = feedingFor([feeder, { ...feeder, id: 'off', enabled: false }], 'A', '2026-12-20');
  assert.equal(d20.length, 1);
  assert.equal(d20[0].slots.length, 2);
  const d21 = feedingFor([feeder], 'A', '2026-12-21');
  assert.equal(d21[0].slots.length, 0);
  assert.equal(d21[0].override?.note, '병원 검사 전 금식');
});

test('보낼 글: 할 일 · 약 · 급식기(예외 포함) · 부탁 · 응급 정보', () => {
  const t = handoverText(pet, H, { schedules: [sched('1', new Date(2026, 11, 1, 8, 0).toISOString())], feeders: [feeder] });
  assert.ok(t.startsWith('🧳 다로 돌봄 부탁 (12/20~12/22, 3일)'));
  assert.ok(t.includes('맡아 주는 분: 엄마'));
  assert.ok(t.indexOf('08:00 아침 밥') < t.indexOf('19:00 저녁 밥'));
  assert.ok(t.includes('08:00 심장약 (매일)'));
  assert.ok(t.includes('18:00 30g 습식 — 직접 줘요'));
  assert.ok(t.includes('12/21 예외(병원 검사 전 금식): 급식 없음'));
  assert.ok(t.includes('습식은 반 캔만'));
  assert.ok(t.includes('알러지: 닭고기'));
  assert.ok(t.includes('병원: 연희동물병원 02-123-4567'));
  // 적은 게 없으면 그 칸은 안 나옴
  const bare = handoverText({ ...pet, allergies: undefined, vetName: undefined, vetPhone: undefined }, { ...H, notes: '' }, { schedules: [], feeders: [] });
  assert.ok(!bare.includes('🚑') && !bare.includes('💊') && !bare.includes('🍚') && !bare.includes('📝'));
});

test('저장 전 확인', () => {
  assert.equal(checkHandover(H), null);
  assert.match(checkHandover({ ...H, from: '2026-12-23' }) ?? '', /늦어요/);
  assert.match(checkHandover({ ...H, from: '2026-01-01', to: '2026-12-31' }) ?? '', /60일/);
  assert.match(checkHandover({ ...H, items: [] }) ?? '', /하나 이상/);
  assert.match(checkHandover({ ...H, items: [{ id: 'x', label: '  ' }] }) ?? '', /비어 있는/);
});
