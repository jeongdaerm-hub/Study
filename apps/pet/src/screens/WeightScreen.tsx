import { pawFor, petTitle } from '../labels.ts';
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DateTimeField, Fab, newId, toDateKey, useDialog, Label } from '@daro/app-core';
import { useAppData, useCurrentPet } from '../state/AppData.tsx';
import { sortByDate, weightTrend } from '../logic/weight.ts';
import { parseNumber, round, validateNotFuture, validateWeight, weightJump, weightJumpMessage } from '../logic/validate.ts';
import type { WeightEntry } from '../types.ts';
import { Card, EmptyState, Field, FormModal, LevelBadge, Screen, SectionTitle, s } from '../components/common.tsx';
import { PetSwitcher } from '../components/PetSwitcher.tsx';
import { WeightChart } from '../components/WeightChart.tsx';
import { dateFromKey } from '../components/OptionalDate.tsx';
import { color } from '../theme.ts';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { BodyCalorieScreen } from './BodyCalorie.tsx';
import { BCS_LABEL, calorieAdvice, readBodyCondition } from '../logic/bodyCondition.ts';
import { longPressDelete, noSelect, useQuickDelete } from '../components/useQuickDelete.ts';

export function WeightScreen({ onAddPet }: { onAddPet: () => void }) {
  const { db } = useAppData();
  const pet = useCurrentPet();
  const [editing, setEditing] = useState<WeightEntry | 'new' | null>(null);
  const [bodyOpen, setBodyOpen] = useState(false);
  const quickDelete = useQuickDelete();
  if (!pet) return null;
  const entries = db.weights.filter((w) => w.petId === pet.id);
  const sorted = sortByDate(entries);
  const trend = weightTrend(entries);

  return (
    <Screen footer={<Fab label="체중 기록" onPress={() => setEditing('new')} />}>
      <PetSwitcher onAdd={onAddPet} />
      <Text style={[s.title, { fontSize: 22, marginBottom: 8 }]}>{petTitle(pet.name, '체중관리')}</Text>

      <Card>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View>
            <Text style={s.sub}>현재 체중</Text>
            <Text style={{ fontSize: 28, fontWeight: '800', color: color.text }}>{trend.latest ? `${trend.latest.kg}kg` : '-'}</Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            {trend.diff !== undefined && (
              <Text style={{ color: color.sub }}>
                직전 대비 {trend.diff > 0 ? '▲' : trend.diff < 0 ? '▼' : ''} {Math.abs(trend.diff)}kg
              </Text>
            )}
            {trend.monthPct !== undefined && <Text style={{ color: color.sub }}>한 달 {trend.monthPct > 0 ? '+' : ''}{trend.monthPct}%</Text>}
            <LevelBadge level={trend.level} />
          </View>
        </View>
        {trend.level === 'watch' && <Text style={[s.hint, { color: color.warn }]}>{trend.message}</Text>}
      </Card>

      {/* ④ 체형 점수 + 하루 칼로리 */}
      {(() => {
        const bc = readBodyCondition(pet);
        const adv = calorieAdvice(pet, trend.latest?.kg, bc?.score);
        const line = [bc ? `체형 ${bc.score}점 · ${BCS_LABEL[bc.score]}` : '체형 점수 고르기', adv ? `하루 약 ${adv.kcal.toLocaleString()}kcal` : ''].filter(Boolean).join(' · ');
        return (
          <Pressable onPress={() => setBodyOpen(true)} accessibilityRole="button" accessibilityLabel={`체형과 하루 칼로리: ${line}`}>
            <Card>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.title}>{pawFor(pet.species)} 체형·하루 칼로리</Text>
                  <Text style={[s.sub, { marginTop: 2 }]}>{line}</Text>
                </View>
                <Text style={{ color: color.primary, fontWeight: '700' }}>열기 ›</Text>
              </View>
            </Card>
          </Pressable>
        );
      })()}

      <SectionTitle title="날짜별 변화" />
      <Card>
        {sorted.length < 2 ? (
          <EmptyState icon="📈" text={'아직 그래프를 그릴 기록이 부족해요.\n오른쪽 아래 [체중 기록]으로 2번 이상 적으면 그래프가 그려져요.'} />
        ) : (
          <WeightChart entries={sorted} />
        )}
      </Card>

      <SectionTitle title="기록" />
      {sorted.length > 0 && <Text style={[s.hint, { marginTop: 0, marginBottom: 6 }]}>💡 눌러서 수정 · 꾹 눌러서 삭제</Text>}
      <Card>
        {sorted.length === 0 && <Text style={s.sub}>아직 체중 기록이 없어요.</Text>}
        {[...sorted].reverse().map((w, i, arr) => {
          const prev = arr[i + 1];
          const diff = prev ? round(w.kg - prev.kg) : undefined;
          return (
            <Pressable
              key={w.id}
              style={[s.rowItem, noSelect]}
              onPress={() => setEditing(w)}
              {...longPressDelete(() => void quickDelete('weights', w.id, '체중 기록', `${w.date} ${w.kg}kg 기록을 삭제할까요?`))}
              accessibilityRole="button"
              accessibilityLabel={`${w.date} ${w.kg}kg 수정`}
            >
              <Text style={{ flex: 1, color: color.text }}>{w.date}</Text>
              <Text style={{ width: 72, textAlign: 'right', color: color.sub, fontSize: 13 }}>
                {diff === undefined ? '' : `${diff > 0 ? '▲' : diff < 0 ? '▼' : '−'} ${Math.abs(diff)}`}
              </Text>
              <Text style={[s.title, { width: 72, textAlign: 'right' }]}>{w.kg}kg</Text>
            </Pressable>
          );
        })}
      </Card>

      {editing && <WeightEditor petId={pet.id} initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {bodyOpen && <BodyCalorieScreen pet={pet} onClose={() => setBodyOpen(false)} />}
    </Screen>
  );
}

