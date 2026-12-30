import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { formatDateTime, PrimaryButton, toDateKey, SyncNowChip } from '@daro/app-core';
import { useAppData, useCurrentPet } from '../state/AppData.tsx';
import { overallLevel, statusItems, statusTarget, todayTasks } from '../logic/dashboard.ts';
import { daySummary, recommendedWaterMl } from '../logic/logs.ts';
import { weightTrend } from '../logic/weight.ts';
import { todayAutoDoses } from '../logic/autoDose.ts';
import { petDisplayName } from '../logic/validate.ts';
import { ageText } from '../logic/age.ts';
import { LOG_EMOJI, LOG_LABEL, logEmoji, SCHEDULE_EMOJI, SEX_LABEL, SPECIES_LABEL } from '../labels.ts';
import type { LogKind } from '../types.ts';
import { Card, EmptyState, LevelBadge, levelColor, Screen, SectionTitle, s } from '../components/common.tsx';
import { PetAvatar, PetSwitcher } from '../components/PetSwitcher.tsx';
import { PetForm } from './PetForm.tsx';
import { LogEditor } from './LogEditor.tsx';
import { SoundListenScreen } from './SoundListen.tsx';
import { VetBriefScreen } from './VetBrief.tsx';
import { EmergencyCardScreen } from './EmergencyCard.tsx';
import { BreathScreen } from './BreathScreen.tsx';
import { LumpMapScreen } from './LumpMap.tsx';
import { breathDue } from '../logic/breath.ts';
import { HandoverScreen } from './Handover.tsx';
import { AiAskScreen, AiReportScreen } from './AiHelper.tsx';
import { TimelineScreen } from './Timeline.tsx';
import { buildTimeline, onThisDay, onThisDayLine } from '../logic/timeline.ts';
import { handoverOf, homeLine } from '../logic/handover.ts';
import { color } from '../theme.ts';
import { longPressDelete, noSelect, useQuickDelete } from '../components/useQuickDelete.ts';
import { useDoseActions } from '../components/useDoseActions.ts';
import { Check } from '../components/Check.tsx';
import { doseText, isDoseType } from '../logic/doses.ts';
import { isOneTapKind, quickText, type OneTapKind } from '../logic/quickLog.ts';
import { useOneTap } from '../components/useOneTap.ts';
import { quickKinds, walkDay } from '../logic/speciesView.ts';
import { dayProgress, progressLine, recordStreak } from '../logic/delight.ts';
import { ProgressRing } from '../components/ProgressRing.tsx';
import { SameAsYesterday } from '../components/SameAsYesterday.tsx';
import { PhotoImage } from '../components/PhotoImage.tsx';


/** 홈 화면 위젯·바로가기에서 온 원탭 기록 요청 (n = 같은 종류를 또 눌러도 새 요청으로) */
export interface QuickRequest {
  kind: OneTapKind;
  n: number;
}

