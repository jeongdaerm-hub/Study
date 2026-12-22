import React, { useState } from 'react';
import { Text } from 'react-native';
import { DateTimeField, Label, newId, notificationsSupported, REMIND_OPTIONS, REPEAT_LABEL, SelectChips, useDialog, type Repeat } from '@daro/app-core';
import type { Schedule, ScheduleType } from '../types.ts';
import { SCHEDULE_EMOJI, SCHEDULE_LABEL } from '../labels.ts';
import { useAppData } from '../state/AppData.tsx';
import { isDoseType } from '../logic/doses.ts';
import { autoStartsAfterDue } from '../logic/autoDose.ts';
import { cleanText, LIMITS } from '../logic/validate.ts';
import { Field, FormModal, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { color } from '../theme.ts';

const REPEATS: Repeat[] = ['none', 'daily', 'weekly', 'monthly'];
const PLACEHOLDER: Record<ScheduleType, string> = {
  vaccine: '예) 광견병 접종',
  medicine: '예) 심장사상충 예방약',
  supplement: '예) 관절 영양제, 유산균',
  hospital: '예) 신장 수치 재검',
  grooming: '예) 미용 예약',
  etc: '예) 사료 주문',
};

/** '오늘 08:30' / '12-21 08:30' (지난 회차 안내용) */
function dueText(d: Date, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return `${sameDay ? '오늘' : `${p(d.getMonth() + 1)}-${p(d.getDate())}`} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function defaultTime(): Date {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d;
}

export function ScheduleEditor({ petId, initial, onClose }: { petId: string; initial?: Schedule; onClose: () => void }) {
  const { saveSchedule, recordDose, remove } = useAppData();
  const { notify, confirm } = useDialog();
  const { saving, guard } = useSaveGuard();
  const [type, setType] = useState<ScheduleType>(initial?.type ?? 'medicine');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [when, setWhen] = useState(initial ? new Date(initial.dateTime) : defaultTime());
  const [remind, setRemind] = useState(initial?.remindBefore ?? 0);
  const [repeat, setRepeat] = useState<Repeat>(initial?.repeat ?? (isDoseType(type) ? 'daily' : 'none'));
  const [memo, setMemo] = useState(initial?.memo ?? '');
  // 영양제: 시간 되면 '줬어요' 자동 기록 (못 준 날은 생활일지에서 지움)
  const [auto, setAuto] = useState(initial?.autoGiven === true);

  const save = async () => {
    if (repeat === 'none' && when.getTime() < Date.now() && !initial) {
      const ok = await confirm({ title: '지난 시간', message: '이미 지난 시간이라 알림은 울리지 않아요. 그래도 저장할까요?', confirmText: '저장' });
      if (!ok) return;
    }
    const t = cleanText(title, LIMITS.short) || SCHEDULE_LABEL[type];
    if (t.length > LIMITS.short) return notify('입력 확인', '제목이 너무 길어요.');
    const autoOn = type === 'supplement' && auto;
    // 자동 기록을 새로 켜는데 첫 회차가 이미 지났으면, 그 회차는 자동으로 안 적히니 줬는지 먼저 물어봄 (2026-12 웹 점검 U9)
    let givenPast = false;
    if (autoStartsAfterDue({ autoOn, wasAuto: initial?.autoGiven === true, when, now: new Date() })) {
      givenPast = await confirm({
        title: '이번 회차는 자동으로 안 적혀요',
        message: `${dueText(when)}은 이미 지나서 자동 기록은 다음 회차부터예요.\n이번 회차에 이미 줬다면 지금 '줬어요'로 남길까요?`,
        confirmText: '줬어요 기록',
        cancelText: '안 줬어요',
      });
    }
    const id = initial?.id ?? newId();
    await saveSchedule({
      id,
      petId,
      type,
      title: t,
      memo: cleanText(memo),
      dateTime: when.toISOString(),
      remindBefore: remind,
      repeat,
      done: false,
      notificationId: initial?.notificationId,
      // 켠 순간부터만 자동 기록 (이미 지난 시간은 거슬러 만들지 않음)
      ...(autoOn ? { autoGiven: true, autoSince: initial?.autoGiven && initial.autoSince ? initial.autoSince : new Date().toISOString() } : {}),
    });
    // 이번(지난) 회차를 줬어요로 남기고 다음 회차로 넘김 = 홈에서 [줬어요]를 누른 것과 같음
    if (givenPast) await recordDose(id, 'given');
    onClose();
  };
  const del = initial
    ? async () => {
        if (await confirm({ title: '일정 삭제', message: `'${initial.title}' 일정과 알림을 삭제할까요?`, confirmText: '삭제', destructive: true })) {
          await remove('schedules', initial.id);
          onClose();
        }
      }
    : undefined;

  return (
    <FormModal title={initial ? '일정 수정' : '새 일정'} onClose={onClose} onSave={guard(save)} onDelete={del && guard(del)} saving={saving}>
      <Label>종류</Label>
      <SelectChips
        value={type}
        onChange={(t) => {
          setType(t);
          if (!initial && isDoseType(t)) setRepeat('daily');
        }}
        options={(Object.keys(SCHEDULE_LABEL) as ScheduleType[]).map((k) => ({ value: k, label: `${SCHEDULE_EMOJI[k]} ${SCHEDULE_LABEL[k]}` }))}
      />
      <Field label="제목" value={title} onChangeText={setTitle} placeholder={PLACEHOLDER[type]} maxLength={LIMITS.short} />
      <Label>날짜와 시간</Label>
      <DateTimeField value={when} onChange={setWhen} />
      <Label>알림</Label>
      <SelectChips value={remind} onChange={setRemind} options={REMIND_OPTIONS.map((o) => ({ value: o.minutes, label: o.label }))} />
      <Label>반복</Label>
      <SelectChips value={repeat} onChange={setRepeat} options={REPEATS.map((r) => ({ value: r, label: REPEAT_LABEL[r] }))} />
      {type === 'supplement' && (
        <>
          <Label>줬어요 기록</Label>
          <SelectChips
            value={auto ? 'auto' : 'manual'}
            onChange={(v) => setAuto(v === 'auto')}
            options={[
              { value: 'manual', label: '🙋 줄 때 직접 누르기' },
              { value: 'auto', label: '⏰ 시간 되면 자동 기록' },
            ]}
          />
          {auto && (
            <Text style={[s.hint, { color: color.sub }]}>
              정한 시간이 되면 생활일지에 '줬어요'가 자동으로 적혀요. 못 준 날은 홈 '오늘 할 일'에서 [못 줬어요]를 눌러 주세요. 미리 알면 일정의 [건너뜀]을 눌러도 돼요.
            </Text>
          )}
          {autoStartsAfterDue({ autoOn: auto, wasAuto: initial?.autoGiven === true, when, now: new Date() }) && (
            <Text style={[s.hint, { color: color.warn, fontWeight: '700' }]}>⏰ {dueText(when)}은 이미 지나서 자동 기록은 다음 회차부터예요. 저장할 때 이번 회차에 줬는지 물어볼게요.</Text>
          )}
        </>
      )}
      <Field label="메모" value={memo} onChangeText={setMemo} multiline maxLength={LIMITS.text} placeholder="예) 공복 8시간 유지, 용량 1정" />
      {!notificationsSupported && <Text style={[s.hint, { color: color.warn }]}>※ 웹 미리보기에서는 알림이 울리지 않아요. 앱에서는 설정한 시간에 알려드려요.</Text>}
    </FormModal>
  );
}
