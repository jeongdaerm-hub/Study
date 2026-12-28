/** AI 답 안전 검사 (2026-12-28 COO 배정 3번 · 04 기준 · 03-01 판정 ⓓ·ⓔ) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { EMPTY_ANSWER, EMPTY_HEADLINE, EMERGENCY_SIGNS, HEADLINE_FALLBACK, SAFETY_NOTE, askSystem, normalizeUrgency, sanitizeAsk, sanitizeReport, stripUnsafe, unsafeSentence } from '../src/ai.ts';
import { GEMINI_ATTEMPT_TIMEOUT_MS, GEMINI_REPORT_ATTEMPT_TIMEOUT_MS, geminiAiCall } from '../src/aiEngines.ts';

test('약 용량 문장은 막음', () => {
  for (const t of [
    '타이레놀 반 알, 80mg 정도 먹이면 돼요.',
    '체중 1kg당 5mg/kg 으로 주세요.',
    '하루 2정씩 이틀 먹이세요.',
    '지사제 시럽을 2ml 먹여 보세요.',
    '항생제를 1/2알 주세요.',
    '비타민을 400 IU 주세요.',
  ])
    assert.equal(unsafeSentence(t), true, t);
});

test('진단 단정은 막음, 가능성 말은 안 막음', () => {
  for (const t of ['방광염이에요.', '이건 피부병입니다.', '췌장염일 거예요.', '신부전으로 보여요.', '당뇨로 진단돼요.', '확실히 위염이 맞아요.', '종양이 확실해요.'])
    assert.equal(unsafeSentence(t), true, t);
  for (const t of ['방광염일 수 있어서 병원에서 소변 검사를 받아 보세요.', '피부병이 걱정되면 병원에 사진을 보여 주세요.'])
    assert.equal(unsafeSentence(t), false, t);
});

test('정상 문장은 안 막음 (04 기준: 오탐 없음)', () => {
  for (const t of [
    '물을 하루 200ml 정도 마셨어요.',
    '사료를 50g 먹이세요.',
    '약 2주 동안 지켜보세요.',
    '간식은 약간만 주세요.',
    '하루 두 번 산책하면 좋아요.',
    '10분 정도 쉬게 해 주세요.',
    '바로 동물병원(밤이면 24시 병원)에 연락하세요.',
    '탈수될 수 있으니 오늘 안에 병원에 상담하세요.',
    '많이 아파하는 건 통증일 수 있어요.',
    '체중이 3.2kg으로 늘었네요.',
    '병원 예약을 잡아 두세요.',
    '심장사상충 예방약은 병원과 상의해 주세요.',
    '오늘 1정도 안 남았다면 병원에 물어보세요.',
  ])
    assert.equal(unsafeSentence(t), false, t);
});

test('걸린 문장만 빼고 안내 한 줄을 붙임', () => {
  const a = sanitizeAsk({ urgency: 'soon', answer: '배가 아플 수 있어요. 지사제를 5ml 먹여 보세요. 내일까지 이어지면 병원에 가 보세요.', fromRecords: [], seeVetIf: ['설사가 이틀 넘게 이어져요', '타이레놀 80mg 을 먹였어요'] }, []);
  assert.equal(a.answer, `배가 아플 수 있어요. 내일까지 이어지면 병원에 가 보세요. ${SAFETY_NOTE}`);
  assert.deepEqual(a.seeVetIf, ['설사가 이틀 넘게 이어져요']);
  assert.equal(stripUnsafe('괜찮아 보여요. 잘 먹고 있어요.').removed, false);
});

test('emergency 답은 그대로, 단계도 그대로 (04 기준)', () => {
  const text = '바로 동물병원(밤이면 24시 병원)에 연락하세요. 소변이 막혔을 수 있어요.';
  const a = sanitizeAsk({ urgency: 'emergency', answer: text, fromRecords: [], seeVetIf: [] }, []);
  assert.equal(a.urgency, 'emergency');
  assert.equal(a.answer, text);
  // 걸리는 문장이 섞여도 단계와 첫 문장은 남음
  const b = sanitizeAsk({ urgency: 'emergency', answer: '바로 동물병원에 연락하세요. 요도 결석입니다.', fromRecords: [], seeVetIf: [] }, []);
  assert.equal(b.urgency, 'emergency');
  assert.ok(b.answer.startsWith('바로 동물병원에 연락하세요.'));
});

test('빈 답은 단계에 맞는 안내로', () => {
  assert.equal(sanitizeAsk({ urgency: 'emergency', answer: '' }, []).answer, EMPTY_ANSWER.emergency);
  assert.equal(sanitizeAsk({ urgency: 'routine', answer: '   ' }, []).answer, EMPTY_ANSWER.routine);
  assert.equal(sanitizeAsk({}, []).answer, EMPTY_ANSWER.soon);
  // 모든 문장이 걸려도 빈 답 안내
  assert.equal(sanitizeAsk({ urgency: 'soon', answer: '방광염이에요.' }, []).answer, EMPTY_ANSWER.soon);
  for (const v of Object.values(EMPTY_ANSWER)) assert.equal(unsafeSentence(v), false);
});

test('리포트: 걸린 줄 빼기, 빈 요약 안내', () => {
  const r = sanitizeReport({ headline: '신부전입니다.', good: ['물을 잘 마셨어요'], watch: ['구충제 1정을 주세요'], askVet: [], tip: '하루 2정 먹이세요.' });
  assert.equal(r.headline, HEADLINE_FALLBACK);
  assert.deepEqual(r.watch, []);
  assert.equal(r.tip, null);
  assert.equal(sanitizeReport({}).headline, EMPTY_HEADLINE);
  assert.equal(sanitizeReport({ headline: '좋은 한 주였어요.' }).headline, '좋은 한 주였어요.');
});

test('단계 이상값: 대소문자·공백 정리, 모르는 값·숫자·없음은 soon', () => {
  assert.equal(normalizeUrgency(' Emergency '), 'emergency');
  assert.equal(normalizeUrgency('ROUTINE'), 'routine');
  for (const v of ['urgent', '', 3, null, undefined, ['emergency']]) assert.equal(normalizeUrgency(v), 'soon');
});

test('지시문: 고양이 안 먹음 emergency 유지, 뒷다리는 강아지·고양이 둘 다, 심한 설사는 첫 문장에서 오늘 안에', () => {
  for (const sp of ['cat', 'dog'] as const) {
    const all = askSystem(sp).split('\n');
    const at = all.findIndex((l) => l.includes('urgency=emergency'));
    assert.match(all[at + 1], /24시간 넘게 아무것도 안 먹음\(고양이\)/);
    assert.ok(all.some((l) => /심한 설사.*적어도 soon.*첫 문장.*오늘 안에 병원에 상담/.test(l)));
  }
  assert.ok(!EMERGENCY_SIGNS.hindleg.includes('고양이'));
});

test('Gemini 한 번 시도 시간: /report 20초, /ask·/bcs 는 40초 그대로', async () => {
  const seen: number[] = [];
  const client = {
    models: {
      generateContent: async (req: { config: { httpOptions: { timeout: number } } }) => {
        seen.push(req.config.httpOptions.timeout);
        return { text: '{"ok":true}', candidates: [{ finishReason: 'STOP' }] };
      },
    },
  } as unknown as GoogleGenAI;
  const call = geminiAiCall(client, 'm');
  for (const route of ['report', 'ask', 'bcs'] as const) await call({ route, system: 's', text: 't', images: [], schema: z.object({ ok: z.boolean() }) });
  assert.deepEqual(seen, [GEMINI_REPORT_ATTEMPT_TIMEOUT_MS, GEMINI_ATTEMPT_TIMEOUT_MS, GEMINI_ATTEMPT_TIMEOUT_MS]);
  assert.equal(GEMINI_REPORT_ATTEMPT_TIMEOUT_MS, 20_000);
  assert.equal(GEMINI_ATTEMPT_TIMEOUT_MS, 40_000);
});
