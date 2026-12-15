import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { newId } from '../logic/date.ts';
import { webPhotos } from './photoStore.ts';

export const MAX_PHOTOS = 5;
const MAX_EDGE = 1280; // 긴 변 최대 픽셀 (용량 절감)

export interface PickPhotoMessages {
  cameraDenied?: string;
  libraryDenied?: string;
  /**
   * 사진을 고른 직후(축소·위치정보 제거 처리 전) 호출 — 고른 장수
   * 처리에 몇 초 걸릴 수 있어 화면에 '사진 준비 중' 표시를 띄우는 데 사용
   */
  onPicked?: (count: number) => void;
}

const isWeb = Platform.OS === 'web';
const photoDir = () => new Directory(Paths.document, 'photos');

/**
 * 앨범 또는 카메라에서 사진 선택 (앱 공통)
 *  - 재인코딩으로 EXIF(촬영 위치 GPS 등) 메타데이터 제거 → 개인정보 보호
 *  - 긴 변 1280px 로 축소 → 저장 공간 절감
 *  - 앱: 앱 전용 폴더에 저장 (갤러리 원본이 지워져도 유지)
 *  - 웹: 사진은 IndexedDB 에, 기록에는 참조(idbphoto:)만 (못 쓰면 data URI 그대로)
 */
export async function pickPhotos(
  source: 'library' | 'camera',
  remain: number,
  msg: PickPhotoMessages = {},
): Promise<string[]> {
  if (remain <= 0) return [];
  const result = await launch(source, remain, msg);
  if (!result) return [];

  const out = await Promise.all(
    // 웹 앱은 사진을 브라우저 저장소에 넣으므로 더 작게 (저장 공간 한도 대비)
    result.assets.slice(0, remain).map((a) => processAsset(a, { maxEdge: isWeb ? 960 : MAX_EDGE, compress: isWeb ? 0.6 : 0.7, base64: false })),
  );
  return Promise.all(out.map((o) => toStored(o.uri)));
}

/** 웹: 기록에 넣을 사진을 IndexedDB 로 옮기고 참조를 돌려줌 (실패하면 data URI 그대로) */
async function toStored(uri: string): Promise<string> {
  if (!isWeb) return uri;
  return (await webPhotos.put(uri)) ?? uri;
}

export interface PickedImage {
  /** 앱 사진 폴더(또는 웹 data URI) — 기록에 첨부 가능 */
  uri: string;
  /** 업로드용 base64 (data: 접두사 없음) */
  base64: string;
  mediaType: 'image/jpeg';
}

/**
 * 문서 인식(업로드)용 사진 선택: 글자가 읽히도록 조금 더 크게(1600px), 위치정보 제거
 */
export async function pickImagesForUpload(
  source: 'library' | 'camera',
  remain: number,
  msg: PickPhotoMessages = {},
): Promise<PickedImage[]> {
  if (remain <= 0) return [];
  const result = await launch(source, remain, msg);
  if (!result) return [];
  return Promise.all(
    result.assets.slice(0, remain).map(async (a) => {
      const o = await processAsset(a, { maxEdge: 1600, compress: 0.8, base64: true });
      return { uri: o.uri, base64: o.base64 ?? '', mediaType: 'image/jpeg' as const };
    }),
  );
}

/**
 * 문서 사진을 기록에 첨부할 형태로
 *  - 앱: 이미 앱 사진 폴더에 있으므로 그대로
 *  - 웹: 브라우저 저장 공간 한도 대비 긴 변 1280px·압축 0.6 으로 줄임 (글자는 읽히는 정도)
 */
export async function photoForRecord(uri: string): Promise<string> {
  if (!isWeb) return uri;
  try {
    const probe = await ImageManipulator.manipulate(uri).renderAsync();
    const edge = 1280;
    const ctx = ImageManipulator.manipulate(uri);
    if (Math.max(probe.width, probe.height) > edge) ctx.resize(probe.width >= probe.height ? { width: edge } : { height: edge });
    const out = await (await ctx.renderAsync()).saveAsync({ compress: 0.6, format: SaveFormat.JPEG, base64: true });
    return out.base64 ? await toStored(`data:image/jpeg;base64,${out.base64}`) : uri;
  } catch {
    return uri;
  }
}

