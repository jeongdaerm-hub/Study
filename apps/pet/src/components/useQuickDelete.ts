import { useCallback } from 'react';
import { Platform, type ViewStyle } from 'react-native';
import { useDialog } from '@daro/app-core';
import { useAppData } from '../state/AppData.tsx';
import type { Collection } from '../types.ts';

/**
 * 목록에서 꾹 누르면 삭제 (휴대폰 앨범처럼)
 *  - 짧게 누르기 = 상세 수정 화면 (그대로)
 *  - 꾹 누르기   = '삭제할까요?' 확인 → 삭제 (사진·연결된 알림은 기존 삭제와 똑같이 정리)
 */
export const LONG_PRESS_MS = 450;

/** 웹(앱 껍데기 안)에서 꾹 누를 때 글자 선택·복사 메뉴가 뜨지 않게 */
export const noSelect: ViewStyle =
  Platform.OS === 'web' ? ({ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as unknown as ViewStyle) : {};

export function useQuickDelete() {
  const { remove } = useAppData();
  const { confirm } = useDialog();
  return useCallback(
    async (collection: Collection, id: string, what: string, message = '이 기록을 삭제할까요? 되돌릴 수 없어요.') => {
      const ok = await confirm({ title: `${what} 삭제`, message, confirmText: '삭제', destructive: true });
      if (ok) await remove(collection, id);
    },
    [confirm, remove],
  );
}

/** Pressable 에 펼쳐 넣는 꾹 누르기 속성 */
export function longPressDelete(onDelete: () => void) {
  return {
    onLongPress: onDelete,
    delayLongPress: LONG_PRESS_MS,
    accessibilityHint: '길게 누르면 삭제할 수 있어요',
  } as const;
}
