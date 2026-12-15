import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTime, readWebInfo, shouldReturnToOfficial, webUrl } from '../src/web/info.ts';
import { fitsFileSave, isAllowedAppUrl, MAX_SAVE_TEXT, parseBridgeRequest, replyScript, sanitizeReminder, sanitizeSaveFile } from '../src/web/bridge.ts';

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
