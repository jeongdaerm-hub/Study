// @ts-check
const { createAppConfig } = require('@daro/app-config');

module.exports = createAppConfig({
  name: '다로펫',
  slug: 'pet',
  version: '1.3.0',
  bundleId: 'com.daro.pet',
  brandColor: '#FF8A00',
  easProjectId: process.env.EAS_PROJECT_ID_PET, // `eas init` 후 값 입력 또는 환경변수
  // quickWidget: 홈 화면 위젯 [밥 줬음][물 줬음][배변 정상] (새 APK 설치해야 생김)
  // microphone: 소리 듣기 (울음·그르릉 종류만 폰 안에서 구분, 녹음은 저장·전송 안 함. 새 APK 설치해야 생김)
  features: ['notifications', 'photos', 'camera', 'quickWidget', 'microphone'],
  // 앱 아이콘: 주황 배경 + 크림색 고양이 얼굴 + 하트 (scripts 없이 assets/ PNG 직접 관리)
  icons: {
    icon: './assets/icon.png',
    adaptiveForeground: './assets/adaptive-foreground.png',
    adaptiveBackground: './assets/adaptive-background.png',
    monochrome: './assets/monochrome.png',
    favicon: './assets/favicon.png',
  },
  // 건강수첩 사진 인식 서버 (services/scan-api 배포 주소, https)
  apiUrl: process.env.DARO_SCAN_API_URL,
  // 가족 공유 서버 (Supabase). 공개 주소·공개(publishable) 키라 코드에 둬도 안전 — 데이터는 로그인 + RLS 로 보호
  // GitHub Variables DARO_SUPABASE_URL / DARO_SUPABASE_ANON_KEY 가 있으면 그 값이 우선
  supabaseUrl: process.env.DARO_SUPABASE_URL || 'https://kfabqiayvhxxbblqfinc.supabase.co',
  supabaseAnonKey: process.env.DARO_SUPABASE_ANON_KEY || 'sb_publishable_F0-O5LwWgT3N7Z359_oItg_zchF1bZf',
  permissionText: {
    photos: '반려동물 일기에 사진을 첨부하려면 사진 접근 권한이 필요해요.',
    camera: '반려동물 사진을 촬영하려면 카메라 권한이 필요해요.',
    microphone: '반려동물 소리를 들으려면 마이크 권한이 필요해요. 소리는 폰 안에서만 구분하고 저장하거나 보내지 않아요.',
  },
});
