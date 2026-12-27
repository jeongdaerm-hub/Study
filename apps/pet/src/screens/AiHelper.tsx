import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { PrimaryButton, useDialog } from '@daro/app-core';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { AI_OFF_TEXT, AiFailure, aiPrivacy, useAi } from '../ai/aiClient.ts';
import { buildFacts } from '../ai/facts.ts';
import { detectRedFlags, redFlagLines } from '../ai/redFlags.ts';
import { Card, Field, ViewModal, s } from '../components/common.tsx';
import { LUMP_TEXT, lumpsOf } from '../logic/lump.ts';
import { copyText } from '../components/copyText.ts';
import { color } from '../theme.ts';

const AI_NOTE = 'AI 가 기록을 보고 쓴 참고 글이에요. 틀릴 수 있고 진단이 아니에요. 걱정되면 병원에 물어봐 주세요.';

interface Report {
  headline: string;
  good: string[];
  watch: string[];
  askVet: string[];
  tip: string | null;
}
interface Answer {
  urgency: 'emergency' | 'soon' | 'routine' | 'info';
  answer: string;
  fromRecords: string[];
  seeVetIf: string[];
}

const URGENCY: Record<Answer['urgency'], { label: string; tone: string }> = {
  emergency: { label: '🚨 지금 바로 병원에 연락하세요', tone: color.danger },
  soon: { label: '🟠 1~2일 안에 병원에 물어보세요', tone: color.warn },
  routine: { label: '🟢 다음 진료 때 물어봐도 돼요', tone: color.primary },
  info: { label: 'ℹ️ 참고 정보', tone: color.sub },
};

function Status({ state }: { state: ReturnType<typeof useAi>['state'] }) {
  if (state.status === 'checking')
    return (
      <View style={[s.row, { gap: 8 }]}>
        <ActivityIndicator color={color.primary} />
        <Text style={s.sub}>AI 도우미 연결 확인 중…</Text>
      </View>
    );
  if (state.status === 'off') return <Text style={[s.sub, { lineHeight: 19 }]}>{AI_OFF_TEXT[state.why]}</Text>;
  return <Text style={[s.hint, { lineHeight: 18 }]}>{aiPrivacy(state.engine)}</Text>;
}

function Lines({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={[s.title, { fontSize: 15 }]}>{title}</Text>
      {items.map((t) => (
        <Text key={t} style={[s.sub, { marginTop: 3, lineHeight: 19 }]} selectable>
          • {t}
        </Text>
      ))}
    </View>
  );
}

function SentFacts({ facts }: { facts: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityLabel="AI 에 보낸 기록 보기">
        <Text style={{ color: color.primary, fontWeight: '700' }}>
          {open ? '▾' : '▸'} AI 에 보내는 기록 {facts.length}줄 보기
        </Text>
      </Pressable>
      {open &&
        facts.map((f) => (
          <Text key={f} style={[s.hint, { marginTop: 2 }]} selectable>
            {f}
          </Text>
        ))}
    </Card>
  );
}

/** ② AI 주간 건강 리포트 */
export function AiReportScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db } = useAppData();
  const { notify } = useDialog();
  const ai = useAi();
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const facts = buildFacts(db, pet, new Date(), 7);
  const species = pet.species === 'cat' || pet.species === 'dog' ? pet.species : null;

  const run = async () => {
    if (busy || !species) return;
    setBusy(true);
    ctl.current = new AbortController();
    try {
      setReport(await ai.call<Report>('report', { species, facts }, ctl.current.signal));
    } catch (e) {
      if (!(e instanceof AiFailure && e.message === 'cancelled')) await notify('리포트', e instanceof Error ? e.message : '리포트를 만들지 못했어요.');
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    if (!report) return;
    const txt = [`🤖 ${pet.name} 한 주 리포트`, report.headline, ...report.good.map((x) => `👍 ${x}`), ...report.watch.map((x) => `👀 ${x}`), ...report.askVet.map((x) => `🏥 ${x}`), report.tip ? `💡 ${report.tip}` : '', `※ ${AI_NOTE}`].filter(Boolean).join('\n');
    const ok = await copyText(txt);
    await notify(ok ? '복사했어요' : '복사하지 못했어요', ok ? '가족 대화방에 붙여 넣으면 돼요.' : '화면의 글자를 길게 눌러 직접 복사해 주세요.');
  };

  return (
    <ViewModal
      title="AI 주간 리포트"
      onClose={() => {
        ctl.current?.abort();
        onClose();
      }}
      footer={
        report ? (
          <PrimaryButton label="📋 글로 복사" onPress={copy} />
        ) : (
          <PrimaryButton label={busy ? '만드는 중…' : '🤖 이번 주 리포트 만들기'} onPress={run} disabled={busy || ai.state.status !== 'ready' || !species} />
        )
      }
    >
      <Card>
        <Text style={s.title}>🤖 {pet.name}의 한 주</Text>
        <Text style={[s.sub, { marginTop: 4, lineHeight: 19 }]}>최근 7일 기록을 AI 가 읽고 잘 된 점, 지켜볼 점, 병원에 물어볼 것을 정리해 줘요.</Text>
        <View style={{ marginTop: 8 }}>{species ? <Status state={ai.state} /> : <Text style={s.sub}>AI 리포트는 강아지·고양이만 돼요.</Text>}</View>
        {lumpsOf(db.logs, pet).length > 0 && <Text style={s.hint}>📍 {LUMP_TEXT.noAi}</Text>}
      </Card>
      {busy && (
        <Card>
          <View style={[s.row, { gap: 8 }]}>
            <ActivityIndicator color={color.primary} />
            <Text style={s.sub}>기록을 읽고 있어요… (10~30초)</Text>
          </View>
        </Card>
      )}
      {report && (
        <Card style={{ borderLeftWidth: 4, borderLeftColor: color.primary }}>
          <Text style={[s.title, { fontSize: 17, lineHeight: 24 }]} selectable>
            {report.headline}
          </Text>
          <Lines title="👍 잘 되고 있어요" items={report.good} />
          <Lines title="👀 지켜볼 점" items={report.watch} />
          <Lines title="🏥 병원에 물어볼 것" items={report.askVet} />
          {report.tip && <Lines title="💡 이번 주 해 볼 것" items={[report.tip]} />}
        </Card>
      )}
      <SentFacts facts={facts} />
      <Text style={[s.hint, { lineHeight: 18 }]}>※ {AI_NOTE}</Text>
    </ViewModal>
  );
}

