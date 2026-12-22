/**
 * 안전한 JSON POST (앱 공통)
 *  - HTTPS 만 허용 (개발 중 localhost 예외)
 *  - 시간 제한 + 응답 크기 제한
 *  - 실패해도 예외 대신 결과 객체로 반환
 */
export interface PostResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  /** network | timeout | too_large | bad_json | insecure_url | cancelled */
  failure?: string;
}

export function isAllowedApiUrl(url: string, allowLocalhost = false): boolean {
  if (/^https:\/\/[^\s/]+(\/\S*)?$/.test(url)) return true;
  return allowLocalhost && /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?(\/\S*)?$/.test(url);
}

export async function postJson<T>(
  url: string,
  body: unknown,
  opts: {
    timeoutMs?: number;
    signal?: AbortSignal;
    maxResponseBytes?: number;
    allowLocalhost?: boolean;
    headers?: Record<string, string>;
    /** 보내는 중 진행률(0~1). 주면 XMLHttpRequest 로 보냄 (fetch 는 올리는 진행률을 못 알려줌) */
    onUploadProgress?: (fraction: number) => void;
    /** 다 보내고 서버 답을 기다리기 시작할 때 한 번 */
    onUploaded?: () => void;
  } = {},
): Promise<PostResult<T>> {
  if (!isAllowedApiUrl(url, opts.allowLocalhost)) return { ok: false, status: 0, data: null, failure: 'insecure_url' };
  if ((opts.onUploadProgress || opts.onUploaded) && typeof XMLHttpRequest !== 'undefined') return postJsonXhr<T>(url, body, opts);
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, opts.timeoutMs ?? 90_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { ...opts.headers, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (text.length > (opts.maxResponseBytes ?? 512_000)) return { ok: false, status: res.status, data: null, failure: 'too_large' };
    let data: T | null = null;
    try {
      data = text ? (JSON.parse(text) as T) : null;
    } catch {
      return { ok: false, status: res.status, data: null, failure: 'bad_json' };
    }
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null, failure: opts.signal?.aborted ? 'cancelled' : timedOut ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/** 진행률이 필요한 POST (사진 올리기 등). 결과·실패 모양은 postJson 과 같음 */
function postJsonXhr<T>(
  url: string,
  body: unknown,
  opts: {
    timeoutMs?: number;
    signal?: AbortSignal;
    maxResponseBytes?: number;
    headers?: Record<string, string>;
    onUploadProgress?: (fraction: number) => void;
    onUploaded?: () => void;
  },
): Promise<PostResult<T>> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let timedOut = false;
    let uploaded = false;
    const finish = (r: PostResult<T>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      resolve(r);
    };
    const markUploaded = () => {
      if (uploaded) return;
      uploaded = true;
      opts.onUploadProgress?.(1);
      opts.onUploaded?.();
    };
    const onAbort = () => {
      xhr.abort();
      finish({ ok: false, status: 0, data: null, failure: 'cancelled' });
    };
    if (opts.signal?.aborted) return onAbort();
    opts.signal?.addEventListener('abort', onAbort);
    const timer = setTimeout(() => {
      timedOut = true;
      xhr.abort();
      finish({ ok: false, status: 0, data: null, failure: 'timeout' });
    }, opts.timeoutMs ?? 90_000);

    xhr.open('POST', url);
    for (const [k, v] of Object.entries({ ...opts.headers, 'Content-Type': 'application/json', Accept: 'application/json' })) xhr.setRequestHeader(k, v);
    if (xhr.upload) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) opts.onUploadProgress?.(Math.min(1, e.loaded / e.total));
      };
      xhr.upload.onload = markUploaded;
    }
    xhr.onreadystatechange = () => {
      // 답이 오기 시작했으면 다 보낸 것 (upload.onload 가 없는 환경 대비)
      if (xhr.readyState >= 2) markUploaded();
    };
    xhr.onload = () => {
      markUploaded();
      const text = typeof xhr.responseText === 'string' ? xhr.responseText : '';
      if (text.length > (opts.maxResponseBytes ?? 512_000)) return finish({ ok: false, status: xhr.status, data: null, failure: 'too_large' });
      let data: T | null = null;
      try {
        data = text ? (JSON.parse(text) as T) : null;
      } catch {
        return finish({ ok: false, status: xhr.status, data: null, failure: 'bad_json' });
      }
      finish({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, data });
    };
    xhr.onerror = () => finish({ ok: false, status: 0, data: null, failure: timedOut ? 'timeout' : 'network' });
    xhr.onabort = () => finish({ ok: false, status: 0, data: null, failure: opts.signal?.aborted ? 'cancelled' : timedOut ? 'timeout' : 'network' });
    xhr.send(JSON.stringify(body));
  });
}
