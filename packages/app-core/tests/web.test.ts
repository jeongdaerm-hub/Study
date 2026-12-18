import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTime, readWebInfo, shouldReturnToOfficial, webUrl } from '../src/web/info.ts';
import {
  quickFromShellUrl,
  quickScript,
  startUrlWithQuick,
  createSaveSessions, fitsFileSave, isAllowedAppUrl, isAllowedMessageSource, MAX_SAVE_TEXT, PART_CHARS, parseBridgeRequest, replyScript, sanitizeReminder,
  sanitizeSaveBegin, sanitizeSaveEnd, sanitizeSaveFile, sanitizeSavePart, sendInParts, splitParts,
} from '../src/web/bridge.ts';

const extra = { web: { origin: 'https://jeongdaerm-hub.github.io', productionPath: '/Study/pet', previewPath: '/Study/pet/preview', channel: 'preview', buildId: 'abc1234-202612061430' } };

test('웹 앱 주소 해석', () => {
  const w = readWebInfo(extra)!;
  assert.equal(webUrl(w, 'production'), 'https://jeongdaerm-hub.github.io/Study/pet/');
  assert.equal(webUrl(w, 'preview'), 'https://jeongdaerm-hub.github.io/Study/pet/preview/');
  assert.equal(w.channel, 'preview');
  assert.equal(readWebInfo({ web: { ...extra.web, origin: 'http://evil.com' } }), null, 'HTTPS 만');
  assert.equal(readWebInfo({ web: { ...extra.web, buildId: '<script>' } })!.buildId, null);
  assert.equal(readWebInfo(undefined), null);
  assert.equal(buildTime('abc1234-202612061430')!.toISOString(), '2026-12-06T14:30:00.000Z');
  assert.equal(buildTime('nope'), null);
});

test('껍데기가 여는 주소: 우리 앱 주소만', () => {
  const p = 'https://jeongdaerm-hub.github.io/Study/pet/';
  assert.equal(isAllowedAppUrl('https://jeongdaerm-hub.github.io/Study/pet/', p), true);
  assert.equal(isAllowedAppUrl('https://jeongdaerm-hub.github.io/Study/pet/preview/?v=1', p), true);
  assert.equal(isAllowedAppUrl('https://jeongdaerm-hub.github.io/Study/pet', p), true);
  assert.equal(isAllowedAppUrl('https://jeongdaerm-hub.github.io/Study/petx/', p), false);
  assert.equal(isAllowedAppUrl('https://jeongdaerm-hub.github.io/Study/other/', p), false);
  assert.equal(isAllowedAppUrl('https://jeongdaerm-hub.github.io.evil.com/Study/pet/', p), false);
  assert.equal(isAllowedAppUrl('https://evil.com/', p), false);
});

test('요청 출처 검사: 안드로이드가 출처만 줘도 우리 화면이면 받음', () => {
  const p = 'https://jeongdaerm-hub.github.io/Study/pet/';
  const o = 'https://jeongdaerm-hub.github.io';
  // 요즘 WebView: 출처만 옴 → 열린 페이지가 우리 앱(공식·배포 전)이면 받음
  assert.equal(isAllowedMessageSource(o, 'https://jeongdaerm-hub.github.io/Study/pet/', p), true);
  assert.equal(isAllowedMessageSource(o + '/', 'https://jeongdaerm-hub.github.io/Study/pet/preview/', p), true);
  // 같은 출처라도 다른 페이지(같은 계정의 다른 저장소)가 열려 있으면 거부
  assert.equal(isAllowedMessageSource(o, 'https://jeongdaerm-hub.github.io/Study/other/', p), false);
  assert.equal(isAllowedMessageSource(o, null, p), false);
  // 다른 출처는 거부
  assert.equal(isAllowedMessageSource('https://evil.com', 'https://jeongdaerm-hub.github.io/Study/pet/', p), false);
  assert.equal(isAllowedMessageSource('https://jeongdaerm-hub.github.io.evil.com', 'https://jeongdaerm-hub.github.io/Study/pet/', p), false);
  // 옛 WebView: 페이지 주소가 옴 → 지금처럼 주소로 확인
  assert.equal(isAllowedMessageSource('https://jeongdaerm-hub.github.io/Study/pet/preview/', null, p), true);
  assert.equal(isAllowedMessageSource('https://jeongdaerm-hub.github.io/Study/other/', null, p), false);
});

