#!/usr/bin/env python3
"""공식 버전 기록(releases.json) 관리 — web-pages.sh 에서 사용

releases.json (공개):
  {"current": "r3", "releases": [{"n": 3, "build": "...", "commit": "...", "tree": "...",
     "notes": "변경 내용", "at": "2026-12-07T01:00:00Z", "archived": true}, ...],
   "events": [{"type": "release"|"rollback", "to": "r3", "at": "..."}]}
"""
import json, os, sys, datetime

def load(path):
    try:
        with open(path) as f:
            d = json.load(f)
    except (FileNotFoundError, ValueError):
        d = {}
    d.setdefault("current", None)
    d.setdefault("releases", [])
    d.setdefault("events", [])
    return d

def save(path, d):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    d["events"] = d["events"][-200:]
    with open(path, "w") as f:
        json.dump(d, f, ensure_ascii=False, indent=1)
        f.write("\n")

def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

cmd, path = sys.argv[1], sys.argv[2]
d = load(path)

if cmd == "next":
    print(max([r["n"] for r in d["releases"]], default=0) + 1)
elif cmd == "add":
    n, meta_path, build = int(sys.argv[3]), sys.argv[4], sys.argv[5]
    try:
        with open(meta_path) as f:
            meta = json.load(f)
    except (FileNotFoundError, ValueError):
        meta = {}
    notes = str(meta.get("notes", ""))[:200]
    tests = [str(t)[:120] for t in meta.get("tests", []) if isinstance(t, str)][:15] if isinstance(meta.get("tests"), list) else []
    d["releases"].append({"n": n, "build": build, "commit": str(meta.get("commit", ""))[:40],
                          "tree": str(meta.get("tree", ""))[:40], "notes": notes, "tests": tests, "at": now(), "archived": True})
    d["current"] = f"r{n}"
    d["events"].append({"type": "release", "to": f"r{n}", "at": now()})
    save(path, d)
elif cmd == "prune":
    keep = int(sys.argv[3])
    kept = sorted([r["n"] for r in d["releases"]], reverse=True)[:keep]
    cur = d["current"]
    for r in d["releases"]:
        if r["n"] not in kept and f"r{r['n']}" != cur:
            print(f"r{r['n']}")
elif cmd == "mark-archived":
    root = sys.argv[3]
    for r in d["releases"]:
        r["archived"] = os.path.isdir(os.path.join(root, f"r{r['n']}"))
    save(path, d)
elif cmd == "target":
    want = sys.argv[3].strip()
    if want:
        if not want.startswith("r") or not want[1:].isdigit():
            sys.exit(f"버전은 r3 처럼 적어 주세요 ({want})")
        print(want)
    else:
        # 빈값 = 지금 공식 바로 전 번호
        cur = int((d["current"] or "r0")[1:])
        prev = sorted([r["n"] for r in d["releases"] if r["n"] < cur and r.get("archived")], reverse=True)
        if not prev:
            sys.exit("되돌릴 이전 버전이 없어요")
        print(f"r{prev[0]}")
elif cmd == "set-current":
    to = sys.argv[3]
    d["current"] = to
    d["events"].append({"type": "rollback", "to": to, "at": now()})
    save(path, d)
elif cmd == "current-tree":
    cur = d["current"]
    r = next((r for r in d["releases"] if f"r{r['n']}" == cur), None)
    print(r["tree"] if r else "")
else:
    sys.exit(f"모르는 명령: {cmd}")
