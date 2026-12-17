-- 가족 사진 보관함 되돌리기 (202612170001_family_photos.sql)
-- 1단계 (바로 차단, 사진은 보관함에 남음): 아래 SQL 을 SQL Editor 에서 실행
--   → 앱은 '보관함 준비 전'처럼 동작: 사진은 각 폰에만, 기록 공유는 그대로
drop policy if exists family_photos_select on storage.objects;
drop policy if exists family_photos_insert on storage.objects;
drop policy if exists family_photos_delete on storage.objects;
drop function if exists public.can_use_family_photo(text);
-- 2단계 (사진까지 완전히 지우기, 선택): Supabase 는 Storage 표를 SQL 로 직접 지우지 못하게 막음
--   대시보드 → Storage → family-photos → 모든 폴더 선택 → Delete → 그다음 bucket 메뉴(⋯) → Delete bucket
--   원본 사진은 찍은 폰에 그대로 있음 (앱 기록·사진 손실 없음)
