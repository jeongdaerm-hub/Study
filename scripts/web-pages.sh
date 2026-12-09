#!/usr/bin/env bash
# web-pages 브랜치(웹 사이트 파일 보관함) 관리 — 버전별 형상관리
#
#   put-preview <앱> <빌드폴더> <빌드번호>   배포 전 올리기 + 승인 대기본 보관 (+ .meta.json: 커밋·변경 내용)
#   promote     <앱> ""        <빌드번호>   승인된 빌드를 새 공식 버전 rN 으로 지정 + 보관
#   rollback    <앱> ""        <rN|빈값>    보관된 공식 버전으로 되돌리기 (빈값 = 바로 전 버전)
#   publish     <앱> ""        ""          변경 없이 지금 상태 그대로 다시 게시 (복구용)
#
# 브랜치 구조
#   <앱>/                 공식 (모든 사용자)
#   <앱>/preview/         배포 전 (관리자 확인용)
#   <앱>/releases.json    공개 버전 기록 (앱 '버전 기록' 화면에 표시)
#   _staged/<앱>/         승인 대기 빌드 (공개 안 함)
#   _releases/<앱>/rN/    공식 버전 보관본 (최근 30개, 공개 안 함)
# 결과: $RUNNER_TEMP/site-public (공개할 파일만) → upload-pages-artifact
set -euo pipefail

OP=${1:?}; APP=${2:?}; OUT=${3:-}; ARG=${4:-}
[[ "$APP" =~ ^[a-z0-9-]+$ ]] || { echo "앱 이름이 이상해요: $APP"; exit 1; }
BRANCH=${SITE_BRANCH:-web-pages}
TMP=${RUNNER_TEMP:-$(mktemp -d)}
SITE="$TMP/site"
PUBLIC="$TMP/site-public"
KEEP=30
HERE=$(cd "$(dirname "$0")" && pwd)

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

official_files() { find "$SITE/$APP" -mindepth 1 -maxdepth 1 ! -name preview ! -name releases.json 2>/dev/null || true; }
clear_official() { while IFS= read -r f; do [[ -n "$f" ]] && rm -rf "$f"; done < <(official_files); }
LOG="$SITE/$APP/releases.json"

case "$OP" in
  put-preview)
    [[ -d "$OUT/preview" && -d "$OUT/staged" ]] || { echo "빌드 폴더 없음"; exit 1; }
    rm -rf "$SITE/$APP/preview" "$SITE/_staged/$APP"
    mkdir -p "$SITE/$APP" "$SITE/_staged"
    cp -R "$OUT/preview" "$SITE/$APP/preview"
    cp -R "$OUT/staged" "$SITE/_staged/$APP"
    # 커밋·변경 내용 (빌드 폴더의 meta.json 을 그대로 보관)
    [[ -f "$OUT/meta.json" ]] && cp "$OUT/meta.json" "$SITE/_staged/$APP/.meta.json"
    echo "$ARG" > "$SITE/_staged/$APP/.build"
    MSG="$ARG"
    ;;
  promote)
    [[ -f "$SITE/_staged/$APP/.build" ]] || { echo "승인 대기 중인 빌드가 없어요"; exit 1; }
    STAGED=$(cat "$SITE/_staged/$APP/.build")
    [[ "$STAGED" == "$ARG" ]] || { echo "승인한 빌드($ARG)와 대기 중 빌드($STAGED)가 달라요. 더 새 배포 전 버전이 올라왔으니 그걸 승인해 주세요."; exit 1; }
    N=$(python3 "$HERE/web-releases.py" next "$LOG")
    mkdir -p "$SITE/_releases/$APP"
    rm -rf "$SITE/_releases/$APP/r$N"
    cp -R "$SITE/_staged/$APP" "$SITE/_releases/$APP/r$N"
    python3 "$HERE/web-releases.py" add "$LOG" "$N" "$SITE/_staged/$APP/.meta.json" "$STAGED"
    rm -f "$SITE/_releases/$APP/r$N/.build" "$SITE/_releases/$APP/r$N/.meta.json"
    clear_official
    cp -R "$SITE/_releases/$APP/r$N/." "$SITE/$APP/"
    rm -rf "$SITE/_staged/$APP"
    # 오래된 보관본 정리 (기록은 남김)
    for old in $(python3 "$HERE/web-releases.py" prune "$LOG" "$KEEP"); do rm -rf "$SITE/_releases/$APP/$old"; done
    python3 "$HERE/web-releases.py" mark-archived "$LOG" "$SITE/_releases/$APP"
    MSG="r$N ($STAGED)"
    ;;
  rollback)
    TARGET=$(python3 "$HERE/web-releases.py" target "$LOG" "$ARG")
    [[ -d "$SITE/_releases/$APP/$TARGET" ]] || { echo "$TARGET 보관본이 없어요 (최근 $KEEP 개만 보관)"; exit 1; }
    clear_official
    cp -R "$SITE/_releases/$APP/$TARGET/." "$SITE/$APP/"
    python3 "$HERE/web-releases.py" set-current "$LOG" "$TARGET"
    MSG="→ $TARGET"
    ;;
  publish)
    # 변경 없이 공개 파일만 다시 만듦
    MSG="publish"
    ;;
  *) echo "모르는 작업: $OP"; exit 1 ;;
esac

git -C "$SITE" add -A
if ! git -C "$SITE" diff --cached --quiet; then
  git -C "$SITE" -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" \
    commit -qm "web: $OP $APP $MSG"
  [[ "${NO_PUSH:-}" == 1 ]] || git -C "$SITE" push -q origin "$BRANCH"
fi

mkdir -p "$PUBLIC"
( cd "$SITE" && tar --exclude=.git --exclude=_staged --exclude=_releases -cf - . ) | ( cd "$PUBLIC" && tar -xf - )
echo "✔ $OP $APP $MSG"
