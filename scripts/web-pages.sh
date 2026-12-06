#!/usr/bin/env bash
# web-pages 브랜치(웹 사이트 파일 보관함) 관리
#   put-preview <앱> <빌드폴더> <빌드번호>  배포 전 버전 올리기 + 승인 대기본 보관
#   promote     <앱> ""        <빌드번호>  승인된 빌드를 공식으로 (직전 공식은 _previous 로)
#   rollback    <앱> ""        ""         직전 공식 버전으로 되돌리기 (한 번 더 하면 원래대로)
#
# 브랜치 구조
#   <앱>/                공식 (모든 사용자)
#   <앱>/preview/        배포 전 (관리자 확인용)
#   _staged/<앱>/        승인 대기 중인 공식용 빌드 (공개 안 함)
#   _previous/<앱>/      직전 공식 버전 (되돌리기용, 공개 안 함)
# 결과: $RUNNER_TEMP/site-public (공개할 파일만) → upload-pages-artifact
set -euo pipefail

OP=${1:?}; APP=${2:?}; OUT=${3:-}; BUILD=${4:-}
[[ "$APP" =~ ^[a-z0-9-]+$ ]] || { echo "앱 이름이 이상해요: $APP"; exit 1; }
BRANCH=${SITE_BRANCH:-web-pages}
TMP=${RUNNER_TEMP:-$(mktemp -d)}
SITE="$TMP/site"
PUBLIC="$TMP/site-public"

git worktree remove --force "$SITE" >/dev/null 2>&1 || true
rm -rf "$SITE" "$PUBLIC"
git worktree prune
if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
  git fetch --depth=1 origin "$BRANCH"
  git worktree add "$SITE" FETCH_HEAD
  git -C "$SITE" checkout -B "$BRANCH"
else
  git worktree add --detach "$SITE"
  git -C "$SITE" checkout --orphan "$BRANCH"
  git -C "$SITE" rm -rfq . || true
  echo "다로 웹 앱 배포 파일 (자동 관리 — 직접 고치지 마세요)" > "$SITE/README.md"
fi

official_files() { find "$SITE/$APP" -mindepth 1 -maxdepth 1 ! -name preview 2>/dev/null || true; }

case "$OP" in
  put-preview)
    [[ -d "$OUT/preview" && -d "$OUT/staged" ]] || { echo "빌드 폴더 없음"; exit 1; }
    rm -rf "$SITE/$APP/preview" "$SITE/_staged/$APP"
    mkdir -p "$SITE/$APP" "$SITE/_staged"
    cp -R "$OUT/preview" "$SITE/$APP/preview"
    cp -R "$OUT/staged" "$SITE/_staged/$APP"
    echo "$BUILD" > "$SITE/_staged/$APP/.build"
    ;;
  promote)
    [[ -f "$SITE/_staged/$APP/.build" ]] || { echo "승인 대기 중인 빌드가 없어요"; exit 1; }
    STAGED=$(cat "$SITE/_staged/$APP/.build")
    [[ "$STAGED" == "$BUILD" ]] || { echo "승인한 빌드($BUILD)와 대기 중 빌드($STAGED)가 달라요. 더 새 버전이 올라왔으니 그걸 승인해 주세요."; exit 1; }
    rm -rf "$SITE/_previous/$APP"
    mkdir -p "$SITE/_previous/$APP" "$SITE/$APP"
    while IFS= read -r f; do [[ -n "$f" ]] && mv "$f" "$SITE/_previous/$APP/"; done < <(official_files)
    rm -f "$SITE/_staged/$APP/.build"
    cp -R "$SITE/_staged/$APP/." "$SITE/$APP/"
    rm -rf "$SITE/_staged/$APP"
    ;;
  rollback)
    [[ -d "$SITE/_previous/$APP" && -n "$(ls -A "$SITE/_previous/$APP")" ]] || { echo "되돌릴 직전 버전이 없어요"; exit 1; }
    SWAP="$TMP/swap"; rm -rf "$SWAP"; mkdir -p "$SWAP"
    while IFS= read -r f; do [[ -n "$f" ]] && mv "$f" "$SWAP/"; done < <(official_files)
    cp -R "$SITE/_previous/$APP/." "$SITE/$APP/"
    rm -rf "$SITE/_previous/$APP"; mkdir -p "$SITE/_previous/$APP"
    cp -R "$SWAP/." "$SITE/_previous/$APP/"
    BUILD=$(python3 -c "import json;print(json.load(open('$SITE/$APP/version.json'))['buildId'])" 2>/dev/null || echo "?")
    ;;
  *) echo "모르는 작업: $OP"; exit 1 ;;
esac

git -C "$SITE" add -A
if ! git -C "$SITE" diff --cached --quiet; then
  git -C "$SITE" -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit -qm "web: $OP $APP $BUILD"
  [[ "${NO_PUSH:-}" == 1 ]] || git -C "$SITE" push -q origin "$BRANCH"
fi

mkdir -p "$PUBLIC"
( cd "$SITE" && tar --exclude=.git --exclude=_staged --exclude=_previous -cf - . ) | ( cd "$PUBLIC" && tar -xf - )
echo "✔ $OP $APP $BUILD"
