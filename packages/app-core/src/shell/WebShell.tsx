import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { useTheme } from '../ui/theme.tsx';
import { cancelReminder, initNotifications, scheduleReminder } from '../notifications/scheduler.ts';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  createSaveSessions, isAllowedAppUrl, isAllowedMessageSource, parseBridgeRequest, quickFromShellUrl, quickScript, replyScript, startUrlWithQuick, sanitizeReminder, sanitizeSaveBegin, sanitizeSaveEnd, sanitizeSaveFile, sanitizeSavePart,
  type BridgeReply, type BridgeRequest,
} from '../web/bridge.ts';

/** 웹에 알려 줄 껍데기 기능 (파일 저장은 안드로이드 폴더 선택으로만. file.begin = 큰 파일 나눠 저장, mic = 마이크) */
// mic: 이 껍데기는 마이크 권한(RECORD_AUDIO)을 선언해서 웹 화면의 마이크 요청을 안드로이드 권한 창으로 넘김 (react-native-webview)
const hasMic = (Constants.expoConfig?.android?.permissions ?? []).includes('android.permission.RECORD_AUDIO');
const SHELL_FEATURES =
  Platform.OS === 'android' ? ['app.exit', 'file.save', 'file.begin', 'file.share', ...(hasMic ? ['mic'] : [])] : ['app.exit'];

/** 폴더 선택 창·공유 창이 이 시간 안에 안 뜨면 '안 열림'으로 보고 바로 알려 줌 (5분 기다리지 않게) */
const OPEN_WAIT_MS = 8000;

/**
 * 다른 화면(폴더 선택 창·공유 창)이 열렸는지: 열리면 우리 앱이 잠시 뒤로 감 (AppState 가 active 가 아니게 됨)
 * ms 안에 그러면 true, 아니면 false
 */
function waitLeftApp(ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (left: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub.remove();
      resolve(left);
    };
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') finish(true);
    });
    const timer = setTimeout(() => finish(false), ms);
  });
}

/**
 * 파일 저장 진단: 웹 화면과 따로 폰 아래쪽에 짧은 알림(토스트)으로 보여 줌
 * → 웹에 답이 안 가도, 앱이 요청을 받았는지·어디서 실패했는지 폰에서 바로 보임
 */
const fileToast = (msg: string) => {
  console.warn(`[daro] ${msg}`);
  if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT);
};

/** 안 열린 창: 화면에 그대로 보여 줄 말 (로그로도 남김) */
class NotOpened extends Error {}

/** 폴더 고르기: 창이 안 뜨면 NotOpened, 사용자가 닫으면 그 오류 그대로 */
async function pickFolder(): Promise<Directory> {
  const left = waitLeftApp(OPEN_WAIT_MS);
  const picked = Directory.pickDirectoryAsync();
  picked.catch(() => undefined); // 아래에서 다시 기다림 (처리 안 된 오류 경고 막기)
  const first = await Promise.race([picked.then(() => 'picked' as const, () => 'picked' as const), left.then((l) => (l ? 'opened' : 'none'))]);
  if (first === 'none') {
    console.warn('[daro] folder picker did not open');
    throw new NotOpened('이 폰에서 폴더 선택 창이 열리지 않았어요. 앱을 최신으로 설치하면 공유 창으로 저장할 수 있어요.');
  }
  return picked;
}

/** 공유 창으로 넘기기: 창이 안 뜨면 NotOpened (끝까지 기다리지 않음: 공유 창 결과는 폰마다 안 돌아오기도 함) */
async function shareFile(file: File): Promise<void> {
  const left = waitLeftApp(OPEN_WAIT_MS);
  let failed: unknown = null;
  Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: '백업 파일 저장할 곳 고르기' }).catch((e: unknown) => {
    failed = e;
  });
  if (await left) return;
  console.warn('[daro] share sheet did not open', failed);
  throw new NotOpened(
    failed ? '공유 창을 열지 못했어요. 앱을 완전히 껐다 켠 뒤 다시 시도해 주세요.' : '이 폰에서 공유 창이 열리지 않았어요. 앱을 완전히 껐다 켠 뒤 다시 시도해 주세요.',
  );
}

