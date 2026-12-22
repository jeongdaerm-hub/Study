import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { newId, PrimaryButton, SelectChips, toDateKey, useDialog } from '@daro/app-core';
import type { BreathPlan, DailyLog, Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { Card, Field, LevelBadge, levelColor, ViewModal, s } from '../components/common.tsx';
import { Check } from '../components/Check.tsx';
import { vibrateEnd } from '../components/vibrate.ts';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import {
  BREATH_DEFAULT_MAX,
  BREATH_DISCLAIMER,
  BREATH_EMERGENCY,
  BREATH_PLAN_GUIDE,
  BREATH_PLAN_LABEL,
  BREATH_SECONDS,
  BASELINE_MIN_COUNT,
  breathBaseline,
  breathDetail,
  breathDue,
  breathHowTo,
  breathMax,
  breathPlanOf,
  breathSignal,
  breathTap,
  breathUntap,
  perMinute,
  TAP_START,
  type TapState,
  validateBreathPerMin,
  VET_MAX_RANGE,
} from '../logic/breath.ts';
import { cleanText, parseNumber } from '../logic/validate.ts';
import { color } from '../theme.ts';

type Phase = 'idle' | 'counting' | 'done' | 'manual';
type Sec = (typeof BREATH_SECONDS)[number];
const pad = (n: number) => String(n).padStart(2, '0');
const PLANS: BreathPlan[] = ['healthy', 'heart', 'daily'];

/** 다음 밤 10시 (지났으면 내일) */
function nextEvening(now = new Date()): Date {
  const d = new Date(now);
  d.setHours(22, 0, 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

/**
 * 😴 자는 동안 숨 세기 (수면 호흡수): 30초·60초 동안 탭으로 세면 분당 횟수로 바꿔 생활일지에 남김
 *  - 폰 안에서만 계산, 서버·AI로 보내는 것 없음 (가족 공유는 다른 기록처럼)
 *  - 판정은 logic/breath.ts (진단 아님, 병원 연락 신호까지만)
 */
export function BreathScreen({ pet: petProp, onClose }: { pet: Pet; onClose: () => void }) {
  const { db, upsert, saveSchedule } = useAppData();
  const { notify } = useDialog();
  const { saving, guard } = useSaveGuard();
  // 가족 폰에서 바뀐 값도 보이게 최신 반려동물 정보로
  const pet = db.pets.find((p) => p.id === petProp.id) ?? petProp;
  const [phase, setPhase] = useState<Phase>('idle');
  const [sec, setSec] = useState<Sec>(30);
  const [tap, setTap] = useState<TapState>(TAP_START);
  const count = tap.count;
  const setCount = (n: number) => setTap({ ...TAP_START, count: n });
  const [left, setLeft] = useState(0);
  const [manual, setManual] = useState('');
  const [hard, setHard] = useState(false);
  const [memo, setMemo] = useState('');
  const [vetMax, setVetMax] = useState(pet.breathVetMax ? String(pet.breathVetMax) : '');
  const [saved, setSaved] = useState<string | null>(null);
  const startedAt = useRef<Date>(new Date());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockOn = useRef(false);

  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  // 화면을 닫으면 시계도 멈춤
  useEffect(() => stopTimer, []);

  /** 시작 버튼: 시계는 아직 안 감 (첫 숨에 동그라미를 누르면 그때부터 잼) */
  const start = () => {
    stopTimer();
    clockOn.current = false;
    setTap(TAP_START);
    setHard(false);
    setSaved(null);
    setLeft(sec);
    setPhase('counting');
  };

  const runClock = () => {
    startedAt.current = new Date();
    const end = Date.now() + sec * 1000;
    setLeft(sec);
    timer.current = setInterval(() => {
      const ms = end - Date.now();
      if (ms <= 0) {
        stopTimer();
        setLeft(0);
        setPhase('done');
        vibrateEnd(); // 화면을 안 봐도 끝난 걸 알게 (소리는 안 냄)
      } else setLeft(Math.ceil(ms / 1000));
    }, 200);
  };

  // 빠르게 연달아 눌러도 빠지지 않게 함수형으로 더하고, 시계는 한 번만 켬
  const onTap = () => {
    if (!clockOn.current) {
      clockOn.current = true;
      runClock();
    }
    setTap(breathTap);
  };

  const cancelCount = () => {
    stopTimer();
    setPhase('idle');
  };

  const signal = breathSignal(db.logs, pet);
  const base = breathBaseline(db.logs, pet.id);
  const due = breathDue(db.logs, pet);
  const max = breathMax(pet);
  const plan = breathPlanOf(pet);
  const history = db.logs
    .filter((l) => l.petId === pet.id && l.kind === 'breath')
    .sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1))
    .slice(0, 10);
  const reminder = pet.breathScheduleId ? db.schedules.find((x) => x.id === pet.breathScheduleId) : undefined;

  const result = phase === 'done' ? perMinute(count, sec) : phase === 'manual' && manual.trim() ? parseNumber(manual) : null;

  const save = async () => {
    const at = phase === 'manual' ? new Date() : startedAt.current;
    const n = result === null ? null : Math.round(result);
    // 숨쉬기 힘들어 보임만 체크하고 숫자 없이 남길 수도 있음 (응급 기록이 숫자 때문에 막히지 않게)
    if (!(hard && n === null)) {
      const err = validateBreathPerMin(n);
      if (err) return notify('입력 확인', err);
    }
    const log: DailyLog = {
      id: newId(),
      petId: pet.id,
      date: toDateKey(at),
      time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
      kind: 'breath',
      breathPerMin: n ?? undefined,
      breathSec: phase === 'done' ? sec : undefined,
      breathCount: phase === 'done' ? count : undefined,
      breathHard: hard ? true : undefined,
      memo: cleanText(memo),
      photos: [],
    };
    await upsert('logs', log);
    setSaved(`${log.time} ${breathDetail(log)} 저장했어요`);
    setPhase('idle');
    setCount(0);
    setManual('');
    setHard(false);
    setMemo('');
  };

  const setPlan = async (p: BreathPlan | 'none') => {
    await upsert('pets', { ...pet, breathPlan: p === 'none' ? undefined : p });
  };

  const saveVetMax = async () => {
    if (!vetMax.trim()) {
      await upsert('pets', { ...pet, breathVetMax: undefined });
      return notify('저장했어요', `기준을 비웠어요. 분당 ${BREATH_DEFAULT_MAX}회를 기준으로 봐요.`);
    }
    const n = parseNumber(vetMax);
    if (n === null || !Number.isInteger(n) || n < VET_MAX_RANGE.min || n > VET_MAX_RANGE.max) {
      return notify('입력 확인', `수의사가 정해 준 기준은 ${VET_MAX_RANGE.min} ~ ${VET_MAX_RANGE.max} 사이 숫자로 입력해 주세요.`);
    }
    await upsert('pets', { ...pet, breathVetMax: n });
    return notify('저장했어요', `분당 ${n}회를 넘으면 다시 세 보라고 알려 드릴게요.`);
  };

  const addReminder = async () => {
    if (!plan) return notify('주기를 먼저 골라 주세요', '위에서 숨 세기 주기를 고르면 그에 맞춰 일정을 만들어요.');
    const id = newId();
    await saveSchedule({
      id,
      petId: pet.id,
      title: `${pet.name} 자는 동안 숨 세기`,
      type: 'etc',
      memo: '깊이 잠들었을 때 30초 세기 (홈 > 자는 동안 숨 세기)',
      dateTime: nextEvening().toISOString(),
      repeat: plan === 'daily' ? 'daily' : 'weekly',
      remindBefore: 0,
      done: false,
    });
    await upsert('pets', { ...pet, breathScheduleId: id });
    await notify(
      '일정을 만들었어요',
      plan === 'daily'
        ? '매일 밤 10시에 알려 드려요. 시간은 일정 탭에서 바꿀 수 있어요.'
        : `매주 이 시간(밤 10시)에 알려 드려요.${plan === 'healthy' ? ' 처음 2~3주는 일주일에 2~3번이 좋아서, 일정 탭에서 다른 요일로 하나 더 만들어도 돼요.' : ''}`,
    );
  };

  return (
    <ViewModal
      title="😴 자는 동안 숨 세기"
      onClose={() => {
        stopTimer();
        onClose();
      }}
      footer={
        phase === 'idle' ? (
          <PrimaryButton label={`${sec}초 세기 시작`} onPress={start} />
        ) : phase === 'counting' ? (
          <PrimaryButton label={tap.started ? '그만 세기' : '취소'} onPress={cancelCount} />
        ) : (
          <PrimaryButton label={saving ? '저장 중…' : '생활일지에 남기기'} onPress={guard(save)} disabled={saving} />
        )
      }
    >
      {/* 지금 상태 */}
      <Card style={{ borderLeftWidth: 4, borderLeftColor: levelColor(signal.level) }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={s.title}>{pet.name}의 숨</Text>
          {signal.level !== 'ok' && <LevelBadge level={signal.level} />}
        </View>
        <Text style={{ color: color.text, marginTop: 6, lineHeight: 20 }}>{signal.used ? signal.message : '아직 센 기록이 없어요. 깊이 잠들었을 때 세어 보세요.'}</Text>
        <Text style={s.hint}>
          {base.ready ? `평소값: 분당 ${base.value}회 (처음 ${base.count}번의 중앙값)` : `평소값 만드는 중: ${Math.min(base.count, BASELINE_MIN_COUNT)}/${BASELINE_MIN_COUNT}번 (2~3주 동안)`} · 연락 기준 분당 {max}회
        </Text>
        {due && <Text style={s.hint}>🔔 {due}</Text>}
        {saved && <Text style={[s.hint, { color: color.primaryText }]}>✓ {saved}</Text>}
      </Card>

      {phase === 'idle' && (
        <Card style={{ marginTop: 12 }}>
          <Text style={s.title}>세는 법</Text>
          {breathHowTo(pet.species).map((t) => (
            <Text key={t} style={s.hint}>
              · {t}
            </Text>
          ))}
          <Text style={[s.sub, { marginTop: 10, marginBottom: 6 }]}>얼마나 셀까요?</Text>
          <SelectChips value={sec} onChange={setSec} options={BREATH_SECONDS.map((v) => ({ value: v, label: `${v}초` }))} />
          <Pressable onPress={() => setPhase('manual')} style={{ marginTop: 10 }} accessibilityRole="button" accessibilityLabel="시계로 센 숫자 바로 적기">
            <Text style={{ color: color.primary, fontWeight: '700' }}>시계로 직접 셌어요 · 숫자로 적기 ›</Text>
          </Pressable>
        </Card>
      )}

      {phase === 'counting' && (
        <Card style={{ marginTop: 12, alignItems: 'center' }}>
          <Text style={[s.title, { fontSize: 22 }]}>{tap.started ? `남은 시간 ${left}초` : '준비됐어요'}</Text>
          <Pressable
            onPressIn={onTap}
            style={{ marginTop: 14, width: 200, height: 200, borderRadius: 100, backgroundColor: color.primary, alignItems: 'center', justifyContent: 'center' }}
            accessibilityRole="button"
            accessibilityLabel={tap.started ? `숨 한 번, 지금 ${count}번` : '첫 숨에 눌러서 시작'}
          >
            <Text style={{ color: color.onPrimary, fontSize: tap.started ? 48 : 28, fontWeight: '800' }}>{tap.started ? count : '시작'}</Text>
            <Text style={{ color: color.onPrimary, fontSize: 16, fontWeight: '700' }}>{tap.started ? '숨 쉴 때마다 탭' : '첫 숨에 탭'}</Text>
          </Pressable>
          <Text style={[s.hint, { textAlign: 'center' }]}>
            {tap.started
              ? `가슴이 한 번 오르고 내리면 한 번 눌러요. ${sec}초가 되면 진동이 울리고 알아서 멈춰요.`
              : `가슴이 올라가는 첫 숨에 누르면 그때부터 ${sec}초를 재요. 첫 탭은 시작 신호라 세지 않고, 다음 숨부터 1번이에요.`}
          </Text>
          <Pressable onPress={() => setTap(breathUntap)} style={{ marginTop: 8, padding: 8 }} accessibilityRole="button" accessibilityLabel="잘못 누른 한 번 빼기">
            <Text style={{ color: color.sub, fontWeight: '600' }}>－1 잘못 눌렀어요</Text>
          </Pressable>
        </Card>
      )}

      {(phase === 'done' || phase === 'manual') && (
        <Card style={{ marginTop: 12 }}>
          {phase === 'done' ? (
            <>
              <Text style={[s.title, { fontSize: 22 }]}>분당 {result}회</Text>
              <Text style={s.sub}>
                {sec}초 동안 {count}번 셌어요
              </Text>
            </>
          ) : (
            <Field label="분당 숨 횟수" value={manual} onChangeText={setManual} keyboardType="number-pad" placeholder="예) 22" maxLength={3} />
          )}
          {result !== null && result > max && (
            <Text style={[s.hint, { color: color.danger }]}>
              분당 {max}회를 넘었어요. 한 번은 높게 나올 수 있어요. 저장한 뒤 몇 시간 안에 깊이 잠들었을 때 한 번 더 세 보세요.
            </Text>
          )}
          <Pressable onPress={() => setHard((v) => !v)} style={[s.row, { marginTop: 12 }]} accessibilityRole="checkbox" accessibilityState={{ checked: hard }} accessibilityLabel="숨쉬기 힘들어 보였어요">
            <Check on={hard} />
            <Text style={{ flex: 1, color: color.text }}>숨쉬기 힘들어 보였어요 (입 벌리고 숨쉼 · 배로 힘들게 쉼)</Text>
          </Pressable>
          {hard && <Text style={[s.hint, { color: color.danger }]}>⚠️ {BREATH_EMERGENCY}</Text>}
          <Field label="메모 (선택)" value={memo} onChangeText={setMemo} placeholder="예) 소파에서 깊이 잠듦" maxLength={200} />
          <Pressable onPress={() => setPhase('idle')} style={{ marginTop: 10 }} accessibilityRole="button">
            <Text style={{ color: color.sub, fontWeight: '600' }}>저장하지 않고 다시 세기</Text>
          </Pressable>
        </Card>
      )}

      {phase === 'idle' && (
        <>
          <Card style={{ marginTop: 12 }}>
            <Text style={s.title}>숨 세기 주기</Text>
            <Text style={s.hint}>지병 칸 글자로 자동으로 정하지 않아요. 이 아이에 맞는 걸 골라 주세요.</Text>
            <View style={{ marginTop: 8 }}>
              <SelectChips
                value={plan ?? 'none'}
                onChange={(v) => void setPlan(v)}
                options={[...PLANS.map((p) => ({ value: p as BreathPlan | 'none', label: BREATH_PLAN_LABEL[p] })), { value: 'none' as const, label: '안 정함' }]}
              />
            </View>
            {plan && <Text style={s.hint}>{BREATH_PLAN_GUIDE[plan]}</Text>}
            {plan &&
              (reminder ? (
                <Text style={s.hint}>🔔 알림 일정이 있어요: {reminder.title} (일정 탭에서 바꾸거나 지울 수 있어요)</Text>
              ) : (
                <Pressable onPress={() => void addReminder()} style={{ marginTop: 10 }} accessibilityRole="button" accessibilityLabel="숨 세기 알림 일정 만들기">
                  <Text style={{ color: color.primary, fontWeight: '700' }}>🔔 일정에 숨 세기 알림 넣기 ›</Text>
                </Pressable>
              ))}
          </Card>

          <Card style={{ marginTop: 12 }}>
            <Text style={s.title}>수의사가 정해 준 기준 (선택)</Text>
            <Text style={s.hint}>수의사가 이 아이는 몇 회를 넘으면 연락하라고 했으면 적어 주세요. 비워 두면 분당 30회예요.</Text>
            <View style={[s.row, { marginTop: 6 }]}>
              <View style={{ flex: 1 }}>
                <Field value={vetMax} onChangeText={setVetMax} keyboardType="number-pad" placeholder="예) 35" maxLength={2} accessibilityLabel="수의사가 정해 준 분당 기준" />
              </View>
              <Pressable onPress={() => void saveVetMax()} style={{ paddingHorizontal: 14, paddingVertical: 12 }} accessibilityRole="button" accessibilityLabel="기준 저장">
                <Text style={{ color: color.primary, fontWeight: '700' }}>저장</Text>
              </Pressable>
            </View>
          </Card>

          {history.length > 0 && (
            <Card style={{ marginTop: 12 }}>
              <Text style={s.title}>최근 기록</Text>
              {history.map((l) => (
                <Text key={l.id} style={[s.sub, { marginTop: 6 }, (l.breathHard || (l.breathPerMin ?? 0) > max) && { color: color.danger }]}>
                  {l.date.slice(5)} {l.time} · {breathDetail(l)}
                </Text>
              ))}
              <Text style={s.hint}>고치거나 지우려면 생활일지에서 눌러 주세요.</Text>
            </Card>
          )}

          <Card style={{ marginTop: 12 }}>
            <Text style={[s.hint, { marginTop: 0 }]}>🚨 {BREATH_EMERGENCY}</Text>
            <Text style={s.hint}>{BREATH_DISCLAIMER}</Text>
          </Card>
        </>
      )}
    </ViewModal>
  );
}
