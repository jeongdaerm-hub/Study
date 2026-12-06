#!/usr/bin/env node
/**
 * 웹 앱 빌드 (GitHub Pages 용)
 *   node scripts/build-web.mjs <앱> <production|preview> <출력폴더>
 *
 *  - 주소 기준 경로(baseUrl): 공식 /Study/<앱>, 배포 전 /Study/<앱>/preview
 *  - version.json: 새 버전 확인용 (앱이 켜질 때 비교 → '업데이트 중 N%')
 *  - sw.js: 오프라인 지원
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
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
console.log(`✔ ${app} ${channel} 웹 빌드 ${buildId} → ${out}`);
