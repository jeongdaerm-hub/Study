/**
 * AI 도우미 실패 때 보호자에게 보여 줄 문장 (03-01 반려동물 전문팀 검토 2026-12-23 반영)
 *  - '오늘 무료 사용량이 다 참'과 'AI 가 잠깐 바쁨'을 구분해서 알려 줌
 *  - 다시 쓸 수 있는 때를 알면 시각으로, 모르면 '몇 시간 뒤'로 (고정값 '내일'은 틀릴 수 있음)
 *  - 적은 질문·고른 사진은 그대로 남는다고 알려 줌
 *  - AI 질문이 실패하면 언제나 '급하면 바로 병원' 한 줄을 붙임 (응급 안내는 AI 와 상관없이 앱이 따로 띄움)
 *  - '괜찮아요'·'정상이에요' 같은 안심 말, AI 가 판단했다는 말은 쓰지 않음
 */
export type AiFailRoute = 'bcs' | 'report' | 'ask';

export const AI_URGENT_LINE = '급해 보이면 AI 답을 기다리지 말고 바로 동물병원에 연락하세요.';
export const AI_NO_AI_OK = '기록과 건강 신호는 AI 없이도 그대로 볼 수 있어요.';

/** 실패 직후 다시 누르기까지 쉬는 시간 (연달아 눌러 무료 한도를 다 쓰는 일 막기) */
export const AI_COOLDOWN_MS = 60_000;
/** 쉬는 시간을 거는 실패 (AI 가 바쁠 때만. 한도가 찬 경우는 서버가 AI 를 부르지 않고 바로 답함) */
export const AI_COOLDOWN_CODES = new Set(['upstream_busy', 'rate_limited']);

const KEEP: Record<AiFailRoute, string> = {
  ask: '적은 질문은 그대로 있어요.',
  bcs: '고른 사진은 그대로 있어요.',
  report: '',
};

const OTHER: Record<string, string> = {
  too_large: '사진 용량이 너무 커요.',
  unsupported_image: '지원하지 않는 사진 형식이에요.',
  refused: 'AI 가 이 내용은 답하지 않았어요. 다른 방법으로 물어봐 주세요.',
  unreadable: '결과를 읽지 못했어요. 다시 시도해 주세요.',
  too_long: '내용이 너무 길어요. 짧게 다시 시도해 주세요.',
  network: '인터넷 연결을 확인해 주세요.',
  unauthorized: '로그인 확인에 실패했어요. 앱을 다시 열어 주세요.',
};

const join = (...parts: string[]) => parts.filter(Boolean).join(' ');

/** '오늘 오후 5시' · '내일 오전 9시 30분' (기기 시간대). 모르거나 이미 지났거나 이틀 넘게 남았으면 null */
export function retryWhen(retryAt: string | undefined, now: Date): string | null {
  if (!retryAt) return null;
  const at = new Date(retryAt);
  const t = at.getTime();
  if (!Number.isFinite(t) || t <= now.getTime() || t - now.getTime() > 48 * 3_600_000) return null;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(at) - startOf(now)) / 86_400_000);
  const day = days === 0 ? '오늘' : days === 1 ? '내일' : `${at.getMonth() + 1}월 ${at.getDate()}일`;
  const h = at.getHours();
  const m = at.getMinutes();
  return `${day} ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}시${m ? ` ${m}분` : ''}`;
}

function base(code: string, route: AiFailRoute, retryAt: string | undefined, now: Date): string {
  switch (code) {
    case 'quota_exhausted': {
      // AI 회사(Google) 무료 한도: 가족 모두 + 모든 AI 기능이 함께 씀
      const when = retryWhen(retryAt, now);
      return join('오늘 쓸 수 있는 무료 AI 횟수가 다 찼어요. (가족 모두 함께 쓰는 횟수예요)', `${when ? `${when}쯤` : '몇 시간 뒤에'} 다시 쓸 수 있어요.`, AI_NO_AI_OK);
    }
    case 'daily_limit':
      // 앱 자체 하루 한도 (한국 시간 자정에 다시 참)
      return join('오늘 쓸 수 있는 AI 횟수를 다 썼어요. 밤 12시가 지나면 다시 쓸 수 있어요.', AI_NO_AI_OK);
    case 'upstream_busy':
    case 'rate_limited':
      return join('지금 AI가 바빠서 답을 받지 못했어요.', KEEP[route], '몇 분 뒤에 한 번만 다시 눌러 주세요.');
    case 'timeout':
      return join('답이 너무 오래 걸려서 멈췄어요.', KEEP[route]);
    default:
      return OTHER[code] ?? join('AI 쪽에 문제가 생겨 답을 받지 못했어요.', KEEP[route]);
  }
}

/** 실패 코드 → 보호자에게 보여 줄 문장 */
export function aiFailureText(code: string, route: AiFailRoute, opts: { retryAt?: string; now?: Date } = {}): string {
  const text = base(code, route, opts.retryAt, opts.now ?? new Date());
  return route === 'ask' ? `${text}\n${AI_URGENT_LINE}` : text;
}

/** 쉬는 시간 중에 다시 눌렀을 때 */
export function aiCooldownText(seconds: number, route: AiFailRoute): string {
  const text = join('지금 AI가 바빠서 잠깐 쉬고 있어요.', `${Math.max(1, Math.ceil(seconds))}초 뒤에 다시 누를 수 있어요.`, KEEP[route]);
  return route === 'ask' ? `${text}\n${AI_URGENT_LINE}` : text;
}