function WeightEditor({ petId, initial, onClose }: { petId: string; initial?: WeightEntry; onClose: () => void }) {
  const { db, upsert, remove } = useAppData();
  const { notify, confirm } = useDialog();
  const [date, setDate] = useState(initial ? dateFromKey(initial.date) : new Date());
  const [kg, setKg] = useState(initial ? String(initial.kg) : '');
  const { saving, guard } = useSaveGuard();

  const save = async () => {
    const n = parseNumber(kg);
    const err = validateWeight(n);
    if (err) return notify('입력 확인', err);
    const key = toDateKey(date);
    const future = validateNotFuture(key);
    if (future) return notify('입력 확인', future);
    // 6 → 60kg 같은 오타: 가까운 기록보다 크게 다르면 저장 전에 한 번 확인
    const jump = weightJump(db.weights, petId, key, round(n!), initial ? [initial.id] : []);
    if (jump && !(await confirm({ title: '체중을 다시 확인해 주세요', message: weightJumpMessage(jump, round(n!)), confirmText: '맞아요, 저장', cancelText: '다시 입력' }))) return;
    // 같은 날 기록이 있으면 덮어쓰기 (하루 1건)
    const sameDay = db.weights.find((w) => w.petId === petId && w.date === key && w.id !== initial?.id);
    if (sameDay && !(await confirm({ title: '같은 날 기록', message: `${key}에 ${sameDay.kg}kg 기록이 있어요. 바꿀까요?`, confirmText: '바꾸기' }))) return;
    if (sameDay) await remove('weights', sameDay.id);
    await upsert('weights', { id: initial?.id ?? newId(), petId, date: key, kg: round(n!) });
    onClose();
  };
  const del = initial
    ? async () => {
        if (await confirm({ title: '체중 기록 삭제', confirmText: '삭제', destructive: true })) {
          await remove('weights', initial.id);
          onClose();
        }
      }
    : undefined;

  return (
    <FormModal title={initial ? '체중 수정' : '체중 기록'} onClose={onClose} onSave={guard(save)} onDelete={del && guard(del)} saving={saving}>
      <Label>날짜</Label>
      <DateTimeField value={date} onChange={setDate} modes={['date']} maximumDate={new Date()} />
      <Field label="체중 (kg)" value={kg} onChangeText={setKg} keyboardType="decimal-pad" placeholder="예) 5.2" maxLength={6} autoFocus />
    </FormModal>
  );
}
