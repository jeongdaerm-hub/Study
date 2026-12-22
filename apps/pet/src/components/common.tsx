import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { DialogHost, Label, PrimaryButton } from '@daro/app-core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color } from '../theme.ts';
import type { Level } from '../logic/logs.ts';
import { useBackClose } from './backStack.ts';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function SectionTitle({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.section}>{title}</Text>
      {action && (
        <Pressable onPress={action.onPress} hitSlop={8} accessibilityRole="button">
          <Text style={s.sectionAction}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function EmptyState({ icon, text }: { icon: string; text: string }) {
  return (
    <View style={s.empty}>
      <Text style={{ fontSize: 36 }}>{icon}</Text>
      <Text style={s.emptyText}>{text}</Text>
    </View>
  );
}

/** 상태 배지: 색 + 아이콘 + 글자 (색만으로 구분하지 않음) */
const LEVEL = {
  ok: { label: '양호', icon: '●', fg: color.ok, bg: color.okSoft },
  watch: { label: '관찰', icon: '▲', fg: color.warn, bg: color.warnSoft },
  vet: { label: '병원 권장', icon: '■', fg: color.danger, bg: color.dangerSoft },
} as const;

export function LevelBadge({ level }: { level: Level }) {
  const l = LEVEL[level];
  return (
    <View style={[s.badge, { backgroundColor: l.bg }]}>
      <Text style={[s.badgeText, { color: l.fg }]}>
        {l.icon} {l.label}
      </Text>
    </View>
  );
}
export const levelColor = (level: Level) => LEVEL[level].fg;

/** 탭 안의 구분 탭 (예: 진료 / 검사 / 접종) */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={s.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={[s.segItem, on && s.segOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
          >
            <Text style={[s.segText, on && s.segTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ label, ...props }: TextInputProps & { label?: string }) {
  return (
    <View>
      {label && <Label>{label}</Label>}
      <TextInput placeholderTextColor={color.placeholder} style={[s.input, props.multiline && s.multi]} {...props} />
    </View>
  );
}

/** 입력·수정 화면 공통 틀: 상단 취소 / 하단 저장 · 삭제 */
export function FormModal({
  title,
  onClose,
  onSave,
  onDelete,
  saving,
  photosLoading,
  children,
}: {
  title: string;
  onClose: () => void;
  onSave: () => void;
  onDelete?: () => void;
  saving?: boolean;
  /** 고른 사진을 아직 준비 중 → 저장을 잠시 막음 (사진이 빠진 채 저장되지 않게) */
  photosLoading?: boolean;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  // 폰 [뒤로] = [취소]: 이 화면만 닫고 아래 화면으로 (앱 종료 확인으로 가지 않게)
  useBackClose(onClose);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.header, headerInset(insets.top)]}>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
            <Text style={s.headerBtn}>취소</Text>
          </Pressable>
          <Text style={s.headerTitle}>{title}</Text>
          <View style={{ width: 40 }} />
        </View>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 48 + insets.bottom }]} keyboardShouldPersistTaps="handled">
          <View style={s.inner}>
            {children}
            <View style={{ height: 24 }} />
            <PrimaryButton label={saving ? '저장 중…' : photosLoading ? '사진 불러오는 중…' : '저장'} onPress={onSave} disabled={saving || photosLoading} />
            {onDelete && (
              <Pressable onPress={onDelete} style={s.delete} accessibilityRole="button">
                <Text style={{ color: color.danger, fontWeight: '600' }}>삭제</Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
        {/* 이 화면이 열려 있는 동안 확인 창은 여기 그려짐 */}
        <DialogHost />
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** 보기 전용 화면 틀: 상단 닫기 / 오른쪽 동작 하나 (병원 요약·응급 카드). 폰 [뒤로]로도 닫힘 */
export function ViewModal({
  title,
  onClose,
  action,
  footer,
  overlay,
  children,
}: {
  title: string;
  onClose: () => void;
  action?: { label: string; onPress: () => void };
  footer?: React.ReactNode;
  /** 화면 전체를 덮는 겹침 (사진 크게 보기 등). 모달 위에 모달을 또 띄우지 않으려고 이 안에 그림 */
  overlay?: React.ReactNode;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  useBackClose(onClose);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: color.bg }}>
        <View style={[s.header, headerInset(insets.top)]}>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
            <Text style={s.headerBtn}>닫기</Text>
          </Pressable>
          <Text style={s.headerTitle}>{title}</Text>
          {action ? (
            <Pressable onPress={action.onPress} hitSlop={8} accessibilityRole="button">
              <Text style={[s.headerBtn, { color: color.primary, fontWeight: '700', textAlign: 'right' }]}>{action.label}</Text>
            </Pressable>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: 24 }]}>
          <View style={s.inner}>{children}</View>
        </ScrollView>
        {footer && (
          <View style={{ padding: 12, paddingBottom: 12 + insets.bottom, borderTopWidth: 1, borderColor: color.line, backgroundColor: color.card }}>
            <View style={s.inner}>{footer}</View>
          </View>
        )}
        {overlay}
        <DialogHost />
      </View>
    </Modal>
  );
}

/** 모달 머리글이 시계·배터리 표시와 겹치지 않게 (웹은 고정 여백) */
export const headerInset = (top: number) => ({ paddingTop: Platform.OS === 'web' ? 16 : Math.max(top, 24) + 12 });

/**
 * 화면 공통 스크롤 틀 (웹에서는 가운데 정렬 + 최대 폭)
 *  - footer(오른쪽 아래 ＋버튼)는 아래로 스크롤하는 동안 숨기고, 위로 올리거나 맨 위면 다시 보임
 *    → 목록 오른쪽 [건너뜀] 같은 버튼을 ＋버튼이 가리지 않게 (2026-12 웹 점검 B10)
 */
export function Screen({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  const [hideFooter, setHideFooter] = React.useState(false);
  const lastY = React.useRef(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const dy = y - lastY.current;
    if (Math.abs(dy) < 6) return;
    lastY.current = y;
    const next = footerHidden(y, dy);
    setHideFooter((h) => (h === next ? h : next));
  };
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={s.screen} onScroll={footer ? onScroll : undefined} scrollEventThrottle={32}>
        <View style={s.inner}>{children}</View>
      </ScrollView>
      {footer && (
        <View style={[StyleSheet.absoluteFill, { opacity: hideFooter ? 0 : 1 }]} pointerEvents={hideFooter ? 'none' : 'box-none'}>
          {footer}
        </View>
      )}
    </View>
  );
}

/** 맨 위 근처면 항상 보임, 아래로 내리면 숨김, 위로 올리면 보임 */
export const footerHidden = (y: number, dy: number): boolean => (y <= 40 ? false : dy > 0);

export const s = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: 16, padding: 16, marginBottom: 12 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 8 },
  section: { fontSize: 17, fontWeight: '800', color: color.text },
  sectionAction: { color: color.primary, fontWeight: '700' },
  empty: { alignItems: 'center', paddingVertical: 32, gap: 8 },
  emptyText: { color: color.sub, textAlign: 'center', lineHeight: 20 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, alignSelf: 'flex-start' },
  badgeText: { fontSize: 12, fontWeight: '700' },
  seg: { flexDirection: 'row', backgroundColor: color.soft, borderRadius: 12, padding: 3, marginBottom: 12 },
  segItem: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  segOn: { backgroundColor: color.card },
  segText: { color: color.sub, fontWeight: '600' },
  segTextOn: { color: color.text, fontWeight: '800' },
  input: { borderWidth: 1, borderColor: color.line, borderRadius: 10, padding: 12, fontSize: 15, backgroundColor: color.card, color: color.text },
  multi: { minHeight: 96, textAlignVertical: 'top' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderColor: color.line, backgroundColor: color.card },
  headerBtn: { color: color.sub, fontSize: 15, width: 40 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: color.text },
  body: { padding: 16, paddingBottom: 48 },
  inner: { width: '100%', maxWidth: 560, alignSelf: 'center' },
  delete: { alignItems: 'center', padding: 14, marginTop: 8 },
  screen: { padding: 16, paddingBottom: 96 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: color.divider },
  title: { fontSize: 16, fontWeight: '700', color: color.text },
  sub: { fontSize: 13, color: color.sub, marginTop: 2 },
  hint: { fontSize: 13, color: color.sub, marginTop: 6, lineHeight: 19 }, // 작은 회색 글씨는 최소 13px (2026-12 웹 점검 D7)
});
