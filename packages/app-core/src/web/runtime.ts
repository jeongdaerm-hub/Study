import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { readWebInfo, webUrl, type WebChannel, type WebInfo } from './info.ts';

export { readWebInfo, webUrl, buildTime, shouldReturnToOfficial, type WebChannel, type WebInfo } from './info.ts';

/**
 * 호스팅된 웹 앱 정보 (앱 껍데기가 여는 웹 화면)
 *  - production: https://<id>.github.io/<repo>/<앱>/          ← 모든 사용자
 *  - preview   : https://<id>.github.io/<repo>/<앱>/preview/  ← 나(관리자)가 배포 전에 확인
 * 값은 빌드 때 app.config 의 extra.web 에 들어감
 */
/**
 * 빌드 정보는 앱이 켜져 있는 동안 바뀌지 않으므로 한 번만 읽어 같은 객체를 돌려줌
 * (매번 새 객체를 만들면 화면의 useEffect 가 끝없이 다시 실행돼 버벅임 · '불러오는 중' 고정)
 */
let cached: WebInfo | null | undefined;
export const webInfo = (): WebInfo | null => {
  if (cached === undefined) cached = readWebInfo(Constants.expoConfig?.extra);
  return cached;
};


/** 지금 이 웹 화면이 우리 주소에서 돌고 있나 (로컬 미리보기·테스트 서버 제외) */
export function isHostedWeb(): boolean {
  if (Platform.OS !== 'web' || typeof location === 'undefined') return false;
  const w = webInfo();
  return !!w && location.origin === w.origin && !!w.channel;
}

const CHOICE_KEY = 'daro:web-channel';
/** 관리자가 직접 '배포 전'을 고른 표시: 'pending' → 첫 확인 때 그 시점의 공식 빌드 ID 로 바뀜 */
const MANUAL_KEY = 'daro:web-channel-manual';

/** 관리자가 고른 채널 (같은 주소라 공식·배포 전이 저장소를 함께 씀) */
export function readChoice(): WebChannel | null {
  try {
    const v = globalThis.localStorage?.getItem(CHOICE_KEY);
    return v === 'preview' || v === 'production' ? v : null;
  } catch {
    return null;
  }
}

export function saveChoice(ch: WebChannel) {
  try {
    if (ch === 'production') {
      globalThis.localStorage?.removeItem(CHOICE_KEY);
      globalThis.localStorage?.removeItem(MANUAL_KEY);
    } else {
      globalThis.localStorage?.setItem(CHOICE_KEY, ch);
      globalThis.localStorage?.setItem(MANUAL_KEY, 'pending');
    }
  } catch {
    // 저장 불가 → 이번 이동만
  }
}

/** 직접 고른 표시 읽기 ('pending' | 공식 빌드 ID | null) */
export function readManualMark(): string | null {
  try {
    const v = globalThis.localStorage?.getItem(MANUAL_KEY) ?? null;
    return v === 'pending' || (v && /^[A-Za-z0-9._-]{1,64}$/.test(v)) ? v : null;
  } catch {
    return null;
  }
}

export function writeManualMark(officialBuildId: string) {
  try {
    globalThis.localStorage?.setItem(MANUAL_KEY, officialBuildId);
  } catch {
    // 무시
  }
}

/**
 * 앱을 열 때: 관리자가 '배포 전 버전'을 골라 두었으면 그쪽으로 이동 (반대도 마찬가지)
 * 이동하면 true (화면을 그리지 않음)
 */
export function redirectToChosenChannel(): boolean {
  if (!isHostedWeb()) return false;
  const w = webInfo()!;
  const want = readChoice() ?? 'production';
  if (want === w.channel) return false;
  // 홈 화면 위젯으로 열린 경우(?quick=meal): 옮겨 가는 주소에도 그대로 (원탭 기록이 사라지지 않게)
  const quick = /[?&]quick=([a-z]{1,16})(?:&|$)/.exec(location.search)?.[1];
  location.replace(`${webUrl(w, want)}${quick ? `?quick=${quick}` : ''}`);
  return true;
}
