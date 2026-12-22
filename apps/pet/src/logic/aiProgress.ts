/**
 * 사진 체형(AI) 진행 표시: 사진 보내는 중 % → 체형 보는 중(경과 초)
 *  - 화면이 멈춘 것처럼 보이지 않게, 지금 무슨 단계인지와 얼마나 됐는지 보여줌
 */
export type AiPhase = { step: 'prepare' } | { step: 'upload'; fraction: number } | { step: 'analyze'; startedAt: number };

export const uploadPercent = (fraction: number) => Math.max(0, Math.min(100, Math.round((Number.isFinite(fraction) ? fraction : 0) * 100)));

export function aiProgressText(phase: AiPhase, now: number): { title: string; hint: string; percent?: number } {
  if (phase.step === 'prepare') return { title: '사진 준비 중…', hint: '사진을 줄이고 위치정보를 빼고 있어요.' };
  if (phase.step === 'upload') {
    const percent = uploadPercent(phase.fraction);
    return { title: `사진 보내는 중 ${percent}%`, hint: '와이파이가 느리면 조금 걸려요.', percent };
  }
  const sec = Math.max(0, Math.floor((now - phase.startedAt) / 1000));
  return {
    title: `체형 보는 중… ${sec}초`,
    hint: sec < 30 ? '보통 10~30초 걸려요. 화면을 닫지 말고 기다려 주세요.' : 'AI 서버가 바빠서 다시 시도하고 있을 수 있어요. 조금만 더 기다려 주세요.',
  };
}