test('웹 → 껍데기 요청 검사', () => {
  assert.deepEqual(parseBridgeRequest(JSON.stringify({ v: 1, id: 'b1', type: 'notify.init', payload: {} })), { v: 1, id: 'b1', type: 'notify.init', payload: {} });
  assert.equal(parseBridgeRequest(JSON.stringify({ v: 1, id: 'b1', type: 'fs.delete' })), null, '모르는 기능 거부');
  assert.equal(parseBridgeRequest(JSON.stringify({ v: 2, id: 'b1', type: 'shell.info' })), null);
  assert.equal(parseBridgeRequest('not json'), null);
  assert.equal(parseBridgeRequest('x'.repeat(30_000)), null);
});

test('알림 예약 내용 검사', () => {
  const ok = { title: '다로 접종', body: '내일 10:00', dateTime: '2026-12-07T01:00:00.000Z', remindBefore: 1440, repeat: 'none', done: false, data: { evil: 1 } };
  assert.deepEqual(sanitizeReminder(ok), { title: '다로 접종', body: '내일 10:00', dateTime: '2026-12-07T01:00:00.000Z', remindBefore: 1440, repeat: 'none', done: false, channelId: undefined });
  assert.equal(sanitizeReminder({ ...ok, repeat: 'hourly' }), null);
  assert.equal(sanitizeReminder({ ...ok, dateTime: 'tomorrow' }), null);
  assert.equal(sanitizeReminder({ ...ok, title: 'x'.repeat(500) }), null);
  assert.equal(sanitizeReminder({ ...ok, remindBefore: -1 }), null);
  assert.equal(sanitizeReminder({ ...ok, channelId: '../../x' }), null);
});

test('껍데기 → 웹 응답: 값은 JSON 으로만 (코드 주입 불가)', () => {
  const js = replyScript({ id: 'b1', ok: true, result: '</script><script>alert(1)</script> ' });
  assert.ok(!js.includes('</script>'));
  assert.ok(!js.includes(' '));
  assert.match(js, /^window\.__daroBridge&&window\.__daroBridge\.reply\(\{.*\}\);true;$/);
});

test('버전 기록 읽기: 최신순, 깨진 항목 버림', async () => {
  const { parseReleaseLog } = await import('../src/web/releases.ts');
  const log = parseReleaseLog({
    current: 'r2',
    releases: [
      { n: 1, build: 'a1', notes: '첫 공식', at: '2026-12-07T00:00:00Z', archived: true },
      { n: 2, build: 'b2', notes: '알림 수정', at: '2026-12-08T00:00:00Z' },
      { n: 'x', build: 'bad' },
    ],
  });
  assert.equal(log.current, 'r2');
  assert.deepEqual(log.releases.map((r) => r.n), [2, 1]);
  assert.equal(parseReleaseLog({ current: '<b>', releases: 'no' }).current, null);
  assert.deepEqual(parseReleaseLog(null).releases, []);
});

test('parsePreviewNotes: 수정 사항·테스트·확정 링크 검증', async () => {
  const { parsePreviewNotes, parseReleaseLog } = await import('../src/web/releases.ts');
  const ok = parsePreviewNotes({
    build: 'abc1234-202612071300',
    notes: '사진으로 몸무게 불러오기',
    tests: ['사진 촬영', 3, '', 'x'.repeat(300)],
    approveUrl: 'https://github.com/jeongdaerm-hub/Study/actions/runs/123',
  });
  assert.ok(ok);
  assert.deepEqual(ok.tests.length, 2);
  assert.equal(ok.tests[1].length, 120);
  assert.equal(ok.approveUrl, 'https://github.com/jeongdaerm-hub/Study/actions/runs/123');
  // github.com 실행 페이지가 아니면 버튼 링크로 쓰지 않음
  for (const bad of ['https://github.com.evil.io/a/b/actions/runs/1', 'javascript:alert(1)', 'https://github.com/a/b/settings']) {
    assert.equal(parsePreviewNotes({ build: 'b', approveUrl: bad })?.approveUrl, null);
  }
  assert.equal(parsePreviewNotes({ notes: 'x' }), null);
  // 예전 releases.json(테스트 항목 없음)도 읽힘
  assert.deepEqual(parseReleaseLog({ current: 'r1', releases: [{ n: 1, build: 'b' }] }).releases[0].tests, []);
});

