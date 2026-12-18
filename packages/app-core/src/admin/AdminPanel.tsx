import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../ui/theme.tsx';
import { useDialog } from '../ui/Dialog.tsx';
import { getBuildInfo } from '../update/TestBuildRibbon.tsx';
import { describeBuild } from '../update/buildInfo.ts';
import { channelName, switchBlockedReason, currentChannel, switchChannel, type Channel } from '../update/channelSwitch.ts';
import { getInstallId } from '../storage/installId.ts';
import { MIN_CODE_LENGTH } from './adminCode.ts';
import { useAdmin } from './useAdmin.ts';
import { isHostedWeb, webInfo, webUrl } from '../web/runtime.ts';
import { fetchPreviewNotes, fetchReleaseLog, type PreviewNotes, type ReleaseLog } from '../web/releases.ts';
import { callNative, hasNativeBridge } from '../web/bridge.ts';

const TAPS_TO_UNLOCK = 7;

/**
 * 설정 화면의 '앱 정보' + '나(관리자)' 영역 — 모든 다로 앱 공통
 *  - 일반 사용자: 앱 버전만 보임
 *  - 관리자: 버전을 7번 누르고 코드 입력 → 맨 아래 '나(관리자)' 영역이 나타남
 *    → [배포 전 버전 확인하기] 로 앱 재설치 없이 테스트 버전을 받아 바로 확인
 */

