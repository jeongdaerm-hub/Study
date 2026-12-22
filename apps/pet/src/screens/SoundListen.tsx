import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { newId, PrimaryButton, SelectChips, toDateKey, useDialog } from '@daro/app-core';
import type { Pet, SoundType } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { Card, ViewModal, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { SOUND_LABEL } from '../labels.ts';
import { LISTEN_MINUTES, SOUND_DISCLAIMER, SOUND_PRIVACY, SOUND_TYPES, SoundCounter } from '../logic/sound.ts';
import { FIRST_DOWNLOAD_MB, micSupport, startListening, type ListenSession } from '../sound/listener.ts';
import { color } from '../theme.ts';

type Phase = 'idle' | 'loading' | 'listening' | 'done';
const pad = (n: number) => String(n).padStart(2, '0');
const mmss = (sec: number) => `${pad(Math.floor(sec / 60))}:${pad(Math.floor(sec % 60))}`;

/** 🎙️ 소리 듣기: 폰 안에서 소리 종류만 구분해서 세고, 끝나면 생활일지에 한 줄 남김 */
export function SoundListenScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { upsert } = useAppData();
  const { notify } = useDialog();
  const { saving, guard } = useSaveGuard();
  const [minutes, setMinutes] = useState<(typeof LISTEN_MINUTES)[number]>(10);
  const [phase, setPhase] = useState<Phase>('idle');
  const [counts, setCounts] = useState<Partial<Record<SoundType, number>>>({});
  const [sec, setSec] = useState(0);
  const session = useRef<ListenSession | null>(null);
  const support = micSupport();
  const startedAt = useRef<Date>(new Date());

  // 화면을 닫으면 듣기도 멈춤
  useEffect(() => () => session.current?.stop(), []);

  const show = (c: SoundCounter) => {
    setCounts({ ...c.counts });
    setSec(c.seconds);
  };

  const start = async () => {
    setPhase('loading');
    setCounts({});
    setSec(0);
    startedAt.current = new Date();
    try {
      session.current = await startListening({
        maxSec: minutes * 60,
        onUpdate: show,
        onEnd: (c) => {
          show(c);
          setPhase('done');
        },
      });
      setPhase('listening');
    } catch (e) {
      setPhase('idle');
      await notify('소리를 들을 수 없어요', listenErrorText(e));
    }
  };

  const stop = () => session.current?.stop();

  const save = async () => {
    const listenMin = Math.round((sec / 60) * 10) / 10;
    if (listenMin < 0.5) {
      await notify('너무 짧아요', '30초 이상 들은 것만 기록해요.');
      return;
    }
    const at = startedAt.current;
    await upsert('logs', {
      id: newId(),
      petId: pet.id,
      date: toDateKey(at),
      time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
      kind: 'sound',
      sounds: counts,
      listenMin,
      memo: '',
      photos: [],
    });
    onClose();
  };

  const base: SoundType[] =
    pet.species === 'cat' ? ['meow', 'purr', 'hiss', 'growl'] : pet.species === 'dog' ? ['bark', 'whimper', 'howl', 'growl'] : SOUND_TYPES;
  const shown = SOUND_TYPES.filter((t) => base.includes(t) || (counts[t] ?? 0) > 0);

  return (
    <ViewModal
      title="🎙️ 소리 듣기"
      onClose={() => {
        session.current?.stop();
        onClose();
      }}
      footer={
        phase === 'idle' ? (
          support === 'ok' ? <PrimaryButton label={`${minutes}분 듣기 시작`} onPress={() => void start()} /> : undefined
        ) : phase === 'loading' ? undefined : phase === 'listening' ? (
          <PrimaryButton label="그만 듣기" onPress={stop} />
        ) : (
          <PrimaryButton label={saving ? '저장 중…' : '생활일지에 남기기'} onPress={guard(save)} />
        )
      }
    >
      <Card>
        <Text style={s.title}>{pet.name}의 소리를 세어 볼게요</Text>
        <Text style={s.sub}>세는 소리: {base.map((t) => SOUND_LABEL[t]).join(' · ')}</Text>
        <Text style={s.hint}>{SOUND_PRIVACY}</Text>
        <Text style={s.hint}>{SOUND_DISCLAIMER}</Text>
        <Text style={s.hint}>화면을 켜 둔 채로 들어요. 다른 앱으로 가거나 화면이 꺼지면 그동안은 못 들어요.</Text>
      </Card>

      {support === 'need-app-update' && (
        <Card style={{ marginTop: 12 }}>
          <Text style={s.title}>새 앱(APK)이 필요해요</Text>
          <Text style={s.sub}>지금 설치된 앱은 마이크를 쓸 수 없어요. 마이크를 쓸 수 있는 새 앱을 설치하면 여기서 바로 들을 수 있어요.</Text>
        </Card>
      )}
      {support === 'no-mic' && (
        <Card style={{ marginTop: 12 }}>
          <Text style={s.title}>이 화면에서는 마이크를 쓸 수 없어요</Text>
          <Text style={s.sub}>다로펫 앱이나 크롬 브라우저에서 열어 주세요.</Text>
        </Card>
      )}

      {phase === 'idle' && support === 'ok' && (
        <View style={{ marginTop: 12 }}>
          <Text style={[s.sub, { marginBottom: 6 }]}>얼마나 들을까요?</Text>
          <SelectChips value={minutes} onChange={setMinutes} options={LISTEN_MINUTES.map((m) => ({ value: m, label: `${m}분` }))} />
          <Text style={s.hint}>처음 한 번은 소리 구분 엔진(약 {FIRST_DOWNLOAD_MB}MB)을 받아요. 와이파이에서 해 주세요.</Text>
        </View>
      )}

      {phase === 'loading' && (
        <Card style={{ marginTop: 12, alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={color.primary} />
          <Text style={s.sub}>준비하는 중이에요. 처음이면 조금 걸려요.</Text>
        </Card>
      )}

      {(phase === 'listening' || phase === 'done') && (
        <Card style={{ marginTop: 12 }}>
          <Text style={[s.title, { fontSize: 22 }]}>
            {phase === 'listening' ? '듣는 중' : '다 들었어요'} {mmss(sec)} / {mmss(minutes * 60)}
          </Text>
          {shown.map((t) => (
            <View key={t} style={[s.row, { justifyContent: 'space-between', marginTop: 8 }]}>
              <Text style={{ color: color.text, fontSize: 16 }}>{SOUND_LABEL[t]}</Text>
              <Text style={{ color: color.text, fontSize: 16, fontWeight: '700' }}>{counts[t] ?? 0}번</Text>
            </View>
          ))}
          <Text style={s.hint}>이어진 소리는 한 번으로 세요. 사람 목소리·TV 소리로 틀리게 셀 수도 있어요.</Text>
        </Card>
      )}
    </ViewModal>
  );
}

/** 듣기 시작 실패 → 사용자가 할 일을 알려 주는 문구 */
function listenErrorText(e: unknown): string {
  const name = (e as { name?: string })?.name;
  const msg = (e as Error)?.message ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError')
    return '마이크 권한이 꺼져 있어요. 폰 설정 > 애플리케이션 > 다로펫 > 권한에서 마이크를 허용해 주세요.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '이 폰에서 마이크를 찾지 못했어요.';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError' || /audio source/i.test(msg))
    return `마이크를 켜지 못했어요. 통화·녹음 중인 다른 앱이 있으면 끄고 다시 해 주세요. 계속 안 되면 최신 다로펫 앱(APK)을 설치해 주세요. (${msg || name})`;
  return `준비하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요. (${msg || name || '알 수 없는 오류'})`;
}