/** ⑦ 기록 기반 AI 질문창 */
export function AiAskScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db } = useAppData();
  const { notify } = useDialog();
  const ai = useAi();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const flags = detectRedFlags(q, pet.species);
  const species = pet.species === 'cat' || pet.species === 'dog' ? pet.species : null;
  const vetPhone = (pet.vetPhone ?? '').replace(/[^0-9+]/g, '');

  const ask = async () => {
    const question = q.trim();
    if (busy || !species) return;
    if (!question) return notify('질문', '궁금한 걸 적어 주세요.');
    setBusy(true);
    setAnswer(null);
    ctl.current = new AbortController();
    try {
      const facts = buildFacts(db, pet, new Date(), 14);
      const a = await ai.call<Answer>('ask', { species, facts, question }, ctl.current.signal);
      // 앱이 응급 신호를 잡았으면 AI 가 낮게 봐도 응급으로 보여 줌
      setAnswer(flags.length && a.urgency !== 'emergency' ? { ...a, urgency: 'emergency' } : a);
    } catch (e) {
      if (!(e instanceof AiFailure && e.message === 'cancelled')) await notify('질문', e instanceof Error ? e.message : '답을 받지 못했어요.');
    } finally {
      setBusy(false);
    }
  };

  const u = answer ? URGENCY[answer.urgency] : null;
  return (
    <ViewModal
      title="AI 에게 물어보기"
      onClose={() => {
        ctl.current?.abort();
        onClose();
      }}
      footer={<PrimaryButton label={busy ? '답 기다리는 중…' : '💬 물어보기'} onPress={ask} disabled={busy || ai.state.status !== 'ready' || !species} />}
    >
      <Card>
        <Text style={s.title}>💬 {pet.name} 기록을 보고 답해요</Text>
        <View style={{ marginTop: 6 }}>{species ? <Status state={ai.state} /> : <Text style={s.sub}>강아지·고양이만 물어볼 수 있어요.</Text>}</View>
        {lumpsOf(db.logs, pet).length > 0 && <Text style={s.hint}>📍 {LUMP_TEXT.noAi}</Text>}
        <Field
          label="질문"
          value={q}
          onChangeText={setQ}
          multiline
          maxLength={300}
          placeholder="예) 요즘 물을 많이 마시는데 괜찮을까요?"
        />
        <Text style={s.hint}>약 이름·용량이나 진단은 답하지 않아요. 병원과 상의해 주세요.</Text>
      </Card>

      {flags.length > 0 && (
        <Card style={{ borderLeftWidth: 4, borderLeftColor: color.danger }}>
          {redFlagLines(flags).map((t) => (
            <Text key={t} style={{ color: color.danger, fontWeight: '700', lineHeight: 21 }}>
              {t}
            </Text>
          ))}
          {vetPhone ? (
            <Text style={{ marginTop: 8, color: color.text, fontWeight: '700' }} selectable>
              📞 {pet.vetName || '주치 병원'} {pet.vetPhone}
            </Text>
          ) : (
            <Text style={[s.hint, { marginTop: 6 }]}>응급 카드에 주치 병원 전화번호를 적어 두면 여기서 바로 보여요.</Text>
          )}
        </Card>
      )}

      {busy && (
        <Card>
          <View style={[s.row, { gap: 8 }]}>
            <ActivityIndicator color={color.primary} />
            <Text style={s.sub}>기록을 보고 답을 쓰고 있어요…</Text>
          </View>
        </Card>
      )}

      {answer && u && (
        <Card style={{ borderLeftWidth: 4, borderLeftColor: u.tone }}>
          <Text style={{ color: u.tone, fontWeight: '800', fontSize: 15 }}>{u.label}</Text>
          <Text style={[s.sub, { marginTop: 8, color: color.text, lineHeight: 21 }]} selectable>
            {answer.answer}
          </Text>
          <Lines title="📋 참고한 기록" items={answer.fromRecords} />
          <Lines title="🏥 이럴 땐 병원에" items={answer.seeVetIf} />
        </Card>
      )}
      <Text style={[s.hint, { lineHeight: 18 }]}>※ {AI_NOTE}</Text>
    </ViewModal>
  );
}
