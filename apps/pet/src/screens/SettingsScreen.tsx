import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { AppInfoAndAdmin, FamilyPanel, notificationsSupported, SelectChips } from '@daro/app-core';
import { useAppData, useCurrentPet } from '../state/AppData.tsx';
import { movePet, sortPets } from '../logic/petOrder.ts';
import { petDisplayName } from '../logic/validate.ts';
import { PetAvatar } from '../components/PetSwitcher.tsx';
import type { Pet } from '../types.ts';
import { Card, Screen, SectionTitle, s } from '../components/common.tsx';
import { BackupCard } from './BackupCard.tsx';
import { color, readThemeMode, saveThemeMode, type ThemeMode } from '../theme.ts';
import { SUMMARY_HOURS, type NotifyMode } from '../logic/reminders.ts';
import { EVENING_HOURS, eveningStatus } from '../logic/eveningNudge.ts';

/**
 * 설정
 *  - 일반 사용자: 기록 보관 안내, 백업, 가족 공유, 앱 정보
 *  - 나(관리자): 앱 정보의 '버전'을 7번 누르면 맨 아래에 관리자 영역이 나타남
 *    (테스트 앱에서는 처음부터 보임)
 */
export function SettingsScreen({ onBack }: { onBack?: () => void }) {
  const { db, notify, setNotify } = useAppData();
  const current = useCurrentPet();
  return (
    <Screen>
      {onBack && (
        <View style={[s.row, { marginBottom: 8 }]}>
          <Pressable onPress={onBack} style={{ paddingVertical: 6, paddingRight: 12 }} accessibilityRole="button" accessibilityLabel="홈으로">
            <Text style={{ color: color.primary, fontWeight: '700', fontSize: 15 }}>‹ 홈</Text>
          </Pressable>
          <Text style={[s.title, { fontSize: 20 }]}>⚙️ 설정</Text>
        </View>
      )}
      <SectionTitle title="내 기록" />
      <Card>
        <Text style={s.title}>반려동물 {db.pets.length}마리</Text>
        <Text style={[s.hint, { marginTop: 6 }]}>
          기록은 이 폰에 저장돼요. 가족 공유를 켜면 가족과 같은 기록을 함께 보고, 앱을 지워도 다시 로그인하면 돌아와요. 기록에 넣은 사진도 가족 폰에서 함께 볼 수 있어요.
        </Text>
        {db.pets.length >= 2 && <PetOrderList />}
      </Card>
      <SectionTitle title="일정 알림" />
      <Card>
        <SelectChips<NotifyMode>
          options={[
            { value: 'each', label: '🔔 일정마다' },
            { value: 'summary', label: '📋 하루 한 번 요약' },
          ]}
          value={notify.mode}
          onChange={(mode) => void setNotify({ ...notify, mode })}
        />
        {notify.mode === 'summary' && (
          <View style={{ marginTop: 10 }}>
            <Text style={[s.sub, { marginBottom: 6 }]}>요약 받을 시각</Text>
            <SelectChips<number>
              options={SUMMARY_HOURS.map((h) => ({ value: h, label: h < 12 ? `오전 ${h}시` : `오후 ${h - 12}시` }))}
              value={notify.summaryHour}
              onChange={(summaryHour) => void setNotify({ ...notify, summaryHour })}
            />
          </View>
        )}
        <Text style={[s.hint, { marginTop: 6 }]}>
          {notify.mode === 'summary'
            ? '매일 정한 시각에 그날 일정을 한 번에 알려 줘요. 일정마다 울리던 알림은 꺼져요. 약·영양제처럼 시간을 꼭 맞춰야 하면 일정마다를 권해요.'
            : '일정마다 정한 시각에 알려 줘요. 똑같은 일정이 두 번 들어가 있어도 알림은 한 번만 울려요.'}
          {' '}이 폰에만 적용돼요.
        </Text>
      </Card>
      <EveningCard />
      <SectionTitle title="화면 모드" />
      <Card>
        <SelectChips<ThemeMode>
          options={[
            { value: 'system', label: '📱 폰 설정대로' },
            { value: 'light', label: '☀️ 밝게' },
            { value: 'dark', label: '🌙 어둡게' },
          ]}
          value={readThemeMode()}
          onChange={(v) => {
            if (v !== readThemeMode()) saveThemeMode(v);
          }}
        />
        <Text style={[s.hint, { marginTop: 6 }]}>
          고르면 화면이 한 번 새로 열리며 바로 바뀌어요. 기록은 그대로예요. 밤에는 '어둡게'가 눈이 덜 부셔요.
        </Text>
      </Card>
      {/* 예시 이름: 지금 보고 있는 반려동물 → 첫 반려동물 → (없으면) 공용 기본값 */}
      {/* 자주 쓰는 가족 공유를 위로, 가끔 쓰는 백업은 아래로 (2026-12 웹 점검 U8) */}
      <FamilyPanel examplePet={current?.name ?? db.pets[0]?.name} />
      <BackupCard />
      <AppInfoAndAdmin />
    </Screen>
  );
}

