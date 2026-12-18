import { useCallback, useEffect, useRef, useState } from 'react';
import { newId } from '@daro/app-core';
import type { DailyLog } from '../types.ts';
import { useAppData } from '../state/AppData.tsx';
import { makeQuickLog, recentSame, type OneTapKind } from '../logic/quickLog.ts';

export interface OneTapDone {
  log: DailyLog;
  /** true = 방금 같은 기록이 있어서 새로 저장하지 않음 */
  again: boolean;
}

/** 저장 뒤 안내 줄이 보이는 시간 */
const SHOW_MS = 10_000;

/**
 * 원탭 기록: 누르면 바로 저장 + '되돌리기' 안내 줄
 *  - 같은 종류를 1분 안에 또 누르면 저장하지 않음 (위젯 두 번 누름·화면 다시 열림)
 *  - 연달아 눌러도 한 번만 처리
 */
export function useOneTap() {
  const { db, upsert, remove } = useAppData();
  const logsRef = useRef(db.logs);
  logsRef.current = db.logs;
  const busy = useRef(false);
  const [done, setDone] = useState<OneTapDone | null>(null);

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(null), SHOW_MS);
    return () => clearTimeout(t);
  }, [done]);

  const record = useCallback(
    async (petId: string, kind: OneTapKind) => {
      if (busy.current) return;
      busy.current = true;
      try {
        const now = new Date();
        const dup = recentSame(logsRef.current, petId, kind, now);
        if (dup) {
          setDone({ log: dup, again: true });
          return;
        }
        const log = makeQuickLog(logsRef.current, petId, kind, now, newId());
        await upsert('logs', log);
        setDone({ log, again: false });
      } finally {
        busy.current = false;
      }
    },
    [upsert],
  );

  const undo = useCallback(async () => {
    if (!done || done.again) return;
    setDone(null);
    await remove('logs', done.log.id);
  }, [done, remove]);

  return { record, undo, done, hide: () => setDone(null) };
}
