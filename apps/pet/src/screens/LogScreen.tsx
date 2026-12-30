import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { addDays, Fab, toDateKey } from '@daro/app-core';
import { useAppData, useCurrentPet } from '../state/AppData.tsx';
import { daySummary, poopSignal, vomitSignal } from '../logic/logs.ts';
import { logDetail, isAbnormalLog, logIcon, logLabel } from '../logic/logDetail.ts';
import { walkDay } from '../logic/speciesView.ts';
import { petTitle } from '../labels.ts';
import { peeCount, peeSignal } from '../logic/pee.ts';
import type { DailyLog } from '../types.ts';
import { Card, EmptyState, LevelBadge, Screen, s } from '../components/common.tsx';
import { PetSwitcher } from '../components/PetSwitcher.tsx';
import { dateFromKey } from '../components/OptionalDate.tsx';
import { LogEditor } from './LogEditor.tsx';
import { DayScoreCalendar, DayScoreCard } from '../components/DayScore.tsx';
import { FeederEditor, FeederSummary } from './FeederEditor.tsx';
import { feederGaps } from '../logic/feeder.ts';
import type { FeederPlan } from '../types.ts';
import { color } from '../theme.ts';
import { longPressDelete, noSelect, useQuickDelete } from '../components/useQuickDelete.ts';
import { PhotoImage } from '../components/PhotoImage.tsx';
import { TimelineScreen } from './Timeline.tsx';
import { LumpEditor } from './LumpEditor.tsx';
import { lumpsOf } from '../logic/lump.ts';
import type { LogKind } from '../types.ts';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

const isAbnormal = isAbnormalLog;

