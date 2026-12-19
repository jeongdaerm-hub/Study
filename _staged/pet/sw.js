/*
 * 다로 웹 앱 오프라인 지원 (서비스 워커)
 *  - 첫 화면(index.html): 인터넷 우선, 단 1.5초 안에 안 오면 저장해 둔 화면 (느린 인터넷에서 오래 기다리지 않게)
 *  - 스크립트·그림(이름에 해시가 있어 바뀌지 않음): 저장본 우선
 *  - .json (version·버전 기록·수정 사항): 항상 인터넷, 저장 안 함
 *  - ml/ (소리 구분 모델·엔진, 폴더 이름에 버전): 따로 보관해서 새 배포 뒤에도 다시 안 받음
 *  - 공식 주소의 워커는 배포 전(/preview/) 요청을 건드리지 않음
 */
const SCOPE = self.registration.scope; // 예: https://x.github.io/Study/pet/
const BUILD = new URL(self.location.href).searchParams.get('b') || 'dev';
const PREFIX = 'daro|' + SCOPE + '|';
const CACHE = PREFIX + BUILD;
// 큰 모델·엔진 파일(ml/…, 폴더 이름에 버전이 있어 바뀌지 않음)은 배포가 바뀌어도 다시 받지 않게 따로 보관
const ML_CACHE = PREFIX + 'ml';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE && k !== ML_CACHE).map((k) => caches.delete(k))))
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
    const net = fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(SCOPE, copy));
      }
      return res;
    });
    // 새 버전 적용(?v=) 중이면 반드시 인터넷 화면
    if (url.searchParams.has('v')) {
      event.respondWith(net.catch(() => caches.match(SCOPE).then((r) => r || Response.error())));
      return;
    }
    // 인터넷이 느리면(1.5초) 저장해 둔 화면을 먼저 보여 주고, 받은 새 화면은 다음 번에 사용
    event.respondWith(
      caches.match(SCOPE).then((cached) => {
        if (!cached) return net.catch(() => Response.error());
        const slow = new Promise((r) => setTimeout(() => r(null), 1500));
        return Promise.race([net.catch(() => null), slow]).then((res) => {
          if (res) return res;
          event.waitUntil(net.catch(() => undefined));
          return cached;
        });
      }),
    );
    return;
  }

  if (url.pathname.includes('/ml/')) {
    event.respondWith(
      caches.open(ML_CACHE).then((c) =>
        c.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok && res.type === 'basic') c.put(req, res.clone());
              return res;
            }),
        ),
      ),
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
