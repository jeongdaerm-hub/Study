import { useCallback, useRef, useState } from 'react';
import { createGate } from '../logic/serial.ts';

/**
 * 저장·삭제 버튼 연타 방지
 * - 화면 상태(saving)는 다음 그림 때 반영되므로, 같은 순간의 두 번째 탭은 gate(ref)로 막음
 * - 사용: const { saving, guard } = useSaveGuard(); onSave={guard(save)} saving={saving}
 */
export function useSaveGuard() {
  const gate = useRef(createGate()).current;
  const [saving, setSaving] = useState(false);
  const guard = useCallback(
    (fn: () => unknown) => () =>
      void gate.run(async () => {
        setSaving(true);
        try {
          await fn();
        } finally {
          setSaving(false);
        }
      }),
    [gate],
  );
  return { saving, guard };
}
