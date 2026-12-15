import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { useTheme } from '../ui/theme.tsx';
import { cancelReminder, initNotifications, scheduleReminder } from '../notifications/scheduler.ts';
import { Directory, type File } from 'expo-file-system';
import {
  createSaveSessions, isAllowedAppUrl, parseBridgeRequest, replyScript, sanitizeReminder, sanitizeSaveBegin, sanitizeSaveEnd, sanitizeSaveFile, sanitizeSavePart,
  type BridgeReply, type BridgeRequest,
} from '../web/bridge.ts';

/** 웹에 알려 줄 껍데기 기능 (파일 저장은 안드로이드 폴더 선택으로만. file.begin = 큰 파일 나눠 저장) */
const SHELL_FEATURES = Platform.OS === 'android' ? ['app.exit', 'file.save', 'file.begin'] : ['app.exit'];

/** 나눠 저장 중인 파일 (한 번에 하나) */
// 표시용 번호 (보안 용도 아님: 요청은 이미 우리 웹 주소에서만 받음)
const saves = createSaveSessions<File>({
  newToken: () => Array.from({ length: 3 }, () => Math.random().toString(36).slice(2, 10).padEnd(8, '0')).join(''),
});
/** 끝나지 못한 파일은 지움 (반쪽짜리 백업이 남지 않게) */
const removeQuietly = (f: File | null) => {
  try {
    f?.delete();
  } catch {
    // 이미 없거나 지울 수 없음 → 무시
  }
};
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
 * [뒤로]를 누르면 웹 화면에 넘김: window.__daroBack 이 있으면 웹이 전부 처리(홈 이동·종료 확인·종료),
 * 없으면(옛 웹·로딩 중) 웹이 'unhandled'를 보내고 → 껍데기가 기본 동작(웹 안 뒤로 / 앱 종료)
 * — 시간 제한으로 종료하지 않음: 답이 늦어도 확인 창이 떠 있는 채로 앱이 꺼지는 일 없음
 */
const BACK_JS = `(function(){var h=window.__daroBack;if(typeof h==='function'){try{h();return;}catch(e){}}
if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify({daroBack:'unhandled'}));})();true;`;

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
    case 'file.save': {
      // 백업 파일 저장: 사용자가 고른 폴더(다운로드 등)에만 씀
      const f = sanitizeSaveFile(req.payload);
      if (!f) return fail('저장할 수 없는 파일이에요.');
      if (Platform.OS !== 'android') return fail('이 폰에서는 아직 파일 저장을 지원하지 않아요.');
      let dir: Directory;
      try {
        dir = await Directory.pickDirectoryAsync();
      } catch {
        return fail('저장할 폴더를 고르지 않았어요.');
      }
      const file = dir.createFile(f.name, 'application/json');
      await file.write(f.text);
      return ok(true);
    }
    case 'file.begin': {
      // 큰 파일: 폴더부터 고르고, 조각을 받아 이어 씀
      const f = sanitizeSaveBegin(req.payload);
      if (!f) return fail('저장할 수 없는 파일이에요.');
      if (Platform.OS !== 'android') return fail('이 폰에서는 아직 파일 저장을 지원하지 않아요.');
      let dir: Directory;
      try {
        dir = await Directory.pickDirectoryAsync();
      } catch {
        return fail('저장할 폴더를 고르지 않았어요.');
      }
      const { token, dropped } = saves.begin(dir.createFile(f.name, 'application/json'));
      removeQuietly(dropped);
      return ok({ token });
    }
    case 'file.part': {
      const part = sanitizeSavePart(req.payload);
      if (!part) return fail('파일 조각이 올바르지 않아요.');
      const r = saves.part(part.token, part.index, part.data.length);
      if ('error' in r) {
        removeQuietly(saves.abort(part.token));
        return fail(r.error);
      }
      try {
        await r.file.write(part.data, { append: true });
      } catch (e) {
        removeQuietly(saves.abort(part.token));
        throw e;
      }
      saves.wrote(part.token, part.data.length);
      return ok(true);
    }
    case 'file.end': {
      const end = sanitizeSaveEnd(req.payload);
      if (!end) return fail('저장을 마치지 못했어요.');
      const r = saves.end(end.token, end.parts, end.length);
      if ('error' in r) {
        removeQuietly(r.file);
        return fail(r.error);
      }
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
  const failedRef = useRef(false);
  failedRef.current = failed;
  const defaultBack = useCallback(() => {
    if (canGoBack.current) ref.current?.goBack();
    else BackHandler.exitApp();
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (failedRef.current || !ref.current) defaultBack(); // 오류 화면 등 웹이 없을 때
      else ref.current.injectJavaScript(BACK_JS);
      return true;
    });
    return () => sub.remove();
  }, [defaultBack]);

  const onMessage = useCallback(
    async (e: WebViewMessageEvent) => {
      // 우리 웹 화면에서 온 요청만 처리
      if (!allowed || !isAllowedAppUrl(e.nativeEvent.url, allowed)) return;
      const back = backAnswer(e.nativeEvent.data);
      if (back) {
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
        injectedJavaScriptBeforeContentLoaded={`window.DaroShell=${JSON.stringify({ version: version(), platform: Platform.OS, features: SHELL_FEATURES })};true;`}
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
