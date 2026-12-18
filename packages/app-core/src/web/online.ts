import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

type NetGlobal = {
  navigator?: { onLine?: boolean };
  addEventListener?: (t: string, f: () => void) => void;
  removeEventListener?: (t: string, f: () => void) => void;
};
const g = globalThis as unknown as NetGlobal;

/** 지금 인터넷에 연결돼 있는지 (웹/앱 안 화면 기준. 알 수 없으면 연결된 걸로 봄) */
export function isOnlineNow(): boolean {
  if (Platform.OS !== 'web') return true;
  return g.navigator?.onLine !== false;
}

/** 연결이 끊기거나 다시 이어지면 알려 줌. 해제 함수를 돌려줌 */
export function onOnlineChange(fn: (online: boolean) => void): () => void {
  if (Platform.OS !== 'web' || !g.addEventListener || !g.removeEventListener) return () => {};
  const up = () => fn(true);
  const down = () => fn(false);
  g.addEventListener('online', up);
  g.addEventListener('offline', down);
  return () => {
    g.removeEventListener?.('online', up);
    g.removeEventListener?.('offline', down);
  };
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(isOnlineNow);
  useEffect(() => {
    setOnline(isOnlineNow());
    return onOnlineChange(setOnline);
  }, []);
  return online;
}
