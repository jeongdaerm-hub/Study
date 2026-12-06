import React, { useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../ui/theme.tsx';
import { toPercent } from '../update/buildInfo.ts';
import { UpdateBanner } from '../update/UpdateBanner.tsx';
import { useWebUpdate } from './useWebUpdate.ts';

/** 웹 앱용 업데이트 화면: 켤 때 '업데이트 중 N%', 사용 중엔 배너 */
export function WebUpdateGate({ icon = '✨' }: { icon?: string }) {
  const t = useTheme();
  const u = useWebUpdate();
  const [dismissed, setDismissed] = useState<string | null>(null);

  if (u.installing) {
    const pct = toPercent(u.progress);
    return (
      <Modal visible transparent={false} animationType="fade" onRequestClose={() => {}}>
        <View style={[s.wrap, { backgroundColor: t.bg }]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct ?? 0 }}>
          <Text style={s.icon}>{icon}</Text>
          <Text style={[s.title, { color: t.text }]}>새 버전으로 업데이트 중</Text>
          <Text style={[s.pct, { color: t.primary }]}>{pct === null ? '받는 중…' : `${pct}%`}</Text>
          <View style={[s.track, { backgroundColor: t.line }]}>
            <View style={[s.bar, { backgroundColor: t.primary, width: `${pct ?? 30}%` }]} />
          </View>
          <Text style={[s.hint, { color: t.sub }]}>잠시만 기다려 주세요. 다 받으면 자동으로 다시 시작해요.{'\n'}기록한 내용은 그대로 있어요.</Text>
        </View>
      </Modal>
    );
  }
  if (u.ready && dismissed !== u.ready) {
    return (
      <UpdateBanner
        status="ready"
        title={`${icon} 새로운 기능이 준비됐어요`}
        hint="다음에 앱을 열면 자동으로 적용돼요."
        actionLabel="지금 적용"
        onUpdate={u.applyNow}
        onLater={() => setDismissed(u.ready)}
      />
    );
  }
  return null;
}

const s = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  icon: { fontSize: 48 },
  title: { fontSize: 18, fontWeight: '800' },
  pct: { fontSize: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
  track: { width: '100%', maxWidth: 320, height: 10, borderRadius: 5, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: 5 },
  hint: { fontSize: 13, textAlign: 'center', lineHeight: 20, marginTop: 8 },
});
