import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { toDateKey } from '@daro/app-core';
import type { DayScore, Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import {
  countText,
  DAY_COLORS,
  DAY_SCORE_NOTE,
  DAY_SCORE_SHORT,
  DAY_SCORE_TEXT,
  DAY_SCORE_URGENT_CAT,
  dayScoreUrgentLines,
  DAY_SCORES,
  dayScoreIds,
  dayScoreLabel,
  dayScoreLog,
  dayScoreMap,
  favoriteHint,
  monthCount,
  monthWeeks,
  moveMonth,
} from '../logic/dayScore.ts';
import { color, isDark } from '../theme.ts';
import { Card, s } from './common.tsx';

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const TONE = DAY_COLORS[isDark ? 'dark' : 'light'];

/** 생활일지: 고른 날 하루를 1~5점으로 (한 번 누르면 저장, 다시 누르면 바뀜) */
export function DayScoreCard({ pet, date }: { pet: Pet; date: string }) {
  const { db, upsert, remove } = useAppData();
  const [guide, setGuide] = useState(false);
  const now = dayScoreMap(db.logs, pet.id).get(date)?.dayScore;
  const isToday = date === toDateKey(new Date());
  const pick = (n: DayScore) => void upsert('logs', dayScoreLog(db.logs, pet.id, date, n));
  const clear = async () => {
    for (const id of dayScoreIds(db.logs, pet.id, date)) await remove('logs', id);
  };

  return (
    <Card>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={[s.title, { flex: 1 }]}>{isToday ? '오늘' : '이날'} {pet.name}의 하루는 어땠어요?</Text>
        <Pressable onPress={() => setGuide((v) => !v)} hitSlop={10} accessibilityRole="button" accessibilityState={{ expanded: guide }} accessibilityLabel="점수 기준 보기">
          <Text style={{ color: color.primary, fontWeight: '700', fontSize: 13 }}>{guide ? '기준 닫기' : '기준 보기'}</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }} accessibilityRole="radiogroup">
        {DAY_SCORES.map((n) => {
          const on = now === n;
          return (
            <Pressable
              key={n}
              onPress={() => pick(n)}
              style={{ flex: 1, minHeight: 56, borderRadius: 12, borderWidth: 2, borderColor: on ? color.text : color.line, backgroundColor: on ? TONE[n].bg : color.card, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 2 }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${dayScoreLabel(n)}. ${DAY_SCORE_TEXT[n]}`}
            >
              <Text style={{ fontSize: 18, fontWeight: '800', color: on ? TONE[n].fg : color.text }}>{on ? `✓${n}` : n}</Text>
              <Text style={{ fontSize: 13, textAlign: 'center', color: on ? TONE[n].fg : color.sub }}>{DAY_SCORE_SHORT[n]}</Text>
            </Pressable>
          );
        })}
      </View>
      {now !== undefined && (
        <View style={[s.row, { marginTop: 8, alignItems: 'flex-start' }]}>
          <Text style={{ flex: 1, color: color.text, fontSize: 14, lineHeight: 20 }}>{DAY_SCORE_TEXT[now]}</Text>
          <Pressable onPress={() => void clear()} hitSlop={10} accessibilityRole="button" accessibilityLabel="이날 점수 지우기">
            <Text style={{ color: color.sub, fontSize: 13, lineHeight: 20 }}>지우기</Text>
          </Pressable>
        </View>
      )}
      {dayScoreUrgentLines(pet.species, now).map((t) => (
        <Text key={t} style={[s.hint, { color: color.text }]}>
          🏥 {t}
        </Text>
      ))}
      {guide && (
        <View style={{ marginTop: 10, gap: 8 }}>
          <Text style={s.hint}>다른 아이가 아니라 {pet.name}의 평소와 비교해 골라 주세요.</Text>
          {[...DAY_SCORES].reverse().map((n) => (
            <View key={n} style={[s.row, { alignItems: 'flex-start' }]}>
              <Badge n={n} />
              <Text style={{ flex: 1, color: color.text, fontSize: 14, lineHeight: 20 }}>{DAY_SCORE_TEXT[n]}</Text>
            </View>
          ))}
          <Text style={s.hint}>{favoriteHint(pet.species)}</Text>
          {pet.species === 'cat' && <Text style={s.hint}>{DAY_SCORE_URGENT_CAT}</Text>}
          <Text style={s.hint}>{DAY_SCORE_NOTE}</Text>
        </View>
      )}
    </Card>
  );
}

function Badge({ n }: { n: DayScore }) {
  return (
    <View style={{ minWidth: 34, borderRadius: 8, paddingHorizontal: 4, paddingVertical: 1, backgroundColor: TONE[n].bg, alignItems: 'center' }}>
      <Text style={{ fontSize: 13, fontWeight: '800', color: TONE[n].fg }}>{n}점</Text>
    </View>
  );
}

/** 생활일지 날짜 칸 아래 달력: 날을 누르면 그날로 옮겨 가고, 매긴 날은 색과 숫자로 보임 */
export function DayScoreCalendar({ pet, date, onPick }: { pet: Pet; date: string; onPick: (date: string) => void }) {
  const { db } = useAppData();
  const today = toDateKey(new Date());
  const [ym, setYm] = useState(date.slice(0, 7));
  // ◀ ▶ 로 다른 달의 날로 넘어가면 달력도 따라감
  useEffect(() => setYm(date.slice(0, 7)), [date]);
  const scores = dayScoreMap(db.logs, pet.id);
  const [y, m] = ym.split('-').map(Number);
  const last = ym >= today.slice(0, 7);
  const count = monthCount(scores, ym);
  const prev = monthCount(scores, moveMonth(ym, -1));
  const arrow = (label: string, text: string, go: number, off = false) => (
    <Pressable onPress={() => setYm(moveMonth(ym, go))} disabled={off} hitSlop={12} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }}>
      <Text style={{ fontSize: 18, color: off ? color.line : color.sub }}>{text}</Text>
    </Pressable>
  );

  return (
    <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: color.divider, paddingTop: 12 }}>
      <View style={[s.row, { justifyContent: 'center', gap: 20 }]}>
        {arrow('이전 달', '◀', -1)}
        <Text style={s.title}>{y}년 {m}월</Text>
        {arrow('다음 달', '▶', 1, last)}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        {WEEK.map((w) => (
          <Text key={w} style={{ flex: 1, textAlign: 'center', fontSize: 13, color: color.sub }}>{w}</Text>
        ))}
      </View>
      {monthWeeks(ym).map((week, i) => (
        <View key={i} style={{ flexDirection: 'row' }}>
          {week.map((k, j) => {
            if (!k) return <View key={j} style={{ flex: 1 }} />;
            const n = scores.get(k)?.dayScore;
            const on = k === date;
            const future = k > today;
            return (
              <Pressable
                key={k}
                onPress={() => onPick(k)}
                disabled={future}
                style={{ flex: 1, minHeight: 50, margin: 1, borderRadius: 10, borderWidth: 2, borderColor: on ? color.primary : 'transparent', alignItems: 'center', justifyContent: 'center', gap: 2, opacity: future ? 0.4 : 1 }}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: future }}
                accessibilityLabel={`${m}월 ${Number(k.slice(8))}일${k === today ? ' 오늘' : ''}, ${n ? dayScoreLabel(n) : '안 매긴 날'}`}
              >
                <Text style={{ fontSize: 13, color: k === today ? color.primary : color.text, fontWeight: k === today ? '800' : '500' }}>{Number(k.slice(8))}</Text>
                {n ? <Badge n={n} /> : <Text style={{ fontSize: 13, color: color.sub }}>·</Text>}
              </Pressable>
            );
          })}
        </View>
      ))}
      <Text style={[s.sub, { marginTop: 8, textAlign: 'center' }]}>{count.scored ? `${m}월 ${countText(count)}` : `${m}월에는 아직 매긴 날이 없어요`}</Text>
      {prev.scored > 0 && <Text style={[s.sub, { textAlign: 'center' }]}>지난달 {countText(prev)}</Text>}
      <Text style={[s.hint, { textAlign: 'center' }]}>1점 많이 힘듦 ~ 5점 아주 좋음 · 점(·)은 안 매긴 날</Text>
    </View>
  );
}
