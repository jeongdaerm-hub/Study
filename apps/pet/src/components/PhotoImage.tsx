import React, { useEffect, useState } from 'react';
import { Image, View, type ImageResizeMode, type ImageStyle, type StyleProp } from 'react-native';
import { color } from '../theme.ts';
import { isPhotoRef, webPhotos } from '@daro/app-core';

/**
 * 기록 사진 표시: IndexedDB 참조(idbphoto:)면 꺼내서, 아니면(data URI·파일) 그대로
 * 사진을 찾지 못하면 회색 칸만 보여 줌
 */
export function PhotoImage({ uri, style, resizeMode }: { uri: string; style: StyleProp<ImageStyle>; resizeMode?: ImageResizeMode }) {
  const [src, setSrc] = useState<string | null>(isPhotoRef(uri) ? null : uri);
  useEffect(() => {
    if (!isPhotoRef(uri)) {
      setSrc(uri);
      return;
    }
    let alive = true;
    setSrc(null);
    void webPhotos.resolve(uri).then((d) => {
      if (alive) setSrc(d);
    });
    return () => {
      alive = false;
    };
  }, [uri]);
  if (!src) return <View style={[style as object, { backgroundColor: color.soft }]} />;
  return <Image source={{ uri: src }} style={style} resizeMode={resizeMode} />;
}
