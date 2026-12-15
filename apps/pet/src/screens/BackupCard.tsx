import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { PrimaryButton, useDialog, webPhotos } from '@daro/app-core';
import { useAppData } from '../state/AppData.tsx';
import { Card, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { pickBackupText, saveBackupFile } from '../components/backupFile.ts';
import { backupFileName, buildBackup, parseBackup, planRestore } from '../logic/backup.ts';
import { mapPhotos } from '../logic/photoRefs.ts';
import { color } from '../theme.ts';

/**
 * 백업 (내보내기·복원)
 *  - 내보내기: 모든 기록과 사진을 파일 하나로
 *  - 복원: 기존 기록은 지우지 않고, 같은 기록은 백업 내용으로 바꿈 (적용 전 개수 확인)
 */
export function BackupCard() {
  const { db, restoreBackup } = useAppData();
  const { notify, confirm } = useDialog();
  const { saving, guard } = useSaveGuard();

  const exportFile = guard(async () => {
    const now = new Date();
    // 사진 참조(IndexedDB)는 내용으로 풀어서 넣음 → 다른 폰에서도 열림
    let missing = 0;
    const withPhotos = await mapPhotos(db, async (u) => {
      const d = await webPhotos.resolve(u);
      if (d === null) missing++;
      return d;
    });
    const text = JSON.stringify(buildBackup(withPhotos, now));
    try {
      const r = await saveBackupFile(backupFileName(now), text);
      if (r === 'unsupported') {
        await notify('앱 업데이트가 필요해요', '이 버전의 앱에서는 아직 파일로 저장할 수 없어요. 앱을 최신으로 업데이트한 뒤 다시 시도해 주세요.');
      } else {
        const lost = missing ? `\n사진 ${missing}장은 찾지 못해 빠졌어요.` : '';
        await notify('백업 파일을 만들었어요', `파일을 휴대폰 밖(클라우드·메일 등)에도 한 부 보관해 두면 더 안전해요.${lost}`);
      }
    } catch (e) {
      await notify('저장하지 못했어요', e instanceof Error ? e.message : undefined);
    }
  });

  const restoreFile = async () => {
    const text = await pickBackupText();
    if (text === null) return;
    const parsed = parseBackup(text);
    if (!parsed.ok) return notify('복원할 수 없어요', parsed.error);
    const plan = planRestore(db, parsed.db);
    if (plan.added + plan.replaced === 0) return notify('복원할 기록이 없어요');
    const when = parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleString('ko-KR') : '알 수 없음';
    const lines = [
      `백업 날짜: ${when}`,
      plan.petNames.length ? `반려동물: ${plan.petNames.join(', ')}` : '',
      `새로 더할 기록 ${plan.added}개, 백업 내용으로 바꿀 기록 ${plan.replaced}개`,
      parsed.skipped ? `형식이 맞지 않아 건너뛸 항목 ${parsed.skipped}개` : '',
      '지금 있는 기록은 지우지 않아요.',
    ].filter(Boolean);
    const yes = await confirm({ title: '백업에서 복원할까요?', message: lines.join('\n'), confirmText: '복원' });
    if (!yes) return;
    await guard(async () => {
      const ok = await restoreBackup(parsed.db);
      await notify(ok ? '복원했어요' : '일부를 저장하지 못했어요', ok ? undefined : '저장 공간이 부족할 수 있어요. 사진이 많은 기록을 정리한 뒤 다시 시도해 주세요.');
    })();
  };

  return (
    <Card>
      <Text style={s.title}>백업</Text>
      <Text style={[s.hint, { marginTop: 6 }]}>
        모든 기록과 사진을 파일 하나로 저장해요. 폰을 바꾸거나 앱 데이터가 지워졌을 때 이 파일로 되살릴 수 있어요.
      </Text>
      <View style={{ height: 12 }} />
      <PrimaryButton label={saving ? '처리 중…' : '백업 파일 내보내기'} onPress={exportFile} disabled={saving} />
      <Pressable onPress={() => void restoreFile()} disabled={saving} style={{ alignItems: 'center', padding: 12, marginTop: 4 }} accessibilityRole="button">
        <Text style={{ color: color.primary, fontWeight: '700', opacity: saving ? 0.5 : 1 }}>백업 파일에서 복원</Text>
      </Pressable>
    </Card>
  );
}
