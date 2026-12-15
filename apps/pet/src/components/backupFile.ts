import { Platform } from 'react-native';
import { callNative, fitsFileSave, hasNativeBridge, shellSupports } from '@daro/app-core';

/**
 * 백업 파일 저장·열기 (웹 화면 쪽)
 *  - 브라우저: 파일 다운로드 / 파일 고르기
 *  - 앱(껍데기) 안: 폴더를 골라 저장 (껍데기가 file.save 를 지원할 때만)
 *  - 너무 크면 껍데기가 요청을 받지 않음 → 보내기 전에 'too-large'
 */
export type SaveResult = 'saved' | 'downloaded' | 'unsupported' | 'too-large';

/** 진행 단계 (화면에 보여 줌) */
export type SaveStage = { stage: 'pick' };

export async function saveBackupFile(name: string, text: string, onStage?: (s: SaveStage) => void): Promise<SaveResult> {
  if (hasNativeBridge()) {
    if (!shellSupports('file.save')) return 'unsupported';
    if (!fitsFileSave(text)) return 'too-large';
    onStage?.({ stage: 'pick' });
    await callNative('file.save', { name, text }, 5 * 60_000);
    return 'saved';
  }
  if (Platform.OS !== 'web' || typeof document === 'undefined') return 'unsupported';
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'downloaded';
}

/** 백업 파일 고르기 → 내용 (취소하면 null) */
export function pickBackupText(): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      f.text().then(resolve, () => resolve(null));
    };
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
