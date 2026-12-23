/**
 * 다로펫 AI 도우미 호출 (가족 공유 서버의 ai 함수)
 *  - 가족 공유를 쓰고, 서버에 ai 함수와 AI 키가 있을 때만 켜짐
 *  - 사진은 기기에서 줄이고 위치정보를 뺀 것만 보냄. 서버는 저장하지 않음
 */
import { useEffect, useState } from 'react';
import { getInstallId, postJson, useFamilyOptional } from '@daro/app-core';
import { AI_COOLDOWN_CODES, AI_COOLDOWN_MS, aiCooldownText, aiFailureText } from './aiErrors.ts';

export type AiRoute = 'bcs' | 'report' | 'ask';
export type AiState = { status: 'checking' } | { status: 'off'; why: 'no_family' | 'no_server' } | { status: 'ready'; engine: string };

/** 실패 문장은 aiErrors.ts (한도 초과·혼잡 구분, 03-01 검토 문구) */
// 실패 직후 쉬는 시간 끝 (모든 AI 기능이 같은 무료 한도를 쓰므로 화면 사이에서 함께 씀)
let coolUntil = 0;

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
    if (!server || !family) throw new AiFailure(aiFailureText('network', route));
    const wait = coolUntil - Date.now();
    if (wait > 0) throw new AiFailure(aiCooldownText(wait / 1000, route));
    const token = await family.accessToken().catch(() => null);
    if (!token) throw new AiFailure(aiFailureText('unauthorized', route));
    const res = await postJson<{ ok: boolean; result?: T; error?: string; retryAt?: string }>(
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
      if (AI_COOLDOWN_CODES.has(code)) coolUntil = Date.now() + AI_COOLDOWN_MS;
      throw new AiFailure(aiFailureText(code, route, { retryAt: typeof res.data?.retryAt === 'string' ? res.data.retryAt : undefined }));
    }
    return res.data.result;
  };

  return { state, call };
}

export const AI_OFF_TEXT: Record<'no_family' | 'no_server', string> = {
  no_family: 'AI 도우미는 가족 공유를 켠 폰에서 쓸 수 있어요. (설정 → 가족 공유)',
  no_server: 'AI 도우미가 아직 서버에 켜지지 않았어요.',
};
