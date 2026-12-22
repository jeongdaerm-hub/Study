import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Chip, ChipRow, Label, newId, SelectChips, useDialog } from '@daro/app-core';
import type { Pet, Sex, Species } from '../types.ts';
import { SEX_LABEL, SPECIES_EMOJI, SPECIES_LABEL } from '../labels.ts';
import { useAppData } from '../state/AppData.tsx';
import { Field, FormModal } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { OptionalDate } from '../components/OptionalDate.tsx';
import { PhotoField } from '../components/PhotoField.tsx';
import { cleanText, LIMITS, sameNamePets, validateNotFuture, validateRequired } from '../logic/validate.ts';
import { countRecords } from '../logic/mergePets.ts';
import { color } from '../theme.ts';
import { ageText, birthFromAge } from '../logic/age.ts';

export function PetForm({ initial, onClose }: { initial?: Pet; onClose: () => void }) {
  const [photosLoading, setPhotosLoading] = useState(false);
  const { db, upsert, removePet, mergePets, setCurrentPetId } = useAppData();
  const { confirm, notify } = useDialog();
  const [name, setName] = useState(initial?.name ?? '');
  const [species, setSpecies] = useState<Species>(initial?.species ?? 'dog');
  const [breed, setBreed] = useState(initial?.breed ?? '');
  const [sex, setSex] = useState<Sex>(initial?.sex ?? 'U');
  const [neutered, setNeutered] = useState(initial?.neutered ?? false);
  const [birthDate, setBirthDate] = useState(initial?.birthDate ?? '');
  const [photos, setPhotos] = useState<string[]>(initial?.photo ? [initial.photo] : []);
  const { saving, guard } = useSaveGuard();

  const save = async () => {
    const err = validateRequired('이름', name, LIMITS.name);
    if (err) return notify('입력 확인', err);
    const future = validateNotFuture(birthDate, new Date(), 'birth');
    if (future) return notify('입력 확인', future);
    // 같은 이름이 이미 있으면 한 번 물어봄 (같은 아이를 두 번 등록해서 기록이 갈라지는 걸 막기)
    const dup = sameNamePets(db.pets, name, initial?.id);
    if (dup.length) {
      const n = cleanText(name, LIMITS.name);
      const ok = await confirm({
        title: `'${n}'이(가) 이미 있어요`,
        message:
          `이미 등록된 ${dup[0].name}(${describe(dup[0])})이(가) 있어요.\n\n` +
          `· 같은 아이라면 저장하지 말고, 위에서 ${dup[0].name}을(를) 골라 기록해 주세요. 둘로 나뉘면 가족 폰마다 기록이 갈라져요.\n` +
          `· 다른 아이라면 '${n}2'처럼 구분되는 이름을 추천해요.`,
        confirmText: '그래도 저장',
      });
      if (!ok) return;
    }
    const pet: Pet = {
      // 이 화면에 없는 칸(응급 카드 등)은 그대로 둠
      ...initial,
      id: initial?.id ?? newId(),
      name: cleanText(name, LIMITS.name),
      species,
      breed: cleanText(breed, LIMITS.short),
      sex,
      neutered,
      birthDate,
      photo: photos[0],
      createdAt: initial?.createdAt ?? Date.now(),
    };
    await upsert('pets', pet);
    if (!initial) setCurrentPetId(pet.id);
    onClose();
  };

  const del = async () => {
    if (!initial) return;
    const ok = await confirm({
      title: `${initial.name} 삭제`,
      // 이름이 같은 아이가 있을 때 어느 쪽을 지우는지 알 수 있게 품종·중성화·기록 수를 같이 보여 줌
      message: `${initial.name}(${describe(initial)})의 건강수첩, 체중, 생활일지, 일정, 사진이 모두 삭제되고 되돌릴 수 없어요.`,
      confirmText: '모두 삭제',
      destructive: true,
    });
    if (!ok) return;
    await removePet(initial.id);
    onClose();
  };

  /** 같은 아이가 둘로 생겼을 때: 이 반려동물의 기록을 다른 반려동물로 옮기고 이 반려동물은 지움 */
  const others = initial ? db.pets.filter((p) => p.id !== initial.id) : [];
  const describe = (p: Pet) =>
    [p.breed, p.neutered ? '중성화 완료' : '중성화 안 함', `기록 ${countRecords(db, p.id)}개`].filter(Boolean).join(' · ');
  const merge = async (target: Pet) => {
    if (!initial) return;
    const ok = await confirm({
      title: `${target.name}(으)로 합칠까요?`,
      message:
        `이 ${initial.name}(${describe(initial)})의 기록을 ${target.name}(${describe(target)})(으)로 옮기고, 이 ${initial.name}은(는) 지워요.\n\n` +
        `· ${target.name}의 이름·생일·중성화 정보는 그대로예요.\n· 내용이 똑같은 기록은 하나만 남기고, 겹치는 자동 급식기와 그 급식 기록도 하나만 남겨요.\n` +
        '· 가족 모두의 폰에 똑같이 반영되고 되돌릴 수 없어요. 먼저 설정에서 백업을 받아 두면 안전해요.',
      confirmText: '합치기',
      destructive: true,
    });
    if (!ok) return;
    const r = await mergePets(initial.id, target.id);
    await notify('합쳤어요', `기록 ${r.moved}개를 ${target.name}(으)로 옮겼어요.${r.dropped ? ` 겹치는 기록 ${r.dropped}개는 지웠어요.` : ''}`);
    onClose();
  };

  return (
    <FormModal photosLoading={photosLoading} title={initial ? '반려동물 정보' : '반려동물 등록'} onClose={onClose} onSave={guard(save)} onDelete={initial ? guard(del) : undefined} saving={saving}>
      <PhotoField label="프로필 사진" photos={photos} onChange={(p) => setPhotos(p.slice(-1))} max={1} onLoadingChange={setPhotosLoading} />
      <Field label="이름 *" value={name} onChangeText={setName} placeholder="예) 초코" maxLength={LIMITS.name} />
      <Label>종류</Label>
      <SelectChips
        value={species}
        onChange={setSpecies}
        options={(Object.keys(SPECIES_LABEL) as Species[]).map((k) => ({ value: k, label: `${SPECIES_EMOJI[k]} ${SPECIES_LABEL[k]}` }))}
      />
      <Field label="품종" value={breed} onChangeText={setBreed} placeholder="예) 푸들" maxLength={LIMITS.short} />
      <Label>성별</Label>
      <View style={{ gap: 8 }}>
        <SelectChips value={sex} onChange={setSex} options={(Object.keys(SEX_LABEL) as Sex[]).map((k) => ({ value: k, label: SEX_LABEL[k] }))} />
        <ChipRow>
          <Chip label={neutered ? '✅ 중성화 완료' : '중성화 안 함'} selected={neutered} onPress={() => setNeutered(!neutered)} />
        </ChipRow>
      </View>
      <Label>생일</Label>
      <OptionalDate value={birthDate} onChange={setBirthDate} maximumDate={new Date()} />
      {/* 정확한 생일을 몰라도 '약 N살'로 (U7: 달력 연도를 여러 번 넘기지 않게). 오늘에서 N년 전 날로 저장 */}
      <Text style={{ color: color.sub, fontSize: 13, marginTop: 8, marginBottom: 6 }}>생일을 모르면 대략 나이만 골라도 돼요</Text>
      <ChipRow>
        {[1, 2, 3, 5, 7, 10, 13].map((n) => {
          const v = birthFromAge(n);
          return <Chip key={n} label={`약 ${n}살`} selected={birthDate === v} onPress={() => setBirthDate(v)} />;
        })}
      </ChipRow>
      {!!ageText(birthDate) && <Text style={{ color: color.sub, fontSize: 13, marginTop: 6 }}>지금 나이: {ageText(birthDate)}</Text>}
      {others.length > 0 && (
        <>
          <Label>다른 반려동물과 합치기</Label>
          <Text style={{ color: color.sub, fontSize: 13, marginBottom: 8 }}>
            같은 아이가 둘로 생겼을 때 써요. 이 {initial?.name}({initial && describe(initial)})의 기록을 고른 반려동물로 옮겨요.
          </Text>
          <ChipRow>
            {others.map((p) => (
              <Chip key={p.id} label={`➡️ ${p.name} (${describe(p)})`} selected={false} onPress={guard(() => merge(p))} />
            ))}
          </ChipRow>
        </>
      )}
    </FormModal>
  );
}
