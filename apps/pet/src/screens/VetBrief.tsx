import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { PrimaryButton, SelectChips, useDialog } from '@daro/app-core';
import type { Pet } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { countText, hardDaysLine } from '../logic/dayScore.ts';
import { breathLine, buildVetBrief, DAY_BRIEF_LABEL, poopScoreLine, vetBriefText, walkLine, type BriefEvent } from '../logic/vetBrief.ts';
import { Card, ViewModal, s } from '../components/common.tsx';
import { copyText } from '../components/copyText.ts';
import { color } from '../theme.ts';

const PERIODS = [7, 14, 30] as const;
type Period = (typeof PERIODS)[number];

/** F2 병원 갈 때 한 장 요약: 진료실에서 이 화면을 보여 주거나 글로 복사해 보내기 */
export function VetBriefScreen({ pet, onClose }: { pet: Pet; onClose: () => void }) {
  const { db } = useAppData();
  const { notify } = useDialog();
  const [days, setDays] = useState<Period>(14);
  const current = db.pets.find((p) => p.id === pet.id) ?? pet;
  const b = useMemo(() => buildVetBrief(db, current, new Date(), days), [db, current, days]);

  const copy = async () => {
    const ok = await copyText(vetBriefText(b));
    await notify(ok ? '복사했어요' : '복사하지 못했어요', ok ? '카톡이나 병원 문자에 붙여 넣으면 돼요.' : '화면의 글자를 길게 눌러 직접 복사해 주세요.');
  };

  const w = b.weight;
  const diff = w.latest && w.start ? Math.round((w.latest.kg - w.start.kg) * 100) / 100 : undefined;
  return (
    <ViewModal title="병원 갈 때 요약" onClose={onClose} footer={<PrimaryButton label="📋 글로 복사" onPress={copy} />}>
      <SelectChips value={days} onChange={setDays} options={PERIODS.map((d) => ({ value: d, label: `최근 ${d}일` }))} />
      <Card style={{ marginTop: 12 }}>
        <Text style={[s.title, { fontSize: 20 }]} selectable>
          🏥 {b.name}
        </Text>
        <Text style={s.sub} selectable>
          {b.line}
        </Text>
        <Text style={s.sub}>
          {b.from} ~ {b.to}
        </Text>

        <Row label="체중" value={w.latest ? `${w.latest.kg}kg (${w.latest.date})` : '기록 없음'}>
          {w.start && diff !== undefined && (
            <Text style={s.sub}>
              {w.start.date} {w.start.kg}kg 대비 {diff > 0 ? '+' : ''}
              {diff}kg{w.monthPct !== undefined ? ` · 한 달 ${w.monthPct > 0 ? '+' : ''}${w.monthPct}%` : ''}
            </Text>
          )}
        </Row>
        <Row
          label="식사"
          value={b.meals.days ? `하루 평균 ${b.meals.perDayCount}회${b.meals.perDayG ? ` · ${b.meals.perDayG}g` : ''}` : '직접 남긴 기록 없음'}
        >
          {b.meals.days > 0 && <Text style={s.sub}>기록한 {b.meals.days}일 기준</Text>}
          {b.autoMeals > 0 && <Text style={s.hint}>자동 급식기 기록 {b.autoMeals}회는 뺐어요. 실제로 먹은 양과 다를 수 있어서요.</Text>}
          {!!b.copiedMeals && <Text style={s.hint}>이 중 {b.copiedMeals}회는 전날 기록을 그대로 옮긴 거예요. 실제로 먹은 양과 다를 수 있어요.</Text>}
        </Row>
        <Row label="음수" value={b.water.days ? `하루 평균 ${b.water.perDayMl}ml` : '기록 없음'}>
          {b.water.days > 0 && <Text style={s.sub}>기록한 {b.water.days}일 기준</Text>}
        </Row>
        <Row label="배변" value={`${b.poopCount}회 · 이상 ${b.poopIssues.length}회`} warn={b.poopIssues.length > 0}>
          <Events list={b.poopIssues} />
          {b.poopScore && <Text style={s.sub}>{poopScoreLine(b.poopScore)}</Text>}
        </Row>
        {(b.peeCount > 0 || b.peeIssues.length > 0) && (
          <Row label="소변" value={`${b.peeCount}회 · 이상 ${b.peeIssues.length}회`} warn={b.peeIssues.length > 0}>
            <Events list={b.peeIssues} />
          </Row>
        )}
        {b.walks.days > 0 && <Row label="산책" value={walkLine(b.walks).replace(/^기록한 \d+일 /, '')}>
          <Text style={s.sub}>기록한 {b.walks.days}일 기준</Text>
        </Row>}
        {b.breath && (
          <Row label="자는 동안 숨" value={breathLine(b.breath)} warn={b.breath.over > 0 || b.breath.hard.length > 0}>
            {b.breath.hard.map((h) => (
              <Text key={h.date + h.time} style={s.sub}>
                {h.date.slice(5)} {h.time} 숨쉬기 힘들어 보임
              </Text>
            ))}
          </Row>
        )}
        <Row label="구토" value={`${b.vomits.length}회`} warn={b.vomits.length > 0}>
          <Events list={b.vomits} />
        </Row>
        {!!b.lumps?.length && (
          <Row label="혹 (보호자가 만져 보고 잰 기록)" value={`${b.lumps.length}개`} warn={b.lumps.some((x) => x.level === 'vet')}>
            {b.lumps.map((x) => (
              <View key={x.no} style={{ marginTop: 6 }}>
                <Text style={{ color: color.text, fontWeight: '700' }} selectable>
                  {x.no}번 {x.title}
                </Text>
                {x.lines.map((t) => (
                  <Text key={t} style={s.sub} selectable>
                    {t}
                  </Text>
                ))}
              </View>
            ))}
            <Text style={s.hint}>자리는 건강수첩 → 혹 지도에서 그림으로 보여 줄 수 있어요.</Text>
          </Row>
        )}
        {b.unusual.length > 0 && (
          <Row label="평소와 다름" value={`${b.unusual.length}가지`} warn>
            {b.unusual.map((u) => (
              <Text key={u} style={s.sub} selectable>
                · {u}
              </Text>
            ))}
          </Row>
        )}
        {b.behaviors.length > 0 && (
          <Row label="보호자가 본 행동" value={`${b.behaviors.length}가지`}>
            <Text style={s.sub} selectable>
              {b.behaviors.join(', ')}
            </Text>
          </Row>
        )}
        {b.dayScores && (
          <Row label={DAY_BRIEF_LABEL} value={countText(b.dayScores)}>
            <Text style={s.sub}>{b.days}일 중 {b.dayScores.scored}일 매김</Text>
            {b.dayScores.hardDays.length > 0 && (
              <Text style={s.sub} selectable>
                {hardDaysLine(b.dayScores)}
              </Text>
            )}
          </Row>
        )}
        {b.notes.length > 0 && (
          <Row label="메모" value={`${b.notes.length}개`}>
            <Events list={b.notes} />
          </Row>
        )}
      </Card>

      <Card>
        <Row label="알러지" value={b.allergies || '적어 둔 내용 없음'} warn={!!b.allergies} />
        {!!b.conditions && <Row label="지병·주의할 점" value={b.conditions} warn />}
        <Row label="먹는 약" value={b.medicines.join(', ') || '적어 둔 내용 없음'} />
        {b.supplements.length > 0 && <Row label="영양제" value={b.supplements.join(', ')} />}
        {(b.doses.given > 0 || b.doses.skipped > 0) && (
          <Row label="투약 기록" value={`줬어요 ${b.doses.given}회 · 건너뜀 ${b.doses.skipped}회`} warn={b.doses.skipped > 0}>
            <Events list={b.doses.list.slice(0, 10)} />
          </Row>
        )}
        {b.lab && (
          <Row label={`최근 검사 (${b.lab.date})`} value={b.lab.out.length ? `범위 밖 ${b.lab.out.length}개` : '범위 밖 수치 없음'} warn={b.lab.out.length > 0}>
            {b.lab.out.map((o) => (
              <Text key={o} style={s.sub} selectable>
                · {o}
              </Text>
            ))}
          </Row>
        )}
        {b.visits.map((v) => (
          <Row key={v.date + v.hospital} label={`진료 ${v.date}`} value={v.hospital || '병원 이름 없음'}>
            {!!(v.reason || v.diagnosis) && (
              <Text style={s.sub} selectable>
                {[v.reason, v.diagnosis].filter(Boolean).join(' / ')}
              </Text>
            )}
          </Row>
        ))}
      </Card>
      <Text style={s.hint}>※ 기록한 내용만 모은 참고용이에요. 알러지·먹는 약은 응급 카드에서 적은 내용이에요.</Text>
    </ViewModal>
  );
}

function Row({ label, value, warn, children }: { label: string; value: string; warn?: boolean; children?: React.ReactNode }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={{ fontSize: 13, color: color.sub }}>{label}</Text>
      <Text style={{ fontSize: 16, fontWeight: '800', color: warn ? color.danger : color.text, marginTop: 2 }} selectable>
        {value}
      </Text>
      {children}
    </View>
  );
}

function Events({ list }: { list: BriefEvent[] }) {
  return (
    <>
      {list.map((e, i) => (
        <Text key={`${e.date}${e.time}${i}`} style={s.sub} selectable>
          · {e.date.slice(5)} {e.time} {e.what}
          {e.memo ? ` - ${e.memo}` : ''}
        </Text>
      ))}
    </>
  );
}
