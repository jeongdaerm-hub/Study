/**
 * 가족 사진 공유 (순수 로직 — 단위 테스트 대상)
 *  - 기록에 쓰인 사진 중 아직 가족 보관함에 없는 것을 올림 (이 폰에 사진이 있을 때만)
 *  - 내가 올렸는데 이제 어느 기록에도 없는 사진은 보관함에서 지움 (기록·사진을 지운 경우)
 *  - 보관함이 아직 없으면(no_bucket) 멈추고 알림 → 사진은 지금처럼 각 폰에만
 *  - 무엇을 올렸는지는 가족별로 기억 (가족을 바꾸면 처음부터)
 */
export interface ShareKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface PhotoShareDeps {
  /** 지금 가족 (없으면 null → 아무것도 안 함) */
  familyId: () => string | null;
  /** 이 폰에 있는 사진 (data URI). 없으면 null */
  local: (id: string) => Promise<string | null>;
  upload: (id: string, dataUri: string) => Promise<'ok' | 'no_bucket'>;
  remove: (id: string) => Promise<void>;
  kv: ShareKv;
  key: string;
}

export type PhotoShareState = 'off' | 'ok' | 'no_bucket' | 'error';

export interface PhotoShareResult {
  state: PhotoShareState;
  uploaded: number;
  removed: number;
  /** 이 폰에 없어서 올리지 못한 사진 (다른 가족 폰이 올릴 사진 등) */
  missing: number;
}

interface Saved {
  familyId: string;
  /** 보관함에 있다고 아는 사진 (내가 올렸거나 받은 것) */
  known: string[];
  /** 그중 내가 올린 것 (지울 책임) */
  mine: string[];
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function parse(raw: string | null, familyId: string): Saved {
  try {
    const o = JSON.parse(raw ?? 'null') as Partial<Saved> | null;
    if (o && o.familyId === familyId) {
      const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ID_RE.test(x)) : []);
      return { familyId, known: ids(o.known), mine: ids(o.mine) };
    }
  } catch {
    // 손상된 값이면 처음부터
  }
  return { familyId, known: [], mine: [] };
}

export function createPhotoSharer(deps: PhotoShareDeps) {
  let running: Promise<PhotoShareResult> | null = null;

  const load = async (fid: string) => parse(await deps.kv.get(deps.key).catch(() => null), fid);
  const save = (s: Saved) => deps.kv.set(deps.key, JSON.stringify(s)).catch(() => undefined);

  async function runOnce(referenced: readonly string[]): Promise<PhotoShareResult> {
    const fid = deps.familyId();
    const out: PhotoShareResult = { state: 'off', uploaded: 0, removed: 0, missing: 0 };
    if (!fid) return out;
    const s = await load(fid);
    const want = [...new Set(referenced.filter((id) => ID_RE.test(id)))];
    const wantSet = new Set(want);
    const known = new Set(s.known);
    const mine = new Set(s.mine);
    out.state = 'ok';
    try {
      for (const id of want) {
        if (known.has(id)) continue;
        const data = await deps.local(id);
        if (!data) {
          out.missing++;
          continue;
        }
        if ((await deps.upload(id, data)) === 'no_bucket') {
          out.state = 'no_bucket';
          return out;
        }
        known.add(id);
        mine.add(id);
        out.uploaded++;
        await save({ familyId: fid, known: [...known], mine: [...mine] });
      }
      for (const id of [...mine]) {
        if (wantSet.has(id)) continue;
        await deps.remove(id);
        mine.delete(id);
        known.delete(id);
        out.removed++;
        await save({ familyId: fid, known: [...known], mine: [...mine] });
      }
      // 이제 쓰지 않는 '받은 사진' 기억은 정리
      for (const id of [...known]) if (!wantSet.has(id) && !mine.has(id)) known.delete(id);
      await save({ familyId: fid, known: [...known], mine: [...mine] });
    } catch {
      out.state = 'error';
    }
    return out;
  }

  return {
    /** 한 번에 하나씩 (겹쳐 부르면 진행 중인 것을 기다림) */
    run(referenced: readonly string[]): Promise<PhotoShareResult> {
      if (running) return running;
      running = runOnce(referenced).finally(() => {
        running = null;
      });
      return running;
    },
    /** 보관함에서 받은 사진: 다시 올리지 않게 기억 */
    async markKnown(id: string): Promise<void> {
      const fid = deps.familyId();
      if (!fid || !ID_RE.test(id)) return;
      const s = await load(fid);
      if (s.known.includes(id)) return;
      await save({ ...s, known: [...s.known, id] });
    },
  };
}

/** data URI → Blob (올리기용) */
export function dataUriToBlob(dataUri: string): Blob {
  const comma = dataUri.indexOf(',');
  const type = /^data:([^;,]+)/.exec(dataUri)?.[1] ?? 'image/jpeg';
  const bin = atob(dataUri.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** Blob → data URI (받은 사진을 이 폰에 저장). JPEG 만 받음 */
export async function blobToDataUri(blob: Blob): Promise<string | null> {
  if (blob.type && blob.type !== 'image/jpeg') return null;
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  return `data:image/jpeg;base64,${btoa(bin)}`;
}