/** 바깥(폰 브라우저/GitHub 앱)으로 주소 열기: 앱 기능 → 새 창 → 페이지 이동 순서로 시도 */
async function openOutside(url: string): Promise<boolean> {
  if (hasNativeBridge()) {
    try {
      await callNative('open.external', { url });
      return true;
    } catch {
      // 옛날 껍데기 앱이거나 응답 없음 → 아래 방법으로
    }
    // 껍데기 앱은 우리 앱 밖 주소로 이동하려 하면 폰 브라우저로 넘겨 줘요
    const loc = (globalThis as { location?: { assign?: (u: string) => void } }).location;
    if (loc?.assign) {
      loc.assign(url);
      return true;
    }
    return false;
  }
  const w = globalThis as { open?: (u: string, target?: string) => unknown };
  if (typeof w.open === 'function') {
    try {
      if (w.open(url, '_blank')) return true;
    } catch {
      // 팝업 차단 → 아래 방법으로
    }
  }
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

export function AppInfoAndAdmin() {
  const t = useTheme();
  const dialog = useDialog();
  const admin = useAdmin();
  const info = getBuildInfo();
  const [taps, setTaps] = useState(0);
  const [askCode, setAskCode] = useState(false);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [busy, setBusy] = useState(false);
  const [installId, setInstallId] = useState('');

  useEffect(() => {
    currentChannel().then(setChannel);
    getInstallId().then(setInstallId);
  }, []);

  const onVersionTap = () => {
    if (admin.unlocked) return;
    const n = taps + 1;
    setTaps(n);
    if (n < TAPS_TO_UNLOCK) return;
    setTaps(0);
    if (admin.mode === 'code') setAskCode(true);
    else dialog.notify('관리자 기능 없음', '이 빌드에는 관리자 코드가 설정되어 있지 않아요.');
  };

  const run = async (target: Channel) => {
    const go = await dialog.confirm({
      title: target === 'preview' ? '배포 전 버전으로 바꿀까요?' : '공식 버전으로 돌아갈까요?',
      message:
        target === 'preview'
          ? '아직 사용자에게 배포하지 않은 최신 버전을 받아서 앱을 다시 시작해요. 기록한 데이터는 그대로예요.'
          : '모든 사용자가 쓰는 공식 버전으로 돌아가요. 기록한 데이터는 그대로예요.',
      confirmText: '바꾸기',
    });
    if (!go) return;
    setBusy(true);
    const r = await switchChannel(target);
    setBusy(false);
    setChannel(await currentChannel());
    if (!r.ok || !r.reloading) await dialog.notify(r.ok ? '완료' : '확인해 주세요', r.message);
  };

  const onTest = channel === 'preview';
  const blocked = switchBlockedReason();

  return (
    <View>
      <Text style={[s.section, { color: t.text }]}>앱 정보</Text>
      <View style={[s.card, { backgroundColor: t.card }]}>
        <Pressable onPress={onVersionTap} style={s.row} accessibilityRole="text" accessibilityLabel={`앱 버전 ${info.version}`}>
          <Text style={[s.key, { color: t.sub }]}>버전</Text>
          <Text style={[s.val, { color: t.text }]}>{info.version}</Text>
        </Pressable>
        <View style={s.row}>
          <Text style={[s.key, { color: t.sub }]}>지금 실행 중</Text>
          <Text style={[s.val, { color: t.text }]} numberOfLines={1}>
            {onTest ? '🧪 배포 전 버전' : '공식 버전'}
          </Text>
        </View>
      </View>

      {admin.unlocked && (
        <>
          <Text style={[s.section, { color: t.text }]}>나(관리자)</Text>
          <View style={[s.card, { backgroundColor: t.card, borderWidth: 1, borderColor: '#5B3CC4' }]}>
            <Text style={[s.hint, { color: t.sub }]}>나에게만 보이는 영역이에요. 사용자에게 배포하기 전에 새 버전을 이 폰에서 먼저 확인해요.</Text>
            <View style={s.row}>
              <Text style={[s.key, { color: t.sub }]}>받는 채널</Text>
              <Text style={[s.val, { color: t.text }]}>{channel ? channelName(channel) : '…'}</Text>
            </View>
            <View style={s.row}>
              <Text style={[s.key, { color: t.sub }]}>실행 중인 업데이트</Text>
              <Text style={[s.val, { color: t.text }]} numberOfLines={1}>
                {describeBuild(info)}
              </Text>
            </View>
            <View style={s.row}>
              <Text style={[s.key, { color: t.sub }]}>설치 ID</Text>
              <Text style={[s.val, { color: t.sub, fontSize: 12 }]} numberOfLines={1} selectable>
                {installId}
              </Text>
            </View>

            {!!blocked && <Text style={[s.hint, { color: t.warn }]}>{blocked}</Text>}
            {busy ? (
              <View style={s.busy}>
                <ActivityIndicator color="#5B3CC4" />
                <Text style={{ color: t.sub }}>새 버전을 받는 중…</Text>
              </View>
            ) : (
              <View style={{ gap: 8, marginTop: 12 }}>
                <Pressable style={[s.btn, { backgroundColor: '#5B3CC4' }]} onPress={() => run('preview')} accessibilityRole="button">
                  <Text style={s.btnText}>{onTest ? '🔄 최신 배포 전 버전 다시 받기' : '🧪 배포 전 버전 확인하기'}</Text>
                </Pressable>
                {onTest && (
                  <Pressable style={[s.btn, { backgroundColor: t.card, borderWidth: 1, borderColor: t.line }]} onPress={() => run('production')} accessibilityRole="button">
                    <Text style={[s.btnText, { color: t.text }]}>✅ 공식 버전으로 돌아가기</Text>
                  </Pressable>
                )}
              </View>
            )}
            <PreviewCheck onTest={onTest} />
            <ReleaseHistory />
            {admin.mode === 'code' && (
              <Pressable onPress={admin.lock} style={{ padding: 12, alignItems: 'center' }} accessibilityRole="button">
                <Text style={{ color: t.sub }}>관리자 모드 끄기</Text>
              </Pressable>
            )}
          </View>
        </>
      )}

      <CodeModal visible={askCode} onClose={() => setAskCode(false)} onSubmit={admin.unlock} />
    </View>
  );
}

/**
 * 배포 전 버전 확인 카드: 수정 사항 한 줄 + 테스트할 것(체크) + [✅ 이 버전으로 확정하기]
 * 확정 = GitHub 승인 페이지를 열어 Approve (앱 안에 GitHub 권한을 두지 않기 위해 승인은 GitHub 에서)
 */
function PreviewCheck({ onTest }: { onTest: boolean }) {
  const t = useTheme();
  const dialog = useDialog();
  const w = webInfo();
  // loading → 불러오는 중, failed → 연결 실패(다시 시도), null → 올라온 배포 전 버전 없음
  const [notes, setNotes] = useState<PreviewNotes | null | 'loading' | 'failed'>('loading');
  const [official, setOfficial] = useState<string | null>(null);
  const [done, setDone] = useState<Record<number, boolean>>({});
  const load = () => {
    if (!isHostedWeb() || !w) return;
    setNotes('loading');
    fetchPreviewNotes(webUrl(w, 'preview')).then((n) => setNotes(n === undefined ? 'failed' : n));
    fetchReleaseLog(webUrl(w, 'production')).then((log) => {
      const cur = log?.releases.find((r) => `r${r.n}` === log.current);
      setOfficial(cur?.build ?? null);
    });
  };
  useEffect(load, [w]);
  if (!isHostedWeb() || notes === null) return null;
  if (notes === 'loading' || notes === 'failed') {
    return (
      <View style={[s.release, { marginTop: 14, borderColor: '#5B3CC4', padding: 12 }]}>
        <Text style={{ color: '#5B3CC4', fontWeight: '700' }}>🧪 배포 전 버전</Text>
        {notes === 'loading' ? (
          <Text style={[s.hint, { color: t.sub }]}>수정 사항 불러오는 중…</Text>
        ) : (
          <Pressable onPress={load} style={{ paddingVertical: 8 }} accessibilityRole="button">
            <Text style={{ color: t.warn }}>인터넷이 느려 불러오지 못했어요. 눌러서 다시 시도</Text>
          </Pressable>
        )}
      </View>
    );
  }
  const confirmed = official === notes.build;
  const checked = notes.tests.filter((_, i) => done[i]).length;
  const allChecked = checked === notes.tests.length;

  const approve = async () => {
    if (!notes.approveUrl) return dialog.notify('확정', 'GitHub → Actions → Web Deploy 의 최신 실행에서 Review deployments → production → Approve 를 눌러 주세요.');
    if (!onTest) {
      const go = await dialog.confirm({ title: '아직 확인 전이에요', message: '배포 전 버전으로 바꿔서 테스트하지 않았어요. 그래도 확정 페이지를 열까요?', confirmText: '열기' });
      if (!go) return;
    } else if (!allChecked) {
      const go = await dialog.confirm({ title: '테스트가 남았어요', message: `테스트 ${notes.tests.length}개 중 ${checked}개만 체크했어요. 그래도 확정할까요?`, confirmText: '확정하러 가기' });
      if (!go) return;
    }
    await dialog.notify('GitHub 에서 마지막 한 번', "열리는 페이지에서 'Review deployments' → production 체크 → 'Approve and deploy' 를 누르면 공식 버전으로 확정돼요. 몇 분 뒤 모든 사용자에게 '업데이트 중 N%'로 적용돼요.");
    if (await openOutside(notes.approveUrl)) return;
    await dialog.notify(
      '직접 열어 주세요',
      `자동으로 못 열었어요. 폰의 GitHub 앱이나 브라우저에서 아래 주소를 열어 주세요.\n\n${notes.approveUrl}\n\n또는 GitHub → Study → Actions → Web Deploy → 맨 위 실행 → Review deployments → Approve`,
    );
  };

  return (
    <View style={[s.release, { marginTop: 14, borderColor: '#5B3CC4', padding: 12 }]}>
      <Text style={{ color: '#5B3CC4', fontWeight: '700', marginBottom: 4 }}>🧪 배포 전 버전 #{notes.build.slice(0, 7)}</Text>
      <Text style={{ color: t.text, fontWeight: '700', fontSize: 15 }}>📝 {notes.notes || '(수정 사항 없음)'}</Text>
      {confirmed ? (
        <Text style={{ color: t.primary, marginTop: 8 }}>✅ 이미 공식 버전으로 확정됐어요</Text>
      ) : (
        <>
          <Text style={[s.key, { color: t.text, fontWeight: '700', marginTop: 10, marginBottom: 4 }]}>테스트할 것 {notes.tests.length ? `(${checked}/${notes.tests.length})` : ''}</Text>
          {notes.tests.length === 0 && <Text style={[s.hint, { color: t.sub }]}>적힌 테스트가 없어요. 바뀐 화면을 자유롭게 확인해 주세요.</Text>}
          {notes.tests.map((item, i) => (
            <Pressable
              key={i}
              onPress={() => setDone((d) => ({ ...d, [i]: !d[i] }))}
              style={{ flexDirection: 'row', gap: 8, paddingVertical: 6 }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !!done[i] }}
            >
              <Text style={{ fontSize: 16 }}>{done[i] ? '☑️' : '⬜'}</Text>
              <Text style={{ flex: 1, color: done[i] ? t.sub : t.text, textDecorationLine: done[i] ? 'line-through' : 'none' }}>{item}</Text>
            </Pressable>
          ))}
          {!onTest && <Text style={[s.hint, { color: t.warn }]}>먼저 위의 '🧪 배포 전 버전 확인하기'로 바꿔서 테스트해 주세요.</Text>}
          <Pressable style={[s.btn, { backgroundColor: t.primary, marginTop: 10 }]} onPress={approve} accessibilityRole="button">
            <Text style={s.btnText}>🚀 최신본 반영하기 (모든 사용자)</Text>
          </Pressable>
          <Text style={[s.hint, { color: t.sub, marginTop: 4 }]}>반영하면 이 버전이 다음 공식 버전(r번호)이 되고, 사용자는 앱을 켜면 바로 업데이트돼요. 문제가 있으면 언제든 이전 버전으로 되돌릴 수 있어요.</Text>
        </>
      )}
    </View>
  );
}

