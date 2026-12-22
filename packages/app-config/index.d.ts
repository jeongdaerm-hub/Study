/** quickWidget = 안드로이드 홈 화면 위젯 (원탭 기록, 새 APK 필요) */
/** microphone: 웹 화면이 마이크를 쓸 수 있게 RECORD_AUDIO 선언 (녹음은 폰 안에서만 쓰고 밖으로 안 보냄) */
export type DaroFeature = 'notifications' | 'photos' | 'camera' | 'quickWidget' | 'microphone';

export interface DaroAppOptions {
  /** 홈 화면 앱 이름 */
  name: string;
  /** 영문 소문자 식별자 (manifests/<slug>.json 과 일치) */
  slug: string;
  /** 스토어 버전 (네이티브 변경 시 올림) */
  version: string;
  /** com.daro.pet 형식 */
  bundleId: string;
  brandColor?: string;
  /** `eas init` 으로 발급된 프로젝트 ID */
  easProjectId?: string;
  features?: DaroFeature[];
  permissionText?: { photos?: string; camera?: string; microphone?: string };
  manifestBaseUrl?: string;
  /** 앱 전용 API 서버 주소 (https). API 키는 넣지 말 것 */
  apiUrl?: string;
  /** 'preview' = 내 폰 확인용 테스트 앱 (기본: 환경변수 APP_VARIANT, 없으면 production) */
  variant?: 'production' | 'preview';
  versionManifestUrl?: string;
  plugins?: unknown[];
  /** 앱 아이콘 파일 경로 (앱 폴더 기준, 1024×1024 PNG). 바꾸면 새 APK 설치 필요 */
  icons?: {
    icon?: string;
    /** 안드로이드 적응형 아이콘 전경 (투명 배경, 가운데 66% 안에 그림) */
    adaptiveForeground?: string;
    adaptiveBackground?: string;
    /** 안드로이드 13+ 테마 아이콘 (흰색 실루엣) */
    monochrome?: string;
    /** 웹 앱 탭·홈 화면 아이콘 */
    favicon?: string;
  };
  extra?: Record<string, unknown>;
}

export type ExpoConfig = Record<string, any>;

export function createAppConfig(o: DaroAppOptions): ExpoConfig;
export function createMetroConfig(projectRoot: string): any;
export const DEFAULT_MANIFEST_BASE_URL: string;
export const PREVIEW_SUFFIX: string;
