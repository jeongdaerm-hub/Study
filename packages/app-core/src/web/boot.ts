import { Platform } from 'react-native';
import { isHostedWeb, redirectToChosenChannel, webInfo, webUrl } from './runtime.ts';

/**
 * 웹 앱 시작 준비 (앱 index.ts 맨 앞에서 호출)
 *  ① 관리자가 고른 채널(공식/배포 전)로 이동
 *  ② 오프라인용 서비스 워커 등록
 * 다른 주소로 이동하면 false → 화면을 그리지 않음
 */
export function bootWeb(): boolean {
  if (Platform.OS !== 'web') return true;
  if (redirectToChosenChannel()) return false;
  if (isHostedWeb() && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const w = webInfo()!;
    const base = webUrl(w, w.channel!);
    navigator.serviceWorker.register(`${base}sw.js?b=${encodeURIComponent(w.buildId ?? 'dev')}`, { scope: base }).catch(() => undefined);
  }
  return true;
}
