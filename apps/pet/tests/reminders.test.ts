import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailySummaries, duplicateKey, readNotifySettings, reminderSig, reminderTargets } from '../src/logic/reminders.ts';
import type { Pet, Schedule } from '../src/types.ts';

const NOW = new Date(2026, 11, 18, 9, 0);
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();
const base: Schedule = { id: 's1', petId: 'A', title: '심장사상충 예방약', type: 'medicine', memo: '', dateTime: at(18, 20), repeat: 'none', remindBefore: 0, done: false };
const pets = [{ id: 'A', name: '다로' }, { id: 'B', name: '나비' }] as Pet[];

test('설정 읽기: 모르는 값은 기본(일정마다, 8시)', () => {
  assert.deepEqual(readNotifySettings(undefined), { mode: 'each', summaryHour: 8 });
  assert.deepEqual(readNotifySettings({ mode: 'summary', summaryHour: 20 }), { mode: 'summary', summaryHour: 20 });
  assert.deepEqual(readNotifySettings({ mode: 'x', summaryHour: 99 }), { mode: 'each', summaryHour: 8 });
});

test('같은 일정이 두 개면 알림은 하나만 (이름 띄어쓰기·대소문자 무시)', () => {
  const dup = { ...base, id: 's0', title: ' 심장사상충  예방약 ' };
  assert.equal(duplicateKey(dup), duplicateKey(base));
  const t = reminderTargets([base, dup]);
  assert.deepEqual([...t], ['s0']); // id 가 앞선 하나 (순서가 바뀌어도 같은 쪽)
  assert.deepEqual([...reminderTargets([dup, base])], ['s0']);
});

test('다른 아이·다른 시각·끝난 일정은 따로', () => {
  const other = { ...base, id: 's2', petId: 'B' };
  const later = { ...base, id: 's3', dateTime: at(18, 21) };
  const done = { ...base, id: 's4', done: true, title: '다른 약' };
  const t = reminderTargets([base, other, later, done]);
  assert.deepEqual([...t].sort(), ['s1', 's2', 's3']);
});

test('같은 시각에 울리면 미리 알림이 달라도 같은 알림으로 봄', () => {
  const early = { ...base, id: 's5', dateTime: at(18, 20, 30), remindBefore: 30 };
  assert.equal(duplicateKey(early), duplicateKey(base));
});

test('서명: 시각·이름이 바뀌면 다시 예약 대상', () => {
  assert.notEqual(reminderSig(base, '다로'), reminderSig({ ...base, dateTime: at(18, 21) }, '다로'));
  assert.notEqual(reminderSig(base, '다로'), reminderSig(base, '다로2'));
  assert.equal(reminderSig(base, '다로'), reminderSig({ ...base, memo: '메모만' }, '다로'));
});

test('하루 요약: 일정 있는 날만, 반복 일정은 날마다 펼침, 지난 시각은 건너뜀', () => {
  const daily: Schedule = { ...base, id: 'd1', title: '관절 영양제', type: 'supplement', dateTime: at(18, 8, 30), repeat: 'daily' };
  const once: Schedule = { ...base, id: 'o1', petId: 'B', title: '병원', type: 'hospital', dateTime: at(20, 15) };
  const list = dailySummaries([daily, once], pets, NOW, 8, 3);
  // 오늘 8시는 이미 지남 → 19, 20, 21일
  assert.deepEqual(list.map((n) => n.at.getDate()), [19, 20, 21]);
  assert.equal(list[0].title, '🐾 오늘 일정 1개');
  assert.match(list[0].body, /다로 관절 영양제 08:30/);
  assert.equal(list[1].title, '🐾 오늘 일정 2개');
  assert.match(list[1].body, /나비 병원 15:00/);
  // 저녁 8시 요약이면 오늘도 포함
  assert.equal(dailySummaries([daily], pets, NOW, 20, 0)[0].at.getDate(), 18);
});

test('하루 요약: 같은 일정 중복은 한 줄, 많으면 "외 N개"', () => {
  const many = Array.from({ length: 7 }, (_, i) => ({ ...base, id: `m${i}`, title: `약${i}`, dateTime: at(19, 10 + i) }));
  const dup = { ...many[0], id: 'zz' };
  const [n] = dailySummaries([...many, dup], pets, NOW, 8, 1);
  assert.equal(n.title, '🐾 오늘 일정 7개');
  assert.match(n.body, /외 2개$/);
  assert.equal(n.body.split('\n').length, 6);
});

test('하루 요약: 끝난 일정·일정 없는 날은 알림 없음', () => {
  assert.deepEqual(dailySummaries([{ ...base, done: true }], pets, NOW, 8), []);
  assert.deepEqual(dailySummaries([], pets, NOW, 8), []);
});
