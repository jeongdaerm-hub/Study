import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postJson } from '../src/net/http.ts';

/** 진행률 POST 는 XMLHttpRequest 를 씀: 가짜 XHR 로 % 알림·결과 모양 확인 */
class FakeXhr {
  static last: FakeXhr | null = null;
  status = 0;
  readyState = 0;
  responseText = '';
  headers: Record<string, string> = {};
  sent = '';
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null; onload: (() => void) | null } = { onprogress: null, onload: null };
  onreadystatechange: (() => void) | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.last = this;
  }
  open() {}
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  send(b: string) {
    this.sent = b;
  }
  abort() {
    this.onabort?.();
  }
}

test('postJson: 진행률을 주면 보내는 % 와 다 보냄 알림, 결과는 fetch 때와 같은 모양', async () => {
  const g = globalThis as unknown as { XMLHttpRequest?: unknown };
  const prev = g.XMLHttpRequest;
  g.XMLHttpRequest = FakeXhr;
  try {
    const seen: number[] = [];
    let uploaded = 0;
    const p = postJson<{ ok: boolean }>('https://example.com/ai/bcs', { a: 1 }, { headers: { apikey: 'k' }, onUploadProgress: (f) => seen.push(f), onUploaded: () => uploaded++ });
    const x = FakeXhr.last!;
    assert.equal(x.headers.apikey, 'k');
    assert.equal(x.sent, '{"a":1}');
    x.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 200 });
    x.upload.onload?.();
    x.status = 200;
    x.readyState = 4;
    x.responseText = '{"ok":true}';
    x.onreadystatechange?.();
    x.onload?.();
    const r = await p;
    assert.deepEqual(r, { ok: true, status: 200, data: { ok: true } });
    assert.deepEqual(seen, [0.25, 1]);
    assert.equal(uploaded, 1);
  } finally {
    g.XMLHttpRequest = prev;
  }
});

test('postJson: 진행률 보내는 중 취소하면 cancelled', async () => {
  const g = globalThis as unknown as { XMLHttpRequest?: unknown };
  const prev = g.XMLHttpRequest;
  g.XMLHttpRequest = FakeXhr;
  try {
    const ctl = new AbortController();
    const p = postJson('https://example.com/ai/bcs', {}, { signal: ctl.signal, onUploadProgress: () => {} });
    ctl.abort();
    assert.equal((await p).failure, 'cancelled');
  } finally {
    g.XMLHttpRequest = prev;
  }
});

test('postJson: http 주소는 진행률이 있어도 막음', async () => {
  const r = await postJson('http://example.com/x', {}, { onUploadProgress: () => {} });
  assert.equal(r.failure, 'insecure_url');
});
