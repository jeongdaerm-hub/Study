import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { callNative, hasNativeBridge, shellSupports } from './bridge.ts';

/**
 * 앱 껍데기(안드로이드) 안의 웹 화면에서 폰 [뒤로] 버튼 다루기
 *
 *  - 껍데기는 웹 화면에 '뒤로 갈 곳'이 있으면 뒤로 가고, 없으면 앱을 종료함
 *  - 그래서 시작할 때 방문 기록을 한 칸 쌓아 두고(pushState), 뒤로 버튼으로 그 칸이 빠지면(popstate)
 *    onBack 이 할 일을 정함:
 *      'stay' → 다시 한 칸 쌓음 (예: 다른 탭이면 홈으로, 종료 취소)
 *      'exit' → 앱 종료 (새 껍데기는 바로 종료, 옛날 껍데기는 다음 [뒤로]에 종료)
 *  - 확인 창이 떠 있는 동안 [뒤로]를 한 번 더 누르면 쌓인 칸이 없어 그대로 종료 (안드로이드 관례)
 *  - 새 APK 없이 웹 업데이트만으로 동작
 *  - 주의: 크롬(WebView)은 '사용자가 화면을 한 번도 안 만졌을 때' 쌓인 기록을 [뒤로]에서 건너뜀
 *    (광고 페이지의 뒤로가기 가로채기 방지 규칙). 그래서 첫 터치/키 입력 순간에 칸을 쌓음
 */
export type BackDecision = 'stay' | 'exit' | 'exit-next';

export function useShellBackButton(onBack: () => Promise<BackDecision> | BackDecision) {
  const ref = useRef(onBack);
  ref.current = onBack;

  useEffect(() => {
    if (Platform.OS !== 'web' || !hasNativeBridge() || typeof window === 'undefined' || !window.history) return;
    const touched = () => !!(navigator as { userActivation?: { hasBeenActive?: boolean } }).userActivation?.hasBeenActive;
    const push = () => {
      if (window.history.state?.daroBack) return;
      window.history.pushState({ daroBack: true }, '');
    };
    // 브라우저가 '사용자 조작'으로 인정하는 이벤트 (터치는 손을 뗄 때 인정됨)
    const EVENTS = ['pointerup', 'touchend', 'click', 'keydown'] as const;
    const onFirstTouch = () => {
      if (!touched() && 'userActivation' in navigator) return;
      push();
      EVENTS.forEach((e) => window.removeEventListener(e, onFirstTouch, true));
    };
    const waitTouch = () => EVENTS.forEach((e) => window.addEventListener(e, onFirstTouch, true));
    // 사용자가 이미 만진 화면이면 바로 쌓고, 아니면 첫 터치 때 쌓음
    const guard = () => (touched() ? push() : waitTouch());
    guard();
    let busy = false;
    const onPop = async () => {
      if (busy) return;
      busy = true;
      try {
        const d = await ref.current();
        if (d === 'stay') guard();
        else if (d === 'exit') {
          if (shellSupports('app.exit')) await callNative('app.exit').catch(() => undefined);
          // 옛날 껍데기: 쌓인 칸이 없으니 다음 [뒤로]에 껍데기가 종료함
        }
        // 'exit-next': 그대로 둠 → 다음 [뒤로]에 종료
      } finally {
        busy = false;
      }
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      EVENTS.forEach((e) => window.removeEventListener(e, onFirstTouch, true));
    };
  }, []);
}

/** 확인 창에서 [종료]를 눌렀을 때, 이 껍데기가 바로 종료할 수 있는지 */
export const canExitDirectly = () => shellSupports('app.exit');
