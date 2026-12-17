/**
 * 글 복사 (카톡 등에 붙여 넣기용)
 *  - 브라우저 복사 기능이 막혀 있으면 숨은 입력칸으로 한 번 더 시도
 *  - 앱 껍데기는 바꾸지 않음 (새 APK 필요 없음)
 */
export async function copyText(value: string): Promise<boolean> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(value);
      return true;
    }
  } catch {
    // 아래 방법으로
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
