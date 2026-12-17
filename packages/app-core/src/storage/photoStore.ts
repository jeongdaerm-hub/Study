/**
 * 웹 사진 저장소 (IndexedDB)
 *  - 웹 앱은 사진을 기록 안(data URI)에 넣어 localStorage(약 5MB)를 빨리 채웠음
 *  - 사진 내용은 IndexedDB 에 두고, 기록에는 짧은 참조(idbphoto:아이디)만 남김
 *  - IndexedDB 를 못 쓰는 환경이면 null → 부르는 쪽이 기존 방식(data URI) 그대로 유지
 *  - 저장소(backend)를 바꿔 끼울 수 있게 → IndexedDB 없이도 테스트 가능
 */
import { newId } from '../logic/date.ts';

export const PHOTO_REF_PREFIX = 'idbphoto:';
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const isPhotoRef = (u: unknown): u is string => typeof u === 'string' && u.startsWith(PHOTO_REF_PREFIX) && ID_RE.test(u.slice(PHOTO_REF_PREFIX.length));
export const isDataUri = (u: unknown): u is string => typeof u === 'string' && u.startsWith('data:image/');

export interface PhotoBackend {
  put(id: string, data: string): Promise<void>;
  get(id: string): Promise<string | undefined>;
  delete(id: string): Promise<void>;
}

export interface PhotoStore {
  /** data URI 저장 → 참조. 저장 후 다시 읽어 확인. 실패하면 null */
  put(dataUri: string): Promise<string | null>;
  /** 참조 → data URI (없으면 null). data URI·파일 주소는 그대로 */
  resolve(uri: string): Promise<string | null>;
  /** 참조만 지움 (다른 주소는 무시) */
  remove(uris: readonly string[]): Promise<void>;
  /** 이 폰에 있는 사진만 (가족 보관함에서 받지 않음). 올리기용 */
  local(ref: string): Promise<string | null>;
  /**
   * 이 폰에 없는 참조를 가져올 곳 (가족 사진 보관함). 받은 사진은 같은 아이디로 이 폰에 저장
   * null 이면 끔. 바꾸면 '없음' 기억을 지움
   */
  setFallback(fetch: ((id: string) => Promise<string | null>) | null): void;
}

/** 가족 보관함에서 못 받은 사진은 잠시 다시 묻지 않음 (화면을 그릴 때마다 서버에 묻지 않게) */
const MISS_TTL_MS = 2 * 60_000;

export function createPhotoStore(backend: () => Promise<PhotoBackend | null>, now: () => number = Date.now): PhotoStore {
  const cache = new Map<string, string>();
  let fallback: ((id: string) => Promise<string | null>) | null = null;
  const misses = new Map<string, number>();
  const inflight = new Map<string, Promise<string | null>>();

  const localGet = async (ref: string): Promise<string | null> => {
    const hit = cache.get(ref);
    if (hit) return hit;
    try {
      const b = await backend();
      const data = b ? await b.get(ref.slice(PHOTO_REF_PREFIX.length)) : undefined;
      if (!isDataUri(data)) return null;
      cache.set(ref, data);
      return data;
    } catch {
      return null;
    }
  };

  /** 가족 보관함에서 받아 이 폰에 같은 아이디로 저장 */
  const fetchRemote = (ref: string): Promise<string | null> => {
    const fb = fallback;
    if (!fb) return Promise.resolve(null);
    const missedAt = misses.get(ref);
    if (missedAt !== undefined && now() - missedAt < MISS_TTL_MS) return Promise.resolve(null);
    let p = inflight.get(ref);
    if (p) return p;
    p = (async () => {
      const id = ref.slice(PHOTO_REF_PREFIX.length);
      let data: string | null = null;
      try {
        data = await fb(id);
      } catch {
        data = null;
      }
      if (!isDataUri(data)) {
        misses.set(ref, now());
        return null;
      }
      cache.set(ref, data);
      try {
        const b = await backend();
        await b?.put(id, data);
      } catch {
        // 저장 못 해도 이번엔 보여 줌 (다음에 다시 받음)
      }
      return data;
    })().finally(() => inflight.delete(ref));
    inflight.set(ref, p);
    return p;
  };

  return {
    async put(dataUri) {
      if (!isDataUri(dataUri)) return null;
      try {
        const b = await backend();
        if (!b) return null;
        const id = newId().replace(/[^A-Za-z0-9_-]/g, '');
        await b.put(id, dataUri);
        if ((await b.get(id)) !== dataUri) return null; // 확인 실패 → 원래 방식 유지
        const ref = PHOTO_REF_PREFIX + id;
        cache.set(ref, dataUri);
        return ref;
      } catch {
        return null;
      }
    },
    async resolve(uri) {
      if (!isPhotoRef(uri)) return uri;
      return (await localGet(uri)) ?? fetchRemote(uri);
    },
    async local(ref) {
      return isPhotoRef(ref) ? localGet(ref) : null;
    },
    setFallback(fn) {
      fallback = fn;
      misses.clear();
    },
    async remove(uris) {
      const refs = uris.filter(isPhotoRef);
      if (!refs.length) return;
      try {
        const b = await backend();
        if (!b) return;
        for (const r of refs) {
          cache.delete(r);
          await b.delete(r.slice(PHOTO_REF_PREFIX.length));
        }
      } catch {
        // 지우지 못한 사진은 다음 정리 때까지 남음 (기록에는 영향 없음)
      }
    },
  };
}

/** 브라우저 IndexedDB 저장소 (없으면 null) */
export function indexedDbBackend(dbName = 'daro-photos', storeName = 'photos'): () => Promise<PhotoBackend | null> {
  let opening: Promise<PhotoBackend | null> | null = null;
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  return () => {
    if (!idb) return Promise.resolve(null);
    opening ??= new Promise<PhotoBackend | null>((resolve) => {
      const req = idb.open(dbName, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        // 브라우저가 저장 공간이 부족할 때 이 사이트 데이터를 먼저 지우지 않도록 요청 (거절돼도 동작은 같음)
        const nav = (globalThis as { navigator?: { storage?: { persist?: () => Promise<boolean> } } }).navigator;
        void nav?.storage?.persist?.().catch(() => false);
        const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) =>
          new Promise<T>((ok, fail) => {
            const tx = db.transaction(storeName, mode);
            const r = fn(tx.objectStore(storeName));
            tx.oncomplete = () => ok(r.result);
            tx.onerror = () => fail(tx.error ?? new Error('IndexedDB 오류'));
            tx.onabort = () => fail(tx.error ?? new Error('IndexedDB 중단'));
          });
        resolve({
          put: async (id, data) => {
            await run('readwrite', (s) => s.put(data, id));
          },
          get: async (id) => {
            const v = await run<unknown>('readonly', (s) => s.get(id));
            return typeof v === 'string' ? v : undefined;
          },
          delete: async (id) => {
            await run('readwrite', (s) => s.delete(id));
          },
        });
      };
    }).then((b) => {
      if (!b) opening = null; // 다음에 다시 시도
      return b;
    });
    return opening;
  };
}

/** 앱 공통 웹 사진 저장소 */
export const webPhotos: PhotoStore = createPhotoStore(indexedDbBackend());
