/**
 * 다로펫 AI 도우미 호출 (가족 공유 서버의 ai 함수)
 *  - 가족 공유를 쓰고, 서버에 ai 함수와 AI 키가 있을 때만 켜짐
 *  - 사진은 기기에서 줄이고 위치정보를 뺀 것만 보냄. 서버는 저장하지 않음
 */
import { useEffect, useState } from 'react';
import { getInstallId, postJson, useFamilyOptional } from '@daro/app-core';

export type AiRoute = 'bcs' | 'report' | 'ask';
export type AiState = { status: 'checking' } | { status: 'off'; why: 'no_family' | 'no_server' } | { status: 'ready'; engine: string };

const ERRORS: Record<string, string> = {
  rate_limited: '잠시 후 다시 시도해 주세요. (요청이 많아요)',
  daily_limit: '오늘 AI 사용 한도를 다 썼어요. 내일 다시 시도해 주세요.',
  too_large: '사진 용량이 너무 커요.',
  unsupported_image: '지원하지 않는 사진 형식이에요.',
  refused: 'AI 가 이 내용은 답하지 않았어요. 다른 방법으로 물어봐 주세요.',
  unreadable: '결과를 읽지 못했어요. 다시 시도해 주세요.',
  too_long: '내용이 너무 길어요. 짧게 다시 시도해 주세요.',
  upstream_busy: 'AI 서버가 혼잡해요. 잠시 후 다시 시도해 주세요.',
  upstream_error: 'AI 서버에 문제가 있어요. 잠시 후 다시 시도해 주세요.',
  timeout: '응답이 너무 오래 걸려요. 다시 시도해 주세요.',
  network: '인터넷 연결을 확인해 주세요.',
  unauthorized: '로그인 확인에 실패했어요. 앱을 다시 열어 주세요.',
};

export class AiFailure extends Error {}

/** Gemini 무료 등급이면 Google 이 입력을 서비스 개선에 쓸 수 있어서 따로 안내 */
export const aiPrivacy = (engine: string) =>
  engine === 'gemini'
    ? '기록 요약(이름 빼고)과 고른 사진만 AI 로 보내고 저장하지 않아요. 무료 AI(Google Gemini)라 Google 이 서비스 개선에 쓰고 사람이 검토할 수도 있어요.'
    : '기록 요약(이름 빼고)과 고른 사진만 AI 로 보내고 저장하지 않아요.';

export function useAi() {
  const family = useFamilyOptional();
  const server = family?.server ?? null;
  const [state, setState] = useState<AiState>({ status: 'checking' });

  useEffect(() => {
    if (!server) {
      setState({ status: 'off', why: 'no_family' });
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    fetch(`${server.url}/functions/v1/ai/health`, { headers: { apikey: server.anonKey }, signal: ctl.signal })
      .then(async (res) => {
        const j = res.ok ? ((await res.json()) as { ok?: boolean; ready?: boolean; engine?: unknown }) : null;
        if (j?.ok === true && j.ready === true) setState({ status: 'ready', engine: typeof j.engine === 'string' ? j.engine : 'claude' });
        else setState({ status: 'off', why: 'no_server' });
      })
      .catch(() => setState({ status: 'off', why: 'no_server' }))
      .finally(() => clearTimeout(t));
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [server?.url]);

  /** progress: 사진 보내는 중 진행률(0~1)과 다 보낸 뒤 분석을 기다리는 단계 알림 (사진 체형에서 씀) */
  const call = async <T,>(
    route: AiRoute,
    body: Record<string, unknown>,
    signal?: AbortSignal,
    progress?: { onUpload?: (fraction: number) => void; onUploaded?: () => void },
  ): Promise<T> => {
    if (!server || !family) throw new AiFailure(ERRORS.network);
    const token = await family.accessToken().catch(() => null);
    if (!token) throw new AiFailure(ERRORS.unauthorized);
    const res = await postJson<{ ok: boolean; result?: T; error?: string }>(
      `${server.url}/functions/v1/ai/${route}`,
      { installId: await getInstallId(), ...body },
      {
        signal,
        timeoutMs: 100_000,
        headers: { Authorization: `Bearer ${token}`, apikey: server.anonKey },
        onUploadProgress: progress?.onUpload,
        onUploaded: progress?.onUploaded,
      },
    );
    if (res.failure === 'cancelled') throw new AiFailure('cancelled');
    if (!res.ok || !res.data?.ok || res.data.result === undefined) {
      const code = res.data?.error ?? res.failure ?? 'upstream_error';
      throw new AiFailure(ERRORS[code] ?? ERRORS.upstream_error);
    }
    return res.data.result;
  };

  return { state, call };
}

export const AI_OFF_TEXT: Record<'no_family' | 'no_server', string> = {
  no_family: 'AI 도우미는 가족 공유를 켠 폰에서 쓸 수 있어요. (설정 → 가족 공유)',
  no_server: 'AI 도우미가 아직 서버에 켜지지 않았어요.',
};
