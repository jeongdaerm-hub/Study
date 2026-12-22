# 가족 공유 DB 백업과 복원

Supabase 무료 요금제는 자동 백업이 없어서, GitHub Actions 가 매주 DB 를 내보내 암호화해 보관한다.

| 항목 | 내용 |
|---|---|
| 무엇을 | `public` 스키마 전체 (가족·멤버·초대·기록 items·사진 인식 사용량) 구조 + 데이터 |
| 빠지는 것 | 로그인 계정(auth), 가족 사진 파일(Storage). 사진은 각 폰과 앱 백업 파일에 있음 |
| 언제 | 매주 일요일 03:20 KST, 그리고 필요할 때 수동 실행 |
| 어디에 | Actions → DB Backup 실행 결과물(artifact), 90일 보관 (공개 저장소라 AES-256 으로 암호화) |
| 운영 DB 영향 | 읽기만 함 (`pg_dump`) |
| 워크플로 | `.github/workflows/db-backup.yml` |

## 처음 한 번 설정 (대표)

| 순서 | 할 일 |
|---|---|
| 1 | Supabase 대시보드 → 프로젝트 `daro` → 위쪽 **Connect** → **Session pooler** 의 URI 복사 (`postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`) |
| 2 | `[YOUR-PASSWORD]` 자리에 DB 비밀번호를 넣음. 모르면 Database → Settings → Reset database password (앱은 이 비밀번호를 쓰지 않음) |
| 3 | GitHub 저장소 → Settings → Secrets and variables → Actions → **New repository secret** → 이름 `SUPABASE_DB_URL`, 값 = 2의 주소 |
| 4 | 같은 곳에 `BACKUP_PASSPHRASE` 추가: 20자 이상 아무 문장. **비밀번호 관리자에도 저장** (잃으면 백업을 열 수 없음) |
| 5 | Actions → **DB Backup** → **Run workflow** → 초록 체크와 결과물 `daro-db-…` 이 생기면 완료 |

> 직접 연결 주소(db.<ref>.supabase.co)는 IPv6 전용이라 GitHub 실행기에서 안 열린다. 반드시 Session pooler 주소를 쓴다.

## 복원 (07 인프라·운영 담당, 운영 DB 반영은 대표 승인 후)

1. Actions → DB Backup → 원하는 날짜 실행 → 결과물 `daro-db-…` 내려받아 압축 풀기
2. 복호화: `gpg -d daro-public-YYYYMMDD-HHMM.dump.gpg > daro.dump` (BACKUP_PASSPHRASE 입력)
3. **먼저 빈 시험용 DB 에서 열어 확인**: `docker run -d --name restore-test -e POSTGRES_PASSWORD=test -p 5433:5432 postgres:17` 후 `pg_restore --no-owner --dbname "postgresql://postgres:test@localhost:5433/postgres" daro.dump`
   - auth 스키마가 없어 일부 외래키 오류가 날 수 있음 → 시험용이므로 무시하고 표 내용만 확인
4. 필요한 행만 골라 운영에 되살리기 (예: 실수로 지운 기록). 어떤 행을 어떻게 넣을지 SQL 을 먼저 보고 대표 승인을 받은 뒤 실행
5. 복원 뒤 앱에서 해당 가족 기록이 다시 보이는지, 중복이 없는지 확인 (지침 07: 백업 생성과 복원 검증은 따로 기록)

## 점검 기준

- 매주 실행이 초록이면 '백업 생성' 통과. '복원 검증'은 분기마다 위 1~3 을 실제로 해 보고 기록
- 실행이 실패하면 GitHub 알림 메일이 옴. 비밀값이 비었거나 DB 비밀번호가 바뀐 경우가 대부분
