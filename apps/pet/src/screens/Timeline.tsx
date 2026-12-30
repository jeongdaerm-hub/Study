import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import {
  buildTimeline,
  dayLabel,
  DEFAULT_FILTERS,
  filterOrderFor,
  filteredTimeline,
  filterLabel,
  groupByYear,
  kindStats,
  kindStatsLine,
  MAX_PHOTOS_PER_DAY,
  onThisDay,
  toggleFilter,
  type Moment,
  type TimelineFilter,
} from '../logic/timeline.ts';
import type { LogKind } from '../types.ts';
import { Chip, ChipRow } from '@daro/app-core';
import { ageText } from '../logic/age.ts';
import { Card, ViewModal, s } from '../components/common.tsx';
import { PetAvatar } from '../components/PetSwitcher.tsx';
import { PhotoImage } from '../components/PhotoImage.tsx';
import { PhotoViewer } from '../components/PhotoViewer.tsx';
import { color } from '../theme.ts';

/** 처음엔 이만큼만 그리고 '더 보기'로 늘림 (사진이 많으면 느려져서) */
const PAGE = 40;

/**
 * F7 생애주기 타임라인: 이미 적어 둔 기록에서 중요한 날만 골라 시간순으로 (읽기만 함)
 * 위 칩으로 종류별로 골라 보기: 배변·구토처럼 생활일지 기록을 날짜 상관없이 모아 봄 (닫으면 처음대로)
 */