/** 공식 버전 기록 (형상관리): 번호·날짜·변경 내용, 지금 공식 표시 */
function ReleaseHistory() {
  const t = useTheme();
  const [log, setLog] = useState<ReleaseLog | null | 'failed'>(null);
  const [open, setOpen] = useState(false);
  const w = webInfo();
  const load = () => {
    if (!isHostedWeb() || !w) return;
    setLog(null);
    fetchReleaseLog(webUrl(w, 'production')).then((l) => setLog(l ?? 'failed'));
  };
  useEffect(load, [w]);
  if (!isHostedWeb()) return null;
  if (log === 'failed') {
    return (
      <Pressable onPress={load} style={{ marginTop: 14, paddingVertical: 8 }} accessibilityRole="button">
        <Text style={[s.key, { color: t.text, fontWeight: '700' }]}>공식 버전 기록</Text>
        <Text style={{ color: t.warn, marginTop: 4 }}>인터넷이 느려 불러오지 못했어요. 눌러서 다시 시도 (기록은 서버에 그대로 있어요)</Text>
      </Pressable>
    );
  }
  const list = log?.releases ?? [];
  const shown = open ? list : list.slice(0, 3);
  const date = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={[s.key, { color: t.text, fontWeight: '700', marginBottom: 6 }]}>공식 버전 기록</Text>
      {!log ? (
        <Text style={[s.hint, { color: t.sub }]}>불러오는 중… (아직 공식 버전이 없으면 비어 있어요)</Text>
      ) : list.length === 0 ? (
        <Text style={[s.hint, { color: t.sub }]}>아직 공식 버전이 없어요. 배포 전 버전을 확인하고 승인하면 r1 부터 쌓여요.</Text>
      ) : (
        shown.map((r) => {
          const cur = log.current === `r${r.n}`;
          return (
            <View key={r.n} style={[s.release, { borderColor: cur ? t.primary : t.line }]}>
              <Text style={{ color: t.text, fontWeight: '700' }}>
                {cur ? '✅ ' : ''}r{r.n} <Text style={{ color: t.sub, fontWeight: '400' }}>· {date(r.at)} · #{r.build.slice(0, 7)}</Text>
              </Text>
              {!!r.notes && <Text style={{ color: t.sub, fontSize: 13, marginTop: 2 }}>{r.notes}</Text>}
              {!r.archived && <Text style={{ color: t.warn, fontSize: 12 }}>보관 기간이 지나 되돌릴 수 없어요</Text>}
            </View>
          );
        })
      )}
      {list.length > 3 && (
        <Pressable onPress={() => setOpen(!open)} style={{ padding: 8, alignItems: 'center' }} accessibilityRole="button">
          <Text style={{ color: t.sub }}>{open ? '접기' : `전체 ${list.length}개 보기`}</Text>
        </Pressable>
      )}
      <Text style={[s.hint, { color: t.sub, marginTop: 4 }]}>되돌리기: GitHub → Actions → Web Deploy → Run workflow → rollback, 버전 번호(예: r2)</Text>
    </View>
  );
}

