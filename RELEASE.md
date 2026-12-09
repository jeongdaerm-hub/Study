# 배포 가이드: 앱 껍데기 + 웹 (재설치 없는 업데이트)

## 1. 구조 한눈에

| 부분 | 무엇 | 어디에 | 얼마나 자주 바뀜 |
|---|---|---|---|
| **앱 껍데기** (APK) | 웹 화면을 여는 창 + 폰 기능(알림) 연결 | 폰에 설치 ([다운로드](https://github.com/jeongdaerm-hub/Study/releases/tag/pet-android)) | 거의 안 바뀜 → **설치 한 번** |
| **웹 앱** (실제 화면·기능) | 다로펫 화면 전부 | GitHub Pages (무료 웹 호스팅) | 수정할 때마다 → **앱을 켜면 자동 반영** |
| **가족 공유 DB** | 가족이 함께 보는 기록 | Supabase (오픈소스 PostgreSQL) | — ([docs/family-sharing.md](docs/family-sharing.md)) |

| 주소 | 누가 봄 |
|---|---|
| `https://jeongdaerm-hub.github.io/Study/pet/` | 모든 사용자 (공식) |
| `https://jeongdaerm-hub.github.io/Study/pet/preview/` | 나(관리자) — 배포 전 확인 |

## 2. 배포 흐름 (수정 → 내가 먼저 확인 → OK → 공식 버전)

| 단계 | 누가 | 어디서 | 사용자 영향 |
|---|---|---|---|
| ① 수정 요청 | 나 | Claude 에게 말하기 | 없음 |
| ② 수정·올리기 | Claude | 작업 브랜치(`claude/…`)에 push | 없음 |
| ③ 배포 전 버전 자동 반영 | 자동 | Actions → **Web Deploy** (끝나면 실제로 열리는지 자동 확인) | 없음 |
| ④ 내 폰에서 확인 | 나 | 다로펫 → ⚙️ 설정 → 나(관리자) → **🧪 배포 전 버전 확인하기** (보라 띠) | 없음 |
| ⑤ OK (승인) | 나 | Web Deploy 실행 화면 → **Review deployments → production → Approve** | — |
| ⑥ 새 공식 버전 **rN** | 자동 | ③에서 확인한 **바로 그 빌드**에 번호(r1, r2…)를 붙여 공식 지정 + 보관 | 다음에 켤 때 **'업데이트 중 N%' → 새 버전** |
| ⑦ (나중에) PR Merge | 나 | 코드 기록을 main 에 정리 | 없음 (이미 나간 코드는 다시 올리지 않음) |

## 2-1. 형상관리 (버전 기록·되돌리기)

| 항목 | 내용 |
|---|---|
| 버전 번호 | 공식으로 지정될 때마다 **r1, r2, r3…** |
| 기록 | 번호·날짜·변경 내용·커밋·빌드 번호 → `https://…/Study/pet/releases.json`, 앱: 나(관리자) → **공식 버전 기록** |
| 보관 | 최근 **30개** 공식 버전 파일을 그대로 보관 (`web-pages` 브랜치 `_releases/`) |
| 되돌리기 | Actions → Web Deploy → Run workflow → action **rollback**, version **r2** (비우면 바로 전 버전) → 승인 → 사용자는 다음에 켤 때 그 버전 |
| 코드 기록 | 모든 변경은 git 커밋 + PR 로 남음. 각 공식 버전에 커밋 번호가 기록돼 어떤 코드인지 추적 가능 |

## 3. 처음 한 번 설정

| 순서 | 위치 | 할 일 |
|---|---|---|
| 1 | Settings → General → **Default branch** | `main` |
| 2 | Settings → **Pages** → Source | **GitHub Actions** |
| 3 | Settings → Environments → **github-pages** → Deployment branches and tags | **Add deployment branch or tag rule** → `claude/*` 추가 (작업 브랜치에서 배포 전 버전 올리기 허용) |
| 4 | Settings → Environments → **production** | Required reviewers = 나 |
| 5 | Settings → Secrets → Actions | `DARO_ADMIN_CODE_HASH` |

## 4. 인앱 업데이트 동작

| 상황 | 화면 |
|---|---|
| 앱을 켰는데 새 버전이 있음 | **새 버전으로 업데이트 중 N%** → 자동으로 새 버전 실행 |
| 쓰는 도중 새 버전이 나옴 | 화면을 막지 않고 배너 → [지금 적용] 또는 다음에 켤 때 |
| 인터넷이 없음 | 지난번 받아 둔 버전으로 그대로 열림 (오프라인 지원) |
| 껍데기 앱 자체가 새로 나옴 (드묾) | [업데이트] 배너 → 다운로드 페이지 |

## 5. 언제 앱을 다시 설치해야 하나

| 바뀐 것 | 재설치 |
|---|---|
| 화면·문구·기능·계산 (거의 전부) | ❌ 웹 배포로 끝 |
| 폰 기능 연결(알림 방식, 새 권한), 앱 아이콘·이름 | ⭕ 새 APK (안드로이드·iOS 모두 홈 화면 아이콘은 설치 파일 안에만 있어 업데이트로 못 바꿈) |

### 새 APK 내보내기 (아이콘 등)

| 단계 | 내용 |
|---|---|
| ① 작업 중 | PR 마다 Android Test APK 가 **확인용 페이지**([pet-android-pr](https://github.com/jeongdaerm-hub/Study/releases/tag/pet-android-pr))에만 올림 → 나만 먼저 설치해서 확인 |
| ② 버전·안내 | `apps/pet/app.config.js` 의 version 을 올리고 `npm run release:manifest -- pet <버전> --note "..."` |
| ③ 승인(합치기) | main 빌드가 **공식 다운로드 페이지**([pet-android](https://github.com/jeongdaerm-hub/Study/releases/tag/pet-android))를 새 APK 로 바꿈 |
| ④ 사용자 | 앱을 켜면 상단에 **[업데이트] 배너** → 누르면 다운로드 페이지 → APK 설치(기존 앱 위에, 기록 그대로) |

## 6. 안전장치

| 위험 | 막는 방법 |
|---|---|
| 확인 안 한 버전이 나감 | 공식 배포는 **승인 필수**, 승인한 빌드 번호와 대기 빌드가 다르면 중단 |
| 잘못 배포 | rollback 으로 원하는 공식 버전(r번호)으로, 승인 필요 |
| 껍데기가 엉뚱한 사이트 열기 | 우리 앱 주소(`/Study/pet/`)만 열고, 다른 링크는 폰 브라우저로 |
| 웹이 폰 기능 악용 | 정해진 기능(알림 예약·취소, 앱 정보)만, 내용 검사 후 처리 |
| 배포 전 주소를 남이 봄 | 볼 수는 있지만 관리자 기능은 코드 필요, 기록은 각자 폰(또는 가족)만 |

## 부록: 껍데기 앱 OTA (거의 안 씀)

껍데기 자체의 작은 수정은 예전처럼 Actions → **Release** (EAS Update) 로도 보낼 수 있어요. 필요: `EXPO_TOKEN`, `EAS_PROJECT_ID_PET`.

## 수정 사항 · 테스트할 것 (커밋에 적기)

커밋 메시지 끝에 아래 줄을 넣으면, 배포 전 버전의 관리자 화면과 GitHub 승인 화면에 그대로 보여요.

```
Release-Note: 사진으로 접종·몸무게 불러오기        ← 첫 줄: 간단한 수정 사항
Test: 건강수첩 → 사진으로 불러오기 → 촬영 버튼이 보인다   ← 테스트할 것 (여러 줄 가능)
Test: 몸무게가 적힌 서류 → 체중 탭에 저장된다
```

| 단계 | 어디서 | 할 일 |
|---|---|---|
| 1 | 폰: 설정 → 나(관리자) | 🧪 배포 전 버전 확인하기 |
| 2 | 같은 화면 '배포 전 버전' 카드 | 📝 수정 사항 읽고, 테스트할 것 하나씩 체크 |
| 3 | 같은 카드 | **✅ 이 버전으로 확정하기** → GitHub 페이지에서 Approve |
| 4 | 자동 | 새 공식 버전(rN) 지정 · 사용자 앱 '업데이트 중 N%' |

수동 실행(Run workflow)할 때는 `notes`, `tests`(`;` 로 구분) 칸에 직접 적어도 돼요.
