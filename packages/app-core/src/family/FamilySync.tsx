import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { onOnlineChange } from '../web/online.ts';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { readSyncConfig, Syncer, type KeyValue, type OutboxOp, type RemoteChange, type SyncStatus } from '@daro/sync-core';
import { webPhotos } from '../storage/photoStore.ts';
import { blobToDataUri, createPhotoSharer, dataUriToBlob, type PhotoShareResult } from './photoShare.ts';

/**
 * 가족 공유: 같은 가족끼리 기록을 함께 봄 (모든 다로 앱 공용)
 *  - 앱 데이터는 지금처럼 폰에 저장 (인터넷이 없어도 기록 가능)
 *  - 가족에 들어가 있으면 바뀐 기록을 서버(Supabase)와 주고받음
 *  - 언제: 앱을 켤 때, 앞으로 돌아올 때, 기록을 저장한 직후, 켜져 있는 동안 5분마다, [지금 동기화] 버튼
 */
export interface FamilySource {
  snapshot: () => OutboxOp[];
  applyRemote: (changes: RemoteChange[]) => Promise<void>;
  subscribe: (listener: (ops: OutboxOp[]) => void) => () => void;
  /** 앱이 저장된 기록을 다 읽으면 끝나는 약속. 동기화는 이것을 기다린 뒤에 시작 */
  whenReady?: () => Promise<void>;
  /** 기록에 쓰인 사진 아이디 (주면 가족 사진 보관함으로 사진도 함께 봄) */
  photoIds?: () => string[];
}

/**
 * 업데이트 뒤 한 번 가족 기록을 처음부터 다시 받음 (앱 시작 때 받은 기록이 사라지던 문제로 빠진 기록 채우기)
 * 새 기록 종류가 생길 때마다 바꿈: 옛 화면은 모르는 종류를 버리면서도 '받음'으로 넘어가서, 업데이트 뒤 다시 받아야 함
 *  - 2026-12-17: 투약(medicine) 기록
 *  - 2026-12-22: 기분·행동(mood), 소리(sound) 기록
 *  - 2026-12-28: 하루 점수(day) 기록
 *  - 2026-12-30: 혹(lump) 기록
 */
export const REFETCH_TAG = '2026-12-30-lump-logs';

interface FamilyApi {
  status: SyncStatus;
  sendCode: (email: string) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  createFamily: (familyName: string, myName: string) => Promise<void>;
  joinFamily: (code: string, myName: string) => Promise<void>;
  createInvite: () => Promise<string>;
  revokeInvites: () => Promise<number>;
  removeMember: (userId: string) => Promise<void>;
  leaveFamily: () => Promise<void>;
  /** 가족 기록 처음부터 다시 받기. true = 끝까지 받음 */
  refetchAll: () => Promise<boolean>;
  logout: () => Promise<void>;
  syncNow: () => Promise<void>;
  /** 서버 기능 호출용 로그인 토큰 (서버 미설정이면 null) */
  accessToken: () => Promise<string | null>;
  /** 서버 주소·공개 키 (서버 미설정이면 null) */
  server: { url: string; anonKey: string } | null;
  /** 가족 사진 공유 마지막 결과 (사진을 쓰지 않는 앱·가족 없음이면 null) */
  photoShare: PhotoShareResult | null;
}

const Ctx = createContext<FamilyApi | null>(null);

const kv: KeyValue = {
  get: (k) => AsyncStorage.getItem(k),
  set: (k, v) => AsyncStorage.setItem(k, v),
  remove: (k) => AsyncStorage.removeItem(k),
};

const AUTO_SYNC_MS = 5 * 60_000;
const AFTER_CHANGE_MS = 1500;

