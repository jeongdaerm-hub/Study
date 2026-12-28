import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTheme } from '../ui/theme.tsx';
import { useDialog } from '../ui/Dialog.tsx';
import { useFamily, useFamilyOptional } from './FamilySync.tsx';
import { INVITE_SHARE_NOTE } from './inviteText.ts';

/**
 * 설정 화면의 '가족 공유' 영역 (이메일 없이 초대 코드 방식)
 *  ① 가족 만들기 또는 초대 코드로 참여 (이때 이 폰 전용 계정이 자동으로 생김) → ② 함께 보기
 */
export function FamilyPanel({ examplePet = '다로' }: { examplePet?: string }) {
  const t = useTheme();
  const f = useFamily();
  const st = f.status;

  return (
    <View>
      <Text style={[s.section, { color: t.text }]}>가족 공유</Text>
      <View style={[s.card, { backgroundColor: t.card }]}>
        {!st.configured ? (
          <Text style={[s.hint, { color: t.sub }]}>가족 공유 서버가 아직 연결되지 않았어요. 준비되면 여기서 가족과 기록을 함께 볼 수 있어요.</Text>
        ) : !st.family ? (
          <NoFamily examplePet={examplePet} />
        ) : (
          <InFamily />
        )}
      </View>
    </View>
  );
}

function useRun() {
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      await dialog.notify('확인해 주세요', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run, dialog };
}

function NoFamily({ examplePet }: { examplePet: string }) {
  const t = useTheme();
  const f = useFamily();
  const { busy, run, dialog } = useRun();
  const [mode, setMode] = useState<'create' | 'join' | null>(null);
  const [name, setName] = useState('');
  const [myName, setMyName] = useState('');
  const [code, setCode] = useState('');

  const confirmMerge = () =>
    dialog.confirm({
      title: '이 폰의 기록을 가족과 합칠까요?',
      message: '이 폰에 있는 반려동물과 기록이 가족 기록에 더해져요. 사진은 각자 폰에만 남아요.',
      confirmText: '합치기',
    });

  return (
    <View style={{ gap: 10 }}>
      <Text style={[s.hint, { color: t.sub }]}>가족과 같은 기록을 함께 보고 함께 적어요. 이메일·비밀번호 없이, 가족이 만든 초대 코드만 있으면 돼요.</Text>
      {mode === null && (
        <>
          <Btn label="👨‍👩‍👧 새 가족 만들기" onPress={() => setMode('create')} />
          <Btn label="🔑 초대 코드로 참여하기" outline onPress={() => setMode('join')} />
        </>
      )}
      {mode === 'create' && (
        <>
          <TextInput placeholderTextColor={t.placeholder} value={name} onChangeText={setName} maxLength={40} placeholder={`가족 이름 (예: ${examplePet}네)`} style={[s.input, { backgroundColor: t.card, borderColor: t.line, color: t.text }]} accessibilityLabel="가족 이름" />
          <TextInput placeholderTextColor={t.placeholder} value={myName} onChangeText={setMyName} maxLength={20} placeholder="가족에게 보일 내 이름" style={[s.input, { backgroundColor: t.card, borderColor: t.line, color: t.text }]} accessibilityLabel="내 이름" />
          {busy ? <ActivityIndicator color={t.primary} /> : (
            <Btn label="가족 만들기" disabled={!name.trim() || !myName.trim()} onPress={() => run(async () => { if (await confirmMerge()) await f.createFamily(name, myName); })} />
          )}
        </>
      )}
      {mode === 'join' && (
        <>
          <TextInput placeholderTextColor={t.placeholder} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" maxLength={8} placeholder="초대 코드 8자리" style={[s.input, { backgroundColor: t.card, borderColor: t.line, color: t.text, letterSpacing: 2 }]} accessibilityLabel="초대 코드" />
          <TextInput placeholderTextColor={t.placeholder} value={myName} onChangeText={setMyName} maxLength={20} placeholder="가족에게 보일 내 이름" style={[s.input, { backgroundColor: t.card, borderColor: t.line, color: t.text }]} accessibilityLabel="내 이름" />
          {busy ? <ActivityIndicator color={t.primary} /> : (
            <Btn label="참여하기" disabled={code.trim().length !== 8 || !myName.trim()} onPress={() => run(async () => { if (await confirmMerge()) await f.joinFamily(code, myName); })} />
          )}
        </>
      )}
      {mode !== null && !busy && (
        <Pressable onPress={() => setMode(null)} style={s.link} accessibilityRole="button">
          <Text style={{ color: t.sub }}>뒤로</Text>
        </Pressable>
      )}
    </View>
  );
}