/** 공유 창으로 보낼 파일을 둘 곳 (앱 임시 폴더: 폰이 공간 부족할 때 알아서 지움) */
const shareDir = () => new Directory(Paths.cache, 'backup');
/** 공유 창으로 보낼 나눠 저장 (번호 하나만) */
let shareToken: string | null = null;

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
        dir = await pickFolder();
      } catch (e) {
        return fail(e instanceof NotOpened ? e.message : '저장할 폴더를 고르지 않았어요.');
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
      if (f.to === 'share') {
        // 폴더 선택 창 없이: 앱 임시 폴더에 쓰고, 다 받으면 공유 창을 띄움
        dir = shareDir();
        if (!dir.exists) dir.create({ intermediates: true });
        const old = new File(dir, f.name);
        if (old.exists) removeQuietly(old); // 같은 날 다시 만들면 새 파일로
      } else {
        try {
          dir = await pickFolder();
        } catch (e) {
          return fail(e instanceof NotOpened ? e.message : '저장할 폴더를 고르지 않았어요.');
        }
      }
      const { token, dropped } = saves.begin(dir.createFile(f.name, 'application/json'));
      removeQuietly(dropped);
      shareToken = f.to === 'share' ? token : null;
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
      if (shareToken === end.token) {
        shareToken = null;
        try {
          await shareFile(r.file);
        } catch (e) {
          return fail(e instanceof Error ? e.message : '공유 창을 열지 못했어요.');
        }
        return ok({ shared: true });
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
  const home = info ? webUrl(info, 'production') : null;
  const allowed = home;
  // 홈 화면 위젯으로 열렸으면(daro://quick/meal) 첫 주소에 ?quick=meal 을 붙여 엶 (확인될 때까지 잠깐 기다림)
  const [launch, setLaunch] = useState<{ quick: string | null } | null>(null);
  useEffect(() => {
    let alive = true;
    const fallback = setTimeout(() => alive && setLaunch((l) => l ?? { quick: null }), 1500);
    Linking.getInitialURL()
      .then((u) => alive && setLaunch((l) => l ?? { quick: quickFromShellUrl(u) }))
      .catch(() => alive && setLaunch((l) => l ?? { quick: null }));
    return () => {
      alive = false;
      clearTimeout(fallback);
    };
  }, []);
  const start = home && launch ? startUrlWithQuick(home, launch.quick) : null;
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState(0);
  const canGoBack = useRef(false);
  /** 지금 열린 페이지 주소: 요청이 출처만 달고 올 때 우리 화면인지 확인용 */
  const pageUrl = useRef<string | null>(home);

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

  // 앱이 이미 열려 있을 때 위젯을 누르면: 웹에 원탭 기록 부탁
  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      const q = quickFromShellUrl(url);
      if (q && ref.current) ref.current.injectJavaScript(quickScript(q));
    });
    return () => sub.remove();
  }, []);

  const onMessage = useCallback(
    async (e: WebViewMessageEvent) => {
      // 우리 웹 화면에서 온 요청만 처리
      if (!allowed || !isAllowedMessageSource(e.nativeEvent.url, pageUrl.current, allowed)) {
        if (e.nativeEvent.data.includes('"file.')) fileToast('앱이 이 화면 주소의 요청은 받지 않아요');
        return;
      }
      const back = backAnswer(e.nativeEvent.data);
      if (back) {
        if (back === 'unhandled') defaultBack();
        return;
      }
      const req = parseBridgeRequest(e.nativeEvent.data);
      if (!req) {
        if (e.nativeEvent.data.includes('"file.')) fileToast('앱이 파일 저장 요청을 읽지 못했어요');
        return;
      }
      const watch = req.type === 'file.begin' || req.type === 'file.end' || req.type === 'file.save';
      if (watch) fileToast(req.type === 'file.end' ? '앱: 파일 다 받음, 마무리 중' : '앱: 저장 요청 받음');
      const reply: BridgeReply = await handle(req).catch((err) => ({ id: req.id, ok: false, error: err instanceof Error ? err.message : '오류' }));
      if (!reply.ok && req.type.startsWith('file.')) fileToast(`앱: 저장 실패 (${reply.error ?? '오류'})`);
      if (!ref.current) fileToast('앱: 화면에 답을 보내지 못했어요');
      ref.current?.injectJavaScript(replyScript(reply));
    },
    [allowed, defaultBack],
  );

  if (allowed && !launch) {
    return (
      <View style={[s.center, { backgroundColor: t.bg }]}>
        <ActivityIndicator color={t.primary} />
      </View>
    );
  }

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
          pageUrl.current = n.url;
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
          <Pressable style={[s.btn, { backgroundColor: t.primary }]} onPress={() => {
              setLaunch({ quick: null }); // 다시 시도할 때 위젯 기록을 또 하지 않게
              setKey((k) => k + 1);
            }} accessibilityRole="button">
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
