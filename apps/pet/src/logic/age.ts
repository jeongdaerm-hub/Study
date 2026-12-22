/** 생일 → '3살 2개월' / '5개월' / '' */
export function ageText(birthDate: string, today = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  if (!m) return '';
  const b = new Date(+m[1], +m[2] - 1, +m[3]);
  if (b > today) return '';
  let months = (today.getFullYear() - b.getFullYear()) * 12 + (today.getMonth() - b.getMonth());
  if (today.getDate() < b.getDate()) months -= 1;
  const y = Math.floor(months / 12);
  const mo = months % 12;
  if (y === 0) return `${mo}개월`;
  return mo ? `${y}살 ${mo}개월` : `${y}살`;
}

/** '약 N살'로만 알 때 생일 추정: 오늘에서 N년 전 같은 날 (U7, 나중에 정확한 생일로 고치면 됨) */
export function birthFromAge(years: number, today = new Date()): string {
  if (!Number.isFinite(years) || years < 0 || years > 40) return '';
  const y = today.getFullYear() - Math.floor(years);
  const m = today.getMonth();
  // 2/29 처럼 그 해에 없는 날은 그 달 마지막 날로
  const last = new Date(y, m + 1, 0).getDate();
  const d = Math.min(today.getDate(), last);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}
