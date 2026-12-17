import type { SyncConfig } from './config.ts';
import { friendly, SyncError } from './client.ts';

/**
 * 가족 사진 보관함 (Supabase Storage, 비공개 bucket)
 *  - 경로: <가족 id>/<사진 id>.jpg — 같은 가족만 읽고 쓰고 지움 (서버 정책이 검사)
 *  - 보관함이 아직 없으면 'no_bucket' → 앱은 지금처럼 사진을 이 폰에만 둠
 */
export const PHOTO_BUCKET = 'family-photos';
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 30_000;

export const isPhotoId = (id: unknown): id is string => typeof id === 'string' && ID_RE.test(id);

/** 보관함 안 경로 (잘못된 값이면 오류 → 다른 가족 폴더로 새지 않게) */
export function photoPath(familyId: string, id: string): string {
  if (!UUID_RE.test(familyId) || !isPhotoId(id)) throw new SyncError('server', friendly('server'));
  return `${familyId}/${id}.jpg`;
}

export type UploadResult = 'ok' | 'no_bucket';

/** 서버 응답 글자에서 보관함 없음·이미 있음 구분 (Storage 는 상태 코드를 본문에 넣기도 함) */
export function classifyStorage(status: number, body: string): 'ok' | 'exists' | 'no_bucket' | 'not_found' | 'unauthorized' | 'server' {
  if (status >= 200 && status < 300) return 'ok';
  const b = body.toLowerCase();
  if (b.includes('bucket not found')) return 'no_bucket';
  if (status === 409 || b.includes('duplicate') || b.includes('already exists')) return 'exists';
  if (status === 404 || b.includes('object not found') || b.includes('"statuscode":"404"')) return 'not_found';
  if (status === 401 || status === 403) return 'unauthorized';
  return 'server';
}

async function send(cfg: SyncConfig, token: string, path: string, init: { method: string; body?: Blob | string; headers?: Record<string, string> }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(`${cfg.url}/storage/v1/object/${path}`, {
      method: init.method,
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, ...init.headers },
      body: init.body,
      signal: ctrl.signal,
    });
  } catch {
    throw new SyncError('network', friendly('network'));
  } finally {
    clearTimeout(timer);
  }
}

function fail(kind: string): never {
  const code = kind === 'unauthorized' ? 'unauthorized' : 'server';
  throw new SyncError(code, friendly(code));
}

/** 사진 올리기 (이미 있으면 그대로 성공) */
export async function uploadPhoto(cfg: SyncConfig, token: string, familyId: string, id: string, jpeg: Blob): Promise<UploadResult> {
  const res = await send(cfg, token, `${PHOTO_BUCKET}/${photoPath(familyId, id)}`, {
    method: 'POST',
    body: jpeg,
    headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false', 'cache-control': '31536000' },
  });
  const kind = classifyStorage(res.status, res.ok ? '' : await res.text().catch(() => ''));
  if (kind === 'ok' || kind === 'exists') return 'ok';
  if (kind === 'no_bucket') return 'no_bucket';
  return fail(kind);
}

/** 사진 받기 (없거나 보관함이 없으면 null) */
export async function downloadPhoto(cfg: SyncConfig, token: string, familyId: string, id: string): Promise<Blob | null> {
  const res = await send(cfg, token, `authenticated/${PHOTO_BUCKET}/${photoPath(familyId, id)}`, { method: 'GET' });
  if (res.ok) return res.blob();
  const kind = classifyStorage(res.status, await res.text().catch(() => ''));
  if (kind === 'not_found' || kind === 'no_bucket') return null;
  return fail(kind);
}

/** 사진 지우기 (없으면 그대로 성공) */
export async function deletePhoto(cfg: SyncConfig, token: string, familyId: string, id: string): Promise<void> {
  const res = await send(cfg, token, PHOTO_BUCKET, {
    method: 'DELETE',
    body: JSON.stringify({ prefixes: [photoPath(familyId, id)] }),
    headers: { 'Content-Type': 'application/json' },
  });
  if (res.ok) return;
  const kind = classifyStorage(res.status, await res.text().catch(() => ''));
  if (kind === 'not_found' || kind === 'no_bucket') return;
  fail(kind);
}
