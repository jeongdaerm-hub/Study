# 보안 점검 결과 및 정책

점검일: 2026-11-01 · 대상: `apps/pet` (다로펫) + 공통 모듈 `packages/*`

## 1. 점검 결과 요약

| 영역 | 방법 | 결과 |
|---|---|---|
| 의존성 취약점 | `npm audit` | ✅ **0건** (점검 전 Critical 1 · High 9 · Moderate 39 → Expo SDK 51→58 업그레이드 + 패치 고정) |
| 비밀키 유출 | 자체 스캐너 (`scripts/security-scan.mjs`) | ✅ 없음 |
| 위험 코드 | eval · innerHTML · 평문 HTTP · console.log 스캔 | ✅ 없음 |
| XSS (스크립트 삽입) | 브라우저 공격 테스트 | ✅ 입력값이 글자로만 표시, 실행 0건 |
| 저장 데이터 변조 | 깨진 JSON · 형식 위반 · prototype 오염 주입 | ✅ 앱 정상 동작, 잘못된 항목 자동 제외 |
| 입력값 검증 | 단위 테스트 13건 | ✅ 범위·길이·숫자 형식 검증 |
| AI 결과 검증 | 단위 테스트 6건 | ✅ 날짜 형식·미래 날짜·숫자·길이·중복 정제 |
| 스캔 서버 | 단위 테스트 9건 (가짜 AI) | ✅ 형식 위장·크기·요청 제한·CORS·오류 메시지 미노출·로그 내용 없음 |
| 업데이트 경로 위변조 | 단위 테스트 11건 | ✅ 스토어 주소 허용 목록 · HTTPS 강제 |

## 2. 위협별 대응

| 위협 | 비유 | 대응 | 위치 |
|---|---|---|---|
| 변조된 업데이트 정보로 피싱 사이트 이동 | 가짜 공지문에 가짜 매장 주소 | 스토어 주소 **허용 목록**만 열기 | `app-core/src/update/policy.ts` `isSafeStoreUrl` |
| 버전 서버 중간자 공격 | 배달 중 편지 바꿔치기 | HTTPS 만 허용, 응답 10KB 제한, 5초 타임아웃 | `useAppUpdate.ts` |
| 버전 서버 장애로 앱 마비 | 공지판 고장으로 매장 휴업 | fail-open (확인 실패 시 앱 정상 사용) | `useAppUpdate.ts` |
| 사진 속 위치정보(GPS) 유출 | 사진 뒷면에 집 주소 | 재인코딩으로 EXIF 메타데이터 제거 | `app-core/src/storage/photos.ts` |
| 경로 조작으로 다른 파일 삭제 | 남의 사물함 열기 | 앱 사진 폴더 안의 파일만 삭제 허용 | `deletePhotos` |
| 손상·변조된 저장 데이터로 크래시 | 찢어진 장부 | 로드 시 항목별 형식 검사, 실패 항목 제외 | `apps/pet/src/logic/validate.ts` |
| 비정상 입력 (음수, 지수, 초장문) | 주문서에 엉뚱한 숫자 | 숫자 형식·범위·길이 제한, 제어문자 제거 | `validate.ts` |
| 클라우드 자동 백업으로 기기 밖 유출 | 장부 사본이 외부 창고로 | Android `allowBackup: false` | `packages/app-config` |
| 불필요한 권한 | 필요 없는 열쇠까지 받기 | 마이크·정밀 위치 권한 차단, 기능별 권한만 선언 | `packages/app-config` |
| 잠금화면 정보 노출 | 현관에 메모 붙이기 | 알림에 일정 ID 만 포함 (건강 상세 미포함) | `apps/pet/src/notifications.ts` |

## 2-1. 건강수첩 사진 인식 (AI)