function when(ms: number | null) {
  if (!ms) return '아직 안 함';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return new Date().toDateString() === d.toDateString() ? `오늘 ${time}` : `${d.getMonth() + 1}/${d.getDate()} ${time}`;
}

/** 가족 사진 공유 상태 한 줄 */
export function photoLine(r: { state: 'off' | 'ok' | 'no_bucket' | 'error'; uploaded: number; removed: number }): string {
  if (r.state === 'no_bucket') return '가족 사진 보관함 준비 전 · 사진은 이 폰에만';
  if (r.state === 'error') return '사진을 다 올리지 못했어요 · 다음 동기화 때 다시';
  return r.uploaded ? `가족과 함께 봐요 · 방금 ${r.uploaded}장 올림` : '가족과 함께 봐요';
}

function InFamily() {
  const t = useTheme();
  const f = useFamily();
  const { busy, run, dialog } = useRun();
  const [invite, setInvite] = useState<string | null>(null);
  const st = f.status;
  const fam = st.family!;
  const meId = st.session?.userId;
  const iAmOwner = fam.members.some((m) => m.userId === meId && m.role === 'owner');
  return (
    <View style={{ gap: 8 }}>
      <Text style={[s.title, { color: t.text }]}>🏠 {fam.name}</Text>
      {fam.members.map((m) => (
        <View key={m.userId} style={[s.row, { alignItems: 'center' }]}>
          <Text style={{ color: t.text, flex: 1 }}>
            {m.role === 'owner' ? '👑' : '🙂'} {m.name}
            {m.userId === meId ? ' (나)' : ''}
          </Text>
          {iAmOwner && m.userId !== meId && !busy && (
            <Pressable
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${m.name} 내보내기`}
              onPress={() =>
                run(async () => {
                  const ok = await dialog.confirm({
                    title: `${m.name} 님을 내보낼까요?`,
                    message: '그 폰은 더 이상 가족 기록을 보거나 적을 수 없어요. 아직 안 쓴 초대 코드도 모두 중지돼요. 다시 부르려면 새 초대 코드를 만들어 주세요.',
                    confirmText: '내보내기',
                    destructive: true,
                  });
                  if (ok) {
                    await f.removeMember(m.userId);
                    setInvite(null); // 내보내면 서버에서 코드가 모두 중지됨 → 화면의 코드도 지움
                  }
                })
              }
            >
              <Text style={{ color: t.danger, fontSize: 13 }}>내보내기</Text>
            </Pressable>
          )}
        </View>
      ))}
      <View style={[s.row, { marginTop: 6 }]}>
        <Text style={{ color: t.sub }}>동기화</Text>
        <Text style={{ color: st.error ? t.danger : t.text, flexShrink: 1, textAlign: 'right' }}>
          {st.syncing ? '주고받는 중…' : st.error ? st.error : `마지막 ${when(st.lastSyncedAt)}${st.pending ? ` · 보낼 기록 ${st.pending}건` : ''}`}
        </Text>
      </View>
      {f.photoShare && (
        <View style={s.row}>
          <Text style={{ color: t.sub }}>사진</Text>
          <Text style={{ color: f.photoShare.state === 'error' ? t.danger : t.text, flexShrink: 1, textAlign: 'right' }}>{photoLine(f.photoShare)}</Text>
        </View>
      )}
      <Text style={[s.hint, { color: t.sub }]}>앱을 지우면 이 폰은 가족에서 빠져요. 다시 들어오려면 가족에게 초대 코드를 받아 주세요 (기록은 서버에 그대로 있어요).</Text>
      {st.conflicts > 0 && (
        <Text style={[s.hint, { color: t.warn }]}>같은 기록을 가족이 먼저 고쳐서, 가족이 저장한 내용으로 맞췄어요 ({st.conflicts}건).</Text>
      )}
      {invite && (
        <View style={[s.invite, { borderColor: t.primary }]}>
          <Text style={{ color: t.sub, fontSize: 13 }}>초대 코드 (7일 동안 · 여러 명 사용 가능)</Text>
          <Text selectable style={[s.code, { color: t.text }]}>{invite}</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>가족의 폰: 설정 → 가족 공유 → 로그인 → 초대 코드로 참여하기</Text>
          <Text style={{ color: t.warn, fontSize: 13, marginTop: 4 }}>{INVITE_SHARE_NOTE}</Text>
        </View>
      )}
      {busy ? (
        <ActivityIndicator color={t.primary} />
      ) : (
        <View style={{ gap: 8, marginTop: 6 }}>
          <Btn label="✉️ 가족 초대 코드 만들기" onPress={() => run(async () => setInvite(await f.createInvite()))} />
          <Btn label="🔄 지금 동기화" outline onPress={() => run(f.syncNow)} />
          <Pressable
            style={s.link}
            accessibilityRole="button"
            onPress={() =>
              run(async () => {
                const ok = await dialog.confirm({
                  title: '가족 기록을 다시 받을까요?',
                  message: '서버에 있는 가족 기록을 처음부터 다시 받아서 이 폰에 빠진 기록을 채워요. 이 폰의 기록은 지우지 않고, 사진은 그대로예요.',
                  confirmText: '다시 받기',
                });
                if (!ok) return;
                const done = await f.refetchAll();
                await dialog.notify(done ? '다시 받았어요' : '아직 못 받았어요', done ? '가족 기록을 처음부터 다시 받았어요.' : '보낼 기록을 먼저 보내야 해요. 인터넷 연결을 확인하고 다시 눌러 주세요.');
              })
            }
          >
            <Text style={{ color: t.sub }}>📥 가족 기록 다시 받기</Text>
          </Pressable>
          <Pressable
            style={s.link}
            accessibilityRole="button"
            onPress={() =>
              run(async () => {
                const ok = await dialog.confirm({
                  title: '초대 코드를 모두 중지할까요?',
                  message: '코드가 모르는 사람에게 퍼졌을 때 써요. 이미 들어온 가족은 그대로예요. 필요하면 새 코드를 만들면 돼요.',
                  confirmText: '중지',
                  destructive: true,
                });
                if (!ok) return;
                const n = await f.revokeInvites();
                setInvite(null);
                await dialog.notify('중지했어요', n > 0 ? `초대 코드 ${n}개를 더 이상 쓸 수 없어요.` : '쓸 수 있는 초대 코드가 없었어요.');
              })
            }
          >
            <Text style={{ color: t.sub }}>🚫 초대 코드 사용 중지</Text>
          </Pressable>
          <Pressable
            style={s.link}
            accessibilityRole="button"
            onPress={() =>
              run(async () => {
                const ok = await dialog.confirm({
                  title: '가족에서 나갈까요?',
                  message: '이 폰의 기록은 그대로 남지만, 앞으로 가족과 주고받지 않아요. 마지막 한 사람이 나가면 서버의 가족 기록은 지워져요.',
                  confirmText: '나가기',
                  destructive: true,
                });
                if (ok) await f.leaveFamily();
              })
            }
          >
            <Text style={{ color: t.danger }}>가족 나가기</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Btn({ label, onPress, disabled, outline }: { label: string; onPress: () => void; disabled?: boolean; outline?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={[s.btn, outline ? { backgroundColor: t.card, borderWidth: 1, borderColor: t.line } : { backgroundColor: t.primary }, disabled && { opacity: 0.45 }]}
    >
      <Text style={[s.btnText, outline && { color: t.text }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  section: { fontSize: 17, fontWeight: '800', marginTop: 8, marginBottom: 8 },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '800' },
  hint: { fontSize: 13, lineHeight: 19 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, backgroundColor: '#fff' },
  btn: { borderRadius: 12, paddingVertical: 13, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  link: { padding: 10, alignItems: 'center' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  invite: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 12, padding: 12, alignItems: 'center', gap: 4 },
  code: { fontSize: 28, fontWeight: '800', letterSpacing: 4, fontVariant: ['tabular-nums'] },
});

/** 어느 화면에나 둘 수 있는 작은 [🔄 지금 동기화] (가족에 들어가 있을 때만 보임) */
export function SyncNowChip() {
  const t = useTheme();
  const f = useFamilyOptional();
  const [busy, setBusy] = useState(false);
  if (!f?.status.family) return null;
  const st = f.status;
  const label = busy || st.syncing ? '주고받는 중…' : st.error ? '⚠️ 동기화 실패 · 다시' : `🔄 지금 동기화${st.lastSyncedAt ? ` · 마지막 ${when(st.lastSyncedAt)}` : ''}`;
  return (
    <Pressable
      onPress={async () => {
        if (busy) return;
        setBusy(true);
        await f.syncNow().catch(() => undefined);
        setBusy(false);
      }}
      style={{ alignSelf: 'flex-end', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, borderColor: st.error ? t.danger : t.line, backgroundColor: t.card, marginBottom: 8 }}
      accessibilityRole="button"
      accessibilityLabel="가족 기록 지금 동기화"
    >
      <Text style={{ color: st.error ? t.danger : t.sub, fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}