test('확정된 배포 전 버전 → 공식 버전으로 자동 복귀', () => {
  const base = { channel: 'preview' as const, previewLatest: 'b2', officialLatest: 'b2', manualOfficial: null };
  assert.equal(shouldReturnToOfficial(base), true, '승인돼서 둘이 같음 → 돌아감');
  assert.equal(shouldReturnToOfficial({ ...base, officialLatest: 'b1' }), false, '새로 확인할 버전 있음 → 그대로');
  assert.equal(shouldReturnToOfficial({ ...base, channel: 'production' }), false, '이미 공식');
  assert.equal(shouldReturnToOfficial({ ...base, channel: null }), false);
  assert.equal(shouldReturnToOfficial({ ...base, previewLatest: null }), false, '서버 확인 실패 → 그대로');
  assert.equal(shouldReturnToOfficial({ ...base, officialLatest: null }), false, '서버 확인 실패 → 그대로');
  assert.equal(shouldReturnToOfficial({ ...base, manualOfficial: 'b2' }), false, '같은 상태에서 직접 고름 → 그대로');
  assert.equal(shouldReturnToOfficial({ ...base, manualOfficial: 'b1' }), true, '직접 고른 뒤 승인됨 → 돌아감');
});

test('파일 저장 요청: 큰 요청은 file.save 만, 이름·크기 검사', () => {
  const big = 'x'.repeat(100_000);
  const save = JSON.stringify({ v: 1, id: 'b2', type: 'file.save', payload: { name: 'daro-pet-backup-2026-12-15.json', text: big } });
  assert.equal(parseBridgeRequest(save)?.type, 'file.save');
  assert.equal(parseBridgeRequest(JSON.stringify({ v: 1, id: 'b3', type: 'notify.schedule', payload: { title: big } })), null, '다른 기능은 2만 자 제한 유지');
  assert.deepEqual(sanitizeSaveFile({ name: 'daro-pet-backup-2026-12-15.json', text: '{}' }), { name: 'daro-pet-backup-2026-12-15.json', text: '{}' });
  for (const name of ['../evil.json', 'a/b.json', 'backup.exe', '.hidden.json', 'a..json', '', 'x'.repeat(90) + '.json']) {
    assert.equal(sanitizeSaveFile({ name, text: '{}' }), null, name);
  }
  assert.equal(sanitizeSaveFile({ name: 'a.json', text: '' }), null);
  assert.equal(sanitizeSaveFile({ name: 'a.json', text: 1 }), null);
  assert.equal(sanitizeSaveFile(null), null);
});

test('파일 저장 크기 검사: JSON 으로 감싸 늘어난 길이까지 봄 (껍데기가 버리는 요청은 미리 막음)', () => {
  assert.equal(fitsFileSave('{"a":1}'), true);
  assert.equal(fitsFileSave('x'.repeat(MAX_SAVE_TEXT)), false); // 감싸면 따옴표 2개만큼 넘침
  const quoted = '"'.repeat(MAX_SAVE_TEXT / 2 + 10); // 따옴표는 \" 로 두 배
  assert.equal(quoted.length <= MAX_SAVE_TEXT, true);
  assert.equal(fitsFileSave(quoted), false);
  // 통과한 크기는 껍데기 검사도 통과
  const ok = 'y'.repeat(MAX_SAVE_TEXT - 10);
  assert.equal(fitsFileSave(ok), true);
  const raw = JSON.stringify({ v: 1, id: 'b1', type: 'file.save', payload: { name: 'daro-pet-backup-2026-12-16.json', text: ok } });
  assert.ok(parseBridgeRequest(raw));
  assert.ok(sanitizeSaveFile({ name: 'daro-pet-backup-2026-12-16.json', text: ok }));
});

test('나눠 보내기: 조각으로 보내고 껍데기 쪽에서 그대로 이어 붙음', async () => {
  const text = '{"a":"' + '가"\\'.repeat(1234) + '"}';
  assert.equal(splitParts('').length, 1);
  assert.equal(splitParts(text, 1000).join(''), text);
  // 껍데기 흉내: 요청 검사 → 세션 → 파일에 이어 쓰기
  let tick = 0;
  const sessions = createSaveSessions<{ body: string; deleted?: boolean }>({ newToken: () => `tok${++tick}abcdef` });
  const file = { body: '' };
  const { token } = sessions.begin(file);
  let id = 0;
  const call = async (type: 'file.part' | 'file.end', payload: unknown) => {
    const raw = JSON.stringify({ v: 1, id: `b${++id}`, type, payload });
    const req = parseBridgeRequest(raw);
    assert.ok(req, `${type} 요청이 거절됨 (길이 ${raw.length})`);
    if (type === 'file.part') {
      const p = sanitizeSavePart(req.payload)!;
      const r = sessions.part(p.token, p.index, p.data.length);
      if ('error' in r) throw new Error(r.error);
      r.file.body += p.data;
      sessions.wrote(p.token, p.data.length);
    } else {
      const e = sanitizeSaveEnd(req.payload)!;
      const r = sessions.end(e.token, e.parts, e.length);
      if ('error' in r) throw new Error(r.error);
    }
  };
  const seen: number[] = [];
  await sendInParts(text, token, call, (d) => seen.push(d), 1000);
  assert.equal(file.body, text);
  assert.equal(seen.at(-1), Math.ceil(text.length / 1000));
  // 진행 % 는 마지막 조각까지 빠짐없이 알려 줌 (화면의 '파일 저장 중 N%')
  assert.deepEqual(seen, Array.from({ length: Math.ceil(text.length / 1000) }, (_, i) => i + 1));
  // 기본 조각 크기: 따옴표·역슬래시만으로 된 조각도 요청 한도 안
  const worst = '"\\'.repeat(PART_CHARS / 2);
  assert.ok(parseBridgeRequest(JSON.stringify({ v: 1, id: 'x', type: 'file.part', payload: { token, index: 0, data: worst } })));
  // 조각이 아닌 일반 요청은 여전히 작게만
  assert.equal(parseBridgeRequest(JSON.stringify({ v: 1, id: 'y', type: 'file.begin', payload: { name: 'a.json', pad: 'z'.repeat(30_000) } })), null);
});

