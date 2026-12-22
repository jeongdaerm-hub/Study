import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DateTimeField, Label, newId, SelectChips, toDateKey, useDialog } from '@daro/app-core';
import type { FeederOverride, FeederPlan, FeederSlot } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { Field, FormModal, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { cleanText, LIMITS, parseNumber } from '../logic/validate.ts';
import { daysLabel, MAX_SLOTS, slotsForDay, sortSlots, upcomingOverrides } from '../logic/feeder.ts';
import { dateFromKey } from '../components/OptionalDate.tsx';
import { color } from '../theme.ts';

const pad = (n: number) => String(n).padStart(2, '0');
const toDate = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
};
const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

interface SlotDraft {
  key: string;
  time: string;
  grams: string;
  days: number[];
  food: string;
  remind: boolean;
}

interface OverrideDraft {
  key: string;
  from: string;
  to: string;
  note: string;
  slots: SlotDraft[];
}

const toDraft = (x: FeederSlot): SlotDraft => ({
  key: newId(),
  time: x.time,
  grams: String(x.grams),
  days: x.days ?? ALL_DAYS,
  food: x.food ?? '',
  remind: !!x.remind,
});

/** 입력 → 저장 형식 (오류면 문구) */
function parseSlots(list: SlotDraft[], withDays: boolean): FeederSlot[] | string {
  const out: FeederSlot[] = [];
  for (const x of list) {
    const g = parseNumber(x.grams);
    if (g === null || g <= 0 || g > LIMITS.mealG) return `${x.time} 의 그램을 1 ~ ${LIMITS.mealG} 사이로 입력해 주세요.`;
    if (withDays && x.days.length === 0) return `${x.time} 의 요일을 하나 이상 골라 주세요.`;
    const slot: FeederSlot = { time: x.time, grams: g };
    if (withDays && x.days.length < 7) slot.days = [...x.days].sort();
    const food = cleanText(x.food, LIMITS.short);
    if (food) slot.food = food;
    if (x.remind) slot.remind = true;
    out.push(slot);
  }
  // 같은 시간·같은 요일 겹침 확인
  for (let i = 0; i < out.length; i++)
    for (let j = i + 1; j < out.length; j++) {
      if (out[i].time !== out[j].time) continue;
      const a = out[i].days ?? ALL_DAYS;
      const b = out[j].days ?? ALL_DAYS;
      if (a.some((d) => b.includes(d))) return `${out[i].time} 이(가) 같은 요일에 두 번 있어요. 하나로 합쳐 주세요.`;
    }
  return sortSlots(out);
}

