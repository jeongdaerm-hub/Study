import React, { createContext, useContext } from 'react';

/** 앱별 브랜드 색만 바꾸면 공통 컴포넌트 전체에 반영 */
export interface Theme {
  primary: string;
  primarySoft: string;
  primaryText: string;
  /** 주황(primary) 바탕 위 글자색: 밝게는 흰색, 어둡게는 진한 갈색 (대비 4.5:1 이상) */
  onPrimary: string;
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
  // 흰 바탕 주황 글씨·주황 버튼 흰 글씨 모두 대비 4.5:1 이상 (#FF8A00 은 2.4:1 이라 눈이 피로했음)
  primary: '#B85500',
  primarySoft: '#FFF4E5',
  primaryText: '#7A4100',
  onPrimary: '#FFFFFF',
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
  // 입력칸 안내 글자: 흰 칸에서 대비 4.5:1 이상 (#A0A0A8 은 2.6:1 이라 흐렸음, 2026-12 웹 점검 D2)
  placeholder: '#75757E',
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
  // 밝은 주황 버튼 위 흰 글씨는 2:1 이라 진한 글씨로 (9:1)
  onPrimary: '#1B1206',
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
  // 어두운 칸(#1E1E22)에서 대비 4.8:1 (#7A7A84 는 3.9:1)
  placeholder: '#8A8A94',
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
