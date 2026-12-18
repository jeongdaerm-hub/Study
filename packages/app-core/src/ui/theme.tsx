import React, { createContext, useContext } from 'react';

/** 앱별 브랜드 색만 바꾸면 공통 컴포넌트 전체에 반영 */
export interface Theme {
  primary: string;
  primarySoft: string;
  primaryText: string;
  text: string;
  sub: string;
  line: string;
  bg: string;
  danger: string;
  ok: string;
  warn: string;
  /** 카드·입력칸 배경 (밝게: 흰색) */
  card: string;
  /** 연한 회색 칸 (탭 묶음·빈 사진 자리) */
  soft: string;
  /** 목록 사이 얇은 줄 */
  divider: string;
  /** 입력칸 안내 글자 */
  placeholder: string;
  okSoft: string;
  warnSoft: string;
  dangerSoft: string;
  /** 강조 카드 배경 (타임라인 머리 등) */
  highlight: string;
  /** 다크모드면 true */
  dark: boolean;
}

export const defaultTheme: Theme = {
  primary: '#FF8A00',
  primarySoft: '#FFF4E5',
  primaryText: '#7A4100',
  text: '#222222',
  sub: '#666666',
  line: '#E6E6EA',
  bg: '#F7F7F9',
  danger: '#C62828',
  ok: '#2E7D32',
  warn: '#B26A00',
  card: '#FFFFFF',
  soft: '#ECECF0',
  divider: '#F0F0F3',
  placeholder: '#A0A0A8',
  okSoft: '#E8F5E9',
  warnSoft: '#FFF3E0',
  dangerSoft: '#FFEBEE',
  highlight: '#FFF8E6',
  dark: false,
};

/** 다크모드: 밤에 눈부심을 줄이는 어두운 색. 상태는 색만이 아니라 아이콘(●▲■)으로도 표시 */
export const darkTheme: Theme = {
  primary: '#FF9F2E',
  primarySoft: '#3A2914',
  primaryText: '#FFC680',
  text: '#ECECEF',
  sub: '#A6A6AF',
  line: '#38383F',
  bg: '#121214',
  danger: '#F07575',
  ok: '#6CC070',
  warn: '#F0A640',
  card: '#1E1E22',
  soft: '#2B2B31',
  divider: '#2B2B31',
  placeholder: '#7A7A84',
  okSoft: '#1D3320',
  warnSoft: '#3A2B12',
  dangerSoft: '#3D1F1F',
  highlight: '#2F2716',
  dark: true,
};

const ThemeCtx = createContext<Theme>(defaultTheme);

export function ThemeProvider({ theme, children }: { theme?: Partial<Theme>; children: React.ReactNode }) {
  return <ThemeCtx.Provider value={{ ...defaultTheme, ...theme }}>{children}</ThemeCtx.Provider>;
}

export const useTheme = () => useContext(ThemeCtx);
