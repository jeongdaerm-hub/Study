# 가족 공유 DB 백업과 복원

Supabase 무료 요금제는 자동 백업이 없어서 두 겹으로 둔다. 기본은 DB 안 주간 스냅숏이고, 비밀값을 넣으면 GitHub 외부 백업이 더해진다.

| 구분 | ① DB 안 주간 스냅숏 (기본) | ② GitHub 외부 백업 (선택) |
|---|---|---|
| 무엇을 | public 표 5개(가족·멤버·초대·기록 items·사진 인식 사용량)를 JSON 으로 | public 스키마 전체 `pg_dump`, AES-256 암호화 |
| 언제 | 매주 일 03:20 KST (pg_cron `daro-weekly-snapshot`) | 매주 일 03:20 KST + 수동 |
| 어디에 | 같은 DB 의 `backup.snapshots` (API 노출 안 됨, 앱 사용자 접근 불가), 최근 8주 | Actions 결과물 90일 |
| 준비 | 없음 (마이그레이션 `202612240001_weekly_snapshot.sql` 적용만) | Secrets 2개 (아래) |
| 막아 주는 일 | 실수·오류로 기록이 지워지거나 바뀜 | 프로젝트가 통째로 없어지거나 일시 정지 후 복구 불가 |
| 빠지는 것 | 로그인 계정(auth), 가족 사진 파일(Storage) | 같음 |

## ① DB 안 주간 스냅숏 확인·복원 (07 담당, 운영 반영은 대표 승인 후)

- 잘 도는지: Supabase → SQL Editor → `select taken_at, table_name, row_count from backup.snapshots order by taken_at desc, table_name;`
- 지금 바로 한 번 찍기: `select backup.take_snapshot(8);`
- 지운 기록 되살리기 예 (가장 최근 회차에서, 지금 없는 행만):

```sql
insert into public.items
select r.* from backup.snapshots s,
     jsonb_populate_recordset(null::public.items, s.rows) r
where s.table_name = 'items'
  and s.taken_at = (select max(taken_at) from backup.snapshots)
on conflict do nothing;
```

- 넣기 전에 `select` 로 몇 줄이 들어갈지 먼저 보고 대표 승인을 받는다. 앱은 다음 동기화 때 되살린 기록을 받는다 (안 보이면 설정 → 가족 기록 다시 받기)
- 되돌리기: `supabase/rollback/202612240001_weekly_snapshot_down.sql` (스냅숏도 함께 지워짐)

## ② GitHub 외부 백업 (선택)

### 처음 한 번 설정 (대표)

| 순서 | 할 일 |
|---|---|
| 1 | Supabase 대시보드 → 프로젝트 `daro` → 위쪽 **Connect** → **Session pooler** 의 URI 복사 (`postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-…pooler.supabase.com:5432/postgres`) |
| 2 | `[YOUR-PASSWORD]` 자리에 DB 비밀번호를 넣음. 모르면 Database → Settings → Reset database password (앱은 이 비밀번호를 쓰지 않음) |
| 3 | GitHub 저장소 → Settings → Secrets and variables → Actions → **New repository secret** → 이름 `SUPABASE_DB_URL`, 값 = 2의 주소 |
| 4 | 같은 곳에 `BACKUP_PASSPHRASE` 추가: 20자 이상 아무 문장. **비밀번호 관리자에도 저장** (잃으면 백업을 열 수 없음) |
| 5 | Actions → **DB Backup** → **Run workflow** → 초록 체크와 결과물 `daro-db-…` 이 생기면 완료 |

> 직접 연결 주소(db.<ref>.supabase.co)는 IPv6 전용이라 GitHub 실행기에서 안 열린다. 반드시 Session pooler 주소를 쓴다.

### 외부 백업 복원 (07 담당, 운영 DB 반영은 대표 승인 후)

1. Actions → DB Backup → 원하는 날짜 실행 → 결과물 `daro-db-…` 내려받아 압축 풀기
2. 복호화: `gpg -d daro-public-YYYYMMDD-HHMM.dump.gpg > daro.dump` (BACKUP_PASSPHRASE 입력)
3. **먼저 빈 시험용 DB 에서 열어 확인**: `docker run -d --name restore-test -e POSTGRES_PASSWORD=test -p 5433:5432 postgres:17` 후 `pg_restore --no-owner --dbname "postgresql://postgres:test@localhost:5433/postgres" daro.dump`
   - auth 스키마가 없어 일부 외래키 오류가 날 수 있음 → 시험용이므로 무시하고 표 내용만 확인
4. 필요한 행만 골라 운영에 되살리기 (예: 실수로 지운 기록). 어떤 행을 어떻게 넣을지 SQL 을 먼저 보고 대표 승인을 받은 뒤 실행
5. 복원 뒤 앱에서 해당 가족 기록이 다시 보이는지, 중복이 없는지 확인 (지침 07: 백업 생성과 복원 검증은 따로 기록)

## 점검 기준 (지침 07)

- ①은 `backup.snapshots` 에 이번 주 회차가 있으면, ②는 매주 실행이 초록이면 '백업 생성' 통과. '복원 검증'은 분기마다 위 1~3 을 실제로 해 보고 기록
- ②는 Secrets 가 없으면 실패 없이 건너뜀. Secrets 를 넣은 뒤 실패하면 GitHub 알림 메일이 옴 (DB 비밀번호가 바뀐 경우가 대부분)
