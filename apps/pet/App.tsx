import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { canExitDirectly, DialogProvider, FamilySyncProvider, TestBuildRibbon, ThemeProvider, UpdateGate, useDialog, useFamilyOptional, useOnline, useShellBackButton, WebShell } from '@daro/app-core';
import { AppDataProvider, useAppData } from './src/state/AppData.tsx';
import { HomeScreen, type QuickRequest } from './src/screens/HomeScreen.tsx';
import { isOneTapKind, quickFromSearch, searchWithoutQuick } from './src/logic/quickLog.ts';
import { takeReturnToSettings } from './src/theme.ts';
import { useOpenCount } from './src/components/backStack.ts';
import { useBrowserBack } from './src/components/browserBack.ts';
import { HealthScreen } from './src/screens/HealthScreen.tsx';
import { WeightScreen } from './src/screens/WeightScreen.tsx';
import { LogScreen } from './src/screens/LogScreen.tsx';
import { ScheduleScreen } from './src/screens/ScheduleScreen.tsx';
import { PetForm } from './src/screens/PetForm.tsx';
import { SettingsScreen } from './src/screens/SettingsScreen.tsx';
import { color, isDark } from './src/theme.ts';
import { closeAll } from './src/components/backStack.ts';
import { TabIcon, type TabIconName } from './src/components/TabIcon.tsx';

type Tab = 'home' | 'health' | 'weight' | 'log' | 'schedule' | 'settings';
const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'home', label: '홈', icon: '🏠' },
  { key: 'health', label: '건강수첩', icon: '🩺' },
  { key: 'weight', label: '체중', icon: '⚖️' },
  { key: 'log', label: '생활일지', icon: '📔' },
  { key: 'schedule', label: '일정', icon: '🔔' },
];
// 설정은 아래 탭에서 빼고 홈 화면 오른쪽 위 ⚙️ 버튼으로 (탭 5개: 글자를 더 크게)
/**
 * 홈 화면 위젯·바로가기 (F9): 앱이 ?quick=meal 주소로 열리거나, 열려 있을 때 window.__daroQuick('meal') 로 부탁
 * 처음 주소의 quick 은 읽자마자 지움 (새로 고침해도 다시 기록되지 않게)
 */
