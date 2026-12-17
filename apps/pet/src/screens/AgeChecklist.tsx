import React from 'react';
import { Text, View } from 'react-native';
import { PrimaryButton, useDialog } from '@daro/app-core';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { ageChecklist, ageChecklistText, DISCLAIMER, stageRange, type CheckStatus } from '../logic/lifeStage.ts';
import { ageText } from '../logic/age.ts';
import { Card, ViewModal, s } from '../components/common.tsx';
import { copyText } from '../components/copyText.ts';
import { color } from '../theme.ts';

const MARK: Record<CheckStatus, { icon: string; label: string }> = {
  done: { icon: '✅', label: '기록 있음' },
  todo: { icon: '⬜', label: '기록 없음' },
  watch: { icon: '👀', label: '살펴보기' },
};

/** F8 나이별 체크리스트: 생일로 생애 단계를 정하고, 권하는 관리를 기록과 맞춰 보여 줌 (진단 아님) */
export function AgeChecklistScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db } = useAppData();
  const { notify } = useDialog();
  const c = ageChecklist(pet, db);

  const copy = async () => {
    if (!c) return;
    const ok = await copyText(ageChecklistText(pet.name, c));
    await notify(ok ? '복사했어요' : '복사하지 못했어요', ok ? '병원 갈 때 메모로 붙여 넣으면 돼요.' : '화면의 글자를 길게 눌러 직접 복사해 주세요.');
  };

  if (!c) {
    return (
      <ViewModal title="나이별 체크리스트" onClose={onClose}>
        <Card>
          <Text style={s.title}>🎂 생일을 적어 주세요</Text>
          <Text style={[s.sub, { marginTop: 6, lineHeight: 20 }]}>홈 → {pet.name} 정보 수정에서 생일을 적으면 나이에 맞는 체크리스트를 보여 줘요. 정확히 몰라도 대략 적으면 돼요.</Text>
        </Card>
      </ViewModal>
    );
  }

  const order: CheckStatus[] = ['todo', 'done', 'watch'];
  const items = [...c.items].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));

  return (
    <ViewModal title="나이별 체크리스트" onClose={onClose} footer={<PrimaryButton label="📋 글로 복사" onPress={copy} />}>
      <Card style={{ borderLeftWidth: 4, borderLeftColor: color.primary }}>
        <Text style={s.sub}>
          {pet.name} · {ageText(pet.birthDate) || '1개월 전'}
        </Text>
        <Text style={[s.title, { fontSize: 22, marginTop: 2 }]}>
          🎂 {c.stageLabel} <Text style={[s.sub, { fontSize: 14 }]}>({stageRange(pet.species, c.stage)})</Text>
        </Text>
        <Text style={[s.sub, { marginTop: 4 }]}>
          기록으로 확인된 것 {c.done}/{c.total}
        </Text>
        {c.next && c.next.days > 0 && (
          <Text style={s.hint}>
            {c.next.dateKey}부터 {c.next.label} 체크리스트로 바뀌어요 (D-{c.next.days})
          </Text>
        )}
        {pet.species === 'dog' && <Text style={s.hint}>대형견은 더 일찍 노령기로 보기도 해요. 병원에서 들은 기준이 있으면 그걸 따라 주세요.</Text>}
      </Card>

      {items.map((i) => (
        <Card key={i.key}>
          <View style={[s.row, { alignItems: 'flex-start' }]}>
            <Text style={{ fontSize: 18 }} accessibilityLabel={MARK[i.status].label}>
              {MARK[i.status].icon}
            </Text>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{i.label}</Text>
              <Text style={[s.sub, { marginTop: 2, lineHeight: 19 }]}>{i.detail}</Text>
              {i.evidence ? (
                <Text style={[s.sub, { marginTop: 4, color: color.primary, fontWeight: '700' }]}>기록: {i.evidence}</Text>
              ) : i.status === 'todo' && i.where ? (
                <Text style={[s.hint, { marginTop: 4 }]}>했으면 {i.where}에 적어 두면 자동으로 체크돼요.</Text>
              ) : null}
            </View>
          </View>
        </Card>
      ))}

      <Text style={[s.hint, { lineHeight: 18 }]}>※ {DISCLAIMER}</Text>
    </ViewModal>
  );
}
