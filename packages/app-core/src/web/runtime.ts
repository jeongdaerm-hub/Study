import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { readWebInfo, webUrl, type WebChannel, type WebInfo } from './info.ts';

export { readWebInfo, webUrl, buildTime, type WebChannel, type WebInfo } from './info.ts';

/**
 * 호스팅된 웹 앱 정보 (앱 껍데기가 여는 웹 화면)
 *  - production: https://<id>.github.io/<repo>/<앱>/          ← 모든 사용자
 *  - preview   : https://<id>.github.io/<repo>/<앱>/preview/  ← 나(관리자)가 배포 전에 확인
 * 값은 빌드 때 app.config 의 extra.web 에 들어감
 */
export const webInfo = (): WebInfo | null => readWebInfo(Constants.expoConfig?.extra);


/** 지금 이 웹 화면이 우리 주소에서 돌고 있나 (로컬 미리보기·테스트 서버 제외) */
export function isHostedWeb(): boolean {
  if (Platform.OS !== 'web' || typeof location === 'undefined') return false;
  const w = webInfo();
  return !!w && location.origin === w.origin && !!w.channel;
}

const CHOICE_KEY = 'daro:web-channel';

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
    if (ch === 'production') globalThis.localStorage?.removeItem(CHOICE_KEY);
    else globalThis.localStorage?.setItem(CHOICE_KEY, ch);
  } catch {
    // 저장 불가 → 이번 이동만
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
  location.replace(webUrl(w, want));
  return true;
}
