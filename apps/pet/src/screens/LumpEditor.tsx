import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Chip, ChipRow, DateTimeField, Label, newId, SelectChips, toDateKey, useDialog } from '@daro/app-core';
import type { DailyLog, LumpSign, LumpView, Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { Field, FormModal, s } from '../components/common.tsx';
import { BodyMap } from '../components/BodyMap.tsx';
import { Check } from '../components/Check.tsx';
import { dateFromKey } from '../components/OptionalDate.tsx';
import { PhotoField } from '../components/PhotoField.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { LUMP_VIEW_LABEL, LUMP_VIEWS, onBody, placeLabel, placeOptions } from '../logic/bodyMap.ts';
import { LUMP_SIGN_LABEL, LUMP_SIGNS, LUMP_SIZE_PRESETS, LUMP_TEXT, parseLumpCm, signsOf, syncLumpInfo, validateSpot, type Lump } from '../logic/lump.ts';
import { cleanText, LIMITS, validateNotFuture } from '../logic/validate.ts';
import { color } from '../theme.ts';

const pad = (n: number) => String(n).padStart(2, '0');

function whenOf(l: DailyLog): Date {
  const d = dateFromKey(l.date);
  const [h, m] = l.time.split(':').map(Number);
  d.setHours(h || 0, m || 0);
  return d;
}

/**
 * 혹 적기: 새 혹 / 같은 혹 다시 재기(lump) / 적은 기록 고치기(initial)
 * 생활일지 한 줄로 저장 (가족 공유·백업은 다른 기록과 같음). AI 로 보내지 않음
 */
export function LumpEditor({ pet, lump, initial, vet: startVet = false, onClose }: { pet: Pet; lump?: Lump; initial?: DailyLog; vet?: boolean; onClose: () => void }) {
  const { upsert, remove } = useAppData();
  const { notify, confirm } = useDialog();
  const { saving, guard } = useSaveGuard();
  const [photosLoading, setPhotosLoading] = useState(false);
  const last = lump?.records[lump.records.length - 1];
  const from = initial ?? last;
  // 고치는 기록이 그 혹의 하나뿐인 기록이거나 새 혹이면 '없어졌어요'를 묻지 않음
  const isFollowUp = initial ? !!lump && lump.records[0].id !== initial.id : !!lump;

  const [view, setView] = useState<LumpView>(from?.lumpView ?? 'left');
  const [spot, setSpot] = useState<{ view: LumpView; x: number; y: number } | null>(from ? { view: from.lumpView!, x: from.lumpX!, y: from.lumpY! } : null);
  const [byName, setByName] = useState(false);
  const [missed, setMissed] = useState(false);
  const [when, setWhen] = useState(initial ? whenOf(initial) : new Date());
  const [since, setSince] = useState(initial?.lumpSince ?? lump?.since ?? toDateKey(new Date()));
  const [cm, setCm] = useState(initial?.lumpMm ? String(initial.lumpMm / 10) : '');
  const [rough, setRough] = useState(!!initial?.lumpRough);
  const [signs, setSigns] = useState<LumpSign[]>(initial ? signsOf(initial) : []);
  const [nipple, setNipple] = useState(!!from?.lumpNipple);
  const [shot, setShot] = useState(!!from?.lumpShot);
  const [vet, setVet] = useState(initial ? !!initial.lumpVet : startVet);
  const [gone, setGone] = useState(!!initial?.lumpGone);
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [photos, setPhotos] = useState<string[]>(initial?.photos ?? []);

  const pick = (x: number, y: number) => {
    if (!onBody(pet.species, view, x, y)) return setMissed(true);
    setMissed(false);
    setSpot({ view, x, y });
  };
  const toggle = (v: LumpSign) => setSigns((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  const typed = parseLumpCm(cm).mm;

  const save = async () => {
    const spotErr = validateSpot(pet.species, spot);
    if (spotErr) return notify('입력 확인', spotErr);
    const size = gone ? {} : parseLumpCm(cm);
    if (size.error) return notify('입력 확인', size.error);
    const date = toDateKey(when);
    const future = validateNotFuture(date) ?? validateNotFuture(since);
    if (future) return notify('입력 확인', future);
    const id = initial?.id ?? newId();
    await upsert('logs', {
      id,
      petId: pet.id,
      date,
      time: `${pad(when.getHours())}:${pad(when.getMinutes())}`,
      kind: 'lump',
      lumpId: initial?.lumpId ?? lump?.id ?? newId(),
      lumpView: spot!.view,
      lumpX: Math.round(spot!.x * 1000) / 1000,
      lumpY: Math.round(spot!.y * 1000) / 1000,
      lumpMm: size.mm,
      lumpRough: size.mm && rough ? true : undefined,
      lumpSince: since > date ? date : since,
      lumpSigns: !gone && signs.length ? LUMP_SIGNS.filter((v) => signs.includes(v)) : undefined,
      lumpNipple: nipple ? true : undefined,
      lumpShot: shot ? true : undefined,
      lumpVet: vet ? true : undefined,
      lumpGone: gone ? true : undefined,
      memo: cleanText(memo),
      photos,
    });
    if (lump) for (const r of syncLumpInfo(lump, id, { since, nipple, shot })) await upsert('logs', r);
    onClose();
  };

  const del = initial
    ? async () => {
        if (await confirm({ title: '혹 기록 삭제', message: `${initial.date}에 적은 혹 기록을 삭제할까요? 첨부 사진도 함께 지워져요.`, confirmText: '삭제', destructive: true })) {
          await remove('logs', initial.id);
          onClose();
        }
      }
    : undefined;

  const here = spot && spot.view === view ? spot : null;
  return (
    <FormModal title={initial ? '혹 기록 수정' : lump ? `${lump.no}번 혹 다시 적기` : '새 혹 적기'} onClose={onClose} onSave={guard(save)} onDelete={del && guard(del)} saving={saving} photosLoading={photosLoading}>
      <Text style={[s.hint, { color: color.danger, marginTop: 0 }]}>🚨 {LUMP_TEXT.emergency}</Text>

      <Label>어디에 있어요?</Label>
      <SelectChips
        value={view}
        onChange={(v) => {
          setView(v);
          setMissed(false);
        }}
        options={LUMP_VIEWS.map((v) => ({ value: v, label: v === 'belly' ? '배 쪽' : `${LUMP_VIEW_LABEL[v]} 옆` }))}
      />
      <View style={{ backgroundColor: color.card, borderRadius: 16, padding: 12, marginTop: 10 }}>
        <BodyMap
          species={pet.species}
          view={view}
          marks={here ? [{ key: 'spot', x: here.x, y: here.y, tone: color.primary }] : []}
          onSpot={pick}
          label={`몸 그림 ${LUMP_VIEW_LABEL[view]}. 누르기 어려우면 아래 '부위로 고르기'를 써 주세요`}
        />
        {view === 'belly' && <Text style={[s.hint, { textAlign: 'center' }]}>누워서 배를 보인 모습이라, 그림 왼쪽이 아이의 오른쪽이에요.</Text>}
        <Text style={{ textAlign: 'center', marginTop: 8, fontWeight: '700', color: missed ? color.danger : spot ? color.primaryText : color.sub }}>
          {missed ? '몸 그림 위를 눌러 주세요.' : spot ? `📍 ${placeLabel(pet.species, spot.view, spot.x, spot.y)}` : '혹이 있는 자리를 눌러 주세요'}
        </Text>
      </View>
      <Pressable onPress={() => setByName((v) => !v)} style={{ paddingVertical: 10 }} accessibilityRole="button" accessibilityState={{ expanded: byName }}>
        <Text style={{ color: color.primary, fontWeight: '700' }}>{byName ? '▾' : '▸'} 그림 대신 부위로 고르기</Text>
      </Pressable>
      {byName && (
        <ChipRow>
          {placeOptions(pet.species, view).map((o) => (
            <Chip key={o.label} label={o.label} selected={!!here && here.x === o.x && here.y === o.y} onPress={() => pick(o.x, o.y)} />
          ))}
        </ChipRow>
      )}

      {isFollowUp && (
        <>
          <Label>지금 만져져요?</Label>
          <SelectChips value={gone ? 'gone' : 'here'} onChange={(v) => setGone(v === 'gone')} options={[{ value: 'here', label: '아직 있어요' }, { value: 'gone', label: '없어졌어요 (떼어 냈어요)' }]} />
        </>
      )}

      {!gone && (
        <>
          <Label>크기 (가장 긴 쪽, cm)</Label>
          <Field
            value={cm}
            onChangeText={(v) => {
              setCm(v);
              setRough(false);
            }}
            keyboardType="decimal-pad"
            placeholder="예) 0.8 · 못 쟀으면 비워 두세요"
            maxLength={5}
            accessibilityLabel="혹 크기 센티미터"
          />
          <View style={{ height: 8 }} />
          <ChipRow>
            {LUMP_SIZE_PRESETS.map((p) => (
              <Chip
                key={p.mm}
                label={p.label}
                selected={rough && typed === p.mm}
                onPress={() => {
                  setCm(String(p.mm / 10));
                  setRough(true);
                }}
              />
            ))}
          </ChipRow>
          <Text style={s.hint}>{LUMP_TEXT.howTo}</Text>

          <Label>달라진 점이 있어요? (여러 개 골라도 돼요)</Label>
          <ChipRow>
            {LUMP_SIGNS.map((v) => (
              <Chip key={v} label={LUMP_SIGN_LABEL[v]} selected={signs.includes(v)} onPress={() => toggle(v)} />
            ))}
          </ChipRow>
        </>
      )}

      <Label>해당하면 체크해 주세요</Label>
      <CheckRow on={nipple} onPress={() => setNipple((v) => !v)} text="젖꼭지 근처예요" />
      {(pet.species !== 'dog' || shot) && <CheckRow on={shot} onPress={() => setShot((v) => !v)} text="주사 맞았던 자리예요" />}
      <CheckRow on={vet} onPress={() => setVet((v) => !v)} text="이날 병원에 보여 줬어요" />
      {vet && <Text style={s.hint}>들은 말을 메모에 적어 두세요. 다음부터는 이날과 비교해서 달라지면 알려 드려요.</Text>}

      <Label>처음 발견한 날</Label>
      <DateTimeField value={dateFromKey(since)} onChange={(d) => setSince(toDateKey(d))} modes={['date']} maximumDate={new Date()} />
      <Label>적는 날짜·시간</Label>
      <DateTimeField value={when} onChange={setWhen} maximumDate={new Date()} />
      <Field label="메모 (선택)" value={memo} onChangeText={setMemo} multiline maxLength={LIMITS.text} placeholder="예) 말랑하고 피부랑 같이 움직여요" />
      <PhotoField photos={photos} onChange={setPhotos} onLoadingChange={setPhotosLoading} />
      <Text style={s.hint}>사진은 다른 기록 사진처럼 폰과 가족 공유에만 저장돼요. AI에는 보내지 않아요.</Text>
    </FormModal>
  );
}

function CheckRow({ on, onPress, text }: { on: boolean; onPress: () => void; text: string }) {
  return (
    <Pressable onPress={onPress} style={[s.row, { paddingVertical: 8 }]} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={text}>
      <Check on={on} />
      <Text style={{ flex: 1, color: color.text, fontSize: 15 }}>{text}</Text>
    </Pressable>
  );
}
