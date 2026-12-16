import { Platform } from 'react-native';
import type { BackupStage } from '../logic/backupStage.ts';
import { callNative, fitsFileSave, hasNativeBridge, sendInParts, shellSupports } from '@daro/app-core';

/**
 * 백업 파일 저장·열기 (웹 화면 쪽)
 *  - 브라우저: 파일 다운로드 / 파일 고르기
 *  - 앱(껍데기) 안
 *    · 최신 껍데기(file.share): 파일을 조각으로 나눠 보내고 → 안드로이드 공유 창에서 저장할 곳을 고름
 *      (폴더 선택 창이 안 열리는 폰이 있어서)
 *    · 새 껍데기(file.begin): 폴더부터 고르고 → 파일을 조각으로 나눠 보냄 (크기 걱정 없음)
 *    · 이전 껍데기(file.save): 한 번에 보냄 → 너무 크면 보내기 전에 'too-large'
 */
export type SaveResult = 'saved' | 'shared' | 'downloaded' | 'unsupported' | 'too-large';

/** 진행 단계 (화면에 보여 줌) */
export type SaveStage = Extract<BackupStage, { stage: 'pick' | 'send' | 'share' }>;

/** 저장할 곳 */
export type SaveTarget = { kind: 'stream'; token: string; share: boolean } | { kind: 'single' } | { kind: 'download' } | { kind: 'unsupported' };

/** 저장할 곳 정하기: 새 껍데기면 여기서 폴더를 고름 (사진을 모으기 전에) */
export async function openSaveTarget(name: string, onStage?: (s: SaveStage) => void): Promise<SaveTarget> {
  if (hasNativeBridge()) {
    if (shellSupports('file.share')) {
      // 먼저 앱이 대답하는지 짧게 확인 (멈춤이 앱 연결 문제인지, 저장 단계 문제인지 가르기)
      await callNative('shell.info', undefined, 5_000);
      // 창 없이 바로 시작 (저장할 곳은 다 보낸 뒤 공유 창에서)
      const r = await callNative<{ token?: unknown }>('file.begin', { name, to: 'share' }, 30_000);
      if (!r || typeof r.token !== 'string') throw new Error('저장을 시작하지 못했어요.');
      return { kind: 'stream', token: r.token, share: true };
    }
    if (shellSupports('file.begin')) {
      onStage?.({ stage: 'pick' });
      const r = await callNative<{ token?: unknown }>('file.begin', { name }, 5 * 60_000);
      if (!r || typeof r.token !== 'string') throw new Error('저장을 시작하지 못했어요.');
      return { kind: 'stream', token: r.token, share: false };
    }
    return shellSupports('file.save') ? { kind: 'single' } : { kind: 'unsupported' };
  }
  if (Platform.OS !== 'web' || typeof document === 'undefined') return { kind: 'unsupported' };
  return { kind: 'download' };
}

/** 정한 곳에 저장 */
export async function writeSaveTarget(target: SaveTarget, name: string, text: string, onStage?: (s: SaveStage) => void): Promise<SaveResult> {
  switch (target.kind) {
    case 'unsupported':
      return 'unsupported';
    case 'stream':
      await sendInParts(text, target.token, (type, payload) => callNative(type, payload, 60_000), (done, total) =>
        // 몇 % 는 마지막 조각까지 항상 보여 주고, 다 보내면 (공유일 때) '100% · 공유 창' 문구로
        onStage?.(target.share && done === total ? { stage: 'share' } : { stage: 'send', done, total }),
      );
      return target.share ? 'shared' : 'saved';
    case 'single':
      if (!fitsFileSave(text)) return 'too-large';
      onStage?.({ stage: 'pick' });
      await callNative('file.save', { name, text }, 5 * 60_000);
      return 'saved';
    case 'download': {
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
  }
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