export function LogScreen({ onAddPet }: { onAddPet: () => void }) {
  const { db, upsert } = useAppData();
  const pet = useCurrentPet();
  const today = toDateKey(new Date());
  const [date, setDate] = useState(today);
  const [editing, setEditing] = useState<DailyLog | 'new' | null>(null);
  const quickDelete = useQuickDelete();
  const [feeder, setFeeder] = useState<FeederPlan | 'new' | null>(null);
  const [calendar, setCalendar] = useState(false);
  // 요약 칸(배변·구토 등)을 누르면 그 종류만 모은 타임라인
  const [byKind, setByKind] = useState<LogKind | null>(null);
  if (!pet) return null;
  const plans = db.feeders.filter((f) => f.petId === pet.id);

  const d = dateFromKey(date);
  const list = db.logs.filter((l) => l.petId === pet.id && l.date === date && l.kind !== 'day').sort((a, b) => (a.time < b.time ? 1 : -1));
  // 급식기 급식 중 아직 기록이 없는 것 (예정 / 등록 전 시간이라 빠진 것)
  const gaps = feederGaps(plans, db.logs, pet.id, date, new Date());
  const rows = [...list.map((l) => ({ l, gap: undefined as 'upcoming' | 'missed' | undefined })), ...gaps.map((g) => ({ l: g.log, gap: g.state }))].sort((a, b) =>
    a.l.time < b.l.time ? 1 : -1,
  );
  const sum = daySummary(db.logs, pet.id, date);
  const detail = (l: DailyLog) => logDetail(l, pet.species);
  const walks = walkDay(db.logs, pet.id, date);
  const poop = poopSignal(db.logs, pet.id, d, date !== today);
  const vomit = vomitSignal(db.logs, pet.id, d);
  // 소변 신호는 '지금' 기준 (막힘은 시간 단위라 지난 날짜를 볼 때도 오늘 기준으로)
  const pee = peeSignal(db.logs, pet);
  const pees = peeCount(db.logs, pet.id, date);
  const move = (n: number) => {
    const next = toDateKey(addDays(d, n));
    if (next <= today) setDate(next);
  };

  return (
    <Screen footer={<Fab label="기록하기" onPress={() => setEditing('new')} />}>
      <PetSwitcher onAdd={onAddPet} />
      <Text style={[s.title, { fontSize: 22, marginBottom: 8 }]}>{petTitle(pet.name, '생활일지')}</Text>

      <FeederSummary plans={plans} onEdit={setFeeder} onAdd={() => setFeeder('new')} />

      <Card style={{ paddingVertical: 10 }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Pressable onPress={() => move(-1)} hitSlop={10} accessibilityLabel="이전 날"><Text style={{ fontSize: 20, color: color.sub }}>◀</Text></Pressable>
          <Text style={s.title}>
            {d.getMonth() + 1}월 {d.getDate()}일 ({WEEK[d.getDay()]}){date === today ? ' · 오늘' : ''}
          </Text>
          <Pressable onPress={() => move(1)} hitSlop={10} disabled={date === today} accessibilityLabel="다음 날">
            <Text style={{ fontSize: 20, color: date === today ? color.line : color.sub }}>▶</Text>
          </Pressable>
        </View>
        <Pressable onPress={() => setCalendar((v) => !v)} hitSlop={6} style={{ alignItems: 'center', paddingTop: 10 }} accessibilityRole="button" accessibilityState={{ expanded: calendar }}>
          <Text style={{ color: color.primary, fontWeight: '700', fontSize: 14 }}>🗓️ {calendar ? '달력 접기 ▴' : '좋은 날·힘든 날 달력 ▾'}</Text>
        </Pressable>
        {calendar && <DayScoreCalendar key={pet.id} pet={pet} date={date} onPick={setDate} />}
      </Card>

      <DayScoreCard key={pet.id} pet={pet} date={date} />

      <Card>
        <View style={[s.row, { justifyContent: 'space-around' }]}>
          <Mini icon="🍚" label="식사" value={`${sum.mealCount}회`} sub={sum.mealG ? `${sum.mealG}g` : ''} onPress={() => setByKind('meal')} />
          <Mini icon="💧" label="음수" value={`${sum.waterMl}ml`} onPress={() => setByKind('water')} />
          {pet.species === 'dog' && <Mini icon="🦮" label="산책" value={`${walks.count}번`} sub={walks.min ? `${walks.min}분` : ''} onPress={() => setByKind('walk')} />}
          <Mini icon="💩" label="배변" value={`${sum.poopCount}회`} onPress={() => setByKind('poop')} />
          <Mini icon="🚽" label="소변" value={`${pees}회`} onPress={() => setByKind('pee')} />
          <Mini icon="🤮" label="구토" value={`${sum.vomitCount}회`} onPress={() => setByKind('vomit')} />
        </View>
        <Text style={[s.hint, { marginTop: 8, textAlign: 'center' }]}>칸을 누르면 그 기록만 날짜별로 모아 봐요</Text>
        {(poop.level !== 'ok' || vomit.level !== 'ok' || pee.level !== 'ok') && (
          <View style={{ marginTop: 12, gap: 6 }}>
            {[pee, poop, vomit].filter((x) => x.level !== 'ok').map((x) => (
              <View key={x.message} style={s.row}>
                <LevelBadge level={x.level} />
                <Text style={{ flex: 1, color: color.text, fontSize: 13 }}>{x.message}</Text>
              </View>
            ))}
          </View>
        )}
      </Card>

      {list.length > 0 && <Text style={[s.hint, { marginTop: 0, marginBottom: 6 }]}>💡 눌러서 수정 · 꾹 눌러서 삭제</Text>}
      <Card>
        {rows.length === 0 ? (
          <EmptyState icon="📝" text={'아직 이 날 기록이 없어요.\n오른쪽 아래 [기록하기]로 추가해 보세요.'} />
        ) : (
          rows.map(({ l, gap }) =>
            gap ? (
              <Pressable
                key={l.id}
                style={[s.rowItem, noSelect, { opacity: 0.55 }]}
                disabled={gap === 'upcoming'}
                onPress={() => void upsert('logs', l)}
                accessibilityRole="button"
                accessibilityLabel={gap === 'upcoming' ? `${l.time} 급식 예정` : `${l.time} 급식 기록 추가`}
              >
                <Text style={{ width: 44, color: color.sub }}>{l.time}</Text>
                <Text style={{ fontSize: 20 }}>{gap === 'upcoming' ? '⏰' : '➕'}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={[s.title, { fontSize: 15, color: color.sub }]}>
                    {gap === 'upcoming' ? '급식 예정' : '기록 안 됨 · 눌러서 추가'}
                    {detail(l) ? ` · ${detail(l)}` : ''}
                  </Text>
                  <Text style={s.sub} numberOfLines={2}>
                    {gap === 'upcoming' ? `${l.memo} · 시간이 되면 자동으로 기록돼요` : `${l.memo} · 급식기 등록·수정 전 시간이라 자동 기록이 안 됐어요`}
                  </Text>
                </View>
              </Pressable>
            ) : (
            <Pressable
              key={l.id}
              style={[s.rowItem, noSelect]}
              onPress={() => setEditing(l)}
              {...longPressDelete(() => void quickDelete('logs', l.id, `${logLabel(l)} 기록`, `${l.time} ${logLabel(l)} 기록을 삭제할까요?`))}
              accessibilityRole="button"
              accessibilityLabel={`${l.time} ${logLabel(l)} 수정`}
            >
              <Text style={{ width: 44, color: color.sub }}>{l.time}</Text>
              <Text style={{ fontSize: 20 }}>{logIcon(l, pet.species)}</Text>
              <View style={{ flex: 1 }}>
                <Text style={[s.title, { fontSize: 15 }, isAbnormal(l) && { color: color.danger }]}>
                  {logLabel(l)}
                  {detail(l) ? ` · ${detail(l)}` : ''}
                </Text>
                {!!l.memo && <Text style={s.sub} numberOfLines={2}>{l.memo}</Text>}
              </View>
              {l.photos[0] && <PhotoImage uri={l.photos[0]} style={{ width: 40, height: 40, borderRadius: 8 }} />}
            </Pressable>
            ),
          )
        )}
      </Card>

      {feeder && <FeederEditor petId={pet.id} initial={feeder === 'new' ? undefined : feeder} onClose={() => setFeeder(null)} />}
      {byKind && <TimelineScreen pet={pet} initialFilters={[byKind]} onClose={() => setByKind(null)} />}
      {/* 혹 기록은 혹 지도의 입력 화면에서 고침 (자리·크기가 빠지지 않게) */}
      {editing && editing !== 'new' && editing.kind === 'lump' && (
        <LumpEditor pet={pet} lump={lumpsOf(db.logs, pet).find((x) => x.id === editing.lumpId)} initial={editing} onClose={() => setEditing(null)} />
      )}
      {editing && (editing === 'new' || editing.kind !== 'lump') && (
        <LogEditor petId={pet.id} date={date} initial={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </Screen>
  );
}

function Mini({ icon, label, value, sub, onPress }: { icon: string; label: string; value: string; sub?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} hitSlop={6} style={{ alignItems: 'center' }} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={onPress ? `${label} 기록 모아 보기` : undefined}>
      <Text style={{ fontSize: 18 }}>{icon}</Text>
      <Text style={{ fontSize: 13, color: color.sub }}>{label}</Text>
      <Text style={{ fontWeight: '800', color: color.text }}>{value}</Text>
      {!!sub && <Text style={{ fontSize: 13, color: color.sub }}>{sub}</Text>}
    </Pressable>
  );
}