export function FamilySyncProvider({ appSlug, source, children }: { appSlug: string; source: FamilySource; children: React.ReactNode }) {
  const config = useMemo(() => readSyncConfig(Constants.expoConfig?.extra), []);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const [status, setStatus] = useState<SyncStatus | null>(null);

  const syncer = useMemo(
    () =>
      new Syncer({
        config,
        kv,
        namespace: appSlug,
        snapshot: () => sourceRef.current.snapshot(),
        applyRemote: (ch) => sourceRef.current.applyRemote(ch),
        whenReady: () => sourceRef.current.whenReady?.() ?? Promise.resolve(),
        onStatus: setStatus,
      }),
    [appSlug, config],
  );
  const [photoShare, setPhotoShare] = useState<PhotoShareResult | null>(null);
  const sharer = useMemo(
    () =>
      createPhotoSharer({
        familyId: () => syncer.photoFamilyId,
        local: (id) => webPhotos.local(`idbphoto:${id}`),
        upload: (id, dataUri) => syncer.uploadPhoto(id, dataUriToBlob(dataUri)),
        remove: (id) => syncer.deletePhoto(id),
        kv,
        key: `${appSlug}:family-photos:v1`,
      }),
    [syncer, appSlug],
  );
  const usesPhotos = !!source.photoIds;

  /** 기록 동기화 → (사진을 쓰는 앱이면) 사진 올리기·지우기. 기록 동기화가 오류면 사진은 다음에 */
  const syncAll = useCallback(async () => {
    await syncer.sync();
    const ids = sourceRef.current.photoIds;
    if (!ids || !syncer.photoFamilyId || syncer.status.error) return;
    await sourceRef.current.whenReady?.();
    const r = await sharer.run(ids());
    setPhotoShare(r);
  }, [syncer, sharer]);

  // 이 폰에 없는 가족 사진은 보관함에서 받아 옴 (가족이 있을 때만)
  useEffect(() => {
    if (!usesPhotos || !config) return;
    webPhotos.setFallback(async (id) => {
      if (!syncer.photoFamilyId) return null;
      const blob = await syncer.downloadPhoto(id);
      const data = blob ? await blobToDataUri(blob) : null;
      if (data) await sharer.markKnown(id);
      return data;
    });
    return () => webPhotos.setFallback(null);
  }, [usesPhotos, config, syncer, sharer]);

  // 시작: 저장된 로그인 불러오기 → 가족 확인 → 동기화
  useEffect(() => {
    let alive = true;
    (async () => {
      await syncer.init();
      if (!alive || !syncer.status.session || !config) return;
      await syncer.refreshFamily().catch(() => undefined);
      await syncAll();
      if (alive) await syncer.refetchOnce(REFETCH_TAG).catch(() => undefined);
    })();
    return () => {
      alive = false;
    };
  }, [syncer, config, syncAll]);

  // 이 폰에서 기록이 바뀌면 보낼 목록에 넣고 잠시 뒤 동기화
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = source.subscribe((ops) => {
      void syncer.record(ops).then(() => {
        clearTimeout(timer);
        timer = setTimeout(() => void syncAll(), AFTER_CHANGE_MS);
      });
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [source, syncer, syncAll]);

  // 앞으로 돌아올 때 + 켜져 있는 동안 5분마다
  useEffect(() => {
    const tick = setInterval(() => {
      if (AppState.currentState === 'active') void syncAll();
    }, AUTO_SYNC_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void syncAll();
    });
    // 인터넷이 끊겼다 다시 이어지면 바로 주고받기 (그동안 이 폰에 쌓인 기록)
    const offNet = onOnlineChange((online) => {
      if (online) void syncAll();
    });
    return () => {
      clearInterval(tick);
      sub.remove();
      offNet();
    };
  }, [syncAll]);

  const syncNow = useCallback(async () => {
    await syncer.refreshFamily().catch(() => undefined);
    await syncAll();
  }, [syncer, syncAll]);

  const api = useMemo<FamilyApi>(
    () => ({
      status: status ?? syncer.status,
      sendCode: (e) => syncer.sendCode(e),
      verifyCode: (e, c) => syncer.verifyCode(e, c),
      createFamily: async (f, m) => {
        await syncer.createFamily(f, m);
        void syncAll();
      },
      joinFamily: async (c, m) => {
        await syncer.joinFamily(c, m);
        void syncAll();
      },
      createInvite: () => syncer.createInvite(),
      revokeInvites: () => syncer.revokeInvites(),
      removeMember: (id) => syncer.removeMember(id),
      leaveFamily: () => syncer.leaveFamily(),
      refetchAll: () => syncer.refetchAll(),
      logout: () => syncer.logout(),
      syncNow,
      accessToken: () => (config ? syncer.accessToken() : Promise.resolve(null)),
      server: config,
      photoShare: syncer.photoFamilyId && usesPhotos ? photoShare : null,
    }),
    [status, syncer, syncNow, syncAll, config, photoShare, usesPhotos],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useFamily(): FamilyApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('FamilySyncProvider 가 필요해요');
  return v;
}

/** 가족 공유 Provider 가 없어도 안전하게 (없으면 null) */
export function useFamilyOptional(): FamilyApi | null {
  return useContext(Ctx);
}
