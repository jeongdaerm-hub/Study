import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { PrimaryButton, SelectChips } from '@daro/app-core';
import type { DailyLog, LumpView, Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { Card, s, ViewModal } from '../components/common.tsx';
import { BodyMap } from '../components/BodyMap.tsx';
import { PhotoImage } from '../components/PhotoImage.tsx';
import { LUMP_VIEW_LABEL, LUMP_VIEWS } from '../logic/bodyMap.ts';
import { cmText, LUMP_SIGN_LABEL, LUMP_TEXT, lumpsOf, lumpStatus, md, remeasureHint, signsOf, sizeText, type Lump, type LumpStatus } from '../logic/lump.ts';
import { LumpEditor } from './LumpEditor.tsx';
import { color } from '../theme.ts';

/** 상태 이름표: '양호'라는 말은 쓰지 않음 (알림이 없어도 괜찮다는 뜻이 아니라서) */
const TAG: Record<LumpStatus['key'], { label: string; fg: string; bg: string }> = {
  urgent: { label: '■ 오늘 병원 연락', fg: color.danger, bg: color.dangerSoft },
  show: { label: '■ 병원에 보여 주기', fg: color.danger, bg: color.dangerSoft },
  unseen: { label: '▲ 아직 안 보여 줌', fg: color.warn, bg: color.warnSoft },
  seen: { label: '🏥 병원에서 본 혹', fg: color.sub, bg: color.soft },
  gone: { label: '없어짐', fg: color.sub, bg: color.soft },
};

type Editing = { lump?: Lump; initial?: DailyLog; vet?: boolean };

/** 📍 혹 지도: 몸 그림에 혹 자리를 찍고 크기 변화를 봄 (진단 아님) */
export function LumpMapScreen({ pet: petProp, onClose }: { pet: Pet; onClose: () => void }) {
  const { db } = useAppData();
  const pet = db.pets.find((p) => p.id === petProp.id) ?? petProp;
  const [editing, setEditing] = useState<Editing | null>(null);
  const all = lumpsOf(db.logs, pet).map((l) => ({ l, st: lumpStatus(l, pet.species) }));
  const rank = { urgent: 0, show: 1, unseen: 2, seen: 3, gone: 4 } as const;
  const list = [...all].sort((a, b) => rank[a.st.key] - rank[b.st.key] || a.l.no - b.l.no);
  const live = all.filter((x) => x.st.key !== 'gone');
  const [picked, setPicked] = useState<LumpView | null>(null);
  // 처음엔 가장 급한 혹이 있는 그림부터
  const view = picked ?? list[0]?.l.view ?? 'left';
  const shown = live.filter((x) => x.l.view === view);

  if (editing) return <LumpEditor pet={pet} {...editing} onClose={() => setEditing(null)} />;

  return (
    <ViewModal title="📍 혹 지도" onClose={onClose} footer={<PrimaryButton label="＋ 새 혹 적기" onPress={() => setEditing({})} />}>
      <Text style={[s.hint, { color: color.danger, marginTop: 0, marginBottom: 10 }]}>🚨 {LUMP_TEXT.emergency}</Text>
      <Card>
        <SelectChips
          value={view}
          onChange={setPicked}
          options={LUMP_VIEWS.map((v) => {
            const n = live.filter((x) => x.l.view === v).length;
            return { value: v, label: `${v === 'belly' ? '배 쪽' : `${LUMP_VIEW_LABEL[v]} 옆`}${n ? ` ${n}` : ''}` };
          })}
        />
        <View style={{ marginTop: 12 }}>
          <BodyMap
            species={pet.species}
            view={view}
            marks={shown.map((x) => ({ key: x.l.id, x: x.l.x, y: x.l.y, text: String(x.l.no), tone: TAG[x.st.key].fg }))}
            label={`${pet.name} 몸 그림 ${LUMP_VIEW_LABEL[view]}: ${shown.length ? shown.map((x) => `${x.l.no}번 ${x.l.place}`).join(', ') : '적은 혹 없음'}`}
          />
        </View>
        {view === 'belly' && <Text style={[s.hint, { textAlign: 'center' }]}>누워서 배를 보인 모습이라, 그림 왼쪽이 아이의 오른쪽이에요.</Text>}
        {!all.length && (
          <Text style={[s.sub, { marginTop: 10, lineHeight: 20 }]}>쓰다듬다가 혹이 만져지면 자리와 크기를 적어 두세요. 다시 재면 커졌는지 보이고, 병원에 보여 줄 때가 되면 알려 드려요.</Text>
        )}
      </Card>

      {list.map(({ l, st }) => (
        <LumpCard key={l.id} lump={l} st={st} onEdit={(e) => setEditing({ lump: l, ...e })} />
      ))}

      <Card>
        <Text style={[s.hint, { marginTop: 0 }]}>{LUMP_TEXT.disclaimer}</Text>
        <Text style={s.hint}>혹 기록과 사진은 AI에 보내지 않아요.</Text>
      </Card>
    </ViewModal>
  );
}

function LumpCard({ lump, st, onEdit }: { lump: Lump; st: LumpStatus; onEdit: (e: { initial?: DailyLog; vet?: boolean }) => void }) {
  const tag = TAG[st.key];
  const hint = remeasureHint(lump);
  return (
    <Card style={{ borderLeftWidth: 4, borderLeftColor: tag.fg }}>
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>
            {lump.no}번 · {lump.place}
          </Text>
          <Text style={s.sub}>처음 발견 {lump.since}</Text>
        </View>
        <View style={[s.badge, { backgroundColor: tag.bg }]}>
          <Text style={[s.badgeText, { color: tag.fg }]}>{tag.label}</Text>
        </View>
      </View>

      <View style={st.level === 'vet' ? { backgroundColor: color.dangerSoft, borderRadius: 12, padding: 12, marginTop: 10 } : { marginTop: 8 }} accessibilityRole={st.level === 'vet' ? 'alert' : undefined}>
        <Text style={{ color: color.text, fontWeight: st.level === 'ok' ? '400' : '700', lineHeight: 21 }}>
          {st.level === 'vet' ? '🏥 ' : ''}
          {st.action}
        </Text>
        {st.reasons.map((r) => (
          <Text key={r} style={{ color: color.text, fontSize: 14, lineHeight: 20, marginTop: 4 }}>
            · {r}
          </Text>
        ))}
      </View>

      <Sizes lump={lump} />
      {hint && <Text style={s.hint}>📏 {hint}</Text>}

      <View style={{ marginTop: 8 }}>
        {[...lump.records].reverse().map((r) => (
          <Pressable key={r.id} onPress={() => onEdit({ initial: r })} style={[s.rowItem, { paddingVertical: 10 }]} accessibilityRole="button" accessibilityLabel={`${r.date} 혹 기록 수정`}>
            <Text style={{ width: 44, color: color.sub, fontSize: 13 }}>{md(r.date)}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ color: color.text, lineHeight: 20 }}>
                {[sizeText(r) || (r.lumpGone ? '' : '크기 안 잼'), r.lumpVet ? '🏥 병원에 보여 줌' : '', r.lumpGone ? '없어짐' : ''].filter(Boolean).join(' · ')}
              </Text>
              {signsOf(r).map((v) => (
                <Text key={v} style={[s.sub, { color: color.danger }]}>
                  {LUMP_SIGN_LABEL[v]}
                </Text>
              ))}
              {!!r.memo && (
                <Text style={s.sub} numberOfLines={3}>
                  {r.memo}
                </Text>
              )}
            </View>
            {r.photos[0] && <PhotoImage uri={r.photos[0]} style={{ width: 44, height: 44, borderRadius: 8 }} />}
            <Text style={{ color: color.sub }}>›</Text>
          </Pressable>
        ))}
      </View>

      <View style={[s.row, { gap: 8, marginTop: 12 }]}>
        <Pressable onPress={() => onEdit({})} style={btn} accessibilityRole="button" accessibilityLabel={`${lump.no}번 혹 다시 재기`}>
          <Text style={btnText}>📏 다시 재기</Text>
        </Pressable>
        {st.key !== 'gone' && (
          <Pressable onPress={() => onEdit({ vet: true })} style={btn} accessibilityRole="button" accessibilityLabel={`${lump.no}번 혹 병원에 보여 줬어요`}>
            <Text style={btnText}>🏥 보여 줬어요</Text>
          </Pressable>
        )}
      </View>
    </Card>
  );
}

