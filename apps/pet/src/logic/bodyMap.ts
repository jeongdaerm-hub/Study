/**
 * 혹 지도의 몸 그림: 모양(SVG path)과 부위 이름을 한곳에 (React 없음 → 단위 테스트 대상)
 *  - 옆모습은 320×220, 배 쪽은 240×300 좌표
 *  - 옆모습 원본은 '왼쪽'(머리가 왼쪽). 오른쪽 그림은 좌우로 뒤집어 씀
 *  - 배 쪽 그림은 누워서 배를 보인 모습: 보는 사람 왼쪽이 아이의 오른쪽
 */
import type { LumpView, Species } from '../types.ts';

export interface Size {
  w: number;
  h: number;
}
export const VIEW_SIZE: Record<LumpView, Size> = { left: { w: 320, h: 220 }, right: { w: 320, h: 220 }, belly: { w: 240, h: 300 } };
export const LUMP_VIEWS: LumpView[] = ['left', 'right', 'belly'];
export const LUMP_VIEW_LABEL: Record<LumpView, string> = { left: '왼쪽', right: '오른쪽', belly: '배 쪽' };

interface Region {
  label: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}
export interface BodyArt {
  /** 뒤쪽 다리 (조금 어둡게) */
  back: string[];
  /** 몸 (겹쳐도 한 덩어리로 보이게 그림) */
  body: string[];
  /** 안쪽 선 (귀·눈 등) */
  lines: string[];
  dots: { x: number; y: number; r: number }[];
}

/** 두 점을 잇는 둥근 막대 (다리·꼬리) */
function bar(x1: number, y1: number, x2: number, y2: number, r: number): string {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = (-(y2 - y1) / len) * r;
  const ny = ((x2 - x1) / len) * r;
  const f = (n: number) => n.toFixed(1);
  return `M${f(x1 + nx)} ${f(y1 + ny)}L${f(x2 + nx)} ${f(y2 + ny)}A${r} ${r} 0 0 0 ${f(x2 - nx)} ${f(y2 - ny)}L${f(x1 - nx)} ${f(y1 - ny)}A${r} ${r} 0 0 0 ${f(x1 + nx)} ${f(y1 + ny)}Z`;
}

const FAR_LEGS = [
  'M140 138L156 196C158 203 154 206 149 206L139 206C134 206 134 200 138 197L122 150Z',
  'M224 136C232 156 242 164 244 174L238 197C238 203 234 206 229 206L219 206C214 206 214 200 219 197L224 176C216 166 208 152 206 140Z',
];

const DOG_SIDE: BodyArt = {
  back: FAR_LEGS,
  body: [
    'M20 82C18 74 26 70 38 68C44 58 52 48 66 46C76 40 88 42 94 50C102 60 110 68 124 71C160 75 205 69 238 73C256 72 268 62 279 45C284 36 295 35 297 43C299 58 287 80 271 93C278 110 276 124 269 135C265 147 273 158 277 170L273 199C273 206 269 208 263 208L250 208C245 208 245 201 250 199L256 172C250 160 238 150 226 144C200 151 165 152 141 146L137 199C137 206 133 208 127 208L114 208C109 208 109 201 114 199L116 150C104 139 95 124 91 109C78 110 64 107 54 103C40 105 24 101 21 92Z',
  ],
  lines: ['M74 50C87 51 95 66 91 84C86 93 77 87 74 77C71 67 70 57 74 50Z', 'M24 91C32 93 40 93 47 90'],
  dots: [
    { x: 57, y: 65, r: 2.8 },
    { x: 23, y: 79, r: 4 },
  ],
};

