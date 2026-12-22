import React from 'react';
import { Text, View } from 'react-native';
import { color } from '../theme.ts';

/** 완료 체크 동그라미 */
export function Check({ on }: { on: boolean }) {
  return (
    <View
      style={{
        width: 26,
        height: 26,
        borderRadius: 13,
        borderWidth: 2,
        borderColor: on ? color.primary : color.line,
        backgroundColor: on ? color.primary : color.card,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {on && <Text style={{ color: color.onPrimary, fontWeight: '800' }}>✓</Text>}
    </View>
  );
}