const btn = { flex: 1, alignItems: 'center' as const, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: color.line, backgroundColor: color.card };
const btnText = { color: color.primary, fontWeight: '700' as const, fontSize: 14 };

/** 크기 변화: 잰 크기를 같은 비율의 동그라미로 (최근 6번). 숫자도 같이 보여 줌 */
function Sizes({ lump }: { lump: Lump }) {
  const sized = lump.records.filter((r) => r.lumpMm).slice(-6);
  if (sized.length < 2) return null;
  const max = Math.max(...sized.map((r) => r.lumpMm!));
  const BIG = 40;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }} contentContainerStyle={{ gap: 14, alignItems: 'flex-end' }}>
      {sized.map((r) => {
        const d = Math.max(4, Math.round((r.lumpMm! / max) * BIG));
        return (
          <View key={r.id} style={{ alignItems: 'center', minWidth: 48 }} accessible accessibilityLabel={`${md(r.date)} ${cmText(r.lumpMm!)}`}>
            <View style={{ height: BIG, justifyContent: 'flex-end' }}>
              <View style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: color.primary }} />
            </View>
            <Text style={{ color: color.text, fontWeight: '700', fontSize: 13, marginTop: 4 }}>{sizeText(r)}</Text>
            <Text style={{ color: color.sub, fontSize: 13 }}>{md(r.date)}</Text>
          </View>
        );
      })}
    </ScrollView>
  );
}
