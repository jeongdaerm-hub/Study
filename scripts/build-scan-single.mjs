// supabase/functions/scan 을 파일 하나로 합침 → Supabase 대시보드 편집기에 붙여넣어 배포용
//   node scripts/build-scan-single.mjs  →  supabase/functions/scan/dashboard.ts
import { readFileSync, writeFileSync } from 'node:fs';

const order = [
  'packages/health-scan/src/types.ts',
  'packages/health-scan/src/dates.ts',
  'packages/health-scan/src/vaccines.ts',
  'packages/health-scan/src/prompt.ts',
  'packages/health-scan/src/sanitize.ts',
  'services/scan-api/src/schema.ts',
  'services/scan-api/src/rateLimit.ts',
  'services/scan-api/src/extract.ts',
  'services/scan-api/src/gemini.ts',
  'services/scan-api/src/handler.ts',
  'supabase/functions/scan/index.ts',
];
const NPM = {
  '@anthropic-ai/sdk': 'npm:@anthropic-ai/sdk@1.6.0',
  '@anthropic-ai/sdk/helpers/beta/zod': 'npm:@anthropic-ai/sdk@1.6.0/helpers/beta/zod',
  zod: 'npm:zod@4.6.7',
  '@google/genai': 'npm:@google/genai@3.8.0',
};
const external = new Map();
const IMPORT = /^import\s+(type\s+)?([\s\S]*?)\s+from\s+'([^']+)';\s*$/gm;
let body = '';
for (const f of order) {
  const src = readFileSync(f, 'utf8').replace(IMPORT, (_m, type, what, from) => {
    if (from in NPM) {
      if (!type) external.set(`${what}|${from}`, `import ${what} from '${NPM[from]}';`);
      return '';
    }
    if (from.startsWith('.') || from.startsWith('@daro/')) return '';
    throw new Error(`알 수 없는 import: ${from} (${f})`);
  });
  body += `\n// ───── ${f} ─────\n${src}`;
}
const out = `// 자동 생성 파일 (scripts/build-scan-single.mjs) — 직접 고치지 말 것
// Supabase 대시보드 → Edge Functions → 함수 이름 scan → 이 파일 전체를 붙여넣기
${[...external.values()].join('\n')}
${body}`;
writeFileSync('supabase/functions/scan/dashboard.ts', out);
console.log(`dashboard.ts ${out.split('\n').length}줄`);