/** 급식 시간 한 줄: 시간 · 그램 · 요일 · 사료 · 🔔 */
function SlotCard({
  slot,
  withDays,
  onChange,
  onRemove,
}: {
  slot: SlotDraft;
  withDays: boolean;
  onChange: (patch: Partial<SlotDraft>) => void;
  onRemove: () => void;
}) {
  const toggleDay = (d: number) => onChange({ days: slot.days.includes(d) ? slot.days.filter((x) => x !== d) : [...slot.days, d] });
  return (
    <View style={{ borderWidth: 1, borderColor: color.line, borderRadius: 12, padding: 10, gap: 8, backgroundColor: color.card }}>
      <View style={[s.row, { gap: 8 }]}>
        <View style={{ flex: 1 }}>
          <DateTimeField modes={['time']} value={toDate(slot.time)} onChange={(d) => onChange({ time: toTime(d) })} />
        </View>
        <View style={{ width: 84 }}>
          <Field value={slot.grams} onChangeText={(v) => onChange({ grams: v })} keyboardType="decimal-pad" placeholder="g" accessibilityLabel={`${slot.time} 급식량 그램`} />
        </View>
        <Text style={{ color: color.sub }}>g</Text>
        <Pressable onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${slot.time} 삭제`}>
          <Text style={{ color: color.danger, fontSize: 18 }}>✕</Text>
        </Pressable>
      </View>
      {withDays && (
        <View style={[s.row, { gap: 4, justifyContent: 'space-between' }]}>
          {WEEK.map((w, d) => {
            const on = slot.days.includes(d);
            return (
              <Pressable
                key={w}
                onPress={() => toggleDay(d)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${w}요일`}
                style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? color.primary : color.soft }}
              >
                <Text style={{ color: on ? color.onPrimary : d === 0 ? color.danger : color.sub, fontWeight: '700', fontSize: 13 }}>{w}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <View style={[s.row, { gap: 8 }]}>
        <View style={{ flex: 1 }}>
          <Field value={slot.food} onChangeText={(v) => onChange({ food: v })} maxLength={LIMITS.short} placeholder="사료 (예: 건식, 습식 캔)" accessibilityLabel={`${slot.time} 사료`} />
        </View>
        <Pressable
          onPress={() => onChange({ remind: !slot.remind })}
          accessibilityRole="switch"
          accessibilityState={{ checked: slot.remind }}
          style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: slot.remind ? color.primary : color.line, backgroundColor: slot.remind ? color.primarySoft : color.card }}
        >
          <Text style={{ color: slot.remind ? color.primary : color.sub, fontWeight: '700' }}>{slot.remind ? '🔔 알림' : '🔕 알림'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function SlotList({ slots, setSlots, withDays }: { slots: SlotDraft[]; setSlots: (f: (l: SlotDraft[]) => SlotDraft[]) => void; withDays: boolean }) {
  return (
    <View style={{ gap: 8 }}>
      {slots.map((x) => (
        <SlotCard
          key={x.key}
          slot={x}
          withDays={withDays}
          onChange={(patch) => setSlots((l) => l.map((y) => (y.key === x.key ? { ...y, ...patch } : y)))}
          onRemove={() => setSlots((l) => l.filter((y) => y.key !== x.key))}
        />
      ))}
      {slots.length < MAX_SLOTS && (
        <Pressable
          onPress={() => setSlots((l) => [...l, { key: newId(), time: '12:00', grams: l[l.length - 1]?.grams ?? '30', days: ALL_DAYS, food: '', remind: false }])}
          style={{ paddingVertical: 10, alignItems: 'center' }}
          accessibilityRole="button"
        >
          <Text style={{ color: color.primary, fontWeight: '700' }}>＋ 급식 시간 추가</Text>
        </Pressable>
      )}
    </View>
  );
}

/**
 * 자동 급식기 등록·수정 (알람처럼)
 *  - 급식 시간마다: 그램 · 요일 · 사료 · 🔔 알림 (사람이 직접 주는 습식 등)
 *  - 예외 일정: 여행·맡길 때 그 기간만 다른 급식 (미리 등록 → 가족 공유로 맡은 사람도 봄)
 */
export function FeederEditor({ petId, initial, onClose }: { petId: string; initial?: FeederPlan; onClose: () => void }) {
  const { saveFeeder, remove } = useAppData();
  const { notify, confirm } = useDialog();
  const today = toDateKey(new Date());
  const [name, setName] = useState(initial?.name ?? '자동 급식기');
  const [food, setFood] = useState(initial?.food ?? '');
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [slots, setSlots] = useState<SlotDraft[]>((initial ? sortSlots(initial.slots) : [{ time: '08:00', grams: 30 }, { time: '19:00', grams: 30 }]).map(toDraft));
  const [overrides, setOverrides] = useState<OverrideDraft[]>(
    (initial?.overrides ?? [])
      .filter((o) => o.to >= today) // 지난 예외는 정리
      .map((o) => ({ key: o.id, from: o.from, to: o.to, note: o.note, slots: o.slots.map(toDraft) })),
  );
  const { saving, guard } = useSaveGuard();

  const save = async () => {
    const n = cleanText(name, LIMITS.short);
    if (!n) return notify('이름을 입력해 주세요', '예: 거실 급식기');
    if (slots.length === 0) return notify('급식 시간을 하나 이상 넣어 주세요');
    const parsed = parseSlots(slots, true);
    if (typeof parsed === 'string') return notify('급식 시간을 확인해 주세요', parsed);
    const outs: FeederOverride[] = [];
    for (const o of overrides) {
      if (o.from > o.to) return notify('예외 날짜를 확인해 주세요', '시작일이 끝나는 날보다 늦어요.');
      const os = parseSlots(o.slots, false);
      if (typeof os === 'string') return notify('예외 급식을 확인해 주세요', os);
      outs.push({ id: o.key, from: o.from, to: o.to, note: cleanText(o.note, 100), slots: os });
    }
    await saveFeeder({
      id: initial?.id ?? newId(),
      petId,
      name: n,
      food: cleanText(food, LIMITS.short),
      slots: parsed,
      overrides: outs.length ? outs : undefined,
      enabled,
      generatedUntil: initial?.generatedUntil ?? new Date().toISOString(),
      createdAt: initial?.createdAt ?? Date.now(),
    });
    onClose();
  };

  const del = async () => {
    if (!initial) return;
    const ok = await confirm({
      title: '급식기를 삭제할까요?',
      message: '앞으로 자동 기록과 알림만 멈춰요. 이미 생긴 식사 기록은 그대로 남아요.',
      confirmText: '삭제',
      destructive: true,
    });
    if (!ok) return;
    await remove('feeders', initial.id);
    onClose();
  };

  const addOverride = () => {
    // 평소 급식을 복사해서 시작 (예: 습식만 빼면 끝)
    const base = slotsForDay({ slots: parseSlotsSafe(slots), overrides: [] }, today).slots;
    setOverrides((l) => [...l, { key: newId(), from: today, to: today, note: '', slots: (base.length ? base : [{ time: '08:00', grams: 30 }]).map((x) => ({ ...toDraft(x), days: ALL_DAYS })) }]);
  };

  return (
    <FormModal title={initial ? '자동 급식기 수정' : '자동 급식기 등록'} onClose={onClose} onSave={guard(save)} onDelete={initial ? guard(del) : undefined} saving={saving}>
      <Text style={s.hint}>알람처럼 시간·요일·그램을 정해 두면, 그 시간이 지날 때 식사 기록이 자동으로 생겨요. 사람이 직접 주는 급식은 🔔 알림을 켜 두세요.</Text>
      <Field label="이름" value={name} onChangeText={setName} maxLength={LIMITS.short} placeholder="예: 거실 급식기" />
      <Field label="기본 사료 (선택)" value={food} onChangeText={setFood} maxLength={LIMITS.short} placeholder="예: 로얄캐닌 인도어" />

      <Label>급식 시간 (요일별)</Label>
      <SlotList slots={slots} setSlots={setSlots} withDays />

      <Label>📅 예외 일정 (여행·맡길 때)</Label>
      <Text style={s.hint}>그 기간에는 평소 급식 대신 아래 급식만 기록·알림해요. 미리 등록해 두면 가족 공유로 맡은 사람도 같은 계획과 알림을 받아요.</Text>
      <View style={{ gap: 10, marginTop: 8 }}>
        {overrides.map((o) => {
          const set = (patch: Partial<OverrideDraft>) => setOverrides((l) => l.map((y) => (y.key === o.key ? { ...y, ...patch } : y)));
          return (
            <View key={o.key} style={{ borderWidth: 1, borderColor: color.primary, borderRadius: 14, padding: 10, gap: 8, backgroundColor: color.highlight }}>
              <View style={[s.row, { gap: 8 }]}>
                <View style={{ flex: 1 }}>
                  <DateTimeField modes={['date']} value={dateFromKey(o.from)} onChange={(d) => set({ from: toDateKey(d), to: toDateKey(d) > o.to ? toDateKey(d) : o.to })} />
                </View>
                <Text style={{ color: color.sub }}>~</Text>
                <View style={{ flex: 1 }}>
                  <DateTimeField modes={['date']} value={dateFromKey(o.to)} onChange={(d) => set({ to: toDateKey(d) })} />
                </View>
                <Pressable onPress={() => setOverrides((l) => l.filter((y) => y.key !== o.key))} hitSlop={8} accessibilityRole="button" accessibilityLabel="예외 삭제">
                  <Text style={{ color: color.danger, fontSize: 18 }}>✕</Text>
                </Pressable>
              </View>
              <Field value={o.note} onChangeText={(v) => set({ note: v })} maxLength={100} placeholder="메모 (예: 여행 — 엄마가 봐줌, 습식 X)" accessibilityLabel="예외 메모" />
              <SlotList slots={o.slots} setSlots={(f) => setOverrides((l) => l.map((y) => (y.key === o.key ? { ...y, slots: f(y.slots) } : y)))} withDays={false} />
              {o.slots.length === 0 && <Text style={[s.hint, { color: color.warn }]}>이 기간에는 급식이 없어요 (예: 검사 전 금식).</Text>}
            </View>
          );
        })}
        <Pressable onPress={addOverride} style={{ paddingVertical: 10, alignItems: 'center' }} accessibilityRole="button">
          <Text style={{ color: color.primary, fontWeight: '700' }}>＋ 예외 일정 추가</Text>
        </Pressable>
      </View>

      <Label>자동 기록</Label>
      <SelectChips
        options={[
          { value: 'on', label: '켜짐' },
          { value: 'off', label: '모두 멈춤' },
        ]}
        value={enabled ? 'on' : 'off'}
        onChange={(v) => setEnabled(v === 'on')}
      />
    </FormModal>
  );
}

/** 예외 추가 때 평소 급식 복사용 (입력 오류는 무시) */
function parseSlotsSafe(list: SlotDraft[]): FeederSlot[] {
  return list
    .map((x) => ({ time: x.time, grams: parseNumber(x.grams) ?? 0, days: x.days.length < 7 ? x.days : undefined, food: x.food || undefined }))
    .filter((x) => x.grams > 0);
}

/** 생활일지 위쪽: 급식기 요약 (오늘 급식 + 다가오는 예외) */
export function FeederSummary({ plans, onEdit, onAdd }: { plans: FeederPlan[]; onEdit: (p: FeederPlan) => void; onAdd: () => void }) {
  const today = toDateKey(new Date());
  if (plans.length === 0) {
    return (
      <Pressable onPress={onAdd} style={[s.card, s.row, { gap: 10 }]} accessibilityRole="button">
        <Text style={{ fontSize: 22 }}>🍽️</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>자동 급식기 등록</Text>
          <Text style={s.sub}>알람처럼 요일·시간·그램을 정해 두면 식사 기록이 자동으로 쌓여요</Text>
        </View>
        <Text style={{ color: color.primary, fontWeight: '700' }}>＋</Text>
      </Pressable>
    );
  }
  return (
    <View style={s.card}>
      {plans.map((p) => {
        const { slots: todaySlots, override } = slotsForDay(p, today);
        const next = upcomingOverrides(p, today)[0];
        const total = todaySlots.reduce((sum, x) => sum + x.grams, 0);
        return (
          <Pressable key={p.id} onPress={() => onEdit(p)} style={{ paddingVertical: 6, gap: 2 }} accessibilityRole="button" accessibilityLabel={`${p.name} 수정`}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={s.title}>🍽️ {p.name}</Text>
              <Text style={{ color: p.enabled ? color.ok : color.sub, fontWeight: '700', fontSize: 13 }}>{p.enabled ? '● 자동 기록 중' : '⏸ 멈춤'}</Text>
            </View>
            <Text style={s.sub}>
              오늘{override ? ' (예외)' : ''}:{' '}
              {todaySlots.length ? todaySlots.map((x) => `${x.time} ${x.grams}g${x.remind ? '🔔' : ''}`).join(' · ') : '급식 없음'}
              {todaySlots.length ? ` · 총 ${total}g` : ''}
            </Text>
            {!override && p.slots.some((x) => x.days && x.days.length < 7) && (
              <Text style={s.sub}>{sortSlots(p.slots).map((x) => `${daysLabel(x.days)} ${x.time}`).join(' · ')}</Text>
            )}
            {next && (
              <Text style={[s.sub, { color: color.primary }]}>
                📅 {next.from === next.to ? next.from.slice(5).replace('-', '/') : `${next.from.slice(5).replace('-', '/')}~${next.to.slice(5).replace('-', '/')}`} 예외{next.note ? `: ${next.note}` : ''}
              </Text>
            )}
          </Pressable>
        );
      })}
      <Pressable onPress={onAdd} style={{ paddingTop: 8, alignItems: 'center' }} accessibilityRole="button">
        <Text style={{ color: color.primary, fontWeight: '700' }}>＋ 급식기 추가</Text>
      </Pressable>
    </View>
  );
}
