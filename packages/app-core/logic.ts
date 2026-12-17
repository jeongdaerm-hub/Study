/**
 * 순수 로직 전용 진입점 (React Native 의존성 없음)
 * → 노드 단위 테스트, 서버 스크립트에서도 import 가능
 *   import { addDays } from '@daro/app-core/logic.ts';
 */
export * from './src/logic/date.ts';
export * from './src/logic/recurrence.ts';
export * from './src/update/version.ts';
export * from './src/update/policy.ts';
export * from './src/update/buildInfo.ts';
export * from './src/admin/adminCode.ts';
export * from './src/admin/sha256.ts';
export { isPhotoRef, isDataUri, createPhotoStore, PHOTO_REF_PREFIX, type PhotoStore, type PhotoBackend } from './src/storage/photoStore.ts';
export { createPhotoSharer, dataUriToBlob, blobToDataUri, type PhotoShareDeps, type PhotoShareResult, type PhotoShareState } from './src/family/photoShare.ts';
