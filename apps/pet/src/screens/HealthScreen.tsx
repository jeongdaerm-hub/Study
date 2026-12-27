import { petTitle } from '../labels.ts';
import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Fab } from '@daro/app-core';
import { useAppData, useCurrentPet } from '../state/AppData.tsx';
import { abnormalItems, daysUntil, labFlag, latestVaccines, vaccineStatus } from '../logic/health.ts';
import type { LabResult, Vaccination, VisitRecord } from '../types.ts';
import { Card, EmptyState, LevelBadge, Screen, Segmented, s } from '../components/common.tsx';
import { PetSwitcher } from '../components/PetSwitcher.tsx';
import { LabEditor, VaccineEditor, VisitEditor } from './HealthEditors.tsx';
import { ScanFlow } from './ScanFlow.tsx';
import { CostBookScreen } from './CostBook.tsx';
import { AgeChecklistScreen } from './AgeChecklist.tsx';
import { LumpMapScreen } from './LumpMap.tsx';
import { lumpSignal } from '../logic/lump.ts';
import { ageChecklist } from '../logic/lifeStage.ts';
import { costOf } from '../logic/costBook.ts';
import { color } from '../theme.ts';
import { longPressDelete, noSelect, useQuickDelete } from '../components/useQuickDelete.ts';
import { PhotoImage } from '../components/PhotoImage.tsx';

type Tab = 'visit' | 'lab' | 'vaccine';
type Editing = { tab: 'visit'; item?: VisitRecord } | { tab: 'lab'; item?: LabResult } | { tab: 'vaccine'; item?: Vaccination } | null;

const byDateDesc = <T extends { date: string }>(a: T, b: T) => (a.date < b.date ? 1 : -1);
const won = (n?: number) => (n ? `${n.toLocaleString('ko-KR')}원` : '');

