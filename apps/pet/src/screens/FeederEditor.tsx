import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DateTimeField, Label, newId, SelectChips, useDialog } from '@daro/app-core';
import type { FeederPlan, FeederSlot } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { Field, FormModal, s } from '../components/common.tsx';
import { cleanText, LIMITS, parseNumber } from '../logic/validate.ts';
import { dailyGrams, MAX_SLOTS, sortSlots } from '../logic/feeder.ts';
import { color } from '../theme.ts';

const pad = (n: number) => String(n).padStart(2, '0');
const toDate = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
};
const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

interface SlotDraft {
  key: string;
  time: string;
  grams: string;
}

/**
 * 자동 급식기 등록·수정
 *  - 매일 급식 시간 + 1회 그램 (최대 12번)
 *  - 저장하면 '지금부터' 급식 시간이 지날 때마다 생활일지에 식사 기록이 자동으로 생김
 */
export function FeederEditor({ petId, initial, onClose }: { petId: string; initial?: FeederPlan; onClose: () => void }) {
  const { saveFeeder, remove } = useAppData();
  const { notify, confirm } = useDialog();
  const [name, setName] = useState(initial?.name ?? '자동 급식기');
  const [food, setFood] = useState(initial?.food ?? '');
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [slots, setSlots] = useState<SlotDraft[]>(
    (initial ? sortSlots(initial.slots) : [{ time: '08:00', grams: 30 }, { time: '19:00', grams: 30 }]).map((x) => ({
      key: newId(),
      time: x.time,
      grams: String(x.grams),
    })),
  );
  const [saving, setSaving] = useState(false);

  const total = slots.reduce((sum, x) => sum + (parseNumber(x.grams) ?? 0), 0);
  const update = (key: string, patch: Partial<SlotDraft>) => setSlots((list) => list.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const save = async () => {
    const n = cleanText(name, LIMITS.short);
    if (!n) return notify('이름을 입력해 주세요', '예: 거실 급식기');
    if (slots.length === 0) return notify('급식 시간을 하나 이상 넣어 주세요');
    const parsed: FeederSlot[] = [];
    for (const x of slots) {
      const g = parseNumber(x.grams);
      if (g === null || g <= 0 || g > LIMITS.mealG) return notify('급식량을 확인해 주세요', `${x.time} 의 그램을 1 ~ ${LIMITS.mealG} 사이로 입력해 주세요.`);
      parsed.push({ time: x.time, grams: g });
    }
    if (new Set(parsed.map((x) => x.time)).size !== parsed.length) return notify('같은 시간이 두 번 있어요', '시간을 하나로 합쳐 주세요.');
    setSaving(true);
    await saveFeeder({
      id: initial?.id ?? newId(),
      petId,
      name: n,
      food: cleanText(food, LIMITS.short),
      slots: sortSlots(parsed),
      enabled,
      generatedUntil: initial?.generatedUntil ?? new Date().toISOString(),
      createdAt: initial?.createdAt ?? Date.now(),
    });
    setSaving(false);
    onClose();
  };

  const del = async () => {
    if (!initial) return;
    const ok = await confirm({
      title: '급식기를 삭제할까요?',
      message: '앞으로 자동 기록만 멈춰요. 이미 생긴 식사 기록은 그대로 남아요.',
      confirmText: '삭제',
      destructive: true,
    });
    if (!ok) return;
    await remove('feeders', initial.id);
    onClose();
  };

  return (
    <FormModal title={initial ? '자동 급식기 수정' : '자동 급식기 등록'} onClose={onClose} onSave={save} onDelete={initial ? del : undefined} saving={saving}>
      <Text style={s.hint}>정해진 시간이 지나면 생활일지에 식사 기록이 자동으로 생겨요. 안 먹은 날은 그 기록만 고치거나 지우면 돼요.</Text>
      <Field label="이름" value={name} onChangeText={setName} maxLength={LIMITS.short} placeholder="예: 거실 급식기" />
      <Field label="사료 (선택)" value={food} onChangeText={setFood} maxLength={LIMITS.short} placeholder="예: 로얄캐닌 인도어" />

      <Label>급식 시간 · 1회 급식량</Label>
      <View style={{ gap: 8 }}>
        {slots.map((x) => (
          <View key={x.key} style={[s.row, { gap: 8 }]}>
            <View style={{ flex: 1 }}>
              <DateTimeField modes={['time']} value={toDate(x.time)} onChange={(d) => update(x.key, { time: toTime(d) })} />
            </View>
            <View style={{ width: 96 }}>
              <Field value={x.grams} onChangeText={(v) => update(x.key, { grams: v })} keyboardType="decimal-pad" placeholder="g" accessibilityLabel={`${x.time} 급식량 그램`} />
            </View>
            <Text style={{ color: color.sub }}>g</Text>
            <Pressable onPress={() => setSlots((list) => list.filter((y) => y.key !== x.key))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${x.time} 삭제`}>
              <Text style={{ color: color.danger, fontSize: 18 }}>✕</Text>
            </Pressable>
          </View>
        ))}
      </View>
      {slots.length < MAX_SLOTS && (
        <Pressable
          onPress={() => setSlots((list) => [...list, { key: newId(), time: '12:00', grams: list[list.length - 1]?.grams ?? '30' }])}
          style={{ paddingVertical: 12, alignItems: 'center' }}
          accessibilityRole="button"
        >
          <Text style={{ color: color.primary, fontWeight: '700' }}>＋ 급식 시간 추가</Text>
        </Pressable>
      )}
      <Text style={[s.sub, { textAlign: 'right' }]}>
        하루 {slots.length}회 · 총 {Math.round(total * 10) / 10}g
      </Text>

      <Label>자동 기록</Label>
      <SelectChips
        options={[
          { value: 'on', label: '켜짐' },
          { value: 'off', label: '잠시 멈춤 (여행·입원 등)' },
        ]}
        value={enabled ? 'on' : 'off'}
        onChange={(v) => setEnabled(v === 'on')}
      />
    </FormModal>
  );
}

/** 생활일지 위쪽: 이 반려동물의 급식기 요약 + 등록 버튼 */
export function FeederSummary({ plans, onEdit, onAdd }: { plans: FeederPlan[]; onEdit: (p: FeederPlan) => void; onAdd: () => void }) {
  if (plans.length === 0) {
    return (
      <Pressable onPress={onAdd} style={[s.card, s.row, { gap: 10 }]} accessibilityRole="button">
        <Text style={{ fontSize: 22 }}>🍽️</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>자동 급식기 등록</Text>
          <Text style={s.sub}>시간·그램을 정해 두면 식사 기록이 자동으로 쌓여요</Text>
        </View>
        <Text style={{ color: color.primary, fontWeight: '700' }}>＋</Text>
      </Pressable>
    );
  }
  return (
    <View style={s.card}>
      {plans.map((p) => (
        <Pressable key={p.id} onPress={() => onEdit(p)} style={{ paddingVertical: 6 }} accessibilityRole="button" accessibilityLabel={`${p.name} 수정`}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.title}>🍽️ {p.name}</Text>
            <Text style={{ color: p.enabled ? color.ok : color.sub, fontWeight: '700', fontSize: 13 }}>{p.enabled ? '● 자동 기록 중' : '⏸ 멈춤'}</Text>
          </View>
          <Text style={[s.sub, { marginTop: 4 }]}>
            {sortSlots(p.slots)
              .map((x) => `${x.time} ${x.grams}g`)
              .join(' · ')}
          </Text>
          <Text style={s.sub}>
            하루 {p.slots.length}회 · {dailyGrams(p)}g{p.food ? ` · ${p.food}` : ''}
          </Text>
        </Pressable>
      ))}
      <Pressable onPress={onAdd} style={{ paddingTop: 8, alignItems: 'center' }} accessibilityRole="button">
        <Text style={{ color: color.primary, fontWeight: '700' }}>＋ 급식기 추가</Text>
      </Pressable>
    </View>
  );
}