let quickSeq = 0;
function takeStartQuick(): QuickRequest | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const kind = quickFromSearch(window.location.search);
  if (!kind) return null;
  try {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${searchWithoutQuick(window.location.search)}${window.location.hash}`);
  } catch {
    // 주소를 못 바꿔도 1분 안 중복은 막힘
  }
  return { kind, n: ++quickSeq };
}


function Main() {
  const { ready, db, saveError } = useAppData();
  // 폰 아래쪽 버튼·제스처 영역만큼 탭 바를 올림
  const insets = useSafeAreaInsets();
  // 화면 모드를 바꾸느라 새로고침했으면 설정 화면 그대로 (2026-12 웹 점검 U6)
  const [tab, setTab] = useState<Tab>(() => (takeReturnToSettings() ? 'settings' : 'home'));
  const [addPet, setAddPet] = useState(false);
  const [quick, setQuick] = useState<QuickRequest | null>(takeStartQuick);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const w = window as unknown as { __daroQuick?: (k: unknown) => void };
    w.__daroQuick = (k) => {
      if (isOneTapKind(k)) setQuick({ kind: k, n: ++quickSeq });
    };
    return () => {
      delete w.__daroQuick;
    };
  }, []);
  // 기록하려면 홈 화면이 보여야 함 (열린 입력 창은 그대로 둠: 쓰던 내용이 사라지지 않게)
  useEffect(() => {
    if (!quick || !ready) return;
    if (db.pets.length > 0) setTab('home');
    else setQuick(null); // 반려동물이 없으면 버림 (나중에 등록할 때 엉뚱하게 기록되지 않게)
  }, [quick, ready, db.pets.length]);
  const hasPet = db.pets.length > 0;
  const onAddPet = () => setAddPet(true);
  // 등록 전에는 설정 외 탭은 홈으로 보임
  const current: Tab = hasPet || tab === 'settings' ? tab : 'home';

  // 폰 [뒤로]: 확인 창이면 취소, 아니면 열린 화면 다 닫고 홈으로, 이미 홈이면 종료할지 물어봄
  const dialog = useDialog();
  useShellBackButton(async () => {
    // 확인 창이 떠 있으면 그것만 [취소]로 닫음
    if (dialog.isOpen()) {
      dialog.dismiss();
      return 'stay';
    }
    // 열린 화면(입력/수정·병원 요약·타임라인 등)은 전부 닫고 홈으로 (댈댈 요청: [뒤로] = 홈, 홈에서만 종료 확인)
    const closed = closeAll();
    if (closed || current !== 'home') {
      setTab('home');
      return 'stay';
    }
    const exit = await dialog.confirm({
      title: '다로펫을 종료할까요?',
      message: canExitDirectly() ? undefined : '[종료]를 누른 뒤 뒤로 버튼을 한 번 더 누르면 종료돼요.',
      confirmText: '종료',
      cancelText: '취소',
    });
    if (!exit) return 'stay';
    return canExitDirectly() ? 'exit' : 'exit-next';
  });

  // 웹 브라우저 [뒤로]: 열린 화면이 있거나 홈이 아니면 앱 안에서 닫고 홈으로 (앱 밖으로 나가지 않게)
  const openCount = useOpenCount();
  // 입력 창이 닫힌 직후 0.4초는 아래 화면 누름을 막음: [저장]을 빠르게 두 번 누르면
  // 두 번째 누름이 뒤 목록에 닿아 엉뚱한 기록의 수정 창이 열리던 문제 (2026-12 웹 점검 B4)
  const [shield, setShield] = useState(false);
  const prevOpen = useRef(openCount);
  useEffect(() => {
    const closed = openCount < prevOpen.current;
    prevOpen.current = openCount;
    if (!closed) return;
    setShield(true);
    const t = setTimeout(() => setShield(false), 400);
    return () => {
      clearTimeout(t);
      setShield(false);
    };
  }, [openCount]);
  useBrowserBack(openCount > 0 || current !== 'home', () => {
    if (dialog.isOpen()) {
      dialog.dismiss();
      return;
    }
    closeAll();
    setTab('home');
  });

  let body: React.ReactNode;
  if (!ready) body = <ActivityIndicator style={{ marginTop: 48 }} color={color.primary} />;
  else if (tab === 'settings') body = <SettingsScreen onBack={() => setTab('home')} />;
  else if (!hasPet || tab === 'home') body = <HomeScreen goTo={setTab} onSettings={() => setTab('settings')} quickRequest={hasPet ? quick : null} onQuickHandled={() => setQuick(null)} />;
  else if (tab === 'health') body = <HealthScreen onAddPet={onAddPet} />;
  else if (tab === 'weight') body = <WeightScreen onAddPet={onAddPet} />;
  else if (tab === 'log') body = <LogScreen onAddPet={onAddPet} />;
  else body = <ScheduleScreen onAddPet={onAddPet} />;

  return (
    <View style={{ flex: 1 }}>
      {/* 테스트 앱에서만 보임: 지금 확인 중인 업데이트 */}
      <TestBuildRibbon />
      <UpdateGate icon="🐾" forceMessage="안전한 반려동물 건강 기록 관리를 위해 최신 버전으로 업데이트가 필요해요." />
      {saveError && (
        <View style={s.warn} accessibilityRole="alert">
          <Text style={{ color: color.danger, fontSize: 13 }}>⚠ 기기에 저장하지 못했어요. 저장 공간을 확인해 주세요.</Text>
        </View>
      )}
      <OfflineNotice />
      <View style={{ flex: 1 }}>{body}</View>
      {/* 반려동물을 등록하기 전에는 홈 하나뿐이라 탭 바를 숨김 (설정은 홈의 ⚙️) */}
      {/* 탭 바 안의 current: 설정 화면이면 홈 탭을 켜 둠 (홈의 ⚙️로 들어오니 어디 있는지 알 수 있게 · 2026-12 웹 점검 D8) */}
      {ready && hasPet && ((current: Tab) => (
        <View style={[s.tabBar, { paddingBottom: Math.max(insets.bottom, Platform.OS === 'ios' ? 0 : 4) }]} accessibilityRole="tablist">
          {TABS.map((t) => (
            <Pressable
              key={t.key}
              style={s.tab}
              onPress={() => setTab(t.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: current === t.key }}
              accessibilityLabel={t.label}
            >
              {/* 이모지 대신 같은 굵기 선 아이콘 (D6, 폰마다 모양이 달라지지 않게) */}
              <TabIcon name={t.key as TabIconName} active={current === t.key} color={current === t.key ? color.primary : color.sub} />
              <Text style={[s.tabText, current === t.key && s.tabOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>
      ))(current === 'settings' ? 'home' : current)}
      {addPet && <PetForm onClose={() => setAddPet(false)} />}
      {shield && <View style={StyleSheet.absoluteFill} accessible={false} importantForAccessibility="no-hide-descendants" />}
    </View>
  );
}

/** 인터넷이 끊기면 위쪽에 한 줄 안내 (기록은 이 폰에 그대로 저장됨) */
function OfflineNotice() {
  const online = useOnline();
  const family = useFamilyOptional();
  if (online) return null;
  const inFamily = !!family?.status.family;
  return (
    <View style={s.offline} accessibilityRole="alert">
      <Text style={{ color: color.warn, fontSize: 13, fontWeight: '700' }}>📴 인터넷 연결이 없어요</Text>
      <Text style={{ color: color.sub, fontSize: 13, marginTop: 2, textAlign: 'center' }}>
        {inFamily ? '기록은 이 폰에 저장되고, 연결되면 가족과 자동으로 주고받아요.' : '기록은 이 폰에 그대로 저장돼요.'}
      </Text>
    </View>
  );
}

/** 가족 공유: 같은 가족끼리 기록 주고받기 */
function FamilySync({ children }: { children: React.ReactNode }) {
  const { syncSource } = useAppData();
  return (
    <FamilySyncProvider appSlug="pet" source={syncSource}>
      {children}
    </FamilySyncProvider>
  );
}

/**
 * 폰에 설치되는 앱 = 껍데기 (웹 화면을 여는 창)
 *  - 내용(화면·기능)은 웹에서 불러옴 → 웹만 배포하면 바로 반영
 *  - 껍데기 자체 업데이트(드묾)는 UpdateGate 가 안내
 */
function PetShell() {
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root} edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <ThemeProvider theme={color}>
          <UpdateGate icon="🐾" forceMessage="안전한 반려동물 건강 기록 관리를 위해 최신 앱으로 업데이트가 필요해요." />
          <WebShell />
        </ThemeProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** 웹 앱 = 실제 다로펫 화면 (껍데기 안에서, 또는 브라우저에서) */
function PetWebApp() {
  return (
    <SafeAreaProvider>
    {/* 위쪽(시계·배터리)과 좌우만 비움. 아래는 탭 바가 직접 비움 */}
    <SafeAreaView style={s.root} edges={['top', 'left', 'right']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <ThemeProvider theme={color}>
        <DialogProvider>
          <AppDataProvider>
            <FamilySync>
              <Main />
            </FamilySync>
          </AppDataProvider>
        </DialogProvider>
      </ThemeProvider>
    </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg, ...(Platform.OS === 'web' ? { height: '100%' as const } : null) },
  warn: { backgroundColor: color.dangerSoft, padding: 10, alignItems: 'center' },
  offline: { backgroundColor: color.warnSoft, paddingVertical: 8, paddingHorizontal: 12, alignItems: 'center' },
  tabBar: { flexDirection: 'row', borderTopWidth: 1, borderColor: color.line, backgroundColor: color.card },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  tabText: { fontSize: 13, color: color.sub, marginTop: 2 },
  tabOn: { color: color.primary, fontWeight: '700' },
});

export default Platform.OS === 'web' ? PetWebApp : PetShell;
