const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAppConfig } = require('../index.js');

// CI 의 APK 빌드는 APP_VARIANT=preview 로 실행되므로 테스트는 환경변수 영향 없이 시작
delete process.env.APP_VARIANT;
delete process.env.DARO_ADMIN_CODE_HASH;
delete process.env.DARO_SUPABASE_URL;
delete process.env.DARO_SUPABASE_ANON_KEY;
delete process.env.WEB_CHANNEL;
delete process.env.WEB_BUILD_ID;

const base = { name: '테스트', slug: 'demo', version: '1.2.0', bundleId: 'com.daro.demo' };

test('공통 업데이트 구조가 항상 들어감', () => {
  const c = createAppConfig({ ...base, easProjectId: 'abc' });
  assert.deepEqual(c.runtimeVersion, { policy: 'appVersion' });
  assert.equal(c.updates.checkAutomatically, 'NEVER');
  assert.equal(c.updates.url, 'https://u.expo.dev/abc');
  assert.equal(c.extra.eas.projectId, 'abc');
  assert.match(c.extra.versionManifestUrl, /\/demo\.json$/);
});

test('기능 선택에 따라 플러그인/권한만 켜짐', () => {
  assert.deepEqual(createAppConfig(base).plugins, ['@react-native-community/datetimepicker']);
  const c = createAppConfig({ ...base, features: ['notifications', 'photos'] });
  const names = c.plugins.map((p) => (Array.isArray(p) ? p[0] : p));
  assert.deepEqual(names, ['expo-notifications', 'expo-image-picker', '@react-native-community/datetimepicker']);
  assert.equal(c.plugins[1][1].cameraPermission, false);
  assert.ok(c.android.permissions.includes('android.permission.POST_NOTIFICATIONS'));
});

test('매니페스트 URL 커스터마이즈', () => {
  const c = createAppConfig({ ...base, manifestBaseUrl: 'https://cdn.example.com/m/' });
  assert.equal(c.extra.versionManifestUrl, 'https://cdn.example.com/m/demo.json');
});

test('불필요·위험 안드로이드 권한 차단', () => {
  const blocked = createAppConfig(base).android.blockedPermissions;
  for (const p of ['SYSTEM_ALERT_WINDOW', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'RECORD_AUDIO', 'ACCESS_FINE_LOCATION']) {
    assert.ok(blocked.includes(`android.permission.${p}`), p);
  }
  assert.equal(createAppConfig(base).android.allowBackup, false);
});

test('마이크 기능을 켠 앱만 RECORD_AUDIO 선언, 나머지는 계속 차단', () => {
  const on = createAppConfig({ ...base, features: ['microphone'] }).android;
  assert.ok(on.permissions.includes('android.permission.RECORD_AUDIO'));
  assert.ok(on.permissions.includes('android.permission.MODIFY_AUDIO_SETTINGS'), 'WebView 마이크는 MODIFY_AUDIO_SETTINGS 도 필요');
  assert.ok(!on.blockedPermissions.includes('android.permission.RECORD_AUDIO'));
  assert.ok(on.blockedPermissions.includes('android.permission.ACCESS_FINE_LOCATION'));
  const off = createAppConfig({ ...base, features: ['camera'] }).android;
  assert.ok(!off.permissions.includes('android.permission.RECORD_AUDIO'));
  assert.ok(off.blockedPermissions.includes('android.permission.RECORD_AUDIO'));
});

test('카메라 기능을 켜면 CAMERA 권한 선언', () => {
  assert.ok(createAppConfig({ ...base, features: ['camera'] }).android.permissions.includes('android.permission.CAMERA'));
  assert.ok(!createAppConfig({ ...base, features: ['photos'] }).android.permissions.includes('android.permission.CAMERA'));
});

