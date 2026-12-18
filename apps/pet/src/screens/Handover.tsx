import React, { useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { DateTimeField, Label, newId, PrimaryButton, SelectChips, toDateKey, useDialog } from '@daro/app-core';
import type { CareHandover, HandoverItem, Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import {
  careLog,
  careLogId,
  checkHandover,
  dayCount,
  dayProgress,
  feedingFor,
  handoverDays,
  handoverOf,
  handoverState,
  handoverText,
  MAX_DAYS,
  MAX_ITEMS,
  medicinesFor,
  periodLabel,
  slotLine,
  sortItems,
  suggestItems,
} from '../logic/handover.ts';
import { todayTasks } from '../logic/dashboard.ts';
import { doseText, isDoseType } from '../logic/doses.ts';
import { cleanText, LIMITS } from '../logic/validate.ts';
import { Card, Field, FormModal, ViewModal, s } from '../components/common.tsx';
import { copyText } from '../components/copyText.ts';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { useDoseActions } from '../components/useDoseActions.ts';
import { dateFromKey } from '../components/OptionalDate.tsx';
import { Check } from '../components/Check.tsx';
import { color } from '../theme.ts';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const dayChip = (k: string, today: string) => {
  const d = dateFromKey(k);
  return `${k === today ? '오늘 ' : ''}${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`;
};

/** F4 돌봄 인수인계: 맡기는 기간의 매일 할 일 체크 + 급식기·약·응급 정보 + 글로 복사 */
export function HandoverScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db, upsert, remove } = useAppData();
  const { notify, confirm } = useDialog();
  const dose = useDoseActions();
  const now = new Date();
  const today = toDateKey(now);
  const h = handoverOf(pet);
  const state = h ? handoverState(h, today) : undefined;
  const live = h && state !== 'ended' ? h : undefined;
  const [form, setForm] = useState<'new' | 'edit' | 'reuse' | null>(null);
  const days = useMemo(() => (live ? handoverDays(live) : []), [live?.from, live?.to]);
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked && days.includes(picked) ? picked : days.includes(today) ? today : days[0];
  const busy = useRef(new Set<string>());

  const copy = async () => {
    if (!live) return;
    const ok = await copyText(handoverText(pet, live, { schedules: db.schedules, feeders: db.feeders }));
    await notify(ok ? '복사했어요' : '복사하지 못했어요', ok ? '카톡이나 문자에 붙여 넣어 맡아 주는 분께 보내 주세요.' : '화면의 글자를 길게 눌러 직접 복사해 주세요.');
  };

  const toggle = async (item: HandoverItem, checked: boolean) => {
    if (!live || !day) return;
    if (day > today) return notify('아직 그날이 아니에요', '그날이 되면 체크할 수 있어요.');
    const id = careLogId(live.id, item.id, day);
    if (busy.current.has(id)) return;
    busy.current.add(id);
    try {
      if (checked) await remove('logs', id);
      else await upsert('logs', careLog(pet.id, live, item, day, new Date()));
    } finally {
      busy.current.delete(id);
    }
  };

  const end = async () => {
    if (!live) return;
    const ok = await confirm({
      title: '돌봄 인수인계를 끝낼까요?',
      message: '체크한 기록은 생활일지에 그대로 남아요. 다음에 [지난 내용으로 다시 만들기]로 할 일을 다시 쓸 수 있어요.',
      confirmText: '끝내기',
      cancelText: '취소',
    });
    if (ok) await upsert('pets', { ...pet, handover: { ...live, endedAt: Date.now() } });
  };

  if (!live) {
    return (
      <ViewModal title="돌봄 인수인계" onClose={onClose}>
        <Card>
          <Text style={s.title}>🧳 여행·출장 때 맡기기</Text>
          <Text style={[s.sub, { marginTop: 6, lineHeight: 20 }]}>
            맡기는 기간과 매일 할 일을 적어 두면 체크리스트가 생겨요. 가족 공유로 맡은 가족 폰에도 같이 보이고, 가족이 아니면 [글로 복사]해서 카톡으로 보내면 돼요.
          </Text>
          <Text style={[s.hint, { lineHeight: 18 }]}>약은 일정 탭 투약, 밥은 자동 급식기 계획과 예외 일정을 그대로 같이 보여 줘요.</Text>
          <View style={{ marginTop: 12, gap: 8 }}>
            <PrimaryButton label="인수인계 만들기" onPress={() => setForm('new')} />
            {h && (
              <Pressable onPress={() => setForm('reuse')} style={{ padding: 10, alignItems: 'center' }} accessibilityRole="button">
                <Text style={{ color: color.primary, fontWeight: '700' }}>
                  지난 내용으로 다시 만들기 ({periodLabel(h)}{h.caregiver ? ` · ${h.caregiver}` : ''})
                </Text>
              </Pressable>
            )}
          </View>
        </Card>
        {form && <HandoverForm pet={pet} base={form === 'reuse' ? h : undefined} reuse={form === 'reuse'} onClose={() => setForm(null)} />}
      </ViewModal>
    );
  }

  const progress = day ? dayProgress(live, db.logs, pet.id, day) : undefined;
  const items = sortItems(live.items);
  const meds = medicinesFor(db.schedules, pet.id, live);
  const todayMeds = day === today ? todayTasks(db.schedules, pet.id, now).filter((t) => isDoseType(t.type)) : [];
  const feeding = day ? feedingFor(db.feeders, pet.id, day) : [];

  return (
    <ViewModal
      title="돌봄 인수인계"
      onClose={onClose}
      action={{ label: '수정', onPress: () => setForm('edit') }}
      footer={<PrimaryButton label="📋 맡는 분께 보낼 글 복사" onPress={copy} />}
    >
      <Card style={{ borderLeftWidth: 4, borderLeftColor: color.primary }}>
        <Text style={s.title}>
          🧳 {periodLabel(live)} ({dayCount(live.from, live.to)}일){state === 'upcoming' ? ' · 예정' : ''}
        </Text>
        {!!live.caregiver && <Text style={s.sub}>맡아 주는 분: {live.caregiver}</Text>}
        {state === 'upcoming' && <Text style={s.hint}>시작일부터 체크할 수 있어요. 미리 [글로 복사]해서 보내 두세요.</Text>}
      </Card>

      {days.length > 1 && day && <SelectChips value={day} onChange={setPicked} options={days.map((k) => ({ value: k, label: dayChip(k, today) }))} />}

      <Card style={{ marginTop: 10 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={s.title}>✅ {day ? dayChip(day, today) : ''} 할 일</Text>
          {progress && (
            <Text style={{ color: progress.count === progress.total ? color.primary : color.sub, fontWeight: '700' }}>
              {progress.count}/{progress.total}
            </Text>
          )}
        </View>
        {items.map((i) => {
          const on = !!progress?.done.has(i.id);
          return (
            <Pressable
              key={i.id}
              style={s.rowItem}
              onPress={() => void toggle(i, on)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: !!day && day > today }}
              accessibilityLabel={`${i.label} 완료 표시`}
            >
              <Check on={on} />
              <View style={{ flex: 1 }}>
                <Text style={[s.title, on && { textDecorationLine: 'line-through', color: color.sub }]}>{i.label}</Text>
                {!!i.time && <Text style={s.sub}>{i.time}</Text>}
              </View>
            </Pressable>
          );
        })}
        <Text style={s.hint}>체크하면 생활일지에 메모로 남아서 맡긴 사람도 볼 수 있어요.</Text>
      </Card>

      {(meds.length > 0 || todayMeds.length > 0) && (
        <Card>
          <Text style={s.title}>{[...meds, ...todayMeds].some((m) => m.type === 'supplement') ? '💊 약·영양제' : '💊 약'}</Text>
          {day === today &&
            todayMeds.map((t) => {
              const last = dose.last(t);
              return (
                <Pressable
                  key={t.id}
                  style={s.rowItem}
                  onPress={() => void dose.toggle(t)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: t.done }}
                  accessibilityLabel={`${t.title} 줬어요`}
                >
                  <Check on={t.done} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.title, t.done && { textDecorationLine: 'line-through', color: color.sub }]}>{t.title}</Text>
                    {last && <Text style={s.sub}>마지막 기록: {doseText(last)}</Text>}
                  </View>
                  {!t.done && (
                    <Pressable onPress={() => void dose.skip(t)} hitSlop={8} style={skipStyle} accessibilityRole="button" accessibilityLabel={`${t.title} 건너뜀`}>
                      <Text style={{ color: color.sub, fontSize: 13, fontWeight: '600' }}>건너뜀</Text>
                    </Pressable>
                  )}
                </Pressable>
              );
            })}
          {(day !== today || todayMeds.length === 0) &&
            meds.map((m) => (
              <Text key={m.id} style={[s.sub, { marginTop: 4 }]}>
                {m.title} · {new Date(m.dateTime).toTimeString().slice(0, 5)}
              </Text>
            ))}
          <Text style={s.hint}>일정 탭의 투약과 같은 기록이에요. 여기서 체크해도 일정·생활일지에 같이 남아요.</Text>
        </Card>
      )}

      {feeding.length > 0 && (
        <Card>
          <Text style={s.title}>🍚 자동 급식기 ({day ? dayChip(day, today) : ''})</Text>
          {feeding.map(({ plan, slots, override }) => (
            <View key={plan.id} style={{ marginTop: 6 }}>
              <Text style={[s.sub, { fontWeight: '700', color: color.text }]}>
                {plan.name || '급식기'}
                {override ? ` · 예외${override.note ? `: ${override.note}` : ''}` : ''}
              </Text>
              {slots.length === 0 ? (
                <Text style={s.sub}>이날은 급식이 없어요.</Text>
              ) : (
                slots.map((x) => (
                  <Text key={x.time} style={[s.sub, x.remind && { color: color.primary, fontWeight: '700' }]}>
                    {slotLine(x)}
                  </Text>
                ))
              )}
            </View>
          ))}
          <Text style={s.hint}>급식기가 주는 건 따로 안 줘도 돼요. "직접 줘요"만 챙겨 주세요. 바꾸려면 생활일지 → 자동 급식기에서 예외 일정을 넣어요.</Text>
        </Card>
      )}

      {!!live.notes && (
        <Card>
          <Text style={s.title}>📝 부탁할 점</Text>
          <Text style={[s.sub, { marginTop: 4, lineHeight: 20, color: color.text }]} selectable>
            {live.notes}
          </Text>
        </Card>
      )}

      <Pressable onPress={() => void end()} style={{ padding: 14, alignItems: 'center' }} accessibilityRole="button">
        <Text style={{ color: color.danger, fontWeight: '600' }}>돌봄 인수인계 끝내기</Text>
      </Pressable>

      {form && <HandoverForm pet={pet} base={live} reuse={false} onClose={() => setForm(null)} />}
    </ViewModal>
  );
}

