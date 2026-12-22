import React from 'react';
import Svg, { Path, Rect, Circle } from 'react-native-svg';

/**
 * 하단 탭 선 아이콘 한 세트 (D6). 이모지는 폰마다 모양·색이 달라서 같은 굵기의 선 아이콘으로 통일
 * 24×24, 선 굵기 1.8 (선택 2.2). 색은 부르는 쪽에서 (선택: 브랜드 주황, 아님: 보조 글자색)
 */
export type TabIconName = 'home' | 'health' | 'weight' | 'log' | 'schedule';

export function TabIcon({ name, color, active, size = 24 }: { name: TabIconName; color: string; active?: boolean; size?: number }) {
  const p = { stroke: color, strokeWidth: active ? 2.2 : 1.8, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      {name === 'home' && (
        <>
          <Path d="M3.5 10.5 12 3.8l8.5 6.7" {...p} />
          <Path d="M5.5 9.2V20h13V9.2" {...p} />
          {/* 문 대신 발바닥 하나 */}
          <Circle cx={12} cy={15.6} r={1.9} {...p} />
          <Circle cx={9.6} cy={12.4} r={0.7} {...p} />
          <Circle cx={12} cy={11.6} r={0.7} {...p} />
          <Circle cx={14.4} cy={12.4} r={0.7} {...p} />
        </>
      )}
      {name === 'health' && (
        <>
          <Path d="M12 20s-7.5-4.4-7.5-10A4.2 4.2 0 0 1 12 7.3 4.2 4.2 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10Z" {...p} />
          <Path d="M7.5 12.5h2.6l1.2-2.2 1.8 4 1.2-1.8h2.2" {...p} />
        </>
      )}
      {name === 'weight' && (
        <>
          <Rect x={4} y={4} width={16} height={16} rx={4} {...p} />
          <Path d="M8.2 10.2a5 5 0 0 1 7.6 0" {...p} />
          <Path d="m12 11.8 1.6-2.2" {...p} />
        </>
      )}
      {name === 'log' && (
        <>
          <Path d="M6 3.8h10.5A1.5 1.5 0 0 1 18 5.3v14.9H7.5A1.5 1.5 0 0 1 6 18.7Z" {...p} />
          <Path d="M6 17.2h12" {...p} />
          <Path d="M9.5 8h5M9.5 11.2h3.5" {...p} />
        </>
      )}
      {name === 'schedule' && (
        <>
          <Path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.7H5Z" {...p} />
          <Path d="M10.2 20.3a2 2 0 0 0 3.6 0" {...p} />
        </>
      )}
    </Svg>
  );
}
