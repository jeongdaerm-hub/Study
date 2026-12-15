import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { useTheme } from '../ui/theme.tsx';
import { cancelReminder, initNotifications, scheduleReminder } from '../notifications/scheduler.ts';
import { isAllowedAppUrl, parseBridgeRequest, replyScript, sanitizeReminder, type BridgeReply, type BridgeRequest } from '../web/bridge.ts';
import { webInfo, webUrl } from '../web/runtime.ts';

/**
 * 앱 껍데기: 폰에 설치되는 앱은 '창'만 있고, 내용은 웹(GitHub Pages)에서 불러옴
 *  - 웹을 고쳐서 올리면 → 앱을 다시 설치하지 않아도 다음에 켤 때 바로 새 내용
 *  - 폰 기능(알림)은 웹이 부탁하면 껍데기가 대신 처리 (bridge)
 *  - 우리 주소 밖으로는 이동하지 않음 (다른 링크는 폰 브라우저로)
 */
// 라이브러리 타입이 React 19 에서 props 를 never 로 만드는 문제 → 실제 props 타입으로 감쌈
interface WebViewHandle {
  goBack: () => void;
  injectJavaScript: (script: string) => void;
}
const WebView = RNWebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebViewHandle> }>;

const version = () => Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0';

/**
 * [뒤로]를 누르면 먼저 웹 화면에 물어봄: window.__daroBack() 이 있으면 웹이 처리('handled'),
 * 없거나 답이 없으면(로딩 중·오류 화면) 기본 동작(웹 안 뒤로 / 앱 종료)
 * — 페이지 로드 타이밍·등록 상태에 기대지 않아 항상 동작
 */
const BACK_JS = `(function(){var ok=false;try{var h=window.__daroBack;ok=typeof h==='function'&&h()!==false;}catch(e){}
if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify({daroBack:ok?'handled':'unhandled'}));})();true;`;
const BACK_WAIT_MS = 800;

async function handle(req: BridgeRequest): Promise<BridgeReply> {
  const ok = (result?: unknown): BridgeReply => ({ id: req.id, ok: true, result });
  const fail = (error: string): BridgeReply => ({ id: req.id, ok: false, error });
  const p = (req.payload ?? {}) as Record<string, unknown>;
  switch (req.type) {
    case 'shell.info':
      return ok({ version: version(), platform: Platform.OS });
    case 'notify.init': {
      const name = typeof p.channelName === 'string' ? p.channelName.slice(0, 40) : '알림';
      const id = typeof p.channelId === 'string' && /^[a-z0-9_-]{1,40}$/.test(p.channelId) ? p.channelId : 'default';
      return ok(await initNotifications(name, id));
    }
    case 'notify.schedule': {
      const r = sanitizeReminder(req.payload);
      if (!r) return fail('알림 내용이 올바르지 않아요.');
      return ok((await scheduleReminder(r)) ?? null);
    }
    case 'notify.cancel': {
      if (typeof p.id !== 'string' || p.id.length > 100) return fail('잘못된 알림 번호');
      await cancelReminder(p.id);
      return ok(true);
    }
    case 'app.exit': {
      // 웹 화면이 '종료할까요?'에서 [종료]를 누른 경우
      setTimeout(() => BackHandler.exitApp(), 0);
      return ok(true);
    }
    case 'open.external': {
      if (typeof p.url !== 'string' || !/^https:\/\/[^\s]+$/.test(p.url) || p.url.length > 500) return fail('열 수 없는 주소예요.');
      await Linking.openURL(p.url);
      return ok(true);
    }
    default:
      return fail('지원하지 않는 기능');
  }
}

function backAnswer(data: string): 'handled' | 'unhandled' | null {
  if (data.length > 40 || !data.includes('daroBack')) return null;
  try {
    const v = (JSON.parse(data) as { daroBack?: unknown }).daroBack;
    return v === 'handled' || v === 'unhandled' ? v : null;
  } catch {
    return null;
  }
}

