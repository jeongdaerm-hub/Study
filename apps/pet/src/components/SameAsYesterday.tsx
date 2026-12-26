import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { PrimaryButton } from '@daro/app-core';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { color } from '../theme.ts';
import { Card, EmptyState, SectionTitle, s, ViewModal } from './common.tsx';
import { Check } from './Check.tsx';
import { useSaveGuard } from './useSaveGuard.ts';
import { sameAsYesterday, sameSummary, type SameItem } from '../logic/sameAsYesterday.ts';

/** 저장 뒤 [되돌리기] 줄이 보이는 시간 (원탭 기록과 같게) */
const SHOW_MS = 10_000;

/** 홈 '빠른 기록' 아래 한 줄: 어제 밥·약 기록을 골라 오늘로 옮기기 */
export function SameAsYesterday({ pet }: { pet: Pet }) {
  const { db, remove } = useAppData();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    if (!done.length) return;
    const t = setTimeout(() => setDone([]), SHOW_MS);
    return () => clearTimeout(t);
  }, [done]);

  const summary = sameSummary(sameAsYesterday(db.logs, db.schedules, pet.id, new Date()));
  const undo = async () => {
    const ids = done;
    setDone([]);
    for (const id of ids) await remove('logs', id);
  };

  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={rowStyle} accessibilityRole="button" accessibilityLabel={`어제랑 같게. ${summary}`} accessibilityHint="어제 밥·약 기록을 보고 오늘로 옮길 것을 골라요">
        <Text style={{ fontSize: 18 }}>🔁</Text>
        <Text style={{ color: color.text, fontWeight: '600' }}>어제랑 같게</Text>
        <Text numberOfLines={1} style={{ color: color.sub, fontSize: 13, flexShrink: 1 }}>· {summary}</Text>
      </Pressable>
      {done.length > 0 && (
        <View style={doneStyle} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Text style={{ flex: 1, color: color.text, fontSize: 13 }}>
            {pet.name} 어제 기록 {done.length}개를 오늘로 옮겼어요
          </Text>
          <Pressable onPress={() => void undo()} style={{ paddingHorizontal: 10, paddingVertical: 6 }} accessibilityRole="button" accessibilityLabel="옮긴 기록 되돌리기">
            <Text style={{ color: color.primary, fontWeight: '700', fontSize: 13 }}>되돌리기</Text>
          </Pressable>
        </View>
      )}
      {open && (
        <SameSheet
          pet={pet}
          onClose={() => setOpen(false)}
          onSaved={(ids) => {
            setDone(ids);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function SameSheet({ pet, onClose, onSaved }: { pet: Pet; onClose: () => void; onSaved: (ids: string[]) => void }) {
  const { db, upsert } = useAppData();
  const dbRef = useRef(db);
  dbRef.current = db;
  const { saving, guard } = useSaveGuard();
  /** 사람이 직접 누른 것만 (안 눌렀으면 처음 상태 그대로) */
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const isOn = (i: SameItem) => i.pickable && (touched[i.from.id] ?? i.preset);

  const items = sameAsYesterday(db.logs, db.schedules, pet.id, new Date());
  const count = items.filter(isOn).length;
  const meals = items.filter((i) => i.from.kind === 'meal');
  const meds = items.filter((i) => i.from.kind === 'medicine');

  const save = async () => {
    // 화면을 열어 둔 사이 가족이 먼저 적었을 수 있음 → 저장 직전 최신 기록으로 다시 확인
    const list = sameAsYesterday(dbRef.current.logs, dbRef.current.schedules, pet.id, new Date()).filter(isOn);
    for (const i of list) await upsert('logs', i.log);
    onSaved(list.map((i) => i.log.id));
  };

  const row = (i: SameItem) => {
    const what = [i.from.kind === 'meal' ? i.from.food || '식사' : i.from.medicine, i.from.kind === 'meal' && i.from.amount ? `${i.from.amount}g` : ''].filter(Boolean).join(' · ');
    return (
      <Pressable
        key={i.from.id}
        style={[s.rowItem, !i.pickable && { opacity: 0.6 }]}
        disabled={!i.pickable}
        onPress={() => setTouched((cur) => ({ ...cur, [i.from.id]: !isOn(i) }))}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isOn(i), disabled: !i.pickable }}
        accessibilityLabel={`${i.from.time} ${what}${i.note ? `, ${i.note}` : ''}`}
      >
        <Check on={isOn(i)} />
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { fontSize: 15 }]}>
            {i.from.kind === 'meal' ? '🍚' : i.from.supplement ? '🌿' : '💊'} {i.from.time} {what}
          </Text>
          {!!i.note && <Text style={s.sub}>{i.note}</Text>}
        </View>
      </Pressable>
    );
  };

  return (
    <ViewModal
      title={`${pet.name}, 어제랑 같게`}
      onClose={onClose}
      footer={
        items.length > 0 ? (
          <PrimaryButton label={saving ? '옮기는 중…' : count ? `고른 ${count}개를 오늘 기록으로` : '옮길 기록을 골라 주세요'} onPress={guard(save)} disabled={saving || count === 0} />
        ) : undefined
      }
    >
      {items.length === 0 && (
        <Card>
          <EmptyState icon="🍚" text={'어제 직접 적은 밥·약 기록이 없어요.\n오늘 적어 두면 내일 여기서 한 번에 옮길 수 있어요.'} />
        </Card>
      )}
      {meals.length > 0 && (
        <>
          <SectionTitle title="어제 준 밥" />
          <Card>
            {meals.map(row)}
            <Text style={s.hint}>시각도 어제 그대로 들어가요. 남기거나 덜 먹었으면 옮긴 뒤 생활일지에서 눌러 고쳐 주세요.</Text>
          </Card>
        </>
      )}
      {meds.length > 0 && (
        <>
          <SectionTitle title="어제 준 약·영양제" />
          <Card>
            {meds.map(row)}
            <Text style={s.hint}>약은 미리 골라 두지 않아요. 오늘 실제로 준 것만 하나씩 눌러 주세요.</Text>
          </Card>
        </>
      )}
      {items.length > 0 && (
        <Text style={s.hint}>배변·소변·구토·체중·숨 기록과 메모·사진은 옮기지 않아요. 같은 값이 쌓이면 아픈 신호를 놓칠 수 있어서예요.</Text>
      )}
    </ViewModal>
  );
}

const rowStyle = { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 6, backgroundColor: color.card, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 12, marginTop: 8 };
const doneStyle = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, backgroundColor: color.card, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, marginTop: 8 };
