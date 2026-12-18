/**
 * @daro/app-core — 모든 다로 앱이 공통으로 쓰는 모듈
 *
 *  update/        인앱 업데이트 (OTA + 스토어 버전 체크 + 업데이트 버튼 + 채널 전환)
 *  web/, shell/   껍데기 앱(WebView)이 웹 앱을 열고, 웹은 폰 기능을 껍데기에 부탁
 *  admin/         나(관리자) 영역: 배포 전 버전 확인하기
 *  family/        가족 공유: 로그인·가족 초대·기록 동기화 (@daro/sync-core 사용)
 *  notifications/ 로컬 알림 예약/취소 (반복 일정 지원)
 *  storage/       기기 저장소, 사진 선택·보관
 *  logic/         날짜, 반복 일정 계산 (순수 함수, 단위 테스트 대상)
 *  ui/            테마 + 공통 컴포넌트
 */

// update
export { UpdateGate, type UpdateGateProps } from './update/UpdateGate.tsx';
export { InstallingScreen, toPercent } from './update/InstallingScreen.tsx';
export { TestBuildRibbon, getBuildInfo } from './update/TestBuildRibbon.tsx';
export { describeBuild, isPreviewAppId, type BuildInfo } from './update/buildInfo.ts';
export { UpdateBanner } from './update/UpdateBanner.tsx';
export { ForceUpdateModal } from './update/ForceUpdateModal.tsx';
export { useAppUpdate, type AppUpdateState, type UpdateStatus, type UseAppUpdateOptions } from './update/useAppUpdate.ts';
export {
  decideStoreUpdate,
  isValidManifest,
  isSafeStoreUrl,
  sanitizeManifest,
  shouldShowBanner,
  type StoreUpdateLevel,
  type VersionManifest,
} from './update/policy.ts';
export { compareVersions } from './update/version.ts';
export {
  switchChannel,
  currentChannel,
  buildChannel,
  canSwitchChannel,
  switchBlockedReason,
  channelName,
  type Channel,
  type SwitchResult,
} from './update/channelSwitch.ts';

// web (껍데기 앱 + 웹): 웹 시작 준비, 웹↔앱 연결, 껍데기 화면
export { bootWeb } from './web/boot.ts';
export { webInfo, webUrl, isHostedWeb, readWebInfo, type WebInfo, type WebChannel } from './web/runtime.ts';
export { hasNativeBridge, shellInfo, callNative, shellSupports, fitsFileSave, sendInParts } from './web/bridge.ts';
export { useShellBackButton, canExitDirectly, type BackDecision } from './web/useBackButton.ts';
export { WebShell } from './shell/WebShell.tsx';

// family (가족 공유: 같은 기록 함께 보기)
export { FamilySyncProvider, useFamily, useFamilyOptional, type FamilySource } from './family/FamilySync.tsx';
export { isOnlineNow, onOnlineChange, useOnline } from './web/online.ts';
export { FamilyPanel, SyncNowChip } from './family/FamilyPanel.tsx';

// admin (나만 보는 관리자 영역)
export { AppInfoAndAdmin } from './admin/AdminPanel.tsx';
export { useAdmin, adminMode, type AdminMode } from './admin/useAdmin.ts';
export { hashAdminCode, verifyAdminCode } from './admin/adminCode.ts';

// notifications
export {
  initNotifications,
  scheduleReminder,
  cancelReminder,
  formatBefore,
  notificationsSupported,
  type ReminderInput,
} from './notifications/scheduler.ts';

// storage
export { loadList, loadValidList, saveList, storageKey } from './storage/store.ts';
export {
  pickPhotos,
  pickImagesForUpload,
  photoForRecord,
  deletePhotos,
  MAX_PHOTOS,
  type PickPhotoMessages,
  type PickedImage,
} from './storage/photos.ts';
export { webPhotos, isPhotoRef, isDataUri, createPhotoStore, PHOTO_REF_PREFIX, type PhotoStore, type PhotoBackend } from './storage/photoStore.ts';
export { getInstallId } from './storage/installId.ts';

// net
export { postJson, isAllowedApiUrl, type PostResult } from './net/http.ts';

// logic
export { toDateKey, formatDateTime, addDays, newId } from './logic/date.ts';
export {
  nextOccurrence,
  reminderTime,
  rollForward,
  sortByUpcoming,
  REMIND_OPTIONS,
  REPEAT_LABEL,
  type Repeat,
  type Recurring,
} from './logic/recurrence.ts';

// ui
export { ThemeProvider, useTheme, defaultTheme, darkTheme, type Theme } from './ui/theme.tsx';
export { Chip, ChipRow, SelectChips, PrimaryButton, Fab, Label } from './ui/components.tsx';
export { DateTimeField } from './ui/DateTimeField.tsx';
export { DialogProvider, DialogHost, useDialog } from './ui/Dialog.tsx';