export function WebShell() {
  const t = useTheme();
  const ref = useRef<WebViewHandle>(null);
  const info = webInfo();
  const start = info ? webUrl(info, 'production') : null;
  const allowed = start;
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState(0);
  const canGoBack = useRef(false);

  // 안드로이드 뒤로 가기: 웹 화면에 먼저 물어보고, 웹이 처리 안 하면 웹 안에서 뒤로 / 더 갈 곳이 없으면 종료
  const backTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const defaultBack = useCallback(() => {
    if (canGoBack.current) ref.current?.goBack();
    else BackHandler.exitApp();
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backTimer.current) return true; // 이전 [뒤로]의 답을 기다리는 중
      backTimer.current = setTimeout(() => {
        backTimer.current = null;
        defaultBack();
      }, BACK_WAIT_MS);
      ref.current?.injectJavaScript(BACK_JS);
      return true;
    });
    return () => {
      sub.remove();
      if (backTimer.current) clearTimeout(backTimer.current);
    };
  }, [defaultBack]);

  const onMessage = useCallback(
    async (e: WebViewMessageEvent) => {
      // 우리 웹 화면에서 온 요청만 처리
      if (!allowed || !isAllowedAppUrl(e.nativeEvent.url, allowed)) return;
      const back = backAnswer(e.nativeEvent.data);
      if (back) {
        if (backTimer.current) clearTimeout(backTimer.current);
        backTimer.current = null;
        if (back === 'unhandled') defaultBack();
        return;
      }
      const req = parseBridgeRequest(e.nativeEvent.data);
      if (!req) return;
      const reply = await handle(req).catch((err) => ({ id: req.id, ok: false, error: err instanceof Error ? err.message : '오류' }));
      ref.current?.injectJavaScript(replyScript(reply));
    },
    [allowed, defaultBack],
  );

  if (!start || !allowed) {
    return (
      <View style={[s.center, { backgroundColor: t.bg }]}>
        <Text style={{ color: t.text }}>웹 앱 주소가 설정되지 않았어요.</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <WebView
        key={key}
        ref={ref}
        source={{ uri: start }}
        originWhitelist={[new URL(start).origin]}
        injectedJavaScriptBeforeContentLoaded={`window.DaroShell=${JSON.stringify({ version: version(), platform: Platform.OS, features: ['app.exit'] })};true;`}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={(req) => {
          if (isAllowedAppUrl(req.url, allowed) || req.url === 'about:blank') return true;
          // 다른 주소(예: 새 앱 다운로드 페이지)는 폰 브라우저로
          if (/^https:\/\//.test(req.url)) void Linking.openURL(req.url);
          return false;
        }}
        onNavigationStateChange={(n) => {
          canGoBack.current = n.canGoBack;
        }}
        onLoadStart={() => setFailed(false)}
        onError={() => setFailed(true)}
        onHttpError={(e) => {
          if (e.nativeEvent.statusCode >= 500) setFailed(true);
        }}
        startInLoadingState
        renderLoading={() => (
          <View style={[s.center, StyleSheet.absoluteFill, { backgroundColor: t.bg }]}>
            <ActivityIndicator color={t.primary} />
          </View>
        )}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        setSupportMultipleWindows={false}
        javaScriptCanOpenWindowsAutomatically={false}
        textZoom={100}
        overScrollMode="never"
        pullToRefreshEnabled={false}
        style={{ backgroundColor: t.bg }}
      />
      {failed && (
        <View style={[s.center, StyleSheet.absoluteFill, { backgroundColor: t.bg, padding: 32, gap: 12 }]}>
          <Text style={{ fontSize: 40 }}>📶</Text>
          <Text style={[s.title, { color: t.text }]}>인터넷 연결을 확인해 주세요</Text>
          <Text style={{ color: t.sub, textAlign: 'center', lineHeight: 20 }}>처음 한 번은 인터넷이 필요해요. 그다음부터는 인터넷이 없어도 열려요.</Text>
          <Pressable style={[s.btn, { backgroundColor: t.primary }]} onPress={() => setKey((k) => k + 1)} accessibilityRole="button">
            <Text style={s.btnText}>다시 시도</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800' },
  btn: { borderRadius: 12, paddingVertical: 12, paddingHorizontal: 28 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
