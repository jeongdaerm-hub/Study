import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useDialog, webPhotos } from '@daro/app-core';
import { useAppData } from '../state/AppData.tsx';
import { Card, s } from '../components/common.tsx';
import { useSaveGuard } from '../components/useSaveGuard.ts';
import { openSaveTarget, pickBackupText, writeSaveTarget, type SaveStage } from '../components/backupFile.ts';
import { backupStageText } from '../logic/backupStage.ts';
import { backupFileName, buildBackup, parseBackup, planRestore } from '../logic/backup.ts';
import { countPhotos, mapPhotos } from '../logic/photoRefs.ts';
import { color } from '../theme.ts';

/**
 * 백업 (내보내기·복원)
 *  - 내보내기: 모든 기록과 사진을 파일 하나로 / 사진이 많으면 '기록만' (가벼운 파일)
 *  - 지금 하는 일(사진 모으기·폴더 고르기)을 버튼 아래에 보여 줌
 *  - 복원: 기존 기록은 지우지 않고, 같은 기록은 백업 내용으로 바꿈 (적용 전 개수 확인)
 */
export function BackupCard() {
  const { db, restoreBackup } = useAppData();
  const { notify, confirm } = useDialog();
  const { saving, guard } = useSaveGuard();
  // 지금 무엇을 하는 중인지 (버튼 아래에 보여 줌)
  const [stage, setStage] = useState<string | null>(null);
  // 어느 버튼을 눌렀는지 (그 버튼에 '내보내는 중'과 진행 문구를 보여 줌)
  const [running, setRunning] = useState<'photos' | 'records' | null>(null);

  const showStage = (st: SaveStage) => setStage(backupStageText(st));

  const exportFile = (withPhotos: boolean) =>
    guard(async () => {
      setRunning(withPhotos ? 'photos' : 'records');
      try {
        await exportNow(withPhotos);
      } finally {
        setRunning(null);
      }
    });

  const exportNow = async (withPhotos: boolean) => {
    const now = new Date();
    const name = backupFileName(now);
    let missing = 0;
    let data = db;
    // 누르자마자 무엇을 하는지 보여 줌 (눌렸는지 모르는 일 없게)
    setStage(backupStageText({ stage: 'start' }));
    try {
      // 최신 앱: 다 만든 뒤 공유 창 / 새 앱: 폴더부터 고름 / 이전 앱: 다 만든 뒤 폴더를 고름
      const target = await openSaveTarget(name, showStage);
      if (target.kind === 'unsupported') {
        setStage(null);
        await notify('앱 업데이트가 필요해요', '이 버전의 앱에서는 아직 파일로 저장할 수 없어요. 앱을 최신으로 업데이트한 뒤 다시 시도해 주세요.');
        return;
      }
      if (withPhotos) {
        // 사진 참조(IndexedDB)는 내용으로 풀어서 넣음 → 다른 폰에서도 열림
        const total = countPhotos(db);
        let done = 0;
        setStage(total ? backupStageText({ stage: 'photos', done: 0, total }) : null);
        data = await mapPhotos(db, async (u) => {
          const d = await webPhotos.resolve(u);
          if (d === null) missing++;
          setStage(backupStageText({ stage: 'photos', done: ++done, total }));
          return d;
        });
      } else {
        data = await mapPhotos(db, async () => null);
      }
      setStage(backupStageText({ stage: 'build' }));
      const text = JSON.stringify(buildBackup(data, now, { photos: withPhotos }));
      const r = await writeSaveTarget(target, name, text, showStage);
      setStage(null);
      if (r === 'unsupported') {
        await notify('앱 업데이트가 필요해요', '이 버전의 앱에서는 아직 파일로 저장할 수 없어요. 앱을 최신으로 업데이트한 뒤 다시 시도해 주세요.');
      } else if (r === 'too-large') {
        const mb = Math.ceil(text.length / 1_000_000);
        await notify(
          '사진이 많아 한 번에 저장할 수 없어요',
          `백업 파일이 약 ${mb}MB예요. 지금은 '기록만 내보내기'를 쓰고, 사진까지 담으려면 앱을 최신으로 설치한 뒤 다시 시도해 주세요.`,
        );
      } else if (r === 'shared') {
        const lost = missing ? `\n사진 ${missing}장은 찾지 못해 빠졌어요.` : '';
        const what = withPhotos ? '' : '\n사진은 빼고 기록만 담았어요.';
        await notify(
          '백업 파일을 공유 창으로 넘겼어요',
          `공유 창에서 고른 곳(내 파일·Google Drive 등)에 ${name} 파일이 생겼는지 확인해 주세요.${what}${lost}`,
        );
      } else {
        const lost = missing ? `\n사진 ${missing}장은 찾지 못해 빠졌어요.` : '';
        const what = withPhotos ? '' : '\n사진은 빼고 기록만 담았어요.';
        await notify('백업 파일을 만들었어요', `파일을 휴대폰 밖(클라우드·메일 등)에도 한 부 보관해 두면 더 안전해요.${what}${lost}`);
      }
    } catch (e) {
      setStage(null);
      await notify('저장하지 못했어요', e instanceof Error ? e.message : undefined);
    }
  };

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
      parsed.withPhotos ? '' : '사진이 빠진 백업이에요. 지금 있는 사진은 그대로 둬요.',
      parsed.skipped ? `형식이 맞지 않아 건너뛸 항목 ${parsed.skipped}개` : '',
      '지금 있는 기록은 지우지 않아요.',
    ].filter(Boolean);
    const yes = await confirm({ title: '백업에서 복원할까요?', message: lines.join('\n'), confirmText: '복원' });
    if (!yes) return;
    await guard(async () => {
      const ok = await restoreBackup(parsed.db, { keepPhotos: !parsed.withPhotos });
      await notify(ok ? '복원했어요' : '일부를 저장하지 못했어요', ok ? undefined : '저장 공간이 부족할 수 있어요. 사진이 많은 기록을 정리한 뒤 다시 시도해 주세요.');
    })();
  };

  // 진행 문구: 누른 버튼 바로 아래에
  const stageText = stage ? (
    <Text style={[s.hint, { marginTop: 8, textAlign: 'center' }]} accessibilityLiveRegion="polite">
      {stage}…
    </Text>
  ) : null;

  return (
    <Card>
      <Text style={s.title}>백업</Text>
      <Text style={[s.hint, { marginTop: 6 }]}>
        모든 기록과 사진을 파일 하나로 저장해요. 폰을 바꾸거나 앱 데이터가 지워졌을 때 이 파일로 되살릴 수 있어요.
      </Text>
      <View style={{ height: 12 }} />
      {/* 백업은 가끔 쓰는 기능이라 꽉 찬 주황 버튼 대신 테두리 버튼 (2026-12 웹 점검 U8) */}
      <ExportButton
        label={running === 'photos' ? '사진 포함 내보내는 중…' : saving ? '처리 중…' : '백업 파일 내보내기 (사진 포함)'}
        active={running === 'photos'}
        saving={saving}
        onPress={exportFile(true)}
      />
      {running === 'photos' && stageText}
      <View style={{ height: 8 }} />
      <ExportButton
        label={running === 'records' ? '기록만 내보내는 중…' : '기록만 내보내기 (사진 빼고, 가벼움)'}
        active={running === 'records'}
        saving={saving}
        onPress={exportFile(false)}
      />
      {running === 'records' && stageText}
      <Pressable onPress={() => void restoreFile()} disabled={saving} style={{ alignItems: 'center', padding: 12 }} accessibilityRole="button">
        <Text style={{ color: color.primary, fontWeight: '700', opacity: saving ? 0.5 : 1 }}>백업 파일에서 복원</Text>
      </Pressable>
    </Card>
  );
}

/** 테두리 내보내기 버튼: 누른 버튼만 주황으로 채워 진행 중임을 보여 줌 */
function ExportButton({ label, active, saving, onPress }: { label: string; active: boolean; saving: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={saving}
      style={{
        alignItems: 'center',
        padding: 12,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: color.primary,
        backgroundColor: active ? color.primary : 'transparent',
        opacity: saving && !active ? 0.5 : 1,
      }}
      accessibilityRole="button"
      accessibilityState={{ busy: active, disabled: saving }}
    >
      <Text style={{ color: active ? color.onPrimary : color.primary, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}