test('나눠 보내기: 순서가 틀리거나 끊기면 실패, 반쪽 파일은 지울 수 있게 돌려줌', () => {
  let now = 0;
  const s = createSaveSessions<string>({ newToken: () => 'tokentoken1', now: () => now, idleMs: 1000 });
  const { token } = s.begin('f1');
  assert.ok('error' in s.part(token, 1, 10)); // 0번부터
  assert.ok('file' in s.part(token, 0, 10));
  s.wrote(token, 10);
  const bad = s.end(token, 2, 10);
  assert.ok('error' in bad && bad.file === 'f1'); // 조각 수가 안 맞음 → 지울 파일
  const t2 = s.begin('f2').token;
  now = 5000; // 오래 멈춤
  assert.ok('error' in s.part(t2, 0, 1));
  assert.equal(sanitizeSaveBegin({ name: '../x.json' }), null);
  const shortId = 'short';
  assert.equal(sanitizeSavePart({ token: shortId, index: 0, data: '' }), null);
  assert.equal(sanitizeSavePart({ token, index: 0, data: 'x'.repeat(PART_CHARS + 1) }), null);
  assert.equal(sanitizeSaveEnd({ token, parts: 0, length: 0 }), null);
  // 새로 시작하면 끝나지 않은 이전 파일을 돌려줌 (지우라고)
  const s2 = createSaveSessions<string>({ newToken: () => 'tokentoken2' });
  s2.begin('old');
  assert.equal(s2.begin('new').dropped, 'old');
});

test('나눠 저장 시작: 이전 웹(to 없음)은 폴더, share 는 공유 창, 그 밖의 값은 거절', () => {
  assert.deepEqual(sanitizeSaveBegin({ name: 'daro-pet-backup-2026-12-16.json' }), { name: 'daro-pet-backup-2026-12-16.json', to: 'folder' });
  assert.deepEqual(sanitizeSaveBegin({ name: 'a.json', to: 'share' }), { name: 'a.json', to: 'share' });
  assert.deepEqual(sanitizeSaveBegin({ name: 'a.json', to: 'folder' }), { name: 'a.json', to: 'folder' });
  assert.equal(sanitizeSaveBegin({ name: 'a.json', to: 'mail' }), null);
  assert.equal(sanitizeSaveBegin({ name: '../a.json', to: 'share' }), null);
});

test('홈 화면 위젯 주소: daro://quick/<소문자> 만', () => {
  assert.equal(quickFromShellUrl('daro://quick/meal'), 'meal');
  assert.equal(quickFromShellUrl('daro://quick/poop/'), 'poop');
  assert.equal(quickFromShellUrl('daro://quick/Meal'), null);
  assert.equal(quickFromShellUrl('daro://quick/meal?x=1'), null);
  assert.equal(quickFromShellUrl('https://evil.example/quick/meal'), null);
  assert.equal(quickFromShellUrl('daro://quick/'), null);
  assert.equal(quickFromShellUrl(null), null);
  assert.equal(startUrlWithQuick('https://a.github.io/Study/pet/', 'meal'), 'https://a.github.io/Study/pet/?quick=meal');
  assert.equal(startUrlWithQuick('https://a.github.io/Study/pet/?v=1#x', 'water'), 'https://a.github.io/Study/pet/?v=1&quick=water#x');
  assert.equal(startUrlWithQuick('https://a.github.io/Study/pet/', null), 'https://a.github.io/Study/pet/');
  assert.equal(startUrlWithQuick('https://a.github.io/Study/pet/', '"><x'), 'https://a.github.io/Study/pet/');
  assert.ok(quickScript('meal').includes('f("meal")'));
  assert.equal(quickScript('a");alert(1);("'), 'true;');
});
