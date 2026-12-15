import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { callNative, hasNativeBridge, shellSupports } from './bridge.ts';

/**
 * 앱 껍데기(안드로이드) 안의 웹 화면에서 폰 [뒤로] 버튼 다루기
 *
 * ① 새 껍데기(1.3.0~): [뒤로]를 누를 때마다 껍데기가 window.__daroBack() 을 불러 물어봄
 *    → 웹이 할 일을 정함 ('stay' 그대로, 'exit' 종료). 몇 번을 눌러도 확실하게 동작
 *    → 확인 창이 떠 있는 동안 [뒤로]를 한 번 더 누르면 종료 (안드로이드 관례)
 *
 * ② 옛날 껍데기: 웹에 '뒤로 갈 곳'이 있으면 뒤로, 없으면 앱 종료
 *    → 방문 기록을 한 칸 쌓아 두고(pushState), [뒤로]로 그 칸이 빠지면(popstate) onBack 실행
 *    - 크롬은 '마지막 [뒤로] 이후 화면을 안 만졌을 때' 쌓인 칸을 건너뜀(뒤로가기 가로채기 방지)
 *      → [뒤로] 직후엔 다음 터치 때 칸을 쌓음
 */
export type BackDecision = 'stay' | 'exit' | 'exit-next';

type BackWindow = Window & { __daroBack?: () => boolean };

/** 새 껍데기가 [뒤로]를 웹에 물어본 적이 있는지 (= [종료]로 바로 끌 수 있음) */
let nativeBack = false;

export function useShellBackButton(onBack: () => Promise<BackDecision> | BackDecision) {
  const ref = useRef(onBack);
  ref.current = onBack;

  useEffect(() => {
    if (Platform.OS !== 'web' || !hasNativeBridge() || typeof window === 'undefined' || !window.history) return;
    const win = window as BackWindow;
    const exitApp = () => callNative('app.exit').then(() => undefined, () => undefined);

    let busy = false;
    const run = (onDecided: (d: BackDecision) => void) => {
      busy = true;
      Promise.resolve()
        .then(() => ref.current())
        .then(onDecided, () => undefined)
        .finally(() => {
          busy = false;
        });
    };

    // ① 새 껍데기: 껍데기가 직접 불러 줌
    win.__daroBack = () => {
      nativeBack = true;
      if (busy) void exitApp(); // 확인 창이 떠 있는데 또 [뒤로] → 종료
      else
        run((d) => {
          if (d !== 'stay') void exitApp();
        });
      return true;
    };

    // ② 옛날 껍데기: 방문 기록 한 칸으로 [뒤로]를 받음
    let touchedSincePop = false;
    let wanted = true;
    const push = () => {
      wanted = false;
      if (nativeBack) return;
      if (!window.history.state?.daroBack) window.history.pushState({ daroBack: true }, '');
    };
    const guard = () => {
      wanted = true;
      if (touchedSincePop) push();
    };
    // 브라우저가 '사용자 조작'으로 인정하는 이벤트 (터치는 손을 뗄 때 인정됨)
    const EVENTS = ['pointerup', 'touchend', 'click', 'keydown'] as const;
    const onTouch = () => {
      touchedSincePop = true;
      if (wanted) push();
    };
    EVENTS.forEach((e) => window.addEventListener(e, onTouch, true));
    const onPop = () => {
      touchedSincePop = false;
      if (nativeBack || busy) return;
      run((d) => {
        if (d === 'stay') guard();
        else if (d === 'exit' && shellSupports('app.exit')) void exitApp();
        // 'exit-next': 쌓인 칸이 없으니 다음 [뒤로]에 껍데기가 종료함
      });
    };
    window.addEventListener('popstate', onPop);
    return () => {
      if (win.__daroBack) delete win.__daroBack;
      window.removeEventListener('popstate', onPop);
      EVENTS.forEach((e) => window.removeEventListener(e, onTouch, true));
    };
  }, []);
}

/** 확인 창에서 [종료]를 눌렀을 때, 이 껍데기가 바로 종료할 수 있는지 */
export const canExitDirectly = () => nativeBack || shellSupports('app.exit');
