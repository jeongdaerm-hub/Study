import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PhotoImage } from './PhotoImage.tsx';
import { useBackClose } from './backStack.ts';

/**
 * 사진 크게 보기: 검은 화면에 한 장씩, 여러 장이면 ‹ › 로 넘김
 *  - 모달 위에 모달을 또 띄우면 폰에서 안 뜰 수 있어서, 열린 화면(ViewModal) 안에 겹쳐 그림 → ViewModal의 overlay로 넘길 것
 *  - 닫기 버튼·폰 [뒤로]로 닫힘 (뒤로는 이 겹침만 닫고 아래 화면은 그대로)
 */
export function PhotoViewer({ photos, start = 0, caption, onClose }: { photos: string[]; start?: number; caption?: string; onClose: () => void }) {
  const [i, setI] = useState(Math.min(Math.max(start, 0), Math.max(photos.length - 1, 0)));
  useBackClose(onClose);
  const many = photos.length > 1;
  const go = (d: number) => setI((n) => (n + d + photos.length) % photos.length);
  const uri = photos[i];

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50, elevation: 50, backgroundColor: 'rgba(0,0,0,0.95)' }]} accessibilityViewIsModal>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 44, paddingBottom: 8 }}>
        <Text style={{ color: '#fff', fontSize: 14 }}>{[caption, many ? `${i + 1}/${photos.length}` : ''].filter(Boolean).join(' · ')}</Text>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="사진 닫기">
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>닫기</Text>
        </Pressable>
      </View>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        {uri ? <PhotoImage key={uri} uri={uri} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : null}
        {many && (
          <>
            <Arrow label="‹" side="left" onPress={() => go(-1)} />
            <Arrow label="›" side="right" onPress={() => go(1)} />
          </>
        )}
      </View>
      <View style={{ height: 40 }} />
    </View>
  );
}

function Arrow({ label, side, onPress }: { label: string; side: 'left' | 'right'; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={side === 'left' ? '이전 사진' : '다음 사진'}
      style={{ position: 'absolute', top: '45%', [side]: 8, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ color: '#fff', fontSize: 26, lineHeight: 28 }}>{label}</Text>
    </Pressable>
  );
}
