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

## 2. 배포 흐름

| 단계 | 누가 | 어디서 | 사용자 영향 |
|---|---|---|---|
| ① 코드 합치기 | 나 | PR → **Merge** | 없음 |
| ② 배포 전 버전 올림 | 자동 | Actions → **Web Deploy** | 없음 |
| ③ 내 폰에서 확인 | 나 | 다로펫 → ⚙️ 설정 → 나(관리자) → **🧪 배포 전 버전 확인하기** (맨 위 보라 띠) | 없음 |
| ④ 승인 | 나 | Web Deploy 실행 화면 → **Review deployments → production → Approve** | — |
| ⑤ 공식 배포 | 자동 | ②에서 확인한 **바로 그 빌드**를 공식 주소로 | 다음에 앱을 켤 때 **'업데이트 중 N%' → 새 버전** |
| ⑥ (문제 시) 되돌리기 | 나 | Actions → Web Deploy → Run workflow → action **rollback** | 다음에 켤 때 직전 버전 |

- 새로 합치면 이전의 '승인 대기'는 자동 취소 → 항상 최신 것만 승인
- 확인 끝나면 앱에서 **✅ 공식 버전으로 돌아가기**

## 3. 처음 한 번 설정

| 순서 | 위치 | 할 일 |
|---|---|---|
| 1 | Settings → General → **Default branch** | `main` 으로 변경 (웹 배포는 main 기준) |
| 2 | Settings → **Pages** → Build and deployment → Source | **GitHub Actions** 선택 |
| 3 | Settings → Environments → **production** | Required reviewers = 나 (이미 했으면 그대로) |
| 4 | Settings → Secrets → Actions | `DARO_ADMIN_CODE_HASH` (관리자 코드 지문, 이미 했으면 그대로) |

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
| 폰 기능 연결(알림 방식, 새 권한), 앱 아이콘·이름 | ⭕ 새 APK (Android Test APK 가 자동 빌드 → 다운로드 페이지 갱신) |

## 6. 안전장치

| 위험 | 막는 방법 |
|---|---|
| 확인 안 한 버전이 나감 | 공식 배포는 **승인 필수**, 승인한 빌드 번호와 대기 빌드가 다르면 중단 |
| 잘못 배포 | rollback 한 번으로 직전 버전 (한 번 더 하면 원래대로) |
| 껍데기가 엉뚱한 사이트 열기 | 우리 앱 주소(`/Study/pet/`)만 열고, 다른 링크는 폰 브라우저로 |
| 웹이 폰 기능 악용 | 정해진 기능(알림 예약·취소, 앱 정보)만, 내용 검사 후 처리 |
| 배포 전 주소를 남이 봄 | 볼 수는 있지만 관리자 기능은 코드 필요, 기록은 각자 폰(또는 가족)만 |

## 부록: 껍데기 앱 OTA (거의 안 씀)

껍데기 자체의 작은 수정은 예전처럼 Actions → **Release** (EAS Update) 로도 보낼 수 있어요. 필요: `EXPO_TOKEN`, `EAS_PROJECT_ID_PET`.
