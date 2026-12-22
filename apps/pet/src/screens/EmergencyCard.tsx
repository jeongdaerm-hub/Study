import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { PrimaryButton, useDialog } from '@daro/app-core';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { buildEmergencyCard, emergencyText, text } from '../logic/emergency.ts';
import { cleanText } from '../logic/validate.ts';
import { Card, Field, FormModal, ViewModal, s } from '../components/common.tsx';
import { PetAvatar } from '../components/PetSwitcher.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { useBackClose } from '../components/backStack.ts';
import { copyText } from '../components/copyText.ts';
import { color } from '../theme.ts';

const MAX = { note: 200, name: 50, phone: 30 } as const;

/** F6 응급 카드: 폰에 저장된 기록만 써서 인터넷 없이도 열림 */
export function EmergencyCardScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db } = useAppData();
  const { notify } = useDialog();
  const [editing, setEditing] = useState(false);
  // 수정 뒤 바로 보이도록 최신 반려동물 정보로
  const current = db.pets.find((p) => p.id === pet.id) ?? pet;
  const card = useMemo(() => buildEmergencyCard(db, current), [db, current]);

  const copy = async () => {
    const ok = await copyText(emergencyText(card));
    await notify(ok ? '복사했어요' : '복사하지 못했어요', ok ? '카톡 등에 붙여 넣으면 돼요.' : '화면의 글자를 길게 눌러 직접 복사해 주세요.');
  };

  const meds = [card.medicines, ...card.scheduledMeds].filter(Boolean);
  return (
    <ViewModal title="응급 카드" onClose={onClose} action={{ label: '수정', onPress: () => setEditing(true) }} footer={<PrimaryButton label="📋 글로 복사" onPress={copy} />}>
      <Card style={{ borderLeftWidth: 4, borderLeftColor: color.danger }}>
        <View style={s.row}>
          <PetAvatar pet={current} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { fontSize: 22 }]} selectable>
              🚑 {card.name}
            </Text>
            <Text style={s.sub} selectable>
              {card.line}
            </Text>
          </View>
        </View>
        <Big label="체중" value={card.weight ? `${card.weight.kg}kg` : '기록 없음'} sub={card.weight ? `${card.weight.date} 기록` : undefined} />
        <Big label="알러지" value={card.allergies || '적어 둔 내용 없음'} warn={!!card.allergies} empty={!card.allergies} />
        <Big label="지병·주의할 점" value={card.conditions || '적어 둔 내용 없음'} warn={!!card.conditions} empty={!card.conditions} />
        <Big label="먹는 약" value={meds.join(', ') || '적어 둔 내용 없음'} empty={!meds.length} sub={card.scheduledMeds.length ? '투약 일정과 최근 7일 준 약도 함께 보여요' : undefined} />
        {card.supplements.length > 0 && <Big label="영양제" value={card.supplements.join(', ')} sub="영양제 일정과 최근 7일 준 영양제" />}
        <Big
          label="주치 병원"
          value={[card.vetName || card.recentHospital, card.vetPhone].filter(Boolean).join('  ') || '적어 둔 내용 없음'}
          sub={!card.vetName && card.recentHospital ? '최근 진료 받은 병원이에요. [수정]에서 주치 병원을 적을 수 있어요' : undefined}
          empty={!card.vetName && !card.vetPhone && !card.recentHospital}
        />
        {card.lastVisit && <Big label="최근 진료" value={`${card.lastVisit.date} ${card.lastVisit.hospital}`} sub={card.lastVisit.reason || undefined} />}
        {card.vaccines.length > 0 && <Big label="접종" value={card.vaccines.map((v) => `${v.name} ${v.date}`).join('\n')} />}
      </Card>
      {card.missing.length > 0 && (
        <Pressable onPress={() => setEditing(true)} accessibilityRole="button">
          <Text style={[s.hint, { color: color.primary, fontWeight: '700' }]}>✏️ 비어 있는 칸: {card.missing.join(', ')}. 눌러서 채워 두면 응급할 때 바로 보여 줄 수 있어요.</Text>
        </Pressable>
      )}
      <Text style={s.hint}>※ 이 폰에 저장된 기록으로 만들어서 인터넷이 없어도 열려요. 적어 둔 내용은 가족 공유로 가족 폰에도 똑같이 보여요.</Text>
      {editing && <EmergencyForm pet={current} onClose={() => setEditing(false)} />}
    </ViewModal>
  );
}

function Big({ label, value, sub, warn, empty }: { label: string; value: string; sub?: string; warn?: boolean; empty?: boolean }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={{ fontSize: 13, color: color.sub }}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '800', color: warn ? color.danger : empty ? color.sub : color.text, marginTop: 2, lineHeight: 26 }} selectable>
        {value}
      </Text>
      {!!sub && <Text style={s.hint}>{sub}</Text>}
    </View>
  );
}

/** 응급 카드 칸 채우기: 반려동물 정보에 함께 저장 (다른 칸은 그대로) */
function EmergencyForm({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { upsert } = useAppData();
  const { saving, guard } = useSaveGuard();
  useBackClose(onClose);
  const [allergies, setAllergies] = useState(text(pet.allergies));
  const [conditions, setConditions] = useState(text(pet.conditions));
  const [medicines, setMedicines] = useState(text(pet.medicines));
  const [vetName, setVetName] = useState(text(pet.vetName));
  const [vetPhone, setVetPhone] = useState(text(pet.vetPhone));

  const save = async () => {
    await upsert('pets', {
      ...pet,
      allergies: cleanText(allergies, MAX.note),
      conditions: cleanText(conditions, MAX.note),
      medicines: cleanText(medicines, MAX.note),
      vetName: cleanText(vetName, MAX.name),
      vetPhone: cleanText(vetPhone, MAX.phone),
    });
    onClose();
  };

  return (
    <FormModal title={`${pet.name} 응급 카드`} onClose={onClose} onSave={guard(save)} saving={saving}>
      <Field label="알러지" value={allergies} onChangeText={setAllergies} placeholder="예) 닭고기, 페니실린 (없으면 '없음')" maxLength={MAX.note} />
      <Field label="지병·주의할 점" value={conditions} onChangeText={setConditions} placeholder="예) 심장 잡음, 마취 주의" maxLength={MAX.note} multiline />
      <Field label="먹는 약" value={medicines} onChangeText={setMedicines} placeholder="예) 신장 보조제 하루 1번" maxLength={MAX.note} multiline />
      <Field label="주치 병원" value={vetName} onChangeText={setVetName} placeholder="예) 연희동물병원" maxLength={MAX.name} />
      <Field label="주치 병원 전화" value={vetPhone} onChangeText={setVetPhone} placeholder="예) 02-123-4567" maxLength={MAX.phone} keyboardType="phone-pad" />
      <Text style={s.hint}>일정 탭에 등록한 투약은 따로 적지 않아도 카드에 함께 보여요.</Text>
    </FormModal>
  );
}
