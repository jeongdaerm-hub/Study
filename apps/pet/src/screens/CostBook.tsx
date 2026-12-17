import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { PrimaryButton, SelectChips, useDialog } from '@daro/app-core';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { buildCostBook, costBookText, costOf, won, type CostBucket } from '../logic/costBook.ts';
import { Card, ViewModal, s } from '../components/common.tsx';
import { copyText } from '../components/copyText.ts';
import { color } from '../theme.ts';

type Scope = 'one' | 'all';

/** F3 진료비 가계부: 진료 기록의 진료비를 월별·항목별·병원별로 모아 보기 */
export function CostBookScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db } = useAppData();
  const { notify } = useDialog();
  const now = new Date();
  const [year, setYear] = useState<number | 'all'>(now.getFullYear());
  const [scope, setScope] = useState<Scope>('one');
  const many = db.pets.length > 1;
  const petIds = scope === 'all' ? db.pets.map((p) => p.id) : [pet.id];
  const who = scope === 'all' ? '우리 아이들' : pet.name;
  const b = useMemo(() => buildCostBook(db.visits, petIds, year, now), [db.visits, petIds.join(','), year]);

  const copy = async () => {
    const ok = await copyText(costBookText(b, who));
    await notify(ok ? '복사했어요' : '복사하지 못했어요', ok ? '카톡이나 메모에 붙여 넣으면 돼요.' : '화면의 글자를 길게 눌러 직접 복사해 주세요.');
  };

  const periods = b.periods;
  const maxPeriod = Math.max(1, ...periods.map((p) => p.total));
  const diff = b.prevTotal !== undefined ? b.total - b.prevTotal : undefined;

  return (
    <ViewModal title="진료비 가계부" onClose={onClose} footer={b.count > 0 ? <PrimaryButton label="📋 글로 복사" onPress={copy} /> : undefined}>
      {many && (
        <View style={{ marginBottom: 8 }}>
          <SelectChips value={scope} onChange={setScope} options={[{ value: 'one', label: pet.name }, { value: 'all', label: '모든 반려 합계' }]} />
        </View>
      )}
      <SelectChips value={year} onChange={setYear} options={[...b.years.map((y) => ({ value: y, label: `${y}년` })), { value: 'all' as const, label: '전체' }]} />

      <Card style={{ marginTop: 12 }}>
        <Text style={s.sub}>
          {who} · {year === 'all' ? '전체 기간' : `${year}년`}
        </Text>
        <Text style={[s.title, { fontSize: 28, marginTop: 4 }]} selectable>
          {won(b.total)}
        </Text>
        <Text style={s.sub}>
          진료 {b.count}회{b.count ? ` · 1회 평균 ${won(b.avg)}` : ''}
        </Text>
        {diff !== undefined && b.prevTotal !== undefined && (
          <Text style={[s.sub, { color: diff > 0 ? color.danger : color.text }]}>
            작년 같은 기간 {won(b.prevTotal)} 대비 {diff > 0 ? '+' : diff < 0 ? '-' : ''}
            {won(Math.abs(diff))}
          </Text>
        )}
        {b.missing > 0 && <Text style={s.hint}>진료비를 안 적은 진료 {b.missing}회는 합계에서 빠졌어요. 진료 기록을 눌러 진료비를 적으면 바로 반영돼요.</Text>}
      </Card>

      {b.count === 0 ? (
        <Card>
          <Text style={s.sub}>이 기간에 진료비가 적힌 진료 기록이 없어요. 건강수첩 → 진료 기록에서 진료비를 적거나, 영수증을 사진으로 불러오면 자동으로 들어가요.</Text>
        </Card>
      ) : (
        <>
          <Card>
            <Text style={s.title}>{year === 'all' ? '연도별' : '월별'}</Text>
            {periods.map((p) => (
              <Bar key={p.key} item={p} max={maxPeriod} dim={p.total === 0} />
            ))}
          </Card>
          <Card>
            <Text style={s.title}>항목별</Text>
            {b.byCategory.map((c) => (
              <Bar key={c.key} item={c} max={b.byCategory[0].total} />
            ))}
            <Text style={s.hint}>진료 사유·진단·처치에 적힌 글자로 자동 분류한 참고용이에요.</Text>
          </Card>
          <Card>
            <Text style={s.title}>병원별</Text>
            {b.byHospital.slice(0, 5).map((c) => (
              <Bar key={c.key || 'none'} item={c} max={b.byHospital[0].total} />
            ))}
          </Card>
          <Card>
            <Text style={s.title}>가장 많이 든 진료</Text>
            {b.top.map((v) => (
              <View key={v.id} style={{ marginTop: 10 }}>
                <Text style={s.sub}>
                  {v.date} · {v.hospital || '병원 미입력'}
                  {scope === 'all' ? ` · ${db.pets.find((p) => p.id === v.petId)?.name ?? ''}` : ''}
                </Text>
                <Text style={[s.title, { fontSize: 15 }]} selectable>
                  {v.reason || '진료'} · {won(costOf(v))}
                </Text>
              </View>
            ))}
          </Card>
        </>
      )}
    </ViewModal>
  );
}

function Bar({ item, max, dim }: { item: CostBucket; max: number; dim?: boolean }) {
  const pct = Math.max(item.total ? 3 : 0, Math.round((item.total / max) * 100));
  return (
    <View style={{ marginTop: 10, opacity: dim ? 0.45 : 1 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 14, color: color.text }}>{item.label}</Text>
        <Text style={{ fontSize: 14, color: color.text, fontWeight: '700' }} selectable>
          {item.total ? `${won(item.total)} · ${item.count}회` : '-'}
        </Text>
      </View>
      <View style={{ height: 8, backgroundColor: color.line, borderRadius: 4, marginTop: 4, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: 8, backgroundColor: color.primary, borderRadius: 4 }} />
      </View>
    </View>
  );
}
