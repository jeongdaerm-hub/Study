import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { Label, PrimaryButton, pickImagesForUpload, toDateKey, useDialog, type PickedImage } from '@daro/app-core';
import { AI_OFF_TEXT, AiFailure, aiPrivacy, useAi } from '../ai/aiClient.ts';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import {
  BCS_DISCLAIMER,
  BCS_GUIDE,
  BCS_LABEL,
  BCS_SHORT,
  calorieAdvice,
  gramsPerDay,
  idealWeight,
  latestKg,
  readBodyCondition,
  recentMealG,
  type BcsScore,
} from '../logic/bodyCondition.ts';
import { parseNumber } from '../logic/validate.ts';
import { aiProgressText, type AiPhase } from '../logic/aiProgress.ts';
import { Card, Field, ViewModal, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { color } from '../theme.ts';
import { pawFor } from '../labels.ts';

const SCORES: BcsScore[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const photoBtn = { borderWidth: 1, borderColor: color.primary, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 };

interface PhotoBcs {
  usable: boolean;
  score: number | null;
  low: number | null;
  high: number | null;
  observations: string[];
  retake: string | null;
}

/** ④ 체형 점수 + 하루 칼로리 참고 (체중 탭에서 열림) */
export function BodyCalorieScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db, upsert } = useAppData();
  const { confirm, notify } = useDialog();
  const { saving, guard } = useSaveGuard();
  const saved = readBodyCondition(pet);
  const [score, setScore] = useState<BcsScore | undefined>(saved?.score);
  const [by, setBy] = useState<'self' | 'photo'>(saved?.by ?? 'self');
  const ai = useAi();
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [phase, setPhase] = useState<AiPhase | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // 분석 중에는 1초마다 경과 시간을 다시 그림 (멈춘 것처럼 안 보이게)
  useEffect(() => {
    if (phase?.step !== 'analyze') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase?.step]);
  const [aiResult, setAiResult] = useState<PhotoBcs | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const species = pet.species === 'cat' || pet.species === 'dog' ? pet.species : null;

  const pick = async (source: 'library' | 'camera') => {
    if (aiBusy) return;
    setPhase({ step: 'prepare' });
    try {
      const got = await pickImagesForUpload(source, 2 - photos.length);
      if (got.length) setPhotos((p) => [...p, ...got].slice(0, 2));
    } catch (e) {
      await notify('사진', e instanceof Error ? e.message : '사진을 불러오지 못했어요.');
    } finally {
      setPhase(null);
    }
  };
  const analyze = async () => {
    if (aiBusy || !species || !photos.length) return;
    setAiBusy(true);
    setAiResult(null);
    ctl.current = new AbortController();
    try {
      setPhase({ step: 'upload', fraction: 0 });
      const r = await ai.call<PhotoBcs>(
        'bcs',
        { species, images: photos.map((p) => ({ mediaType: p.mediaType, data: p.base64 })) },
        ctl.current.signal,
        {
          onUpload: (fraction) => setPhase((ph) => (ph?.step === 'analyze' ? ph : { step: 'upload', fraction })),
          onUploaded: () => {
            const t = Date.now();
            setNow(t);
            setPhase({ step: 'analyze', startedAt: t });
          },
        },
      );
      setAiResult(r);
    } catch (e) {
      if (!(e instanceof AiFailure && e.message === 'cancelled')) await notify('사진 체형', e instanceof Error ? e.message : '분석하지 못했어요.');
    } finally {
      setAiBusy(false);
      setPhase(null);
    }
  };
  const cancelAnalyze = () => ctl.current?.abort();
  const progress = phase ? aiProgressText(phase, now) : null;
  const [kcalText, setKcalText] = useState(pet.foodKcalPerKg ? String(pet.foodKcalPerKg) : '');

  const kg = latestKg(db.weights, pet.id);
  const advice = calorieAdvice(pet, kg, score);
  const foodKcal = parseNumber(kcalText) ?? undefined;
  const grams = advice ? gramsPerDay(advice.kcal, foodKcal) : undefined;
  const eaten = recentMealG(db.logs, pet.id);
  const dirty = score !== saved?.score || (score !== undefined && by !== saved?.by) || (foodKcal ?? undefined) !== (pet.foodKcalPerKg ?? undefined);

  const save = async () => {
    if (kcalText.trim() && (foodKcal === undefined || foodKcal < 500 || foodKcal > 9000)) {
      return notify('입력 확인', '사료 열량은 kcal/kg 로 500 ~ 9000 사이로 적어 주세요. 봉지에 kcal/100g 으로 적혀 있으면 10을 곱해 주세요.');
    }
    const next: Pet = { ...pet };
    if (score !== undefined && (score !== saved?.score || by !== saved?.by)) next.bodyCondition = { score, date: toDateKey(new Date()), by };
    if (kcalText.trim()) next.foodKcalPerKg = Math.round(foodKcal!);
    else delete next.foodKcalPerKg;
    await upsert('pets', next);
    await notify('저장했어요', '가족 폰에도 같이 보여요.');
  };

  const cantCalc = pet.species !== 'cat' && pet.species !== 'dog';

  // 고른 점수·사료 열량을 저장 안 하고 닫으면 한 번 물어봄 (말없이 사라지지 않게). 폰 [뒤로]도 같음
  const requestClose = async () => {
    if (dirty && !saving) {
      const ok = await confirm({
        title: '저장하지 않고 닫을까요?',
        message: '고른 체형 점수나 사료 열량이 저장되지 않아요.',
        confirmText: '저장 안 하고 닫기',
        cancelText: '계속 고르기',
      });
      if (!ok) return;
    }
    ctl.current?.abort();
    onClose();
  };

  return (
    <ViewModal title="체형·하루 칼로리" onClose={() => void requestClose()} footer={<PrimaryButton label={saving ? '저장 중…' : '저장'} onPress={guard(save)} disabled={saving || !dirty} />}>
      <Card>
        <Text style={s.title}>{pawFor(pet.species)} {pet.name} 체형 점수 (1~9)</Text>
        <Text style={[s.sub, { marginTop: 4, lineHeight: 19 }]}>옆구리를 손바닥으로 쓸어 보고, 위와 옆에서 보며 가장 가까운 줄을 눌러 주세요. 5가 이상적이에요.</Text>
        <View style={{ marginTop: 8, gap: 6 }} accessibilityRole="radiogroup">
          {SCORES.map((n) => {
            const on = score === n;
            return (
              <Pressable
                key={n}
                onPress={() => {
                  setScore(n);
                  setBy('self');
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: on, checked: on }}
                accessibilityLabel={`${n}점 ${BCS_LABEL[n]}: ${BCS_SHORT[n]}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingVertical: 8,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: on ? color.primary : color.divider,
                  backgroundColor: on ? color.primarySoft : 'transparent',
                }}
              >
                <View
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 14,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: on ? color.primary : n === 5 ? color.primarySoft : color.divider,
                  }}
                >
                  <Text style={{ fontWeight: '800', color: on ? color.onPrimary : color.text }}>{n}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: color.text }}>
                    {BCS_LABEL[n]}
                    {n === 5 ? ' ⭐' : ''}
                  </Text>
                  <Text style={[s.hint, { marginTop: 1 }]}>{BCS_SHORT[n]}</Text>
                </View>
              </Pressable>
            );
          })}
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

      {species && (
        <Card>
          <Text style={s.title}>📷 사진으로 체형 보기 (AI)</Text>
          <Text style={[s.sub, { marginTop: 4, lineHeight: 19 }]}>서 있는 모습을 위에서 1장, 옆에서 1장 찍으면 AI 가 점수를 추정해요. 털이 길면 덜 정확해요.</Text>
          <View style={{ marginTop: 6 }}>
            {ai.state.status === 'off' ? (
              <Text style={s.sub}>{AI_OFF_TEXT[ai.state.why]}</Text>
            ) : ai.state.status === 'ready' ? (
              <Text style={s.hint}>{aiPrivacy(ai.state.engine)}</Text>
            ) : (
              <ActivityIndicator color={color.primary} />
            )}
          </View>
          {ai.state.status === 'ready' && (
            <>
              <View style={[s.row, { gap: 8, marginTop: 8, flexWrap: 'wrap' }]}>
                {photos.map((p, i) => (
                  <Pressable key={i} onPress={() => setPhotos((x) => x.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={`${i + 1}번째 사진 빼기`}>
                    <Image source={{ uri: p.uri }} style={{ width: 72, height: 72, borderRadius: 10 }} />
                    <Text style={[s.hint, { textAlign: 'center' }]}>빼기 ✕</Text>
                  </Pressable>
                ))}
                {photos.length < 2 && (
                  <>
                    <Pressable onPress={() => void pick('camera')} style={photoBtn} accessibilityRole="button">
                      <Text style={{ color: color.primary, fontWeight: '700' }}>📸 찍기</Text>
                    </Pressable>
                    <Pressable onPress={() => void pick('library')} style={photoBtn} accessibilityRole="button">
                      <Text style={{ color: color.primary, fontWeight: '700' }}>🖼️ 앨범</Text>
                    </Pressable>
                  </>
                )}
              </View>
              <View style={{ marginTop: 8 }}>
                <PrimaryButton label={aiBusy ? '보는 중…' : '🤖 체형 추정하기'} onPress={analyze} disabled={aiBusy || !photos.length || phase?.step === 'prepare'} />
              </View>
              {progress && (
                <View
                  style={{ marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: color.primarySoft, gap: 6 }}
                  accessibilityLiveRegion="polite"
                  accessibilityLabel={`${progress.title}. ${progress.hint}`}
                >
                  <View style={[s.row, { gap: 8, alignItems: 'center' }]}>
                    <ActivityIndicator color={color.primary} />
                    <Text style={{ flex: 1, fontWeight: '700', color: color.text }}>{progress.title}</Text>
                    {aiBusy && (
                      <Pressable onPress={cancelAnalyze} hitSlop={8} accessibilityRole="button" accessibilityLabel="체형 추정 취소">
                        <Text style={{ color: color.primary, fontWeight: '700' }}>취소</Text>
                      </Pressable>
                    )}
                  </View>
                  {progress.percent !== undefined && (
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: color.divider, overflow: 'hidden' }}>
                      <View style={{ width: `${progress.percent}%`, height: 6, backgroundColor: color.primary }} />
                    </View>
                  )}
                  <Text style={s.hint}>{progress.hint}</Text>
                </View>
              )}
            </>
          )}
          {aiResult && (
            <View style={{ marginTop: 10 }}>
              {aiResult.usable && aiResult.score ? (
                <>
                  <Text style={s.title}>
                    추정 {aiResult.score}점 · {BCS_LABEL[aiResult.score as BcsScore]}
                    {aiResult.low !== aiResult.high ? ` (${aiResult.low}~${aiResult.high}점)` : ''}
                  </Text>
                  {aiResult.observations.map((o) => (
                    <Text key={o} style={[s.sub, { marginTop: 2 }]}>
                      • {o}
                    </Text>
                  ))}
                  <Pressable
                    onPress={() => {
                      setScore(aiResult.score as BcsScore);
                      setBy('photo');
                    }}
                    style={{ marginTop: 8 }}
                    accessibilityRole="button"
                  >
                    <Text style={{ color: color.primary, fontWeight: '700' }}>이 점수로 고르기 › (아래 저장을 눌러야 저장돼요)</Text>
                  </Pressable>
                  <Text style={[s.hint, { marginTop: 4 }]}>사진만 보고 한 추정이에요. 옆구리를 만져 보고 다르면 직접 고친 점수가 더 정확해요.</Text>
                </>
              ) : (
                <Text style={s.sub}>사진으로는 체형을 보기 어려웠어요. {aiResult.retake ?? '몸 전체가 나오게 밝은 곳에서 다시 찍어 주세요.'}</Text>
              )}
            </View>
          )}
        </Card>
      )}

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
