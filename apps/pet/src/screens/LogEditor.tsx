import React, { useState } from 'react';
import { Text } from 'react-native';
import { color } from '../theme.ts';
import { Label, newId, SelectChips, useDialog, DateTimeField } from '@daro/app-core';
import type { DailyLog, DoseStatus, LogKind, PeeStatus, PoopStatus, VomitType } from '../types.ts';
import { DOSE_LABEL, LOG_EMOJI, LOG_LABEL, PEE_LABEL, POOP_LABEL, VOMIT_LABEL } from '../labels.ts';
import { useAppData } from '../state/AppData.tsx';
import { Field, FormModal, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { PhotoField } from '../components/PhotoField.tsx';
import { cleanText, LIMITS, parseNumber, validateAmount, validateNotFuture } from '../logic/validate.ts';
import { dateFromKey } from '../components/OptionalDate.tsx';
import { toDateKey } from '@daro/app-core';

const pad = (n: number) => String(n).padStart(2, '0');

export function LogEditor({
  petId,
  kind: initialKind = 'meal',
  date,
  initial,
  onClose,
}: {
  petId: string;
  kind?: LogKind;
  date: string;
  initial?: DailyLog;
  onClose: () => void;
}) {
  const [photosLoading, setPhotosLoading] = useState(false);
  const { saving, guard } = useSaveGuard();
  const { upsert, remove } = useAppData();
  const { notify, confirm } = useDialog();
  const now = new Date();
  const startAt = initial
    ? (() => {
        const d = dateFromKey(initial.date);
        const [h, m] = initial.time.split(':').map(Number);
        d.setHours(h, m);
        return d;
      })()
    : (() => {
        const d = dateFromKey(date);
        d.setHours(now.getHours(), now.getMinutes());
        return d;
      })();
  const [when, setWhen] = useState(startAt);
  const [kind, setKind] = useState<LogKind>(initial?.kind ?? initialKind);
  const [amount, setAmount] = useState(initial?.amount ? String(initial.amount) : '');
  const [food, setFood] = useState(initial?.food ?? '');
  const [poop, setPoop] = useState<PoopStatus>(initial?.poop ?? 'normal');
  const [pee, setPee] = useState<PeeStatus>(initial?.pee ?? 'normal');
  const [vomit, setVomit] = useState<VomitType>(initial?.vomit ?? 'food');
  const [medicine, setMedicine] = useState(initial?.medicine ?? '');
  const [dose, setDose] = useState<DoseStatus>(initial?.dose ?? 'given');
  const [supplement, setSupplement] = useState<boolean>(initial?.supplement ?? false);
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [photos, setPhotos] = useState<string[]>(initial?.photos ?? []);

  const save = async () => {
    const amt = amount.trim() ? parseNumber(amount) : null;
    if (amount.trim() && amt === null) return notify('입력 확인', '양은 숫자로 입력해 주세요.');
    const future = validateNotFuture(toDateKey(when));
    if (future) return notify('입력 확인', future);
    if (kind === 'meal' || kind === 'water') {
      const err = validateAmount(kind, amt);
      if (err) return notify('입력 확인', err);
    }
    if (kind === 'note' && !memo.trim() && !photos.length) return notify('입력 확인', '메모나 사진을 입력해 주세요.');
    if (kind === 'medicine' && !medicine.trim()) return notify('입력 확인', supplement ? '영양제 이름을 입력해 주세요.' : '약 이름을 입력해 주세요.');
    await upsert('logs', {
      id: initial?.id ?? newId(),
      petId,
      date: toDateKey(when),
      time: `${pad(when.getHours())}:${pad(when.getMinutes())}`,
      kind,
      amount: kind === 'meal' || kind === 'water' ? (amt ?? undefined) : undefined,
      food: kind === 'meal' ? cleanText(food, LIMITS.short) : undefined,
      poop: kind === 'poop' ? poop : undefined,
      pee: kind === 'pee' ? pee : undefined,
      vomit: kind === 'vomit' ? vomit : undefined,
      medicine: kind === 'medicine' ? cleanText(medicine, LIMITS.short) : undefined,
      dose: kind === 'medicine' ? dose : undefined,
      supplement: kind === 'medicine' && supplement ? true : undefined,
      // 일정에서 남긴 투약 기록은 어느 일정·회차인지 그대로 둠
      scheduleId: kind === 'medicine' ? initial?.scheduleId : undefined,
      dueAt: kind === 'medicine' ? initial?.dueAt : undefined,
      memo: cleanText(memo),
      photos,
    });
    onClose();
  };

  const del = initial
    ? async () => {
        if (await confirm({ title: '기록 삭제', message: '이 기록을 삭제할까요?', confirmText: '삭제', destructive: true })) {
          await remove('logs', initial.id);
          onClose();
        }
      }
    : undefined;

  return (
    <FormModal photosLoading={photosLoading} title={initial ? '기록 수정' : `${LOG_LABEL[kind]} 기록`} onClose={onClose} onSave={guard(save)} onDelete={del && guard(del)} saving={saving}>
      <Label>종류</Label>
      <SelectChips
        value={kind}
        onChange={setKind}
        options={(Object.keys(LOG_LABEL) as LogKind[]).map((k) => ({ value: k, label: `${LOG_EMOJI[k]} ${LOG_LABEL[k]}` }))}
      />
      <Label>날짜·시간</Label>
      <DateTimeField value={when} onChange={setWhen} maximumDate={new Date()} />

      {kind === 'meal' && (
        <>
          <Field label="사료·간식" value={food} onChangeText={setFood} placeholder="예) 연어 사료" maxLength={LIMITS.short} />
          <Field label="양 (g, 선택)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="예) 90" maxLength={7} />
        </>
      )}
      {kind === 'water' && <Field label="음수량 (ml, 선택)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="예) 250" maxLength={7} />}
      {kind === 'poop' && (
        <>
          <Label>배변 상태</Label>
          <SelectChips value={poop} onChange={setPoop} options={(Object.keys(POOP_LABEL) as PoopStatus[]).map((k) => ({ value: k, label: POOP_LABEL[k] }))} />
        </>
      )}
      {kind === 'pee' && (
        <>
          <Label>소변 상태</Label>
          <SelectChips value={pee} onChange={setPee} options={(Object.keys(PEE_LABEL) as PeeStatus[]).map((k) => ({ value: k, label: PEE_LABEL[k] }))} />
          {pee === 'strain' && <Text style={[s.hint, { color: color.danger }]}>⚠️ 화장실에서 힘주는데 안 나오면 막혔을 수 있어요. 수컷 고양이는 특히 응급이라 바로 병원에 가 보세요.</Text>}
          {pee === 'blood' && <Text style={[s.hint, { color: color.danger }]}>⚠️ 피 섞인 소변은 병원 진료를 권장해요.</Text>}
        </>
      )}
      {kind === 'vomit' && (
        <>
          <Label>구토 종류</Label>
          <SelectChips value={vomit} onChange={setVomit} options={(Object.keys(VOMIT_LABEL) as VomitType[]).map((k) => ({ value: k, label: VOMIT_LABEL[k] }))} />
        </>
      )}
      {kind === 'medicine' && (
        <>
          <Label>약 · 영양제</Label>
          <SelectChips value={supplement ? 'sup' : 'med'} onChange={(v) => setSupplement(v === 'sup')} options={[{ value: 'med', label: '💊 약' }, { value: 'sup', label: '🌿 영양제' }]} />
          <Field label={supplement ? '영양제 이름 *' : '약 이름 *'} value={medicine} onChangeText={setMedicine} placeholder={supplement ? '예) 관절 영양제, 유산균' : '예) 심장사상충 예방약'} maxLength={LIMITS.short} />
          <Label>줬는지</Label>
          <SelectChips value={dose} onChange={setDose} options={(Object.keys(DOSE_LABEL) as DoseStatus[]).map((k) => ({ value: k, label: DOSE_LABEL[k] }))} />
        </>
      )}
      <Field label={kind === 'note' ? '메모 (일기)' : '메모 (선택)'} value={memo} onChangeText={setMemo} multiline maxLength={LIMITS.text} placeholder="특이사항을 적어 주세요" />
      <PhotoField photos={photos} onChange={setPhotos} onLoadingChange={setPhotosLoading} />
    </FormModal>
  );
}
