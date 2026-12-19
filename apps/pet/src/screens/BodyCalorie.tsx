import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Label, PrimaryButton, SelectChips, toDateKey, useDialog } from '@daro/app-core';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import {
  BCS_DISCLAIMER,
  BCS_GUIDE,
  BCS_LABEL,
  calorieAdvice,
  gramsPerDay,
  idealWeight,
  latestKg,
  readBodyCondition,
  recentMealG,
  type BcsScore,
} from '../logic/bodyCondition.ts';
import { parseNumber } from '../logic/validate.ts';
import { Card, Field, ViewModal, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { color } from '../theme.ts';

const SCORES: BcsScore[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** ④ 체형 점수 + 하루 칼로리 참고 (체중 탭에서 열림) */
export function BodyCalorieScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db, upsert } = useAppData();
  const { notify } = useDialog();
  const { saving, guard } = useSaveGuard();
  const saved = readBodyCondition(pet);
  const [score, setScore] = useState<BcsScore | undefined>(saved?.score);
  const [kcalText, setKcalText] = useState(pet.foodKcalPerKg ? String(pet.foodKcalPerKg) : '');

  const kg = latestKg(db.weights, pet.id);
  const advice = calorieAdvice(pet, kg, score);
  const foodKcal = parseNumber(kcalText) ?? undefined;
  const grams = advice ? gramsPerDay(advice.kcal, foodKcal) : undefined;
  const eaten = recentMealG(db.logs, pet.id);
  const dirty = score !== saved?.score || (foodKcal ?? undefined) !== (pet.foodKcalPerKg ?? undefined);

  const save = async () => {
    if (kcalText.trim() && (foodKcal === undefined || foodKcal < 500 || foodKcal > 9000)) {
      return notify('입력 확인', '사료 열량은 kcal/kg 로 500 ~ 9000 사이로 적어 주세요. 봉지에 kcal/100g 으로 적혀 있으면 10을 곱해 주세요.');
    }
    const next: Pet = { ...pet };
    if (score !== undefined && score !== saved?.score) next.bodyCondition = { score, date: toDateKey(new Date()), by: 'self' };
    if (kcalText.trim()) next.foodKcalPerKg = Math.round(foodKcal!);
    else delete next.foodKcalPerKg;
    await upsert('pets', next);
    await notify('저장했어요', '가족 폰에도 같이 보여요.');
  };

  const cantCalc = pet.species !== 'cat' && pet.species !== 'dog';

  return (
    <ViewModal title="체형·하루 칼로리" onClose={onClose} footer={<PrimaryButton label={saving ? '저장 중…' : '저장'} onPress={guard(save)} disabled={saving || !dirty} />}>
      <Card>
        <Text style={s.title}>🐾 {pet.name} 체형 점수 (1~9)</Text>
        <Text style={[s.sub, { marginTop: 4, lineHeight: 19 }]}>옆구리를 손바닥으로 쓸어 보고, 위와 옆에서 보며 가장 가까운 걸 골라 주세요. 5가 이상적이에요.</Text>
        <View style={{ marginTop: 8 }}>
          <SelectChips value={score ?? 0} onChange={(v) => setScore(v as BcsScore)} options={SCORES.map((n) => ({ value: n, label: String(n) }))} />
        </View>
        {score !== undefined ? (
          <View style={{ marginTop: 8 }}>
            <Text style={[s.title, { color: score === 5 || score === 4 ? color.primary : color.text }]}>
              {score} · {BCS_LABEL[score]}
            </Text>
            <Text style={[s.sub, { marginTop: 2, lineHeight: 19 }]}>{BCS_GUIDE[score]}</Text>
            {kg && score !== 5 && (
              <Text style={[s.sub, { marginTop: 4 }]}>
                지금 {kg}kg → 이상 체중 약 {idealWeight(kg, score)}kg (추정)
              </Text>
            )}
          </View>
        ) : (
          <Text style={[s.hint, { marginTop: 6 }]}>아직 고른 점수가 없어요.</Text>
        )}
        {saved && <Text style={[s.hint, { marginTop: 6 }]}>마지막 저장: {saved.date} {saved.score}점{saved.by === 'photo' ? ' (사진으로 추정)' : ''}</Text>}
      </Card>

      <Card>
        <Text style={s.title}>🍽️ 하루 칼로리 참고</Text>
        {cantCalc ? (
          <Text style={[s.sub, { marginTop: 6 }]}>칼로리 계산은 강아지·고양이만 할 수 있어요.</Text>
        ) : !advice ? (
          <Text style={[s.sub, { marginTop: 6 }]}>체중 기록이 있어야 계산할 수 있어요. 체중 탭의 [체중 기록]으로 먼저 적어 주세요.</Text>
        ) : (
          <>
            <Text style={{ fontSize: 26, fontWeight: '800', color: color.text, marginTop: 4 }}>
              하루 약 {advice.kcal.toLocaleString()} kcal
            </Text>
            <Text style={[s.sub, { marginTop: 2 }]}>{advice.how}</Text>
            {grams !== undefined && (
              <Text style={[s.title, { marginTop: 8 }]}>
                지금 사료로 하루 약 {grams}g
              </Text>
            )}
            {eaten && (
              <Text style={[s.sub, { marginTop: 4 }]}>
                최근 직접 적은 식사: 하루 평균 {eaten.perDayG}g ({eaten.days}일)
                {foodKcal && foodKcal >= 500 ? ` ≈ ${Math.round((eaten.perDayG * foodKcal) / 1000)} kcal` : ''}
              </Text>
            )}
            {advice.warnings.map((w) => (
              <Text key={w} style={[s.hint, { marginTop: 6, lineHeight: 18 }]}>
                • {w}
              </Text>
            ))}
          </>
        )}
        <Label>사료 열량 (kcal/kg, 선택)</Label>
        <Field value={kcalText} onChangeText={setKcalText} keyboardType="number-pad" placeholder="예) 3800 (봉지 뒷면 '대사 에너지')" maxLength={5} />
        <Text style={s.hint}>봉지에 kcal/100g 으로 적혀 있으면 10을 곱해 주세요. 간식·습식은 따로 빼고 계산돼요.</Text>
      </Card>

      <Text style={[s.hint, { lineHeight: 18 }]}>※ {BCS_DISCLAIMER}</Text>
    </ViewModal>
  );
}
