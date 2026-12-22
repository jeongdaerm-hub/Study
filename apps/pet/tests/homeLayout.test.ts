/** 2026-12-22 묶음 B: 홈 재배치·대비 (웹 점검 U1·U2·U5·D1·D3·D4) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overallLevel, statusItems, statusTarget } from '../src/logic/dashboard.ts';
import type { PetDb } from '../src/types.ts';

const NOW = new Date(2026, 11, 22, 13, 0);
const empty = (): PetDb => ({ pets: [], visits: [], labs: [], vaccines: [], weights: [], schedules: [], feeders: [], logs: [] });

test('곧 맞을 접종은 정보 줄: 관찰 배지·종합 단계를 올리지 않음', () => {
  const db = empty();
  db.vaccines.push({ id: 'v', petId: 'p', name: '종합백신(DHPPL)', date: '2025-12-28', nextDate: '2026-12-28', hospital: '' });
  const items = statusItems(db, 'p', NOW);
  const vac = items.find((i) => i.key === 'vac');
  assert.ok(vac, '접종 줄은 그대로 보임');
  assert.equal(vac!.level, 'ok');
  assert.match(vac!.text, /2주 내 접종/);
  assert.notEqual(overallLevel(items.filter((i) => i.key === 'vac')), 'watch');
});

test('접종 기한이 지난 건 예전처럼 병원 단계', () => {
  const db = empty();
  db.vaccines.push({ id: 'v', petId: 'p', name: '광견병', date: '2025-06-01', nextDate: '2026-06-01', hospital: '' });
  const vac = statusItems(db, 'p', NOW).find((i) => i.key === 'vac');
  assert.equal(vac?.level, 'vet');
});

test('statusTarget: 상태 줄 → 관련 탭', () => {
  assert.equal(statusTarget('lab'), 'health');
  assert.equal(statusTarget('vac'), 'schedule');
  assert.equal(statusTarget('weight'), 'weight');
  for (const k of ['poop', 'vomit', 'pee', 'usual', 'unusual-water', 'mood-combo']) assert.equal(statusTarget(k), 'log', k);
});

/* ───────── 대비 (WCAG AA 4.5:1) ───────── */
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** theme.tsx 에서 테마 하나의 색을 읽음 (react 없이) */
function themeColors(name: 'defaultTheme' | 'darkTheme'): Record<string, string> {
  const src = readFileSync(new URL('../../../packages/app-core/src/ui/theme.tsx', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf(`export const ${name}`));
  const body = block.slice(0, block.indexOf('};'));
  return Object.fromEntries([...body.matchAll(/(\w+): '(#[0-9A-Fa-f]{6})'/g)].map((m) => [m[1], m[2]]));
}

test('밝게: 주황 글씨(흰 카드)·주황 버튼 글씨 모두 4.5:1 이상', () => {
  const t = themeColors('defaultTheme');
  assert.ok(ratio(t.primary, t.card) >= 4.5, `주황 글씨 ${ratio(t.primary, t.card).toFixed(2)}`);
  assert.ok(ratio(t.onPrimary, t.primary) >= 4.5, `버튼 글씨 ${ratio(t.onPrimary, t.primary).toFixed(2)}`);
  assert.ok(ratio(t.onPrimary, t.danger) >= 4.5, '삭제 버튼 글씨');
  assert.ok(ratio(t.text, t.card) >= 4.5 && ratio(t.sub, t.card) >= 4.5);
  // pet 브랜드 색도 같은 값이어야 함
  const pet = readFileSync(new URL('../src/theme.ts', import.meta.url), 'utf8');
  assert.match(pet, new RegExp(`primary: '${t.primary}'`));
});

test('어둡게: 주황 버튼 글씨·삭제 버튼 글씨 4.5:1 이상', () => {
  const t = themeColors('darkTheme');
  assert.ok(ratio(t.onPrimary, t.primary) >= 4.5, `버튼 글씨 ${ratio(t.onPrimary, t.primary).toFixed(2)}`);
  assert.ok(ratio(t.onPrimary, t.danger) >= 4.5, '삭제 버튼 글씨');
  assert.ok(ratio(t.primary, t.card) >= 4.5 && ratio(t.text, t.bg) >= 4.5 && ratio(t.sub, t.card) >= 4.5);
});