/** 재인코딩 = 메타데이터(EXIF·GPS) 제거 + 축소, 앱 사진 폴더에 저장 */
async function processAsset(
  asset: ImagePicker.ImagePickerAsset,
  o: { maxEdge: number; compress: number; base64: boolean },
): Promise<{ uri: string; base64?: string }> {
  const landscape = (asset.width ?? 0) >= (asset.height ?? 0);
  const resize = landscape
    ? { width: Math.min(asset.width || o.maxEdge, o.maxEdge) }
    : { height: Math.min(asset.height || o.maxEdge, o.maxEdge) };
  const ref = await ImageManipulator.manipulate(asset.uri).resize(resize).renderAsync();
  const out = await ref.saveAsync({ compress: o.compress, format: SaveFormat.JPEG, base64: isWeb || o.base64 });
  if (isWeb) return { uri: `data:image/jpeg;base64,${out.base64}`, base64: out.base64 };
  const dir = photoDir();
  if (!dir.exists) dir.create({ intermediates: true });
  const dest = new File(dir, `${newId()}.jpg`);
  await new File(out.uri).move(dest);
  return { uri: dest.uri, base64: out.base64 };
}

async function launch(
  source: 'library' | 'camera',
  remain: number,
  msg: PickPhotoMessages,
): Promise<ImagePicker.ImagePickerSuccessResult | null> {
  // 안드로이드 사진 선택기는 저장소 권한 없이 동작 (저장소 권한은 앱 설정에서 차단)
  const needsPermission = source === 'camera' ? !isWeb : Platform.OS === 'ios';
  if (needsPermission) {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error(
        source === 'camera'
          ? (msg.cameraDenied ?? '카메라 권한이 필요해요.')
          : (msg.libraryDenied ?? '사진 접근 권한이 필요해요.'),
      );
    }
  }

  // 앱 껍데기(WebView) 안의 카메라: 안드로이드 카메라 권한을 먼저 받아야 촬영 화면이 열림
  if (isWeb && source === 'camera' && inShell()) await ensureShellCamera(msg);

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
    allowsMultipleSelection: source === 'library',
    selectionLimit: remain,
  };
  // 웹(앱 껍데기 안 포함)은 capture 속성으로 휴대폰 카메라를 바로 염
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(isWeb ? { ...options, cameraType: ImagePicker.CameraType.back } : options)
      : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  msg.onPicked?.(Math.min(result.assets.length, remain));
  return result;
}

const inShell = () => typeof (globalThis as { ReactNativeWebView?: unknown }).ReactNativeWebView === 'object';

/**
 * 앱 껍데기 안에서는 카메라 권한이 없으면 촬영 버튼이 아무 반응이 없음
 * (설치된 앱이 안드로이드 카메라 권한을 따로 묻지 않음)
 * → 웹 카메라 요청(getUserMedia)으로 안드로이드 권한 창을 띄워 허용받은 뒤 촬영 화면을 엶
 */
async function ensureShellCamera(msg: PickPhotoMessages): Promise<void> {
  const media = (globalThis as { navigator?: { mediaDevices?: { getUserMedia?: (c: { video: boolean }) => Promise<{ getTracks: () => { stop: () => void }[] }> } } })
    .navigator?.mediaDevices;
  if (!media?.getUserMedia) return; // 확인할 방법이 없으면 그냥 시도
  const started = Date.now();
  try {
    const stream = await media.getUserMedia({ video: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch {
    throw new Error(
      msg.cameraDenied ??
        '카메라 권한이 꺼져 있어요.\n폰 설정 → 애플리케이션 → 다로펫 → 권한 → 카메라를 허용한 뒤 다시 눌러 주세요.',
    );
  }
  // 권한 창이 떠서 허용하느라 시간이 걸렸으면, 브라우저가 '버튼 누른 직후'로 보지 않아 촬영 화면이 안 열림
  if (Date.now() - started > 1500) throw new Error('카메라 권한을 허용했어요 👍\n📷 버튼을 한 번 더 눌러 주세요.');
}

/** 앱 전용 사진 폴더 안의 파일만 삭제 (경로 조작 방지) */
export async function deletePhotos(uris: string[]): Promise<void> {
  if (!uris.length) return;
  if (isWeb) return webPhotos.remove(uris); // 웹: IndexedDB 의 사진만 (data URI 는 기록과 함께 사라짐)
  const base = photoDir().uri;
  for (const u of uris) {
    if (!u.startsWith(base) || u.includes('..')) continue;
    try {
      const f = new File(u);
      if (f.exists) f.delete();
    } catch {
      // 이미 없는 파일 등은 무시
    }
  }
}