function CodeModal({
  visible,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (code: string) => Promise<{ ok: boolean; message: string }>;
}) {
  const t = useTheme();
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const close = () => {
    setCode('');
    setMsg('');
    onClose();
  };
  const submit = async () => {
    setBusy(true);
    const r = await onSubmit(code);
    setBusy(false);
    setCode('');
    if (r.ok) close();
    else setMsg(r.message);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={s.backdrop}>
        <View style={[s.dialog, { backgroundColor: t.card }]}>
          <Text style={[s.dialogTitle, { color: t.text }]}>관리자 코드</Text>
          <TextInput
            placeholderTextColor={t.placeholder}
            autoFocus
            value={code}
            onChangeText={setCode}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={`${MIN_CODE_LENGTH}자 이상`}
            style={[s.input, { borderColor: t.line, color: t.text, backgroundColor: t.card }]}
            onSubmitEditing={submit}
            accessibilityLabel="관리자 코드"
          />
          {!!msg && <Text style={{ color: t.danger, marginTop: 8 }}>{msg}</Text>}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
            <Pressable style={[s.btn, { flex: 1, backgroundColor: t.card, borderWidth: 1, borderColor: t.line }]} onPress={close}>
              <Text style={[s.btnText, { color: t.text }]}>취소</Text>
            </Pressable>
            <Pressable style={[s.btn, { flex: 1, backgroundColor: t.primary }, busy && { opacity: 0.5 }]} onPress={submit} disabled={busy}>
              <Text style={s.btnText}>확인</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  section: { fontSize: 17, fontWeight: '800', marginTop: 8, marginBottom: 8 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, gap: 12 },
  key: { fontSize: 14 },
  val: { fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  hint: { fontSize: 13, lineHeight: 19, marginBottom: 4 },
  busy: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 16, justifyContent: 'center' },
  btn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  release: { borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 6 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  dialog: { backgroundColor: '#fff', borderRadius: 16, padding: 20 },
  dialogTitle: { fontSize: 17, fontWeight: '800', marginBottom: 12 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
});