export function HomeScreen({
  goTo,
  onSettings,
  quickRequest,
  onQuickHandled,
}: {
  goTo: (tab: 'schedule' | 'log' | 'weight' | 'health') => void;
  /** 오른쪽 위 ⚙️: 설정 화면 열기 */
  onSettings?: () => void;
  quickRequest?: QuickRequest | null;
  onQuickHandled?: () => void;
}) {
  const { db, loadSample } = useAppData();
  const dose = useDoseActions();
  const pet = useCurrentPet();
  const [petForm, setPetForm] = useState<'new' | 'edit' | null>(null);
  const [quick, setQuick] = useState<LogKind | null>(null);
  const [sheet, setSheet] = useState<'brief' | 'emergency' | 'handover' | 'timeline' | 'sound' | 'aiReport' | 'aiAsk' | 'breath' | 'lump' | null>(null);
  const quickDelete = useQuickDelete();
  const oneTap = useOneTap();
  // 위젯·바로가기에서 온 요청: 지금 보고 있는 반려동물로 바로 기록
  useEffect(() => {
    if (!quickRequest) return;
    onQuickHandled?.();
    if (pet) void oneTap.record(pet.id, quickRequest.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickRequest]);
  // 반려동물을 바꾸면 '기록했어요' 줄을 닫음 (다른 아이 화면에 남지 않게 · 2026-12 웹 점검 B5)
  const shownPet = useRef(pet?.id);
  useEffect(() => {
    if (shownPet.current === pet?.id) return;
    shownPet.current = pet?.id;
    oneTap.hide();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pet?.id]);
  const now = new Date();
  const today = toDateKey(now);

  const data = useMemo(() => {
    if (!pet) return null;
    const items = statusItems(db, pet.id, now);
    return {
      items,
      level: overallLevel(items),
      tasks: todayTasks(db.schedules, pet.id, now),
      sum: daySummary(db.logs, pet.id, today),
      weight: weightTrend(db.weights.filter((w) => w.petId === pet.id)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, pet, today]);

  if (!pet || !data) {
    return (
      <Screen>
        <View style={{ alignItems: 'flex-end' }}>
          <SettingsButton onPress={onSettings} />
        </View>
        <Card style={{ marginTop: 8, alignItems: 'center' }}>
          <Text style={{ fontSize: 48 }}>🐾</Text>
          <Text style={[s.title, { fontSize: 20, marginTop: 8 }]}>반려동물을 등록해 주세요</Text>
          <Text style={[s.hint, { textAlign: 'center' }]}>여러 마리를 등록하고 건강·체중·생활·일정을 한곳에서 관리해요.</Text>
          <Text style={[s.hint, { textAlign: 'center', color: color.primary, fontWeight: '700' }]}>
            👪 가족이 이미 다로펫을 쓰고 있다면 등록하지 말고{'\n'}오른쪽 위 ⚙️ 설정 → 가족 공유 → 초대 코드로 참여하기를 먼저 해 주세요
          </Text>
          <View style={{ alignSelf: 'stretch', marginTop: 16, gap: 8 }}>
            <PrimaryButton label="반려동물 등록하기" onPress={() => setPetForm('new')} />
            <Pressable onPress={loadSample} style={{ padding: 12, alignItems: 'center' }} accessibilityRole="button">
              <Text style={{ color: color.primary, fontWeight: '700' }}>샘플 데이터로 둘러보기 (강아지 초코 · 고양이 나비)</Text>
            </Pressable>
          </View>
        </Card>
        {petForm && <PetForm onClose={() => setPetForm(null)} />}
      </Screen>
    );
  }

  const { items, level, tasks, sum, weight } = data;
  const autoDoses = todayAutoDoses(db.logs, pet.id, today);
  const walks = pet.species === 'dog' ? walkDay(db.logs, pet.id, today) : null;
  const handover = handoverOf(pet);
  const care = handover ? homeLine(handover, db.logs, pet.id, today) : undefined;
  const water = recommendedWaterMl(weight.latest?.kg);
  const memory = onThisDayLine(onThisDay(buildTimeline(pet, db, now), now));
  // 오늘 기록 진행 고리 · 연속 기록 (D5: 기록하면 작은 칭찬이 돌아오게)
  const progress = dayProgress(db.logs, pet.id, pet.species, today);
  const streak = recordStreak(db.logs, pet.id, now);
  const cheer = progressLine(progress, streak);
  const info = [SPECIES_LABEL[pet.species], pet.breed, ageText(pet.birthDate), SEX_LABEL[pet.sex] + (pet.neutered ? '(중성화)' : '')]
    .filter(Boolean)
    .join(' · ');

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <PetSwitcher onAdd={() => setPetForm('new')} />
        </View>
        <SettingsButton onPress={onSettings} />
      </View>
      <SyncNowChip />

      {/* 프로필 */}
      <Card>
        {/* 사진이 있으면 크게 (D5 큰 사진 헤더). 없으면 예전처럼 동그란 얼굴 + 사진 넣기 안내 */}
        {pet.photo && (
          <Pressable onPress={() => setPetForm('edit')} accessibilityRole="button" accessibilityLabel={`${pet.name} 사진, 눌러서 정보 수정`}>
            <PhotoImage uri={pet.photo} style={heroStyle} resizeMode="cover" />
          </Pressable>
        )}
        <Pressable style={s.row} onPress={() => setPetForm('edit')} accessibilityRole="button" accessibilityLabel={`${pet.name} 정보 수정`}>
          {!pet.photo && <PetAvatar pet={pet} size={64} />}
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { fontSize: 22 }]}>{pet.name}</Text>
            <Text style={s.sub}>{info}</Text>
            {!pet.photo && <Text style={[s.sub, { color: color.primary, fontWeight: '700', marginTop: 2 }]}>📷 사진을 넣으면 여기에 크게 보여요</Text>}
          </View>
          <Text style={{ color: color.sub }}>수정 ›</Text>
        </Pressable>
        <View style={[s.row, { marginTop: 14, justifyContent: 'space-between' }]}>
          {/* 숫자를 누르면 그 기록 화면으로 바로 (예전엔 눌러도 반응 없음) */}
          <Stat label="체중" value={weight.latest ? `${weight.latest.kg}kg` : '-'} sub={weight.diff !== undefined ? `${weight.diff > 0 ? '▲' : weight.diff < 0 ? '▼' : ''}${Math.abs(weight.diff)}kg` : ''} onPress={() => goTo('weight')} />
          <Stat label="오늘 식사" value={`${sum.mealCount}회`} sub={sum.mealG ? `${sum.mealG}g` : ''} onPress={() => goTo('log')} />
          <Stat label="오늘 음수" value={`${sum.waterMl}ml`} sub={water ? `참고 ${water}ml` : ''} onPress={() => goTo('log')} />
          {/* 강아지: 오늘 산책 (고양이·기타는 예전 그대로 4칸) */}
          {walks && <Stat label="오늘 산책" value={`${walks.count}번`} sub={walks.min ? `${walks.min}분` : ''} onPress={() => goTo('log')} />}
          <Stat label="배변/구토" value={`${sum.poopCount}/${sum.vomitCount}`} sub="회" onPress={() => goTo('log')} />
        </View>
        {/* 오늘 기록 진행: 다 못 채워도 경고 없이 칭찬 위주. 누르면 생활일지 */}
        <Pressable
          onPress={() => goTo('log')}
          style={[s.row, { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: color.divider, gap: 12 }]}
          accessibilityRole="button"
          accessibilityLabel={`오늘 기록 ${progress.done.length}/${progress.total.length}. ${cheer}. 생활일지 보기`}
        >
          <ProgressRing done={progress.done.length} total={progress.total.length} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: color.text, fontWeight: '700', fontSize: 15, lineHeight: 21 }}>{cheer}</Text>
            <Text style={[s.sub, { marginTop: 2 }]}>
              오늘 기록 {progress.done.length}/{progress.total.length}
              {progress.done.length > 0 ? ` · ${progress.done.map((k) => LOG_LABEL[k]).join('·')} 남겼어요` : ''}
            </Text>
          </View>
        </Pressable>
        <Pressable onPress={() => setSheet('timeline')} style={{ marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: color.divider }} accessibilityRole="button" accessibilityLabel={`${pet.name}의 타임라인 보기`}>
          {memory && <Text style={{ color: color.text, fontWeight: '700', marginBottom: 2 }}>📅 {memory}</Text>}
          <Text style={{ color: color.primary, fontWeight: '700' }}>📖 {pet.name}의 타임라인 ›</Text>
        </Pressable>
      </Card>

      {/* 돌봄 인수인계 진행 중·예정이면 맡은 사람이 바로 보게 프로필 아래 한 줄 */}
      {care && (
        <Pressable onPress={() => setSheet('handover')} accessibilityRole="button" accessibilityLabel="돌봄 인수인계 보기">
          <Card style={{ borderLeftWidth: 4, borderLeftColor: color.primary, paddingVertical: 12 }}>
            <Text style={{ color: color.text, fontWeight: '700' }}>🧳 {care}</Text>
            <Text style={s.hint}>눌러서 체크리스트 보기 ›</Text>
          </Card>
        </Pressable>
      )}

      {/* 빠른 기록: 매일 쓰는 것이라 프로필 바로 아래 (예전엔 홈 맨 아래라 폰 첫 화면에 안 보였음)
          버튼 한 줄로 합침: 누르면 지금 시각으로 바로 기록(원탭), 길게 누르면 양·메모까지 적는 입력 창.
          원탭이 없는 구토는 누르면 입력 창. */}
      <SectionTitle title="빠른 기록" action={{ label: '생활일지 ›', onPress: () => goTo('log') }} />
      <View style={[s.row, { gap: 8 }]}>
        {quickKinds(pet.species).map((k) => {
          const oneTapKind = isOneTapKind(k) ? k : null;
          return (
            <Pressable
              key={k}
              onPress={() => (oneTapKind ? void oneTap.record(pet.id, oneTapKind) : setQuick(k))}
              onLongPress={() => setQuick(k)}
              delayLongPress={400}
              style={[quickStyle, noSelect]}
              accessibilityRole="button"
              accessibilityLabel={oneTapKind ? `${LOG_LABEL[k]} 바로 기록` : `${LOG_LABEL[k]} 기록`}
              accessibilityHint={oneTapKind ? '누르면 지금 시각으로 바로 저장, 길게 누르면 자세히 적기' : '기록 창을 열어요'}
            >
              <Text style={{ fontSize: 24 }}>{logEmoji(k, pet.species)}</Text>
              <Text style={{ color: color.text, fontWeight: '600', marginTop: 4 }}>{LOG_LABEL[k]}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[s.hint, { marginTop: 6 }]}>누르면 지금 시각으로 바로 기록 · 길게 누르면 양·메모까지 적기</Text>
      {oneTap.done && (
        <View style={[doneStyle, { marginTop: 8 }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Text style={{ flex: 1, color: color.text, fontSize: 13 }} numberOfLines={2}>
            {(() => {
              // 어느 아이 기록인지 이름도 함께 (같은 이름이 둘이면 번호로 구분된 이름)
              const who = db.pets.find((p) => p.id === oneTap.done!.log.petId);
              const name = who ? `${petDisplayName(db.pets, who)} ` : '';
              return oneTap.done!.again ? `방금 기록했어요 (${name}${quickText(oneTap.done!.log)})` : `기록했어요 · ${name}${quickText(oneTap.done!.log)}`;
            })()}
          </Text>
          {!oneTap.done.again && (
            <Pressable onPress={() => void oneTap.undo()} style={undoStyle} accessibilityRole="button" accessibilityLabel="방금 기록 되돌리기">
              <Text style={{ color: color.primary, fontWeight: '700', fontSize: 13 }}>되돌리기</Text>
            </Pressable>
          )}
        </View>
      )}
      {/* 어제랑 같게: 어제 밥·약 기록을 골라 오늘로 (펫을 바꾸면 열린 줄·되돌리기도 새로) */}
      <SameAsYesterday key={pet.id} pet={pet} />
      {/* 마음 신호: 기분·행동·표정 체크 + 소리 듣기 (폰 안에서만 계산, 참고 정보) */}
      <View style={[s.row, { gap: 8, marginTop: 8 }]}>
        <Pressable onPress={() => setQuick('mood')} style={sheetStyle} accessibilityRole="button" accessibilityLabel="오늘 기분과 행동 체크하기">
          <Text style={{ fontSize: 18 }}>{logEmoji('mood', pet.species)}</Text>
          <Text style={{ color: color.text, fontWeight: '600' }}>기분·행동 체크</Text>
        </Pressable>
        <Pressable onPress={() => setSheet('sound')} style={sheetStyle} accessibilityRole="button" accessibilityLabel="소리 듣기">
          <Text style={{ fontSize: 18 }}>{LOG_EMOJI.sound}</Text>
          <Text style={{ color: color.text, fontWeight: '600' }}>소리 듣기</Text>
        </Pressable>
      </View>
      {/* 자는 동안 숨 세기 (수면 호흡수): 위 두 버튼은 그대로 두고 아래 한 줄로 */}
      <Pressable onPress={() => setSheet('breath')} style={[sheetStyle, { flex: 0, marginTop: 8 }]} accessibilityRole="button" accessibilityLabel="자는 동안 숨 세기">
        <Text style={{ fontSize: 18 }}>{LOG_EMOJI.breath}</Text>
        <Text style={{ color: color.text, fontWeight: '600' }}>자는 동안 숨 세기</Text>
        {(() => {
          const due = breathDue(db.logs, pet);
          return due ? <Text numberOfLines={1} style={{ color: color.sub, fontSize: 13, flexShrink: 1 }}>· {due}</Text> : null;
        })()}
      </Pressable>

      {/* 오늘 할 일 */}
      <SectionTitle title="오늘 할 일" action={{ label: '전체 일정 ›', onPress: () => goTo('schedule') }} />
      <Card>
        {tasks.length === 0 && autoDoses.length === 0 ? (
          <Text style={s.sub}>오늘 예정된 일정이 없어요 🎉</Text>
        ) : (
          tasks.map((t) => {
            const missed = !t.done && toDateKey(new Date(t.dateTime)) < today;
            const last = dose.last(t);
            const medicineTodo = isDoseType(t.type) && !t.done;
            return (
              <Pressable
                key={t.id}
                style={[s.rowItem, noSelect]}
                onPress={() => void dose.toggle(t)}
                {...longPressDelete(() => void quickDelete('schedules', t.id, '일정', `'${t.title}' 일정과 알림을 삭제할까요?`))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: t.done }}
                accessibilityLabel={`${t.title} 완료 표시`}
              >
                <Check on={t.done} />
                <View style={{ flex: 1 }}>
                  <Text style={[s.title, t.done && { textDecorationLine: 'line-through', color: color.sub }]}>
                    {SCHEDULE_EMOJI[t.type]} {t.title}
                  </Text>
                  <Text style={[s.sub, missed && { color: color.danger }]}>
                    {missed ? '놓친 일정 · ' : ''}
                    {formatDateTime(t.dateTime)}
                  </Text>
                  {last && <Text style={s.sub}>{SCHEDULE_EMOJI[t.type]} 마지막 기록: {doseText(last)}</Text>}
                </View>
                {medicineTodo && (
                  <Pressable onPress={() => void dose.skip(t)} hitSlop={8} style={skipStyle} accessibilityRole="button" accessibilityLabel={`${t.title} 건너뜀`}>
                    <Text style={{ color: color.sub, fontSize: 13, fontWeight: '600' }}>건너뜀</Text>
                  </Pressable>
                )}
              </Pressable>
            );
          })
        )}
        {/* 오늘 자동으로 적힌 영양제: 못 준 날은 여기서 한 번에 지움 (예전: 생활일지 → 기록 → 삭제 → 확인 4번 · 2026-12 웹 점검 U3) */}
        {autoDoses.map((l) => (
          <View key={l.id} style={s.rowItem}>
            <Check on />
            <View style={{ flex: 1 }}>
              <Text style={s.title}>🌿 {l.medicine || '영양제'}</Text>
              <Text style={s.sub}>오늘 {l.time} 줬어요 · ⏰ 자동 기록</Text>
            </View>
            <Pressable
              onPress={() => void quickDelete('logs', l.id, '영양제 기록', `오늘 ${l.time} '${l.medicine || '영양제'}' 자동 기록을 지울까요? 못 준 날만 지워 주세요.`)}
              hitSlop={8}
              style={skipStyle}
              accessibilityRole="button"
              accessibilityLabel={`${l.medicine || '영양제'} 못 줬어요, 자동 기록 지우기`}
            >
              <Text style={{ color: color.sub, fontSize: 13, fontWeight: '600' }}>못 줬어요</Text>
            </Pressable>
          </View>
        ))}
      </Card>

      {/* 상태 */}
      <SectionTitle title={`${pet.name} 상태`} />
      <Card style={{ borderLeftWidth: 4, borderLeftColor: levelColor(level) }}>
        <View style={[s.row, { justifyContent: 'space-between', marginBottom: 6 }]}>
          <Text style={s.title}>종합</Text>
          <LevelBadge level={level} />
        </View>
        {/* 줄을 누르면 관련 화면으로 (검사→건강수첩, 접종→일정, 체중→체중, 생활→생활일지) */}
        {items.map((i) => (
          <Pressable
            key={i.key}
            onPress={() => (i.key === 'breath' ? setSheet('breath') : i.key === 'lump' ? setSheet('lump') : goTo(statusTarget(i.key)))}
            style={[s.row, { paddingVertical: 6 }]}
            accessibilityRole="button"
            accessibilityLabel={`${i.text}, 자세히 보기`}
          >
            <Text style={{ fontSize: 16 }}>{i.icon}</Text>
            <Text style={{ flex: 1, color: color.text, lineHeight: 20 }}>{i.text}</Text>
            {i.level !== 'ok' ? <LevelBadge level={i.level} /> : <Text style={{ color: color.sub }}>›</Text>}
          </Pressable>
        ))}
        <Text style={s.hint}>※ 기록 기반 참고 정보예요. 이상이 의심되면 수의사와 상담하세요.</Text>
      </Card>

      {/* AI 도우미: 한 주 리포트 · 기록 보고 답하기 (#52, 상태 아래로) */}
      <SectionTitle title="AI 도우미" />
      <View style={[s.row, { gap: 8, marginBottom: 12 }]}>
        <Pressable onPress={() => setSheet('aiReport')} style={sheetStyle} accessibilityRole="button" accessibilityLabel="AI 주간 리포트 보기">
          <Text style={{ fontSize: 20 }}>🤖</Text>
          <Text style={{ color: color.text, fontWeight: '700' }}>AI 주간 리포트</Text>
        </Pressable>
        <Pressable onPress={() => setSheet('aiAsk')} style={sheetStyle} accessibilityRole="button" accessibilityLabel="AI 에게 물어보기">
          <Text style={{ fontSize: 20 }}>💬</Text>
          <Text style={{ color: color.text, fontWeight: '700' }}>AI 에게 물어보기</Text>
        </Pressable>
      </View>

      {/* 가끔 쓰는 것은 아래 한 줄로 모음: 병원 갈 때 · 응급할 때 · 맡길 때 */}
      <SectionTitle title="필요할 때" />
      <View style={[s.row, { gap: 8, marginBottom: 12 }]}>
        <Pressable onPress={() => setSheet('brief')} style={shortcutStyle} accessibilityRole="button" accessibilityLabel="병원 갈 때 요약 보기">
          <Text style={{ fontSize: 22 }}>🏥</Text>
          <Text style={shortcutText}>병원 요약</Text>
        </Pressable>
        <Pressable onPress={() => setSheet('emergency')} style={shortcutStyle} accessibilityRole="button" accessibilityLabel="응급 카드 보기">
          <Text style={{ fontSize: 22 }}>🚑</Text>
          <Text style={shortcutText}>응급 카드</Text>
        </Pressable>
        <Pressable onPress={() => setSheet('handover')} style={shortcutStyle} accessibilityRole="button" accessibilityLabel={care ? '돌봄 인수인계 보기' : '돌봄 인수인계 만들기'}>
          <Text style={{ fontSize: 22 }}>🧳</Text>
          <Text style={shortcutText}>돌봄 인수인계</Text>
        </Pressable>
      </View>

      {petForm && <PetForm initial={petForm === 'edit' ? pet : undefined} onClose={() => setPetForm(null)} />}
      {sheet === 'brief' && <VetBriefScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'emergency' && <EmergencyCardScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'handover' && <HandoverScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'timeline' && <TimelineScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'sound' && <SoundListenScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'breath' && <BreathScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'lump' && <LumpMapScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'aiReport' && <AiReportScreen pet={pet} onClose={() => setSheet(null)} />}
      {sheet === 'aiAsk' && <AiAskScreen pet={pet} onClose={() => setSheet(null)} />}
      {quick && <LogEditor petId={pet.id} kind={quick} date={today} onClose={() => setQuick(null)} />}
    </Screen>
  );
}

const heroStyle = { width: '100%' as const, height: 180, borderRadius: 12, marginBottom: 12 };
const sheetStyle = { flex: 1, flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'center' as const, gap: 6, backgroundColor: color.card, borderRadius: 14, paddingVertical: 12 };
const skipStyle = { borderWidth: 1, borderColor: color.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 };
const doneStyle = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, backgroundColor: color.card, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 8 };
const undoStyle = { paddingHorizontal: 10, paddingVertical: 6 };
const quickStyle = { flex: 1, backgroundColor: color.card, borderRadius: 14, paddingVertical: 14, alignItems: 'center' as const };
const shortcutStyle = { flex: 1, alignItems: 'center' as const, gap: 4, backgroundColor: color.card, borderRadius: 14, paddingVertical: 12 };
const shortcutText = { color: color.text, fontWeight: '700' as const, fontSize: 13 };

/** 홈 오른쪽 위 설정 버튼 (아래 탭에서 옮겨 옴) */
function SettingsButton({ onPress }: { onPress?: () => void }) {
  if (!onPress) return null;
  return (
    <Pressable
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 22, borderWidth: 1, borderColor: color.line, backgroundColor: color.card }}
      accessibilityRole="button"
      accessibilityLabel="설정"
    >
      <Text style={{ fontSize: 16 }}>⚙️</Text>
      <Text style={{ color: color.text, fontWeight: '700', fontSize: 13 }}>설정</Text>
    </Pressable>
  );
}

function Stat({ label, value, sub, onPress }: { label: string; value: string; sub?: string; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ alignItems: 'center', flex: 1 }} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${label} ${value}`}>
      <Text style={{ fontSize: 13, color: color.sub }}>{label}</Text>
      <Text style={{ fontSize: 16, fontWeight: '800', color: color.text, marginTop: 2 }}>{value}</Text>
      {!!sub && <Text style={{ fontSize: 13, color: color.sub }}>{sub}</Text>}
    </Pressable>
  );
}

// 체크 동그라미는 공용으로 옮김 (다른 화면들이 여기서 가져다 쓰던 것도 그대로 동작)
export { Check };

export { EmptyState };