const skipStyle = { borderWidth: 1, borderColor: color.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 };

interface ItemDraft {
  id: string;
  label: string;
  time?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fromTime = (t: string) => {
  const d = new Date();
  const [hh, mm] = t.split(':').map(Number);
  d.setHours(hh, mm, 0, 0);
  return d;
};

/** 인수인계 만들기·수정 (반려동물 정보에 함께 저장, 다른 칸은 그대로) */
function HandoverForm({ pet, base, reuse, onClose }: { pet: Pet; base?: CareHandover; reuse: boolean; onClose: () => void }) {
  const { db, upsert } = useAppData();
  const { notify, confirm } = useDialog();
  const { saving, guard } = useSaveGuard();
  const today = toDateKey(new Date());
  const editing = !!base && !reuse;
  const hasFeeder = db.feeders.some((p) => p.petId === pet.id && p.enabled);
  const [from, setFrom] = useState(editing ? base!.from : today);
  const [to, setTo] = useState(editing ? base!.to : today);
  const [caregiver, setCaregiver] = useState(base?.caregiver ?? '');
  const [notes, setNotes] = useState(base?.notes ?? '');
  const [items, setItems] = useState<ItemDraft[]>(() =>
    base ? base.items.map((i) => ({ id: reuse ? newId() : i.id, label: i.label, time: i.time })) : suggestItems(pet, hasFeeder, newId),
  );

  const set = (id: string, patch: Partial<ItemDraft>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const save = async () => {
    const clean: HandoverItem[] = items.map((i) => ({ id: i.id, label: cleanText(i.label, LIMITS.short), ...(i.time ? { time: i.time } : {}) }));
    const err = checkHandover({ from, to, items: clean });
    if (err) return notify('입력 확인', err);
    const h: CareHandover = {
      id: editing ? base!.id : newId(),
      from,
      to,
      caregiver: cleanText(caregiver, LIMITS.name),
      notes: cleanText(notes, LIMITS.text),
      items: clean,
      createdAt: editing ? base!.createdAt : Date.now(),
    };
    await upsert('pets', { ...pet, handover: h });
    onClose();
  };

  const del = async () => {
    const ok = await confirm({
      title: '인수인계를 지울까요?',
      message: '체크한 기록은 생활일지에 그대로 남아요.',
      confirmText: '지우기',
      cancelText: '취소',
      destructive: true,
    });
    if (!ok) return;
    const next = { ...pet };
    delete next.handover;
    await upsert('pets', next);
    onClose();
  };

  return (
    <FormModal title={editing ? '인수인계 수정' : `${pet.name} 돌봄 인수인계`} onClose={onClose} onSave={guard(save)} onDelete={editing ? guard(del) : undefined} saving={saving}>
      <Label>맡기는 기간</Label>
      <View style={[s.row, { gap: 8 }]}>
        <View style={{ flex: 1 }}>
          <DateTimeField
            modes={['date']}
            value={dateFromKey(from)}
            onChange={(d) => {
              const k = toDateKey(d);
              setFrom(k);
              if (k > to) setTo(k);
            }}
          />
        </View>
        <Text style={{ color: color.sub }}>~</Text>
        <View style={{ flex: 1 }}>
          <DateTimeField modes={['date']} value={dateFromKey(to)} onChange={(d) => setTo(toDateKey(d))} />
        </View>
      </View>
      <Text style={s.hint}>
        {from <= to ? `${dayCount(from, to)}일` : '끝나는 날을 다시 골라 주세요'} · 최대 {MAX_DAYS}일
      </Text>
      <Field label="맡아 주는 분" value={caregiver} onChangeText={setCaregiver} placeholder="예) 엄마, 옆집 지민" maxLength={LIMITS.name} />

      <Label>매일 할 일</Label>
      <View style={{ gap: 8 }}>
        {items.map((i) => (
          <View key={i.id} style={{ borderWidth: 1, borderColor: color.line, borderRadius: 12, padding: 10, gap: 8, backgroundColor: color.card }}>
            <View style={[s.row, { gap: 8 }]}>
              <View style={{ flex: 1 }}>
                <Field value={i.label} onChangeText={(v) => set(i.id, { label: v })} placeholder="예) 물 갈아 주기" maxLength={LIMITS.short} accessibilityLabel="할 일" />
              </View>
              <Pressable onPress={() => setItems((l) => l.filter((x) => x.id !== i.id))} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${i.label || '할 일'} 삭제`}>
                <Text style={{ color: color.danger, fontSize: 18 }}>✕</Text>
              </Pressable>
            </View>
            {i.time ? (
              <View style={[s.row, { gap: 8 }]}>
                <View style={{ flex: 1 }}>
                  <DateTimeField modes={['time']} value={fromTime(i.time)} onChange={(d) => set(i.id, { time: toTime(d) })} />
                </View>
                <Pressable onPress={() => set(i.id, { time: undefined })} hitSlop={8} accessibilityRole="button">
                  <Text style={{ color: color.sub }}>시간 빼기</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => set(i.id, { time: '09:00' })} hitSlop={6} accessibilityRole="button">
                <Text style={{ color: color.primary, fontWeight: '600' }}>⏰ 시간 넣기</Text>
              </Pressable>
            )}
          </View>
        ))}
      </View>
      <View style={[s.row, { gap: 16, marginTop: 8 }]}>
        {items.length < MAX_ITEMS && (
          <Pressable onPress={() => setItems((l) => [...l, { id: newId(), label: '' }])} hitSlop={6} accessibilityRole="button">
            <Text style={{ color: color.primary, fontWeight: '700' }}>＋ 할 일 추가</Text>
          </Pressable>
        )}
        <Pressable
          onPress={() => {
            const add = suggestItems(pet, hasFeeder, newId).filter((x) => !items.some((y) => y.label.trim() === x.label));
            setItems((l) => [...l, ...add].slice(0, MAX_ITEMS));
          }}
          hitSlop={6}
          accessibilityRole="button"
        >
          <Text style={{ color: color.sub, fontWeight: '600' }}>추천 할 일 넣기</Text>
        </Pressable>
      </View>
      <Text style={s.hint}>약은 일정 탭 투약을, 밥은 자동 급식기 계획을 그대로 보여 주니 여기 따로 안 적어도 돼요.</Text>

      <Field label="부탁할 점" value={notes} onChangeText={setNotes} placeholder="예) 습식은 반 캔만, 밤에 문 꼭 닫기" maxLength={LIMITS.text} multiline />
      <Text style={s.hint}>응급 카드에 적어 둔 알러지·지병·주치 병원은 복사할 때 자동으로 같이 들어가요.</Text>
    </FormModal>
  );
}