export function TimelineScreen({ pet, onClose, initialFilters }: { pet: Pet; onClose: () => void; initialFilters?: TimelineFilter[] }) {
  const { db } = useAppData();
  const [limit, setLimit] = useState(PAGE);
  const [filters, setFilters] = useState<TimelineFilter[]>(initialFilters?.length ? initialFilters : DEFAULT_FILTERS);
  const [view, setView] = useState<{ photos: string[]; start: number; caption: string } | null>(null);
  const open = (m: Moment, start: number) => m.photos && setView({ photos: m.photos, start, caption: dayLabel(m.date) });
  const all = useMemo(() => buildTimeline(pet, db), [pet, db]);
  const memories = useMemo(() => onThisDay(all), [all]);
  const shown = useMemo(() => filteredTimeline(pet, db, filters, new Date(), all), [pet, db, filters, all]);
  const chips = useMemo(() => filterOrderFor(pet.species, db.logs.some((l) => l.petId === pet.id && l.kind === 'walk'), db.logs.some((l) => l.petId === pet.id && l.kind === 'lump')), [pet, db.logs]);
  const logKinds = filters.filter((f): f is LogKind => f !== 'key');
  const onlyKey = filters.length === 1 && filters[0] === 'key';
  const years = groupByYear(shown.slice(0, limit));
  const pick = (f: TimelineFilter) => {
    setFilters((cur) => toggleFilter(cur, f));
    setLimit(PAGE);
  };

  return (
    <ViewModal
      title={`${pet.name}의 타임라인`}
      onClose={onClose}
      overlay={view && <PhotoViewer photos={view.photos} start={view.start} caption={view.caption} onClose={() => setView(null)} />}
    >
      <Card style={{ borderLeftWidth: 4, borderLeftColor: color.primary }}>
        <View style={s.row}>
          <Pressable disabled={!pet.photo} onPress={() => pet.photo && setView({ photos: [pet.photo], start: 0, caption: pet.name })} accessibilityRole={pet.photo ? 'button' : undefined} accessibilityLabel={pet.photo ? `${pet.name} 사진 크게 보기` : undefined}>
            <PetAvatar pet={pet} size={48} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{pet.name}</Text>
            <Text style={s.sub}>{[ageText(pet.birthDate), `기록된 순간 ${all.length}개`].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        {!pet.birthDate && <Text style={s.hint}>홈 → 정보 수정에서 생일을 적으면 생일과 생애 단계도 함께 보여요.</Text>}
      </Card>

      <Card>
        <Text style={[s.title, { marginBottom: 8 }]}>골라 보기</Text>
        <ChipRow>
          {chips.map((f) => (
            <Chip key={f} label={filterLabel(f, pet.species)} selected={filters.includes(f)} onPress={() => pick(f)} />
          ))}
        </ChipRow>
        <Text style={[s.hint, { marginTop: 8 }]}>
          {onlyKey ? '배변·구토 같은 기록만 모아 보려면 칩을 눌러요. 여러 개 같이 골라도 돼요.' : '칩을 한 번 더 누르면 빠져요. 다 빼면 중요한 날로 돌아가요.'}
        </Text>
      </Card>

      {logKinds.length > 0 && (
        <Card>
          {logKinds.map((k) => (
            <View key={`st-${k}`} style={{ marginTop: 2, marginBottom: 4 }}>
              <Text style={{ color: color.text, fontWeight: '700' }}>{filterLabel(k)}</Text>
              <Text style={s.sub}>{kindStatsLine(kindStats(pet.id, db.logs, k))}</Text>
            </View>
          ))}
        </Card>
      )}

      {filters.includes('key') && memories.length > 0 && (
        <Card style={{ backgroundColor: color.highlight }}>
          <Text style={s.title}>📅 지난해 오늘</Text>
          {memories.map((m) => (
            <MomentRow key={`otd-${m.moment.key}`} m={m.moment} lead={`${m.yearsAgo}년 전`} onPhoto={open} />
          ))}
        </Card>
      )}

      {shown.length === 0 ? (
        onlyKey ? (
          <Card>
            <Text style={s.title}>아직 보여 줄 순간이 없어요.</Text>
            <Text style={[s.sub, { marginTop: 6, lineHeight: 20 }]}>생일, 접종, 체중, 생활일지 사진을 적으면 여기에 시간순으로 모여요.</Text>
          </Card>
        ) : (
          <Card>
            <Text style={s.title}>고른 종류의 기록이 아직 없어요.</Text>
            <Text style={[s.sub, { marginTop: 6, lineHeight: 20 }]}>생활일지에서 기록하면 여기에 날짜별로 모여요.</Text>
          </Card>
        )
      ) : (
        years.map((y) => (
          <View key={y.year}>
            <Text style={[s.title, { marginTop: 8, marginBottom: 6, color: color.sub }]}>{y.year}년</Text>
            <Card>
              {y.moments.map((m, i) => (
                <View key={m.key} style={i > 0 ? { borderTopWidth: 1, borderTopColor: color.divider, marginTop: 10, paddingTop: 10 } : undefined}>
                  <MomentRow m={m} lead={m.time ? `${dayLabel(m.date)} ${m.time}` : dayLabel(m.date)} onPhoto={open} />
                </View>
              ))}
            </Card>
          </View>
        ))
      )}

      {shown.length > limit && (
        <Pressable onPress={() => setLimit((n) => n + PAGE)} accessibilityRole="button" style={{ alignItems: 'center', padding: 12 }}>
          <Text style={{ color: color.primary, fontWeight: '700' }}>더 보기 ({shown.length - limit}개 남음)</Text>
        </Pressable>
      )}
    </ViewModal>
  );
}

function MomentRow({ m, lead, onPhoto }: { m: Moment; lead: string; onPhoto: (m: Moment, start: number) => void }) {
  const shown = m.photos?.slice(0, MAX_PHOTOS_PER_DAY) ?? [];
  const rest = (m.photos?.length ?? 0) - shown.length;
  return (
    <View style={{ marginTop: 4 }}>
      <Pressable disabled={!shown.length} onPress={() => onPhoto(m, 0)} style={[s.row, { alignItems: 'flex-start' }]} accessibilityRole={shown.length ? 'button' : undefined}>
        <Text style={{ fontSize: 18 }}>{m.icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ color: m.alert ? color.danger : color.text, fontWeight: '700' }}>{m.title}</Text>
          <Text style={s.sub}>{[lead, m.sub].filter(Boolean).join(' · ')}</Text>
        </View>
      </Pressable>
      {shown.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, marginLeft: 28 }}>
          {shown.map((p, i) => (
            <Pressable key={`${m.key}-${i}`} onPress={() => onPhoto(m, i)} accessibilityRole="button" accessibilityLabel={`사진 ${i + 1} 크게 보기`}>
              <PhotoImage uri={p} style={{ width: 72, height: 72, borderRadius: 10 }} />
              {i === shown.length - 1 && rest > 0 && (
                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontWeight: '700' }}>+{rest}</Text>
                </View>
              )}
            </Pressable>
          ))}
        </View>
      )}
      {shown.length > 0 && <Text style={[s.hint, { marginLeft: 28, marginTop: 4 }]}>사진을 누르면 크게 보여요</Text>}
    </View>
  );
}
