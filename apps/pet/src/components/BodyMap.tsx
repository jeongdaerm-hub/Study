import React, { useState } from 'react';
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { bodyArt, VIEW_SIZE } from '../logic/bodyMap.ts';
import type { LumpView, Species } from '../types.ts';
import { color } from '../theme.ts';

export interface BodyMark {
  key: string;
  x: number;
  y: number;
  /** 점 안의 글자 (혹 번호). 색만으로 구분하지 않게 목록 번호와 맞춤 */
  text?: string;
  /** 점 색 */
  tone: string;
}

/**
 * 몸 그림 + 혹 자리 점. onSpot 을 주면 누른 자리(0~1)를 알려 줌
 *  - 강아지는 강아지 그림, 고양이·기타는 고양이 그림
 *  - 색은 테마에서 (밝게·어둡게 모두)
 */
export function BodyMap({
  species,
  view,
  marks,
  onSpot,
  label,
  maxWidth = 420,
}: {
  species: Species;
  view: LumpView;
  marks: BodyMark[];
  onSpot?: (x: number, y: number) => void;
  label: string;
  maxWidth?: number;
}) {
  const [w, setW] = useState(0);
  const size = VIEW_SIZE[view];
  // 배 쪽 그림은 세로로 길어서 폭을 줄임 (한 화면에 들어오게)
  const limit = view === 'belly' ? Math.round(maxWidth * 0.68) : maxWidth;
  const h = w ? (w * size.h) / size.w : 0;
  const art = bodyArt(species, view);
  const line = color.sub;
  const mirror = view === 'right' ? `translate(${size.w} 0) scale(-1 1)` : undefined;

  const release = (e: GestureResponderEvent) => {
    if (!onSpot || !w || !h) return;
    const x = e.nativeEvent.locationX / w;
    const y = e.nativeEvent.locationY / h;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) onSpot(x, y);
  };
  const touch = onSpot ? { onStartShouldSetResponder: () => true, onResponderTerminationRequest: () => true, onResponderRelease: release } : {};

  return (
    <View
      style={{ width: '100%', maxWidth: limit, alignSelf: 'center' }}
      onLayout={(e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width))}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      {...touch}
    >
      {w > 0 && (
        <View pointerEvents="none">
          <Svg width={w} height={h} viewBox={`0 0 ${size.w} ${size.h}`}>
            <G transform={mirror}>
              {art.back.map((d) => (
                <Path key={d} d={d} fill={color.line} stroke={line} strokeWidth={2} strokeLinejoin="round" />
              ))}
              {/* 겹친 조각이 한 덩어리로 보이게: 테두리를 먼저, 채우기를 나중에 */}
              {art.body.map((d) => (
                <Path key={`o${d}`} d={d} fill="none" stroke={line} strokeWidth={4} strokeLinejoin="round" />
              ))}
              {art.body.map((d) => (
                <Path key={`f${d}`} d={d} fill={color.soft} />
              ))}
              {art.lines.map((d) => (
                <Path key={d} d={d} fill="none" stroke={line} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              ))}
              {art.dots.map((c) => (
                <Circle key={`${c.x}-${c.y}`} cx={c.x} cy={c.y} r={c.r} fill={line} />
              ))}
            </G>
            {marks.map((m) => (
              <G key={m.key}>
                <Circle cx={m.x * size.w} cy={m.y * size.h} r={12} fill={m.tone} stroke={color.card} strokeWidth={2.5} />
                {!!m.text && (
                  <SvgText x={m.x * size.w} y={m.y * size.h + 5} fontSize={14} fontWeight="800" fill={color.card} textAnchor="middle">
                    {m.text}
                  </SvgText>
                )}
              </G>
            ))}
          </Svg>
        </View>
      )}
    </View>
  );
}