const CAT_SIDE: BodyArt = {
  back: FAR_LEGS,
  body: [
    'M30 84C28 73 33 62 40 55L39 33L56 44C62 42 69 42 75 44L92 32L92 55C97 64 101 70 110 75C140 85 200 73 236 79C256 83 270 84 281 76C297 64 291 42 297 26C301 16 314 19 312 32C309 56 313 84 291 96C284 100 278 102 272 104C277 122 275 134 269 144C268 156 274 166 277 176L274 199C274 206 270 208 264 208L251 208C246 208 246 201 251 199L257 178C250 165 240 155 228 150C200 158 165 158 143 151L139 199C139 206 135 208 129 208L116 208C111 208 111 201 116 199L118 153C107 143 99 129 95 113C84 118 66 119 52 113C38 108 31 97 30 84Z',
  ],
  lines: ['M34 90C24 88 18 88 10 90', 'M35 96C26 97 20 99 13 103', 'M36 88C40 93 46 93 49 89', 'M44 50L44 41L51 46', 'M80 47L87 41L87 50'],
  dots: [
    { x: 50, y: 72, r: 3 },
    { x: 33, y: 83, r: 2.6 },
  ],
};

const TORSO = 'M86 88C78 120 80 150 84 180C86 216 100 238 120 240C140 238 154 216 156 180C160 150 162 120 154 88C148 72 92 72 86 88Z';
const BELLY_LIMBS = [bar(94, 100, 50, 72, 11), bar(146, 100, 190, 72, 11), bar(98, 212, 58, 256, 14), bar(142, 212, 182, 256, 14)];
const nipples = (ys: number[]) => ys.flatMap((y) => [{ x: 104, y, r: 2 }, { x: 136, y, r: 2 }]);

const DOG_BELLY: BodyArt = {
  back: [bar(120, 236, 120, 286, 7)],
  body: [TORSO, ...BELLY_LIMBS, 'M120 8C131 8 134 22 136 32C146 38 147 54 142 66C138 78 130 88 120 88C110 88 102 78 98 66C93 54 94 38 104 32C106 22 109 8 120 8Z'],
  lines: ['M99 38C86 40 80 54 84 68C92 70 97 62 97 54', 'M141 38C154 40 160 54 156 68C148 70 143 62 143 54', 'M112 24C116 30 124 30 128 24'],
  dots: [{ x: 120, y: 13, r: 4 }, ...nipples([116, 138, 160, 182, 204])],
};
const CAT_BELLY: BodyArt = {
  back: [bar(120, 236, 132, 288, 6)],
  body: [TORSO, ...BELLY_LIMBS, 'M120 14C138 14 149 28 149 46C149 66 137 82 120 82C103 82 91 66 91 46C91 28 102 14 120 14Z', 'M95 34L74 38L92 60Z', 'M145 34L166 38L148 60Z'],
  lines: ['M112 26C115 31 119 31 120 27C121 31 125 31 128 26', 'M106 22L91 14', 'M104 27L88 23', 'M134 22L149 14', 'M136 27L152 23'],
  dots: [{ x: 120, y: 21, r: 2.6 }, ...nipples([120, 146, 172, 198])],
};

/** 강아지 그림은 강아지만, 고양이·기타는 고양이 그림 */
export function bodyArt(species: Species | undefined, view: LumpView): BodyArt {
  const dog = species === 'dog';
  if (view === 'belly') return dog ? DOG_BELLY : CAT_BELLY;
  return dog ? DOG_SIDE : CAT_SIDE;
}

