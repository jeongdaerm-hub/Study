/**
 * 백업 내보내기 진행 문구 (버튼 아래에 보여 줌)
 * 사용자가 요청해서 넣은 '몇 %' 표시는 어떤 저장 방식이든 항상 보여야 함 (tests/backupStage.test.ts 로 지킴)
 */
export type BackupStage =
  | { stage: 'start' }
  | { stage: 'photos'; done: number; total: number }
  | { stage: 'build' }
  | { stage: 'pick' }
  | { stage: 'send'; done: number; total: number }
  | { stage: 'share' };

export const percent = (done: number, total: number) => (total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 100);

export function backupStageText(st: BackupStage): string {
  switch (st.stage) {
    case 'start':
      return '저장 준비 중 (앱 연결 확인)';
    case 'photos':
      return `사진 모으는 중 ${percent(st.done, st.total)}% (${st.done}/${st.total})`;
    case 'build':
      return '백업 파일 만드는 중';
    case 'pick':
      return '저장할 폴더를 고르는 창을 여는 중';
    case 'send':
      return `파일 저장 중 ${percent(st.done, st.total)}%`;
    case 'share':
      return '파일 저장 100% · 공유 창에서 저장할 곳(내 파일·Google Drive 등)을 골라 주세요';
  }
}
