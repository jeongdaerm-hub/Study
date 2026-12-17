import { useEffect, useRef } from 'react';

/**
 * 폰 [뒤로]로 닫을 수 있는 화면 목록 (가장 나중에 연 것이 맨 위)
 *  - App 의 [뒤로] 처리가 closeTop() 을 먼저 불러, 열린 화면이 있으면 그것만 닫음
 *  - 보기 화면(ViewModal)·입력/수정 화면(FormModal)·검사지 스캔 화면이 씀 → [뒤로]는 [닫기]/[취소]와 같음
 */
const stack: { close: () => void }[] = [];

export function useBackClose(onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    const entry = { close: () => ref.current() };
    stack.push(entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
    };
  }, []);
}

/** 맨 위 화면을 닫았으면 true */
export function closeTop(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}
