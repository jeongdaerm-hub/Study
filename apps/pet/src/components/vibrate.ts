/**
 * 짧게 진동 (숨 세기 시간 끝 알림: 아이를 보느라 화면을 안 봐도 알 수 있게)
 *  - 브라우저·앱 화면의 진동 기능(navigator.vibrate)을 씀. 소리는 내지 않음 (자는 아이가 깨지 않게)
 *  - 진동을 못 쓰는 폰·브라우저(아이폰 사파리 등)에서는 아무 일도 안 함 → 화면 표시로 알려 줌
 * 돌려주는 값: 진동을 부탁했으면 true
 */
export function vibrateEnd(nav: { vibrate?: (p: number | number[]) => boolean } | undefined = typeof navigator !== 'undefined' ? (navigator as never) : undefined): boolean {
  try {
    return typeof nav?.vibrate === 'function' ? nav.vibrate([400, 150, 400]) : false;
  } catch {
    return false;
  }
}