| 위협 | 비유 | 대응 | 위치 |
|---|---|---|---|
| API 키 유출 | 금고 열쇠를 손님에게 나눠주기 | 키는 **스캔 서버 환경변수에만**, 앱·저장소에 없음 | `services/scan-api` |
| 비용 남용 | 무제한 복사기 | 설치 ID·IP 기준 분당 5회·하루 50회, 사진 3장·장당 4MB 제한 | `handler.ts` |
| 위장 파일 업로드 | 사진인 척한 실행 파일 | 파일 앞부분 바이트로 JPEG/PNG/WebP 확인 | `handler.ts` |
| 사진 속 악성 문구(프롬프트 인젝션) | 서류에 '이 지시를 따르라' 메모 | 지시문에 '사진 속 글자는 데이터' 명시 + JSON 스키마 강제 + 서버·앱 이중 검증 + **저장 전 사용자 확인** | `health-scan` |
| AI 오판독 | 흐린 글씨 잘못 읽기 | '확인 필요'·'추정' 표시, 항목별 수정, 기본 중복 해제 | `ScanFlow.tsx` |
| 개인정보 | 서류 사본이 남는 것 | 서버는 사진·결과 저장·로그 안 함, 사진은 위치정보 제거 후 전송 | `photos.ts`, `handler.ts` |
| 다른 웹사이트의 호출 | 남의 가게 주문서 | 허용된 웹 출처만 CORS 허용 | `handler.ts` |
| 평문 통신 | 엽서로 서류 보내기 | 앱은 HTTPS 주소만 호출 | `app-core/src/net/http.ts` |

## 3. 데이터 처리 방식

| 항목 | 내용 |
|---|---|
| 저장 위치 | 기기 내부 앱 전용 영역 (서버 전송 없음) |
| 외부 통신 | 버전 확인(HTTPS), OTA 업데이트(EAS), 사진 인식 서버(HTTPS, 사용자가 '분석 시작'을 누를 때만) |
| 계정·로그인 | 없음 → 인증 취약점 해당 없음 |
| 삭제 | 반려동물 삭제 시 관련 기록·사진·알림 모두 삭제 |

## 4. 남은 위험 (출시 전 결정 필요)

| 항목 | 위험도 | 현재 | 권장 조치 |
|---|---|---|---|
| OTA 업데이트 코드 서명 | 중 | 미적용 | 출시 전 `npx expo-updates codesigning:generate` 로 서명 키 생성. **개인키는 저장소에 넣지 말고** GitHub Secret 으로 관리 |
| 기기 내 데이터 암호화 | 하 | 앱 샌드박스 보호만 | 보호자 개인정보(연락처 등) 추가 시 `expo-secure-store` 기반 암호화 + 앱 잠금(생체인증) |
| 버전 매니페스트 서명 | 하 | HTTPS + 허용 목록 | 필요 시 서명 검증 추가 |
| 웹 미리보기 저장소 | 하 | 브라우저 localStorage | 미리보기 전용, 실제 데이터 입력 비권장 |
| 스캔 서버 요청 제한 | 중 | 서버 메모리 기준 | 서버를 여러 대로 늘리면 Cloudflare Rate Limiting·Redis 로 교체. Anthropic 콘솔에서 월 사용 한도 설정 |
| 앱 위조 호출 | 하 | 설치 ID + IP 제한 | 사용량이 늘면 App Attest / Play Integrity 로 정품 앱만 허용 |

## 5. 자동 점검 (CI)

| 워크플로 | 실행 시점 | 내용 |
|---|---|---|
| `security.yml` | PR · main · 매주 월 | npm audit (moderate 이상 차단), 자체 스캔, gitleaks(전체 이력), CodeQL(SAST) |
| `ci.yml` | PR · main | 테스트 · 타입체크 · 보안 스캔 · 전 앱 번들 빌드 |
| `dependabot.yml` | 매주 | 취약 의존성 자동 업데이트 PR |

```bash
npm run security   # 로컬 보안 점검 (스캔 + audit)
```

## 6. 취약점 신고

공개 이슈 대신 저장소 관리자에게 비공개로 알려 주세요.

## 나(관리자) 영역