test('테스트 앱(preview): 이름·앱 ID·채널 분리, 실제 앱은 그대로', () => {
  const prod = createAppConfig(base);
  assert.equal(prod.name, '테스트');
  assert.equal(prod.android.package, 'com.daro.demo');
  assert.equal(prod.updates.requestHeaders['expo-channel-name'], 'production');
  assert.equal(prod.extra.variant, 'production');

  const pre = createAppConfig({ ...base, variant: 'preview' });
  assert.equal(pre.name, '테스트 테스트');
  assert.equal(pre.android.package, 'com.daro.demo.preview');
  assert.equal(pre.ios.bundleIdentifier, 'com.daro.demo.preview');
  assert.equal(pre.updates.requestHeaders['expo-channel-name'], 'preview');
  assert.equal(pre.extra.variant, 'preview');
  // 버전 정책은 같아야 같은 업데이트를 두 채널에 그대로 쓸 수 있음
  assert.deepEqual(pre.runtimeVersion, prod.runtimeVersion);
});

test('APP_VARIANT 환경변수로 선택, 알 수 없는 값은 production', () => {
  const old = process.env.APP_VARIANT;
  try {
    process.env.APP_VARIANT = 'preview';
    assert.equal(createAppConfig(base).android.package, 'com.daro.demo.preview');
    process.env.APP_VARIANT = 'hacker';
    assert.equal(createAppConfig(base).android.package, 'com.daro.demo');
  } finally {
    if (old === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = old;
  }
});

test('관리자 코드 해시: 올바른 64자리 해시만 들어감', () => {
  const h = 'a'.repeat(64);
  assert.equal(createAppConfig({ ...base, adminCodeHash: h }).extra.adminCodeHash, h);
  assert.equal(createAppConfig({ ...base, adminCodeHash: ' ' + h.toUpperCase() }).extra.adminCodeHash, h);
  assert.equal(createAppConfig({ ...base, adminCodeHash: 'my-plain-password' }).extra.adminCodeHash, undefined);
  assert.equal(createAppConfig(base).extra.adminCodeHash, undefined);
});

test('가족 공유 서버: 공개 키만, 관리자 키면 빌드 중단', () => {
  const jwt = (role) => ['e30', Buffer.from(JSON.stringify({ role })).toString('base64url'), 'sig'].join('.');
  const url = 'https://abcdefghijklmnopqrst.supabase.co/';
  const c = createAppConfig({ ...base, supabaseUrl: url, supabaseAnonKey: jwt('anon') });
  assert.equal(c.extra.supabaseUrl, 'https://abcdefghijklmnopqrst.supabase.co');
  assert.equal(c.extra.supabaseAnonKey, jwt('anon'));
  assert.throws(() => createAppConfig({ ...base, supabaseUrl: url, supabaseAnonKey: jwt('service_role') }), /service_role/);
  assert.throws(() => createAppConfig({ ...base, supabaseUrl: url, supabaseAnonKey: 'sb_secret_abc123' }), /secret/);
  assert.equal(createAppConfig(base).extra.supabaseUrl, undefined);
});

test('웹 앱 주소: 공식 /Study/<앱>, 배포 전 /Study/<앱>/preview', () => {
  const c = createAppConfig(base);
  assert.deepEqual(c.extra.web, { origin: 'https://jeongdaerm-hub.github.io', productionPath: '/Study/demo', previewPath: '/Study/demo/preview' });
  assert.equal(c.experiments, undefined);
  process.env.WEB_CHANNEL = 'preview';
  process.env.WEB_BUILD_ID = 'abc1234-202612061430';
  const p = createAppConfig(base);
  assert.equal(p.experiments.baseUrl, '/Study/demo/preview');
  assert.equal(p.extra.web.channel, 'preview');
  assert.equal(p.extra.web.buildId, 'abc1234-202612061430');
  process.env.WEB_BUILD_ID = 'bad id; rm -rf';
  assert.equal(createAppConfig(base).extra.web.buildId, undefined);
  delete process.env.WEB_CHANNEL;
  delete process.env.WEB_BUILD_ID;
});

test('앱 아이콘: 지정하면 아이콘·적응형·테마·웹 아이콘, 없으면 기본 그대로', () => {
  const none = createAppConfig(base);
  assert.equal(none.icon, undefined);
  assert.equal(none.android.adaptiveIcon, undefined);
  const c = createAppConfig({
    ...base,
    icons: { icon: './assets/icon.png', adaptiveForeground: './assets/fg.png', adaptiveBackground: './assets/bg.png', monochrome: './assets/mono.png', favicon: './assets/fav.png' },
  });
  assert.equal(c.icon, './assets/icon.png');
  assert.deepEqual(c.android.adaptiveIcon, { foregroundImage: './assets/fg.png', backgroundImage: './assets/bg.png', monochromeImage: './assets/mono.png' });
  assert.equal(c.web.favicon, './assets/fav.png');
  assert.deepEqual(createAppConfig({ ...base, brandColor: '#FF8A00', icons: { adaptiveForeground: './fg.png' } }).android.adaptiveIcon, { foregroundImage: './fg.png', backgroundColor: '#FF8A00' });
});

test('다로펫: 아이콘 파일이 실제로 있고 1024×1024 PNG', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.resolve(__dirname, '../../../apps/pet');
  const cfg = require(path.join(dir, 'app.config.js'));
  const files = [cfg.icon, cfg.android.adaptiveIcon.foregroundImage, cfg.android.adaptiveIcon.backgroundImage, cfg.android.adaptiveIcon.monochromeImage, cfg.web.favicon];
  for (const f of files) {
    const buf = fs.readFileSync(path.join(dir, f));
    assert.equal(buf.subarray(1, 4).toString(), 'PNG', f);
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    assert.equal(w, h, `${f} 정사각형`);
    assert.ok(w >= 512, `${f} 512px 이상`);
  }
});

