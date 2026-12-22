import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { hasNativeBridge } from '@daro/app-core';

/**
 * 웹 브라우저(폰 크롬·PC)에서 브라우저 [뒤로] = 앱 안에서 한 칸 뒤로 (2026-12 웹 점검 B7)
 *  - 예전: 팝업·다른 탭이 열린 채 [뒤로]를 누르면 앱 밖(빈 화면·이전 사이트)으로 나가 버림
 *  - 지금: 팝업이 열렸거나 홈이 아닌 탭이면 방문 기록에 한 칸을 쌓아 두고, [뒤로]로 그 칸이 빠지면 onBack(다 닫고 홈)
 *  - 홈에서 아무것도 안 열려 있으면 칸을 쌓지 않음 → [뒤로]는 브라우저 원래대로
 *  - 팝업을 [닫기]로 닫아 칸이 남으면 조용히 그 칸을 빼서, 다음 [뒤로]가 헛돌지 않게
 *  - 앱 껍데기(안드로이드) 안에서는 껍데기가 [뒤로]를 따로 다루므로(useShellBackButton) 여기선 아무것도 안 함
 */
const MARK = 'daroWebBack';
type Hist = { state: unknown; pushState(state: unknown, title: string): void; back(): void };

const marked = (h: Hist) => !!(h.state && typeof h.state === 'object' && (h.state as Record<string, unknown>)[MARK]);

export function useBrowserBack(active: boolean, onBack: () => void) {
  const ref = useRef(onBack);
  ref.current = onBack;
  const activeRef = useRef(active);
  activeRef.current = active;
  const skipPop = useRef(false);
  const [tick, setTick] = useState(0);
  const web = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.history && !hasNativeBridge();

  useEffect(() => {
    if (!web) return;
    const onPop = () => {
      if (skipPop.current) {
        skipPop.current = false;
        return;
      }
      if (!activeRef.current) return;
      ref.current();
      setTick((t) => t + 1); // 닫고 나서도 열린 게 남아 있으면 칸을 다시 쌓음
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [web]);

  useEffect(() => {
    if (!web) return;
    const h = window.history as unknown as Hist;
    try {
      if (active && !marked(h)) {
        const prev = h.state && typeof h.state === 'object' ? (h.state as Record<string, unknown>) : {};
        h.pushState({ ...prev, [MARK]: true }, '');
      } else if (!active && marked(h)) {
        skipPop.current = true;
        h.back();
      }
    } catch {
      // 방문 기록을 못 만지는 환경이면 예전처럼 브라우저 기본 동작
    }
  }, [active, web, tick]);
}