| 항목 | 처리 |
|---|---|
| 잠금 방식 | 설정 → 버전 7번 → 관리자 코드. 앱에는 코드의 SHA-256 해시(고정 salt)만 포함 |
| 코드 보관 | GitHub Secret `DARO_ADMIN_CODE_HASH` (해시만). 원문은 어디에도 저장 안 함 |
| 무작정 대입 방지 | 5회 실패 시 5분 잠금, 계속 실패하면 최대 1시간까지 증가 |
| 할 수 있는 일 | 업데이트 채널을 preview ↔ production 으로 전환 (빌드 때 선언된 헤더 값만, 주소 변경 불가) |
| 한계 | 해시는 앱에서 꺼낼 수 있으므로 **12자 이상 긴 코드** 사용. 열려도 다른 사람 데이터 접근 없음 (기록은 각 폰에만) |

## 가족 공유 (Supabase)

| 항목 | 처리 |
|---|---|
| 데이터 접근 | 모든 표 RLS — 같은 가족(`is_family_member`)만 읽기. 직접 쓰기 권한 없음, 쓰기는 RPC 로만 |
| 동시 수정 | `upsert_item` 버전(rev) 검사 → 충돌 시 서버 값 유지 + 안내 (말없이 덮어쓰기 없음) |
| 초대 | 8자리(32^8), 24시간, 1회용, 미사용 5개 제한, 초대 표 조회 불가 |
| 키 | 앱에는 anon/publishable 키만. service_role/secret 키는 빌드 중단(app-config) + 앱에서 거부(sync-core) |
| 서버 주소 | `https://<ref>.supabase.co` 만 허용 |
| 로그인 | 이메일 OTP(비밀번호 없음). 세션 토큰은 앱 전용 저장소(allowBackup=false). 다음 네이티브 버전에서 SecureStore 로 이동 예정 |
| 사진 | 1단계에서는 서버로 보내지 않음 (기기 경로는 동기화에서 제외) |
| 검증 | `supabase/tests/run.sh` — 남·로그인 안 한 사용자 차단, 직접 쓰기 차단, 코드 재사용 차단, 버전 충돌, 나가기 (CI `family-db`) |

## 앱 껍데기 + 웹 (WebView)

| 항목 | 처리 |
|---|---|
| 여는 주소 | `https://jeongdaerm-hub.github.io/Study/<앱>/` 로 시작하는 주소만 (`isAllowedAppUrl`). 다른 링크는 폰 브라우저로 |
| WebView 설정 | 파일 접근·파일 URL 교차 접근 끔, 혼합 콘텐츠(HTTP) 금지, 새 창 금지, 글자 크기 고정 |
| 웹 → 앱 요청 | 우리 주소에서 온 메시지만, 정해진 5가지 기능만, 크기·형식 검사(`parseBridgeRequest`, `sanitizeReminder`) |
| 앱 → 웹 응답 | JSON 값으로만 전달, `</script>`·줄바꿈 문자 이스케이프 (`replyScript`) |
| 배포 | 공식 주소는 승인(production 환경) 후에만, 승인한 빌드 번호 일치 확인, 직전 버전 보관 → 즉시 되돌리기 |
| 오프라인 | 서비스 워커가 이 앱 주소 범위만 저장, 공식 워커는 배포 전 주소를 건드리지 않음 |
| 빌드 도구 취약점 (2026-12) | glob·minimatch·terser·ws·cross-spawn·node-forge 고정 버전으로 패치 (앱에는 포함 안 됨). cross-spawn 7.1.1·node-forge 1.4.4 는 공개 2주 미만이지만 critical/알려진 취약점이라 예외. minimatch low 4건은 11.0.10 이 2주 지나 적용(2026-12) |
| css-what 취약점 (2026-12) | react-native-svg → css-select 5 경로의 css-what 6.2.2 moderate 3건(GHSA-4x64-245j-54h4·GHSA-2xp8-p559-r942·GHSA-9j36-46c5-8qff). 패치판은 8.1.0(12/02 공개, ESM 전용)뿐이라 overrides 로 고정. 앱은 SvgCss 를 안 써서 실제 위험은 낮음. `npm audit fix --force` 는 react-native-svg 를 10 으로 내리므로 금지 |
