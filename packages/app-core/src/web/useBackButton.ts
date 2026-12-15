import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { callNative, hasNativeBridge, shellSupports } from './bridge.ts';

/**
 * 앱 껍데기(안드로이드) 안의 웹 화면에서 폰 [뒤로] 버튼 다루기
 *
 * ① 새 껍데기(back.register 지원): 껍데기가 [뒤로]를 누를 때마다 웹에 'daro:back' 신호만 보냄
 *    → 웹이 할 일을 정함 ('stay' 그대로, 'exit' 종료). 몇 번을 눌러도 확실하게 동작
 *
 * ② 옛날 껍데기: 껍데기는 웹에 '뒤로 갈 곳'이 있으면 뒤로, 없으면 앱 종료
 *    → 방문 기록을 한 칸 쌓아 두고(pushState), [뒤로]로 그 칸이 빠지면(popstate) onBack 실행
 *    - 크롬(WebView)은 '[뒤로] 뒤에 화면을 한 번도 안 만졌을 때' 쌓인 칸을 건너뜀
 *      (광고 페이지의 뒤로가기 가로채기 방지 규칙) → 마지막 [뒤로] 이후 터치가 있어야 칸을 쌓을 수 있음
 *    - 그래서 [뒤로] 직후엔 다음 터치 때 칸을 쌓음 (터치 없이 [뒤로]를 연달아 누르면 종료될 수 있음)
 */
export type BackDecision = 'stay' | 'exit' | 'exit-next';

export function useShellBackButton(onBack: () => Promise<BackDecision> | BackDecision) {
  const ref = useRef(onBack);
  ref.current = onBack;

  useEffect(() => {
    if (Platform.OS !== 'web' || !hasNativeBridge() || typeof window === 'undefined' || !window.history) return;

    let busy = false;
    const run = async (onDecided: (d: BackDecision) => void) => {
      if (busy) return;
      busy = true;
      try {
        onDecided(await ref.current());
      } finally {
        busy = false;
      }
    };
    const exitApp = () => callNative('app.exit').then(() => undefined, () => undefined);

    // ① 새 껍데기
    if (shellSupports('back.register')) {
      const onBackSignal = () =>
        void run((d) => {
          if (d !== 'stay') void exitApp();
        });
      window.addEventListener('daro:back', onBackSignal);
      void callNative('back.register', { on: true }).catch(() => undefined);
      return () => {
        window.removeEventListener('daro:back', onBackSignal);
        void callNative('back.register', { on: false }).catch(() => undefined);
      };
    }

    // ② 옛날 껍데기
    let touchedSincePop = false; // 페이지 시작·마지막 [뒤로] 이후 사용자가 화면을 만졌는지
    let wanted = true; // 칸을 쌓아야 하는 상태인지
    const push = () => {
      wanted = false;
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
      void run((d) => {
        if (d === 'stay') guard();
        else if (d === 'exit' && shellSupports('app.exit')) void exitApp();
        // 'exit-next' / 옛 껍데기의 'exit': 쌓인 칸이 없으니 다음 [뒤로]에 껍데기가 종료함
      });
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      EVENTS.forEach((e) => window.removeEventListener(e, onTouch, true));
    };
  }, []);
}

/** 확인 창에서 [종료]를 눌렀을 때, 이 껍데기가 바로 종료할 수 있는지 */
export const canExitDirectly = () => shellSupports('app.exit');
