#!/usr/bin/env node
/**
 * 웹 앱 빌드 (GitHub Pages 용)
 *   node scripts/build-web.mjs <앱> <production|preview> <출력폴더>
 *
 *  - 주소 기준 경로(baseUrl): 공식 /Study/<앱>, 배포 전 /Study/<앱>/preview
 *  - version.json: 새 버전 확인용 (앱이 켜질 때 비교 → '업데이트 중 N%')
 *  - sw.js: 오프라인 지원
 *  - index.html: 스크립트를 읽는 동안 바로 보이는 시작 화면 (React 가 그리면 자동으로 사라짐)
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [app, channel, outArg] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(app ?? '') || !['production', 'preview'].includes(channel) || !outArg) {
  console.error('사용법: node scripts/build-web.mjs <앱> <production|preview> <출력폴더>');
  process.exit(1);
}
const appDir = join(root, 'apps', app);
if (!existsSync(appDir)) {
  console.error(`apps/${app} 없음`);
  process.exit(1);
}
const out = resolve(outArg);

const sha = (process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString()).trim().slice(0, 7);
const stamp = (process.env.WEB_BUILD_TIME || new Date().toISOString()).replace(/[-:T]/g, '').slice(0, 12);
const buildId = process.env.WEB_BUILD_ID || `${sha}-${stamp}`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
execFileSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out, '--clear'], {
  cwd: appDir,
  stdio: 'inherit',
  env: { ...process.env, WEB_CHANNEL: channel, WEB_BUILD_ID: buildId, NODE_ENV: 'production' },
});
writeFileSync(join(out, 'version.json'), JSON.stringify({ buildId, channel, app, builtAt: new Date().toISOString() }) + '\n');
copyFileSync(join(root, 'packages/app-core/static/sw.js'), join(out, 'sw.js'));

// 시작 화면: 빈 흰 화면 대신 앱 이름·아이콘을 바로 보여 줌 (#root 안에 넣어 두면 React 가 처음 그릴 때 교체)
const indexPath = join(out, 'index.html');
const title = (readFileSync(indexPath, 'utf8').match(/<title>([^<]*)<\/title>/)?.[1] ?? '').replace(/[<>&"]/g, '');
const splash =
  '<div id="root"><div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#F7F7F9;font-family:system-ui,sans-serif">' +
  '<div style="font-size:56px">🐾</div>' +
  `<div style="font-size:20px;font-weight:800;color:#222">${title}</div>` +
  '<div style="width:28px;height:28px;border:3px solid #FFE0B8;border-top-color:#FF8A00;border-radius:50%;animation:daro-spin .8s linear infinite"></div>' +
  '<style>@keyframes daro-spin{to{transform:rotate(360deg)}}</style></div></div>';
const html = readFileSync(indexPath, 'utf8');
if (!html.includes('<div id="root"></div>')) throw new Error('index.html 에 <div id="root"></div> 가 없어요 (시작 화면을 넣을 수 없음)');
writeFileSync(indexPath, html.replace('<div id="root"></div>', splash));
console.log(`✔ ${app} ${channel} 웹 빌드 ${buildId} → ${out}`);