const SIDE_COMMON: Region[] = [
  { label: '머리', cx: 66, cy: 58, rx: 26, ry: 13 },
  { label: '가슴 앞', cx: 106, cy: 128, rx: 14, ry: 18 },
  { label: '목', cx: 98, cy: 88, rx: 17, ry: 26 },
  { label: '어깨', cx: 130, cy: 102, rx: 20, ry: 30 },
  { label: '등', cx: 188, cy: 84, rx: 48, ry: 14 },
  { label: '옆구리', cx: 188, cy: 116, rx: 44, ry: 22 },
  { label: '배 옆', cx: 184, cy: 145, rx: 42, ry: 10 },
  { label: '앞다리', cx: 127, cy: 174, rx: 17, ry: 38 },
  { label: '엉덩이·허벅지', cx: 250, cy: 116, rx: 26, ry: 40 },
  { label: '뒷다리', cx: 263, cy: 184, rx: 19, ry: 28 },
];
const SIDE_REGIONS = {
  dog: [{ label: '얼굴·턱', cx: 46, cy: 84, rx: 27, ry: 22 }, ...SIDE_COMMON, { label: '귀', cx: 83, cy: 66, rx: 12, ry: 20 }, { label: '꼬리', cx: 284, cy: 62, rx: 16, ry: 28 }],
  cat: [{ label: '얼굴·턱', cx: 58, cy: 90, rx: 32, ry: 24 }, ...SIDE_COMMON, { label: '귀', cx: 66, cy: 40, rx: 30, ry: 10 }, { label: '꼬리', cx: 300, cy: 62, rx: 16, ry: 44 }],
};
const BELLY_REGIONS: Region[] = [
  { label: '턱·목 앞', cx: 120, cy: 50, rx: 30, ry: 38 },
  { label: '가슴', cx: 120, cy: 110, rx: 38, ry: 24 },
  { label: '배', cx: 120, cy: 158, rx: 38, ry: 26 },
  { label: '아랫배·사타구니', cx: 120, cy: 210, rx: 34, ry: 26 },
  { label: '앞다리 안쪽', cx: 66, cy: 82, rx: 26, ry: 18 },
  { label: '앞다리 안쪽', cx: 174, cy: 82, rx: 26, ry: 18 },
  { label: '뒷다리 안쪽', cx: 70, cy: 242, rx: 26, ry: 24 },
  { label: '뒷다리 안쪽', cx: 170, cy: 242, rx: 26, ry: 24 },
  { label: '꼬리·엉덩이 아래', cx: 124, cy: 264, rx: 14, ry: 26 },
];

const regionsOf = (species: Species | undefined, view: LumpView) => (view === 'belly' ? BELLY_REGIONS : species === 'dog' ? SIDE_REGIONS.dog : SIDE_REGIONS.cat);

/** 부위에서 이만큼 벗어나면 몸 밖으로 봄 (1 = 부위 가장자리) */
const MISS = 1.3;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function nearest(species: Species | undefined, view: LumpView, x: number, y: number) {
  const { w, h } = VIEW_SIZE[view];
  const px = (view === 'right' ? 1 - x : x) * w;
  const py = y * h;
  let best = { label: '', d: Infinity };
  for (const r of regionsOf(species, view)) {
    const d = Math.hypot((px - r.cx) / r.rx, (py - r.cy) / r.ry);
    if (d < best.d) best = { label: r.label, d };
  }
  return { ...best, px };
}

/** 누른 곳이 몸 위인지 */
export const onBody = (species: Species | undefined, view: LumpView, x: number, y: number): boolean => nearest(species, view, x, y).d <= MISS;

/** 자리 이름: '왼쪽 옆구리', '배 오른쪽', '가슴 가운데' */
export function placeLabel(species: Species | undefined, view: LumpView, x: number, y: number): string {
  const n = nearest(species, view, clamp01(x), clamp01(y));
  if (view !== 'belly') return `${LUMP_VIEW_LABEL[view]} ${n.label}`;
  // 배 쪽 그림: 보는 사람 왼쪽 = 아이의 오른쪽
  const off = n.px - VIEW_SIZE.belly.w / 2;
  if (n.label.endsWith('안쪽')) return `${off < 0 ? '오른쪽' : '왼쪽'} ${n.label}`;
  return `${n.label} ${Math.abs(off) <= 8 ? '가운데' : off < 0 ? '오른쪽' : '왼쪽'}`;
}

/** 그림을 누르기 어려울 때 고를 부위 목록 (자리 = 부위 가운데) */
export function placeOptions(species: Species | undefined, view: LumpView): { label: string; x: number; y: number }[] {
  const { w, h } = VIEW_SIZE[view];
  return regionsOf(species, view).map((r) => {
    const x = view === 'right' ? 1 - r.cx / w : r.cx / w;
    const y = r.cy / h;
    return { label: placeLabel(species, view, x, y), x, y };
  });
}
