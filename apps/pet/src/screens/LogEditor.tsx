import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Chip, ChipRow, Label, newId, SelectChips, useDialog, DateTimeField } from '@daro/app-core';
import type { DailyLog, DoseStatus, FaceScore, FaceScores, FaceUnit, LogKind, MoodSign, PeeStatus, PoopStatus, VomitType } from '../types.ts';
import { DOSE_LABEL, logEmoji, POOP_BLOOD_HINT, LOG_LABEL, moodSignLabel, PEE_LABEL, peeLabel, POOP_LABEL, VOMIT_LABEL, vomitTypesFor } from '../labels.ts';
import { logKindsFor } from '../logic/speciesView.ts';
import { isMaleDog } from '../logic/pee.ts';
import { completeFace, FACE_GUIDE, FACE_HINT, FACE_LABEL, FACE_SCORE_LABEL, FACE_UNITS, isFaceScores, MOOD_DISCLAIMER, POSITIVE_SIGNS, signsFor } from '../logic/mood.ts';
import { color } from '../theme.ts';
import { soundDetail } from '../logic/sound.ts';
import { useAppData } from '../state/AppData.tsx';
import { Field, FormModal, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { PhotoField } from '../components/PhotoField.tsx';
import { cleanText, LIMITS, parseNumber, validateAmount, validateNotFuture, validateWalkMin } from '../logic/validate.ts';
import { dateFromKey } from '../components/OptionalDate.tsx';
import { toDateKey } from '@daro/app-core';
import { recentFoods } from '../logic/delight.ts';
import { cleanPoopScore, POOP_SCORE_DEFAULT, POOP_SCORE_HINT, POOP_SCORE_HINT_CAT, POOP_SCORE_RANGE, poopScoreText, scoreable } from '../logic/poopScore.ts';
import { breathDetail } from '../logic/breath.ts';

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
  const { db, upsert, remove } = useAppData();
  const pet = db.pets.find((p) => p.id === petId);
  const species = pet?.species ?? 'other';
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
  const [walkMin, setWalkMin] = useState(initial?.walkMin ? String(initial.walkMin) : '');
  const [food, setFood] = useState(initial?.food ?? '');
  const [poop, setPoop] = useState<PoopStatus>(initial?.poop ?? 'normal');
  // 대변 점수 (선택): 새 기록은 상태의 기본값을 골라 둠, 예전 기록은 고른 적 없으면 비워 둠 ('안 매김')
  const [poopScore, setPoopScore] = useState<number | 'unsure' | null>(
    initial ? (initial.poopScoreUnsure ? 'unsure' : (initial.poop && cleanPoopScore(initial.poop, initial.poopScore)) ?? null) : (POOP_SCORE_DEFAULT.normal ?? null),
  );
  const changePoop = (p: PoopStatus) => {
    setPoop(p);
    // 상태를 바꾸면 그 상태의 기본 점수로 (범위 밖 점수가 남지 않게). '잘 모르겠음'은 그대로
    setPoopScore((cur) => (cur === 'unsure' && scoreable(p) ? cur : (POOP_SCORE_DEFAULT[p] ?? null)));
  };
  const [pee, setPee] = useState<PeeStatus>(initial?.pee ?? 'normal');
  const [vomit, setVomit] = useState<VomitType>(initial?.vomit ?? 'food');
  const [medicine, setMedicine] = useState(initial?.medicine ?? '');
  const [dose, setDose] = useState<DoseStatus>(initial?.dose ?? 'given');
  const [supplement, setSupplement] = useState<boolean>(initial?.supplement ?? false);
  const [memo, setMemo] = useState(initial?.memo ?? '');
  const [photos, setPhotos] = useState<string[]>(initial?.photos ?? []);
  const [signs, setSigns] = useState<MoodSign[]>(initial?.signs ?? []);
  const [faceOn, setFaceOn] = useState<boolean>(!!initial?.face);
  // 새로 켤 때는 아무 칸도 골라 두지 않음 (안 본 칸이 '없음'으로 저장되면 '편안해 보여요'로 잘못 보임)
  const [face, setFace] = useState<Partial<FaceScores>>(initial?.face && isFaceScores(initial.face) ? initial.face : {});
  const toggleSign = (v: MoodSign) => setSigns((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  const setFaceUnit = (u: FaceUnit, v: FaceScore) => setFace((cur) => ({ ...cur, [u]: v }));
  const useFace = kind === 'mood' && species === 'cat' && faceOn;
  const foods = recentFoods(db.logs, petId);

  const save = async () => {
    const amt = amount.trim() ? parseNumber(amount) : null;
    if (amount.trim() && amt === null) return notify('입력 확인', '양은 숫자로 입력해 주세요.');
    const future = validateNotFuture(toDateKey(when));
    if (future) return notify('입력 확인', future);
    if (kind === 'meal' || kind === 'water') {
      const err = validateAmount(kind, amt);
      if (err) return notify('입력 확인', err);
    }
    const walkN = kind === 'walk' && walkMin.trim() ? parseNumber(walkMin) : null;
    if (kind === 'walk' && walkMin.trim()) {
      if (walkN === null) return notify('입력 확인', '산책 시간은 숫자(분)로 입력해 주세요.');
      const err = validateWalkMin(walkN);
      if (err) return notify('입력 확인', err);
    }
    if (kind === 'note' && !memo.trim() && !photos.length) return notify('입력 확인', '메모나 사진을 입력해 주세요.');
    const faceValue = useFace ? completeFace(face) : null;
    if (useFace && !faceValue) {
      const left = FACE_UNITS.filter((u) => face[u] === undefined).map((u) => FACE_LABEL[u]);
      return notify('입력 확인', `표정 체크는 5칸을 모두 골라 주세요. 아직 안 고른 칸: ${left.join(', ')}. 잘 안 보이면 '조금·모르겠음'을 고르거나 표정 체크를 '안 함'으로 바꿔 주세요.`);
    }
    if (kind === 'mood' && !signs.length && !useFace && !memo.trim()) return notify('입력 확인', '본 행동을 하나 이상 고르거나 메모를 적어 주세요.');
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
      poopScore: kind === 'poop' && typeof poopScore === 'number' ? cleanPoopScore(poop, poopScore) : undefined,
      poopScoreUnsure: kind === 'poop' && poopScore === 'unsure' && scoreable(poop) ? true : undefined,
      pee: kind === 'pee' ? pee : undefined,
      vomit: kind === 'vomit' ? vomit : undefined,
      medicine: kind === 'medicine' ? cleanText(medicine, LIMITS.short) : undefined,
      dose: kind === 'medicine' ? dose : undefined,
      supplement: kind === 'medicine' && supplement ? true : undefined,
      // 일정에서 남긴 투약 기록은 어느 일정·회차인지 그대로 둠
      scheduleId: kind === 'medicine' ? initial?.scheduleId : undefined,
      dueAt: kind === 'medicine' ? initial?.dueAt : undefined,
      signs: kind === 'mood' && signs.length ? signs : undefined,
      face: faceValue ?? undefined,
      sounds: kind === 'sound' ? initial?.sounds : undefined,
      listenMin: kind === 'sound' ? initial?.listenMin : undefined,
      walkMin: kind === 'walk' && walkN ? Math.round(walkN) : undefined,
      // 숨 세기 기록은 '숨 세기' 화면에서 센 값 그대로 (여기서는 메모·사진만 고침)
      breathPerMin: kind === 'breath' ? initial?.breathPerMin : undefined,
      breathSec: kind === 'breath' ? initial?.breathSec : undefined,
      breathCount: kind === 'breath' ? initial?.breathCount : undefined,
      breathHard: kind === 'breath' ? initial?.breathHard : undefined,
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
        // 소리 기록은 '소리 듣기'로만 생김 (직접 입력 없음, 고칠 때는 메모·사진만). 산책은 강아지만
        options={logKindsFor(species, initial?.kind)
          .map((k) => ({ value: k, label: `${logEmoji(k, species)} ${LOG_LABEL[k]}` }))}
      />
      <Label>날짜·시간</Label>
      <DateTimeField value={when} onChange={setWhen} maximumDate={new Date()} />

      {!!initial?.copiedFrom && <Text style={[s.hint, { marginTop: 8 }]}>🔁 '어제랑 같게'로 옮긴 기록이에요. 확인하고 저장하면 '전날 복사' 표시가 사라져요.</Text>}
      {kind === 'meal' && (
        <>
          <Field label="사료·간식" value={food} onChangeText={setFood} placeholder="예) 연어 사료" maxLength={LIMITS.short} />
          {/* 최근에 먹인 사료를 칩으로 (U4: 매번 다시 타이핑하지 않게). 양이 비어 있으면 그때 양도 같이 채움 */}
          {!initial && foods.length > 0 && (
            <ChipRow>
              {foods.map((f) => (
                <Chip
                  key={f.food}
                  label={f.amount ? `${f.food} ${f.amount}g` : f.food}
                  selected={food.trim() === f.food}
                  onPress={() => {
                    setFood(f.food);
                    if (!amount.trim() && f.amount) setAmount(String(f.amount));
                  }}
                />
              ))}
            </ChipRow>
          )}
          <Field label="양 (g, 선택)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="예) 90" maxLength={7} />
        </>
      )}
      {kind === 'water' && <Field label="음수량 (ml, 선택)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="예) 250" maxLength={7} />}
      {kind === 'walk' && (
        <>
          <Field label="산책 시간 (분, 선택)" value={walkMin} onChangeText={setWalkMin} keyboardType="number-pad" placeholder="예) 30" maxLength={3} />
          <Text style={s.hint}>대부분의 강아지는 하루 1~2번 이상 산책이 기본이에요. 나이·품종·건강에 따라 달라서 수의사와 맞춰 주세요.</Text>
        </>
      )}
      {kind === 'poop' && (
        <>
          <Label>배변 상태</Label>
          <SelectChips value={poop} onChange={changePoop} options={(Object.keys(POOP_LABEL) as PoopStatus[]).map((k) => ({ value: k, label: POOP_LABEL[k] }))} />
          <Text style={s.hint}>{POOP_BLOOD_HINT}</Text>
          {scoreable(poop) && (
            <>
              <Label>대변 점수 (1~7, 선택)</Label>
              <SelectChips
                value={poopScore ?? 'none'}
                onChange={(v) => setPoopScore(v === 'none' ? null : v)}
                options={[
                  ...(POOP_SCORE_RANGE[poop] ?? []).map((n) => ({ value: n as number | 'unsure' | 'none', label: `${n}점` })),
                  ...(species === 'cat' ? [{ value: 'unsure' as const, label: '잘 모르겠음' }] : []),
                  { value: 'none' as const, label: '안 매김' },
                ]}
              />
              {typeof poopScore === 'number' && <Text style={s.hint}>{poopScore}점: {poopScoreText(poopScore, species)}</Text>}
              <Text style={s.hint}>{species === 'cat' ? POOP_SCORE_HINT_CAT : POOP_SCORE_HINT}</Text>
            </>
          )}
        </>
      )}
      {kind === 'pee' && (
        <>
          <Label>소변 상태</Label>
          <SelectChips value={pee} onChange={setPee} options={(Object.keys(PEE_LABEL) as PeeStatus[]).map((k) => ({ value: k, label: peeLabel(k, species) }))} />
          {pee === 'strain' &&
            (species === 'dog' ? (
              <Text style={[s.hint, { color: color.danger }]}>
                ⚠️ 힘주는데 소변이 안 나오면 막혔을 수 있어요. {pet && isMaleDog(pet) ? '수컷 강아지는 결석으로 막히기도 해서 특히 응급이라 바로 병원에 가 보세요.' : '바로 병원에 문의하세요.'}
              </Text>
            ) : (
              <Text style={[s.hint, { color: color.danger }]}>⚠️ 화장실에서 힘주는데 안 나오면 막혔을 수 있어요. 수컷 고양이는 특히 응급이라 바로 병원에 가 보세요.</Text>
            ))}
          {pee === 'blood' && <Text style={[s.hint, { color: color.danger }]}>⚠️ 피 섞인 소변은 병원 진료를 권장해요.</Text>}
        </>
      )}
      {kind === 'vomit' && (
        <>
          <Label>구토 종류</Label>
          <SelectChips value={vomit} onChange={setVomit} options={vomitTypesFor(species, initial?.vomit).map((k) => ({ value: k, label: VOMIT_LABEL[k] }))} />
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
      {kind === 'sound' && initial && <Text style={[s.hint, { marginTop: 8 }]}>{soundDetail(initial)}</Text>}
      {kind === 'breath' && initial && <Text style={[s.hint, { marginTop: 8 }]}>{breathDetail(initial)} · 숫자는 '자는 동안 숨 세기'에서 다시 세 주세요</Text>}
      {kind === 'mood' && (
        <>
          <Label>오늘 본 기분·행동 (여러 개 골라도 돼요)</Label>
          <ChipRow>
            {signsFor(species).map((v) => (
              <Chip key={v} label={`${POSITIVE_SIGNS.includes(v) ? '😊 ' : ''}${moodSignLabel(v, species)}`} selected={signs.includes(v)} onPress={() => toggleSign(v)} />
            ))}
          </ChipRow>
          {species === 'cat' && (
            <>
              <Label>표정 체크 (선택)</Label>
              <SelectChips
                value={faceOn ? 'on' : 'off'}
                onChange={(v) => setFaceOn(v === 'on')}
                options={[
                  { value: 'off', label: '안 함' },
                  { value: 'on', label: '😺 표정도 볼래요' },
                ]}
              />
              {faceOn && (
                <View style={{ marginTop: 6 }}>
                  <Text style={s.hint}>{FACE_GUIDE}</Text>
                  {FACE_UNITS.map((u) => (
                    <View key={u} style={{ marginTop: 10 }}>
                      <Text style={{ color: color.text, fontWeight: '700', marginBottom: 4 }}>
                        {FACE_LABEL[u]} · {face[u] === undefined ? '골라 주세요' : FACE_HINT[u][face[u]!]}
                      </Text>
                      <SelectChips
                        value={face[u] ?? (-1 as FaceScore)}
                        onChange={(v) => setFaceUnit(u, v)}
                        options={([0, 1, 2] as FaceScore[]).map((v) => ({ value: v, label: FACE_SCORE_LABEL[v] }))}
                      />
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
          <Text style={[s.hint, { marginTop: 8 }]}>{MOOD_DISCLAIMER}</Text>
        </>
      )}
      <Field label={kind === 'note' ? '메모 (일기)' : '메모 (선택)'} value={memo} onChangeText={setMemo} multiline maxLength={LIMITS.text} placeholder="특이사항을 적어 주세요" />
      <PhotoField photos={photos} onChange={setPhotos} onLoadingChange={setPhotosLoading} />
    </FormModal>
  );
}