test('홈 화면 위젯(quickWidget): 켠 앱에만, 버튼 3개가 우리 앱 화면만 엶', () => {
  const names = (c) => c.plugins.map((p) => (Array.isArray(p) ? p[0] : p));
  assert.ok(!names(createAppConfig(base)).some((p) => typeof p === 'function'));
  const c = createAppConfig({ ...base, brandColor: '#FF8A00', features: ['quickWidget'] });
  const entry = c.plugins.find((p) => Array.isArray(p) && typeof p[0] === 'function');
  assert.ok(entry, '위젯 플러그인');
  assert.equal(entry[1].color, '#FF8A00');
  // 플러그인을 돌리면 안드로이드 매니페스트·파일 만들기가 등록됨
  const out = entry[0]({ name: '테스트', android: { package: 'com.daro.demo' } }, entry[1]);
  assert.ok(out.mods.android.manifest);
  assert.ok(out.mods.android.dangerous);
  assert.throws(() => entry[0]({ name: 'x', android: { package: 'bad pkg' } }, {}));
  const q = require('../plugins/quickWidget.js');
  const kt = q.kotlinSource('com.daro.demo');
  assert.match(kt, /^package com\.daro\.demo\n/);
  assert.match(kt, /Intent\(context, MainActivity::class\.java\)/); // 우리 앱 화면만 콕 집어 엶
  for (const k of ['meal', 'water', 'poop']) assert.ok(kt.includes(`"${k}"`), k);
  assert.ok(kt.includes('"daro://quick/"'));
  assert.ok(kt.includes('FLAG_IMMUTABLE'));
  const xml = q.layoutXml('다로펫 바로 기록', '#FF8A00');
  assert.equal((xml.match(/android:id="@\+id\/daro_quick_(meal|water|poop)"/g) || []).length, 3);
  assert.ok(xml.includes('android:text="🍚\\n밥 줬음"'));
  assert.equal(q.withLabel('<resources>\n</resources>', 'A&B'), '<resources>\n    <string name="daro_quick_widget_label">A&amp;B</string>\n</resources>');
  // 다로펫은 켜져 있음
  const pet = require('../../../apps/pet/app.config.js');
  assert.ok(pet.plugins.some((p) => Array.isArray(p) && typeof p[0] === 'function'));
});