export function HealthScreen({ onAddPet }: { onAddPet: () => void }) {
  const { db } = useAppData();
  const pet = useCurrentPet();
  const [tab, setTab] = useState<Tab>('visit');
  const [editing, setEditing] = useState<Editing>(null);
  const quickDelete = useQuickDelete();
  const [scan, setScan] = useState(false);
  const [costBook, setCostBook] = useState(false);
  const [ageList, setAgeList] = useState(false);
  const [lumpMap, setLumpMap] = useState(false);
  if (!pet) return null;

  const visits = db.visits.filter((x) => x.petId === pet.id).sort(byDateDesc);
  const labs = db.labs.filter((x) => x.petId === pet.id).sort(byDateDesc);
  const vaccines = db.vaccines.filter((x) => x.petId === pet.id).sort(byDateDesc);
  const thisYear = `${new Date().getFullYear()}-`;
  const yearCost = visits.filter((v) => v.date.startsWith(thisYear)).reduce((a, v) => a + costOf(v), 0);
  const latest = new Set(latestVaccines(vaccines).map((v) => v.id));
  const age = ageChecklist(pet, db);
  const lump = lumpSignal(db.logs, pet);
  const addLabel = { visit: '진료 기록', lab: '검사 결과', vaccine: '접종 기록' }[tab];

  return (
    <Screen footer={<Fab label={addLabel} onPress={() => setEditing({ tab } as Editing)} />}>
      <PetSwitcher onAdd={onAddPet} />
      <Text style={[s.title, { fontSize: 22, marginBottom: 8 }]}>{petTitle(pet.name, '건강수첩')}</Text>
      <Pressable
        onPress={() => setScan(true)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.primarySoft, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: color.primary }}
        accessibilityRole="button"
        accessibilityLabel="건강수첩 사진으로 불러오기"
      >
        <Text style={{ fontSize: 28 }}>📷</Text>
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: color.primaryText }]}>사진으로 불러오기</Text>
          <Text style={[s.sub, { color: color.primaryText }]}>수첩·영수증·검사지를 찍으면 기록과 일정을 자동 입력해요</Text>
        </View>
        <Text style={{ color: color.primaryText, fontSize: 18 }}>›</Text>
      </Pressable>
      <Pressable
        onPress={() => setAgeList(true)}
        style={[noSelect, { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.card, borderRadius: 14, padding: 14, marginBottom: 12 }]}
        accessibilityRole="button"
        accessibilityLabel="나이별 체크리스트 열기"
      >
        <Text style={{ fontSize: 24 }}>🎂</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>나이별 체크리스트</Text>
          <Text style={s.sub}>{age ? `${age.stageLabel} · 기록으로 확인 ${age.done}/${age.total}` : '생일을 적으면 나이에 맞게 보여 줘요'}</Text>
        </View>
        <Text style={{ color: color.sub, fontSize: 18 }}>›</Text>
      </Pressable>
      <Pressable
        onPress={() => setLumpMap(true)}
        style={[noSelect, { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.card, borderRadius: 14, padding: 14, marginBottom: 12 }]}
        accessibilityRole="button"
        accessibilityLabel="혹 지도 열기"
      >
        <Text style={{ fontSize: 24 }}>📍</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>혹 지도</Text>
          <Text style={[s.sub, lump?.level === 'vet' && { color: color.danger }]}>{lump?.message ?? '혹이 만져지면 자리와 크기를 적어 두고 변화를 봐요'}</Text>
        </View>
        <Text style={{ color: color.sub, fontSize: 18 }}>›</Text>
      </Pressable>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'visit', label: `진료 ${visits.length}` },
          { value: 'lab', label: `검사 수치 ${labs.length}` },
          { value: 'vaccine', label: `예방접종·구충 ${vaccines.length}` },
        ]}
      />
      <Text style={[s.hint, { marginTop: 0, marginBottom: 6 }]}>💡 눌러서 수정 · 꾹 눌러서 삭제</Text>

      {tab === 'visit' && (
        <Pressable
          onPress={() => setCostBook(true)}
          style={[noSelect, { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: color.card, borderRadius: 14, padding: 14, marginBottom: 10 }]}
          accessibilityRole="button"
          accessibilityLabel="진료비 가계부 열기"
        >
          <Text style={{ fontSize: 24 }}>💰</Text>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>진료비 가계부</Text>
            <Text style={s.sub}>올해 {won(yearCost) || '0원'} · 월별·항목별 합계 보기</Text>
          </View>
          <Text style={{ color: color.sub, fontSize: 18 }}>›</Text>
        </Pressable>
      )}
      {tab === 'visit' && (
        <Card>
          {visits.length === 0 && <EmptyState icon="🏥" text={'아직 진료 기록이 없어요.\n오른쪽 아래 [진료 기록]으로 추가해 보세요.'} />}
          {visits.map((v) => (
            <Pressable
              key={v.id}
              style={[s.rowItem, noSelect]}
              onPress={() => setEditing({ tab: 'visit', item: v })}
              {...longPressDelete(() => void quickDelete('visits', v.id, '진료 기록', `${v.date} '${v.reason}' 진료 기록을 삭제할까요? 첨부 사진도 함께 지워져요.`))}
              accessibilityRole="button"
            >
              <View style={{ flex: 1 }}>
                <Text style={s.sub}>{v.date} · {v.hospital || '병원 미입력'}</Text>
                <Text style={s.title}>{v.reason}</Text>
                {!!v.diagnosis && <Text style={[s.sub, { color: color.text }]}>진단: {v.diagnosis}</Text>}
                {!!v.treatment && <Text style={s.sub}>처치: {v.treatment}</Text>}
                {!!v.cost && <Text style={s.sub}>{won(v.cost)}</Text>}
              </View>
              {v.photos[0] && <PhotoImage uri={v.photos[0]} style={{ width: 48, height: 48, borderRadius: 8 }} />}
            </Pressable>
          ))}
        </Card>
      )}

      {tab === 'lab' && (
        <>
          {labs.length === 0 && <Card><EmptyState icon="🧪" text={'아직 검사 결과가 없어요.\n오른쪽 아래 [검사 결과]로 수치와 참고 범위를 넣으면 높음/낮음을 표시해요.'} /></Card>}
          {labs.map((l) => {
            const bad = abnormalItems(l).length;
            return (
              <Card key={l.id}>
                <Pressable
                  style={noSelect}
                  onPress={() => setEditing({ tab: 'lab', item: l })}
                  {...longPressDelete(() => void quickDelete('labs', l.id, '검사 결과', `${l.date} '${l.title || '검사'}' 결과를 삭제할까요? 첨부 사진도 함께 지워져요.`))}
                  accessibilityRole="button"
                >
                  <View style={[s.row, { justifyContent: 'space-between', marginBottom: 8 }]}>
                    <View>
                      <Text style={s.sub}>{l.date}</Text>
                      <Text style={s.title}>{l.title || '검사'}</Text>
                    </View>
                    {l.items.length > 0 && <LevelBadge level={bad ? 'watch' : 'ok'} />}
                  </View>
                  {l.items.map((i) => {
                    const f = labFlag(i);
                    const flagText = f === 'high' ? '▲ 높음' : f === 'low' ? '▼ 낮음' : f === 'normal' ? '정상' : '';
                    const range = i.refMin !== undefined || i.refMax !== undefined ? `${i.refMin ?? ''}~${i.refMax ?? ''}` : '';
                    return (
                      <View key={i.name} style={[s.row, { paddingVertical: 5, borderTopWidth: 1, borderColor: color.divider }]}>
                        <Text style={{ width: 64, fontWeight: '700', color: color.text }}>{i.name}</Text>
                        <Text style={{ flex: 1, color: color.text }}>
                          {i.value} <Text style={{ color: color.sub, fontSize: 13 }}>{i.unit}</Text>
                        </Text>
                        <Text style={{ width: 92, color: color.sub, fontSize: 13, textAlign: 'right' }}>{range}</Text>
                        <Text style={{ width: 56, textAlign: 'right', fontSize: 12, fontWeight: '700', color: f === 'high' || f === 'low' ? color.danger : color.ok }}>
                          {flagText}
                        </Text>
                      </View>
                    );
                  })}
                  {!!l.memo && <Text style={s.hint}>메모: {l.memo}</Text>}
                  {!!l.photos?.length && (
                    <View style={[s.row, { gap: 6, marginTop: 8, flexWrap: 'wrap' }]}>
                      {l.photos.map((p) => (
                        <PhotoImage key={p} uri={p} style={{ width: 64, height: 64, borderRadius: 8 }} />
                      ))}
                    </View>
                  )}
                </Pressable>
              </Card>
            );
          })}
        </>
      )}

      {tab === 'vaccine' && (
        <Card>
          {vaccines.length === 0 && <EmptyState icon="💉" text={'아직 접종 기록이 없어요.\n오른쪽 아래 [접종 기록]으로 다음 접종일을 넣으면 일정과 알림이 자동 등록돼요.'} />}
          {vaccines.map((v) => {
            const st = latest.has(v.id) ? vaccineStatus(v) : 'none';
            const d = v.nextDate ? daysUntil(v.nextDate) : 0;
            return (
              <Pressable
                key={v.id}
                style={[s.rowItem, noSelect]}
                onPress={() => setEditing({ tab: 'vaccine', item: v })}
                {...longPressDelete(() => void quickDelete('vaccines', v.id, '접종 기록', `${v.date} '${v.name}' 기록을 삭제할까요? 연결된 접종 일정·알림도 함께 삭제돼요.`))}
                accessibilityRole="button"
              >
                <View style={{ flex: 1 }}>
                  <Text style={s.title}>{v.name}</Text>
                  <Text style={s.sub}>접종 {v.date}{v.hospital ? ` · ${v.hospital}` : ''}</Text>
                  {latest.has(v.id) && v.nextDate && (
                    <Text style={[s.sub, { color: st === 'overdue' ? color.danger : st === 'soon' ? color.warn : color.sub }]}>
                      다음 {v.nextDate} ({d < 0 ? `${-d}일 지남` : d === 0 ? '오늘' : `D-${d}`}) 🔔
                    </Text>
                  )}
                </View>
                {st === 'overdue' && <LevelBadge level="vet" />}
                {st === 'soon' && <LevelBadge level="watch" />}
              </Pressable>
            );
          })}
        </Card>
      )}

      {scan && <ScanFlow onClose={() => setScan(false)} />}
      {costBook && <CostBookScreen pet={pet} onClose={() => setCostBook(false)} />}
      {lumpMap && <LumpMapScreen pet={pet} onClose={() => setLumpMap(false)} />}
      {ageList && <AgeChecklistScreen pet={pet} onClose={() => setAgeList(false)} />}
      {editing?.tab === 'visit' && <VisitEditor petId={pet.id} initial={editing.item} onClose={() => setEditing(null)} />}
      {editing?.tab === 'lab' && <LabEditor petId={pet.id} initial={editing.item} onClose={() => setEditing(null)} />}
      {editing?.tab === 'vaccine' && <VaccineEditor petId={pet.id} initial={editing.item} onClose={() => setEditing(null)} />}
    </Screen>
  );
}
