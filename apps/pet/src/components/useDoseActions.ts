import { useRef } from 'react';
import { useDialog } from '@daro/app-core';
import type { DailyLog, Schedule } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { doseText, isDoseType, lastDose, recentGiven } from '../logic/doses.ts';

/**
 * 일정 체크·투약 버튼 공통 동작
 *  - 투약 일정 체크 = [줬어요]: 최근에 준 기록(가족 포함)이 있으면 한 번 더 물어봄
 *  - [건너뜀]: 건너뜀으로 기록하고 다음 회차로
 *  - 같은 일정을 연달아 눌러도 한 번만 처리
 *  - 투약이 아닌 일정은 예전 그대로 완료 표시만
 */
export function useDoseActions() {
  const { db, toggleScheduleDone, recordDose } = useAppData();
  const { confirm } = useDialog();
  const busy = useRef(new Set<string>());

  const once = async (id: string, fn: () => Promise<void>) => {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    try {
      await fn();
    } finally {
      busy.current.delete(id);
    }
  };

  const toggle = (s: Schedule) =>
    once(s.id, async () => {
      if (!isDoseType(s.type) || s.done) return toggleScheduleDone(s.id);
      const recent = recentGiven(db.logs, s, new Date());
      if (recent) {
        const ok = await confirm({
          title: '이미 준 기록이 있어요',
          message: `'${s.title}' ${doseText(recent)} 기록이 있어요. 가족이 먼저 줬을 수 있어요.\n그래도 지금 준 것으로 기록할까요?`,
          confirmText: '또 기록',
          cancelText: '취소',
        });
        if (!ok) return;
      }
      await recordDose(s.id, 'given');
    });

  const skip = (s: Schedule) =>
    once(s.id, async () => {
      const ok = await confirm({
        title: '이번 회차를 건너뛸까요?',
        message: `'${s.title}'을(를) 건너뜀으로 기록하고${s.repeat !== 'none' ? ' 다음 회차로 넘어가요.' : ' 완료로 표시해요.'}`,
        confirmText: '건너뜀',
        cancelText: '취소',
      });
      if (ok) await recordDose(s.id, 'skipped');
    });

  const last = (s: Schedule): DailyLog | undefined => (isDoseType(s.type) ? lastDose(db.logs, s) : undefined);

  return { toggle, skip, last };
}
