#!/usr/bin/env bash
# 건강수첩 사진 인식 함수(supabase/functions/scan)를 Supabase 에 배포 (Management API, 서버에서 번들)
#   SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... scripts/deploy-scan-function.sh
# AI 키는 여기서 다루지 않음 → Supabase 대시보드 Edge Functions > Secrets 에 ANTHROPIC_API_KEY 로 등록
set -euo pipefail
cd "$(dirname "$0")/.."
REF="${SUPABASE_PROJECT_REF:-kfabqiayvhxxbblqfinc}"
AUTH=()
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] && AUTH=(-H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}")

FILES=(
  supabase/functions/scan/index.ts
  supabase/functions/scan/deno.json
  services/scan-api/src/extract.ts
  services/scan-api/src/gemini.ts
  services/scan-api/src/handler.ts
  services/scan-api/src/rateLimit.ts
  services/scan-api/src/schema.ts
)
for f in packages/health-scan/src/*.ts; do FILES+=("$f"); done

ARGS=(-F 'metadata={"name":"scan","entrypoint_path":"supabase/functions/scan/index.ts","import_map_path":"supabase/functions/scan/deno.json","verify_jwt":false};type=application/json')
for f in "${FILES[@]}"; do ARGS+=(-F "file=@${f};filename=${f}"); done

curl -sS --fail-with-body -X POST "${AUTH[@]}" "${ARGS[@]}" \
  "https://api.supabase.com/v1/projects/${REF}/functions/deploy?slug=scan"
echo
echo "확인: curl https://${REF}.supabase.co/functions/v1/scan/health"