/** 저녁 기록 알림: 켜기·끄기 + 시각. 기본 꺼짐, 이 폰에만 */
function EveningCard() {
  const { db, evening, setEvening, testEvening } = useAppData();
  // 켰는데 폰이 알림을 막아 둔 경우
  const [blocked, setBlocked] = React.useState(false);
  const [test, setTest] = React.useState<'' | 'wait' | 'sent' | 'fail'>('');
  const runTest = async () => {
    if (test === 'wait') return;
    setTest('wait');
    setTest((await testEvening()) ? 'sent' : 'fail');
  };
  const status = eveningStatus(evening, db.pets, db.logs, db.weights, new Date());
  const change = async (next: typeof evening) => {
    const allowed = await setEvening(next);
    setBlocked(next.on && notificationsSupported && !allowed);
  };
  return (
    <>
      <SectionTitle title="저녁 기록 알림" />
      <Card>
        <SelectChips<'off' | 'on'>
          options={[
            { value: 'off', label: '끄기' },
            { value: 'on', label: '🌙 켜기' },
          ]}
          value={evening.on ? 'on' : 'off'}
          onChange={(v) => void change({ ...evening, on: v === 'on' })}
        />
        {evening.on && (
          <View style={{ marginTop: 10 }}>
            <Text style={[s.sub, { marginBottom: 6 }]}>알림 받을 시각</Text>
            <SelectChips<number>
              options={EVENING_HOURS.map((h) => ({ value: h, label: `오후 ${h - 12}시` }))}
              value={evening.hour}
              onChange={(hour) => void change({ ...evening, hour })}
            />
          </View>
        )}
        {!!status && <Text style={{ color: color.text, fontWeight: '700', marginTop: 10, lineHeight: 20 }}>🔔 {status}</Text>}
        {evening.on && notificationsSupported && (
          <>
            <Pressable onPress={() => void runTest()} style={{ alignSelf: 'flex-start', marginTop: 10, borderWidth: 1, borderColor: color.line, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 }} accessibilityRole="button" accessibilityLabel="시험 알림 보내기, 5초 뒤에 와요">
              <Text style={{ color: color.primary, fontWeight: '700' }}>시험 알림 보내기 (5초 뒤)</Text>
            </Pressable>
            {test === 'sent' && <Text style={s.hint}>보냈어요. 5초 뒤에 알림이 와야 해요. 안 오면 폰 설정 → 애플리케이션 → 다로펫 → 알림이 켜져 있는지 봐 주세요.</Text>}
            {test === 'fail' && <Text style={[s.hint, { color: color.danger }]}>⚠️ 알림을 걸지 못했어요. 폰 설정 → 애플리케이션 → 다로펫 → 알림을 켜 주세요.</Text>}
            <Text style={s.hint}>안드로이드 폰은 배터리를 아끼느라 1시간쯤 늦게 울리기도 해요. 제시간에 받으려면 폰 설정 → 애플리케이션 → 다로펫 → '알람 및 리마인더'를 허용해 주세요.</Text>
          </>
        )}
        <Text style={[s.hint, { marginTop: 6 }]}>
          {evening.on
            ? '그날 직접 남긴 기록이 없는 아이가 있을 때만 하루 한 번 알려 줘요. 가족이 다른 폰에서 적은 기록은 이 폰에서 앱을 한 번 열어야 알 수 있어요. 앱을 일주일 넘게 안 열면 알림도 쉬어요.'
            : '켜면 저녁에 하루 한 번 오늘 어땠는지 물어봐요. 그날 이미 기록했으면 울리지 않아요.'}
          {' '}이 폰에만 적용돼요.
        </Text>
        {blocked && <Text style={[s.hint, { color: color.danger }]}>⚠️ 폰에서 다로펫 알림이 꺼져 있어요. 폰 설정 → 애플리케이션 → 다로펫 → 알림을 켜 주세요.</Text>}
        {evening.on && !notificationsSupported && <Text style={[s.hint, { color: color.warn }]}>※ 인터넷 브라우저에서는 알림이 울리지 않아요. 폰에 설치한 다로펫 앱에서 켜 주세요.</Text>}
      </Card>
    </>
  );
}

/** 반려동물 보여 줄 순서: ▲▼ 로 한 칸씩, 1번이 위쪽 칩 맨 앞 (가족 폰도 같은 순서) */
function PetOrderList() {
  const { db, upsert } = useAppData();
  const [busy, setBusy] = React.useState(false);
  const pets = sortPets(db.pets);
  const move = async (p: Pet, to: -1 | 1) => {
    if (busy) return;
    setBusy(true);
    try {
      for (const changed of movePet(db.pets, p.id, to)) await upsert('pets', changed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={s.title}>보여 줄 순서</Text>
      <Text style={[s.hint, { marginTop: 2, marginBottom: 6 }]}>앱을 열면 1번 아이가 먼저 나오고, 홈 위쪽 칩도 이 순서예요. 가족 폰도 같은 순서로 보여요.</Text>
      {pets.map((p, i) => {
        const label = petDisplayName(db.pets, p);
        return (
          <View key={p.id} style={[s.row, { paddingVertical: 6, gap: 8 }]}>
            <Text style={{ width: 20, color: color.sub, fontWeight: '700' }}>{i + 1}</Text>
            <PetAvatar pet={p} size={28} />
            <Text style={{ flex: 1, color: color.text, fontWeight: '700' }} numberOfLines={1}>{label}</Text>
            <OrderButton label="▲" disabled={busy || i === 0} onPress={() => void move(p, -1)} a11y={`${label} 앞으로`} />
            <OrderButton label="▼" disabled={busy || i === pets.length - 1} onPress={() => void move(p, 1)} a11y={`${label} 뒤로`} />
          </View>
        );
      })}
    </View>
  );
}

function OrderButton({ label, disabled, onPress, a11y }: { label: string; disabled: boolean; onPress: () => void; a11y: string }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      style={{ width: 40, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: color.line, opacity: disabled ? 0.35 : 1 }}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
    >
      <Text style={{ color: color.text, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}
