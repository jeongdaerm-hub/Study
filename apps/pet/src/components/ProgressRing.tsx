import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { color } from '../theme.ts';

/**
 * 오늘 기록 진행 고리 (D5). 가운데 '3/4', 다 채우면 체크 표시
 * 색만으로 알리지 않게 숫자를 같이 씀. 바탕 고리는 회색, 채운 부분은 브랜드 주황
 */
export function ProgressRing({ done, total, size = 56 }: { done: number; total: number; size?: number }) {
  const stroke = 6;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const ratio = total > 0 ? Math.min(done / total, 1) : 0;
  const full = total > 0 && done >= total;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color.soft} strokeWidth={stroke} fill="none" />
        {ratio > 0 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={full ? color.ok : color.primary}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${c} ${c}`}
            strokeDashoffset={c * (1 - ratio)}
          />
        )}
      </Svg>
      <Text style={{ color: color.text, fontWeight: '800', fontSize: full ? 18 : 14 }}>{full ? '✓' : `${done}/${total}`}</Text>
    </View>
  );
}
