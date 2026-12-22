import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Fab, formatDateTime, REPEAT_LABEL, sortByUpcoming, toDateKey } from '@daro/app-core';
import { useAppData, useCurrentPet } from '../state/AppData.tsx';
import { SCHEDULE_EMOJI, SCHEDULE_LABEL, petTitle } from '../labels.ts';
import type { Schedule } from '../types.ts';
import { Card, EmptyState, Screen, Segmented, s } from '../components/common.tsx';
import { PetSwitcher } from '../components/PetSwitcher.tsx';
import { Check } from './HomeScreen.tsx';
import { ScheduleEditor } from './ScheduleEditor.tsx';
import { color } from '../theme.ts';
import { longPressDelete, noSelect, useQuickDelete } from '../components/useQuickDelete.ts';
import { useDoseActions } from '../components/useDoseActions.ts';
import { doseText, isDoseType } from '../logic/doses.ts';

type Filter = 'todo' | 'done';

export function ScheduleScreen({ onAddPet }: { onAddPet: () => void }) {
  const { db } = useAppData();
  const dose = useDoseActions();
  const pet = useCurrentPet();
  const [filter, setFilter] = useState<Filter>('todo');
  const [editing, setEditing] = useState<Schedule | 'new' | null>(null);
  const quickDelete = useQuickDelete();
  if (!pet) return null;

  const mine = db.schedules.filter((x) => x.petId === pet.id);
  const list = sortByUpcoming(mine.filter((x) => (filter === 'todo' ? !x.done : x.done)));
  if (filter === 'done') list.reverse();
  const today = toDateKey(new Date());

  // 날짜별 묶음
  const groups = new Map<string, Schedule[]>();
  for (const x of list) {
    const k = toDateKey(new Date(x.dateTime));
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }

  return (
    <Screen footer={<Fab label="일정 추가" onPress={() => setEditing('new')} />}>
      <PetSwitcher onAdd={onAddPet} />
      <Text style={[s.title, { fontSize: 22, marginBottom: 8 }]}>{petTitle(pet.name, '일정·알림')}</Text>
      <Segmented
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'todo', label: `예정 ${mine.filter((x) => !x.done).length}` },
          { value: 'done', label: `완료 ${mine.filter((x) => x.done).length}` },
        ]}
      />
      {list.length > 0 && <Text style={[s.hint, { marginTop: 0, marginBottom: 6 }]}>💡 눌러서 수정 · 꾹 눌러서 삭제</Text>}
      {list.length === 0 && (
        <Card>
          <EmptyState icon="🔔" text={filter === 'todo' ? '아직 예정된 일정이 없어요.\n오른쪽 아래 [일정 추가]로 투약·영양제·접종·병원 방문을 넣으면 알림으로 알려드려요.' : '아직 완료한 일정이 없어요.'} />
        </Card>
      )}
      {[...groups.entries()].map(([date, items]) => (
        <View key={date}>
          <Text style={[s.sub, { marginTop: 8, marginBottom: 6, fontWeight: '700', color: date < today && filter === 'todo' ? color.danger : color.sub }]}>
            {date === today ? '오늘' : date}
            {date < today && filter === 'todo' ? ' · 놓친 일정' : ''}
          </Text>
          <Card style={{ paddingVertical: 4 }}>
            {items.map((x) => (
              <View key={x.id} style={s.rowItem}>
                <Pressable
                  onPress={() => void dose.toggle(x)}
                  hitSlop={10}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: x.done }}
                  accessibilityLabel={`${x.title} 완료`}
                >
                  <Check on={x.done} />
                </Pressable>
                <Pressable
                  style={[{ flex: 1 }, noSelect]}
                  onPress={() => setEditing(x)}
                  {...longPressDelete(() => void quickDelete('schedules', x.id, '일정', `'${x.title}' 일정과 알림을 삭제할까요?`))}
                  accessibilityRole="button"
                  accessibilityLabel={`${x.title} 수정`}
                >
                  <Text style={[s.title, x.done && { textDecorationLine: 'line-through', color: color.sub }]}>
                    {SCHEDULE_EMOJI[x.type]} {x.title}
                  </Text>
                  <Text style={s.sub}>
                    {SCHEDULE_LABEL[x.type]} · {formatDateTime(x.dateTime)}
                    {x.repeat !== 'none' ? ` · ${REPEAT_LABEL[x.repeat]}` : ''}
                    {x.notificationId ? ' · 🔔' : ''}
                    {x.type === 'supplement' && x.autoGiven ? ' · ⏰ 자동 기록' : ''}
                  </Text>
                  {!!x.memo && <Text style={s.sub} numberOfLines={1}>{x.memo}</Text>}
                  {(() => {
                    const last = dose.last(x);
                    return last ? <Text style={s.sub}>{SCHEDULE_EMOJI[x.type]} 마지막 기록: {doseText(last)}</Text> : null;
                  })()}
                </Pressable>
                {isDoseType(x.type) && !x.done && (
                  <Pressable
                    onPress={() => void dose.skip(x)}
                    hitSlop={8}
                    style={{ borderWidth: 1, borderColor: color.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={`${x.title} 건너뜀`}
                  >
                    <Text style={{ color: color.sub, fontSize: 13, fontWeight: '600' }}>건너뜀</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </Card>
        </View>
      ))}
      {editing && <ScheduleEditor petId={pet.id} initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </Screen>
  );
}
