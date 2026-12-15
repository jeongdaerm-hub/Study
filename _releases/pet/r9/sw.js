/*
 * 다로 웹 앱 오프라인 지원 (서비스 워커)
 *  - 첫 화면(index.html): 인터넷 우선 → 안 되면 저장해 둔 화면
 *  - 스크립트·그림(이름에 해시가 있어 바뀌지 않음): 저장본 우선
 *  - .json (version·버전 기록·수정 사항): 항상 인터넷, 저장 안 함
 *  - 공식 주소의 워커는 배포 전(/preview/) 요청을 건드리지 않음
 */
const SCOPE = self.registration.scope; // 예: https://x.github.io/Study/pet/
const BUILD = new URL(self.location.href).searchParams.get('b') || 'dev';
const PREFIX = 'daro|' + SCOPE + '|';
const CACHE = PREFIX + BUILD;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function mine(url) {
  if (!url.startsWith(SCOPE)) return false;
  // 공식 워커는 배포 전 화면을 건드리지 않음
  if (!SCOPE.endsWith('/preview/') && url.startsWith(SCOPE + 'preview/')) return false;
  return true;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !mine(req.url)) return;
  const url = new URL(req.url);
  if (url.pathname.endsWith('.json') || url.pathname.endsWith('/sw.js')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(SCOPE, copy));
          }
          return res;
        })
        .catch(() => caches.match(SCOPE).then((r) => r || Response.error())),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
