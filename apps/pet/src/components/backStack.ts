import { useEffect, useRef } from 'react';

/**
 * 폰 [뒤로]로 닫을 수 있는 화면 목록 (가장 나중에 연 것이 맨 위)
 *  - App 의 [뒤로] 처리가 closeAll() 로 열린 화면을 전부 닫고 홈으로 감 (closeTop 은 맨 위 하나만)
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

/** 열린 화면을 위에서부터 전부 닫음 (폰 [뒤로] = 홈으로). 하나라도 닫았으면 true */
export function closeAll(): boolean {
  const list = [...stack].reverse();
  list.forEach((e) => e.close());
  return list.length > 0;
}
