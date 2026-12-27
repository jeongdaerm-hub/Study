import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createKeyedQueue, replayRows, type RowEdit } from '../logic/serial.ts';
import { AppState } from 'react-native';
import {
  cancelReminder,
  deletePhotos,
  isDataUri,
  webPhotos,
  scheduleReminder,
  initNotifications,
  loadList,
  loadValidList,
  MAX_PHOTOS,
  newId,
  rollForward,
  saveList,
  storageKey,
} from '@daro/app-core';
import type { Collection, DoseStatus, FeederPlan, PetDb, Schedule, ScheduleType, Vaccination } from '../types.ts';
import { doseForOccurrence, doseLog, isDoseType } from '../logic/doses.ts';
import { feederReminders, runFeeders } from '../logic/feeder.ts';
import { isAutoDose, runAutoDoses } from '../logic/autoDose.ts';
import { preventionSchedule } from '../logic/health.ts';
import type { ImportItem } from '@daro/health-scan';
import { diffList, mergeLocal, type OutboxOp, type RemoteChange, type Row } from '@daro/sync-core';
import { isFeeder, isLab, isLog, isPet, isSchedule, isVaccine, isVisit, isWeight } from '../logic/validate.ts';
import { PET_CHANNEL, schedulePetReminder } from '../notifications.ts';
import { buildSample } from '../data/sample.ts';
import { DEFAULT_NOTIFY, dailySummaries, readNotifySettings, reminderSig, reminderTargets, type NotifySettings } from '../logic/reminders.ts';
import { DEFAULT_EVENING, eveningNotices, eveningSig, planEvening, readEveningSettings, type EveningBook, type EveningSettings } from '../logic/eveningNudge.ts';
import { BACKUP_COLLECTIONS, mergeRestore } from '../logic/backup.ts';
import { mapPhotos } from '../logic/photoRefs.ts';
import { movePhotosOut } from '../logic/storageMigration.ts';
import { fillEmergencyInfo, MERGE_COLLECTIONS, planMerge } from '../logic/mergePets.ts';
import { applyRemotePhotos, referencedPhotoIds, withPhotoIdsList } from '../logic/sharedPhotos.ts';
import { firstPet, openingPetId } from '../logic/petOrder.ts';

/** 컬렉션별 저장 키 + 형식 검사기 */
const COLLECTIONS: { [K in Collection]: (x: unknown) => x is PetDb[K][number] } = {
  pets: isPet,
  visits: isVisit,
  labs: isLab,
  vaccines: isVaccine,
  weights: isWeight,
  logs: isLog,
  schedules: isSchedule,
  feeders: isFeeder,
};
const keyOf = (c: Collection) => storageKey('pet', c, 2);
/** 이 폰에 예약한 급식 알림 번호 (폰마다 다름 → 공유 안 함) */
const FEEDER_NOTIFS_KEY = storageKey('pet', 'feeder-notifs', 1);
const REPLAN_MS = 6 * 60 * 60 * 1000;
/** 일정 알림 장부: 일정 id → { 알림 번호, 내용 서명 }. 이 폰이 건 알림을 빠짐없이 기억 (중복·남은 알림 정리용) */
const SCHEDULE_NOTIFS_KEY = storageKey('pet', 'schedule-notifs', 1);
const SUMMARY_NOTIFS_KEY = storageKey('pet', 'summary-notifs', 1);
const NOTIFY_SETTINGS_KEY = storageKey('pet', 'notify-settings', 1);
/** 저녁 기록 알림: 설정과, 이 폰이 건 알림 장부 (둘 다 폰마다) */
const EVENING_SETTINGS_KEY = storageKey('pet', 'evening-settings', 1);
const EVENING_NOTIFS_KEY = storageKey('pet', 'evening-notifs', 1);
type NotifBook = Record<string, { id: string; sig: string }>;
const CURRENT_KEY = storageKey('pet', 'current', 2);

/** 다른 폰에서 받은 기록에 없는 '기기 전용' 값의 기본값 (사진은 각 폰에만) */
const REMOTE_DEFAULTS: Partial<Record<Collection, Record<string, unknown>>> = { visits: { photos: [] }, logs: { photos: [] } };

/** 반려동물별 기록 수 (건강·체중·생활·일정·급식기) */
function recordCounts(db: PetDb): Map<string, number> {
  const m = new Map<string, number>(db.pets.map((p) => [p.id, 0]));
  for (const c of ['visits', 'labs', 'vaccines', 'weights', 'logs', 'schedules', 'feeders'] as const) {
    for (const x of db[c] as { petId: string }[]) if (m.has(x.petId)) m.set(x.petId, m.get(x.petId)! + 1);
  }
  return m;
}

/** 가족 공유 동기화가 쓰는 연결점 */
export interface SyncSource {
  /** 이 폰의 기록 전체 (처음 가족에 들어갈 때 업로드) */
  snapshot: () => OutboxOp[];
  /** 다른 가족이 바꾼 기록 반영 (다시 보내지 않음) */
  applyRemote: (changes: RemoteChange[]) => Promise<void>;
  /** 이 폰에서 기록이 바뀔 때마다 알림 */
  subscribe: (listener: (ops: OutboxOp[]) => void) => () => void;
  /** 저장된 기록을 다 읽으면 끝남 (동기화는 이 뒤에 시작해야 받은 기록이 덮이지 않음) */
  whenReady: () => Promise<void>;
  /** 기록에 쓰인 사진 아이디 (가족 사진 보관함으로 함께 봄) */
  photoIds: () => string[];
}

/** 한 번만 열리는 문: 최초 로드가 끝나면 open() */
function createGate() {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

const EMPTY: PetDb = { pets: [], visits: [], labs: [], vaccines: [], weights: [], logs: [], schedules: [], feeders: [] };
type Item<C extends Collection> = PetDb[C][number];

interface AppData {
  ready: boolean;
  db: PetDb;
  currentPetId: string | null;
  setCurrentPetId: (id: string) => void;
  /** 마지막 저장 실패 여부 (저장 공간 부족 등) */
  saveError: boolean;
  upsert: <C extends Collection>(c: C, item: Item<C>) => Promise<void>;
  remove: <C extends Collection>(c: C, id: string) => Promise<void>;
  removePet: (id: string) => Promise<void>;
  /** 반려동물 합치기: fromId 의 기록을 toId 로 옮기고(똑같은 기록은 버림) fromId 는 지움. 가족에게도 그대로 보냄 */
  mergePets: (fromId: string, toId: string) => Promise<{ moved: number; dropped: number }>;
  saveSchedule: (s: Schedule) => Promise<void>;
  toggleScheduleDone: (id: string) => Promise<void>;
  /** 투약 일정 [줬어요]/[건너뜀] → 생활일지에 투약 기록 + 이번 회차 끝 */
  recordDose: (id: string, status: DoseStatus) => Promise<void>;
  saveVaccine: (v: Vaccination) => Promise<void>;
  /** 자동 급식기 저장 (지금부터 급식을 기록) */
  saveFeeder: (f: FeederPlan) => Promise<void>;
  loadSample: () => Promise<void>;
  /** 백업 파일 복원: 기존 기록은 지우지 않음. false 면 저장 공간 부족 등으로 일부 저장 실패 */
  /** keepPhotos: 사진을 뺀 '기록만' 백업 → 같은 기록의 지금 사진은 그대로 */
  restoreBackup: (incoming: PetDb, opts?: { keepPhotos?: boolean }) => Promise<boolean>;
  /** 가족 공유 동기화 연결점 */
  syncSource: SyncSource;
  /** 이 폰의 일정 알림 방식 (일정마다 / 하루 한 번 요약) */
  notify: NotifySettings;
  setNotify: (n: NotifySettings) => Promise<void>;
  /** 이 폰의 저녁 기록 알림 (기본 꺼짐) */
  evening: EveningSettings;
  /** 저장. 켤 때 폰 알림 권한이 없으면 false (설정은 저장됨) */
  setEvening: (e: EveningSettings) => Promise<boolean>;
  /** 5초 뒤 시험 알림 하나. 못 걸면 false */
  testEvening: () => Promise<boolean>;
  /** 사진 인식 결과 저장 → 기록 + 일정 동기화 */
  importScan: (petId: string, items: ImportItem[], opts: ImportOptions) => Promise<ImportSummary>;
}

export interface ImportOptions {
  /** 지난 진료·접종을 일정 '완료'로도 기록 */
  syncHistory: boolean;
  /** 원본 서류 사진 → 첫 진료 기록(없으면 첫 검사 기록)에 첨부 */
  photoUris?: string[];
}
export interface ImportSummary {
  vaccines: number;
  visits: number;
  labs: number;
  weights: number;
  schedules: number;
}

const FOLLOW_TYPE: Record<string, ScheduleType> = { vaccine: 'vaccine', medicine: 'medicine', hospital: 'hospital', etc: 'etc' };
const at10 = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 10, 0).toISOString();
};

const Ctx = createContext<AppData | null>(null);

/** 사진을 가진 항목에서 사진 목록 추출 */
const photosOf = (x: unknown): string[] => {
  const o = x as { photos?: unknown; photo?: unknown };
  const list = Array.isArray(o.photos) ? (o.photos as string[]) : [];
  return typeof o.photo === 'string' ? [...list, o.photo] : list;
};

export function AppDataProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [db, setDb] = useState<PetDb>(EMPTY);
  const [currentPetId, setCurrent] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [notify, setNotifyState] = useState<NotifySettings>(DEFAULT_NOTIFY);
  const [evening, setEveningState] = useState<EveningSettings>(DEFAULT_EVENING);
  // 최신 데이터는 ref 가 기준 (persist·최초 로드에서만 바꿈). 그리기 때 덮어쓰면 아직 반영 안 된 옛 화면 값으로 되돌아갈 수 있음
  const ref = useRef(db);
  /** 같은 목록의 저장소 쓰기를 순서대로 → 늦게 끝난 옛 쓰기가 새 값을 덮지 않음 */
  const writes = useRef(createKeyedQueue()).current;
  const listeners = useRef(new Set<(ops: OutboxOp[]) => void>());
  /** 듣는 쪽(가족 동기화)이 붙기 전에 생긴 변경 (업데이트 뒤 처음 붙인 사진 아이디 등) */
  const pendingOps = useRef<OutboxOp[]>([]);
  /** 최초 로드가 끝나면 열림 → 그 전에 온 가족 기록은 기다렸다가 반영 */
  const loadGate = useRef(createGate()).current;

  /** 저장 (remote=true 면 다른 폰에서 받은 것 → 다시 보내지 않음) */
  const persist = useCallback(async <C extends Collection>(c: C, input: PetDb[C], remote = false): Promise<boolean> => {
    // 사진 아이디(가족과 함께 보는 값)를 사진 목록에 맞춤
    const list = withPhotoIdsList(c, input as unknown as object[]) as unknown as PetDb[C];
    const prev = ref.current[c];
    const next = { ...ref.current, [c]: list };
    ref.current = next;
    setDb(next);
    // 차례가 오면 그 시점의 최신 목록을 씀
    const ok = await writes.run(c, () => saveList<unknown>(keyOf(c), ref.current[c] as unknown[]));
    setSaveError(!ok);
    if (!remote && listeners.current.size) {
      const ops = diffList(c, prev as unknown as Row[], list as unknown as Row[]);
      if (ops.length) for (const fn of listeners.current) fn(ops);
    }
    return ok;
  }, []);

  // 최초 로드: 형식 검사 통과한 데이터만 사용 + 지난 반복 일정 다음 회차로
  useEffect(() => {
    (async () => {
      const entries = await Promise.all(
        (Object.keys(COLLECTIONS) as Collection[]).map(
          async (c) => [c, await loadValidList(keyOf(c), COLLECTIONS[c] as (x: unknown) => x is unknown)] as const,
        ),
      );
      // 기록 속 사진(data URI)을 IndexedDB 로 옮겨 저장 공간 확보 (못 옮기면 그대로)
      const { db: moved } = await movePhotosOut(Object.fromEntries(entries) as unknown as PetDb, {
        save: (c, list) => saveList(keyOf(c), list),
        putPhoto: (u) => webPhotos.put(u),
        removePhotos: (refs) => webPhotos.remove(refs),
      });
      // 업데이트 뒤 처음: 사진이 있는 기록에 사진 아이디를 붙여 가족에게 보냄 (가족이 없으면 보내지 않음)
      const loaded = { ...moved };
      const bootOps: OutboxOp[] = [];
      for (const c of Object.keys(COLLECTIONS) as Collection[]) {
        const next = withPhotoIdsList(c, moved[c] as unknown as object[]) as unknown as PetDb[typeof c];
        if (next === moved[c]) continue;
        (loaded as Record<Collection, unknown>)[c] = next;
        bootOps.push(...diffList(c, moved[c] as unknown as Row[], next as unknown as Row[]));
        await saveList(keyOf(c), next as unknown[]);
      }
      await initNotifications('반려동물 일정', PET_CHANNEL).catch(() => false);
      // 지난 반복 일정은 다음 회차로 (알림은 아래 '일정 알림 맞추기'가 한 곳에서 다시 검)
      // 영양제 자동 기록 일정은 지난 회차를 먼저 기록해야 해서 여기서 넘기지 않음 (아래 '영양제 자동 기록'이 넘김)
      loaded.schedules = loaded.schedules.map((item) => (isAutoDose(item) ? item : rollForward(item)));
      const [savedNotify] = await loadList<NotifySettings>(NOTIFY_SETTINGS_KEY);
      setNotifyState(readNotifySettings(savedNotify));
      const [savedEvening] = await loadList<EveningSettings>(EVENING_SETTINGS_KEY);
      setEveningState(readEveningSettings(savedEvening));
      ref.current = loaded;
      setDb(loaded);
      await saveList(keyOf('schedules'), loaded.schedules);
      // 앱을 열면 항상 순서상 1번 아이부터 (사용자 요청 12-22). 마지막에 보던 아이는 저장만 해 둠
      setCurrent(openingPetId(loaded.pets));
      setReady(true);
      loadGate.open();
      if (bootOps.length) {
        if (listeners.current.size) for (const fn of listeners.current) fn(bootOps);
        else pendingOps.current.push(...bootOps);
      }
    })();
  }, []);

  const setCurrentPetId = useCallback((id: string) => {
    setCurrent(id);
    void saveList(CURRENT_KEY, [id]);
  }, []);

  const upsert = useCallback(
    async <C extends Collection>(c: C, item: Item<C>) => {
      const list = ref.current[c] as Item<C>[];
      const prev = list.find((x) => x.id === item.id);
      // 수정 시 빠진 사진 파일 정리
      if (prev) await deletePhotos(photosOf(prev).filter((p) => !photosOf(item).includes(p)));
      // 사진 정리를 기다리는 동안 다른 저장(자동 급식·가족 동기화 등)이 있었을 수 있음 → 최신 목록 기준
      const latest = ref.current[c] as Item<C>[];
      await persist(c, [item, ...latest.filter((x) => x.id !== item.id)] as PetDb[C]);
    },
    [persist],
  );

  const remove = useCallback(
    async <C extends Collection>(c: C, id: string) => {
      const list = ref.current[c] as Item<C>[];
      const target = list.find((x) => x.id === id);
      if (!target) return;
      await deletePhotos(photosOf(target));
      if (c === 'schedules') await cancelReminder((target as Schedule).notificationId);
      if (c === 'vaccines' && (target as Vaccination).scheduleId) {
        const sid = (target as Vaccination).scheduleId!;
        const s = ref.current.schedules.find((x) => x.id === sid);
        await cancelReminder(s?.notificationId);
        await persist('schedules', ref.current.schedules.filter((x) => x.id !== sid));
      }
      await persist(c, (ref.current[c] as Item<C>[]).filter((x) => x.id !== id) as PetDb[C]);
    },
    [persist],
  );

  /** 반려동물 삭제: 관련 기록·사진·알림 모두 정리 */
  const removePet = useCallback(
    async (petId: string) => {
      const cur = ref.current;
      for (const s of cur.schedules.filter((x) => x.petId === petId)) await cancelReminder(s.notificationId);
      const owned = (Object.keys(COLLECTIONS) as Collection[]).filter((c) => c !== 'pets');
      for (const c of owned) {
        await deletePhotos((ref.current[c] as { petId: string }[]).filter((x) => x.petId === petId).flatMap(photosOf));
        await persist(c, (ref.current[c] as { petId: string }[]).filter((x) => x.petId !== petId) as never);
      }
      await deletePhotos(photosOf(ref.current.pets.find((p) => p.id === petId) ?? {}));
      const pets = ref.current.pets.filter((p) => p.id !== petId);
      await persist('pets', pets);
      if (currentPetId === petId) setCurrentPetId(firstPet(pets)?.id ?? '');
    },
    [persist, currentPetId, setCurrentPetId],
  );

  const mergePets = useCallback(
    async (fromId: string, toId: string) => {
      planMerge(ref.current, fromId, toId); // 반려동물이 없으면 여기서 멈춤 (아무것도 안 바꿈)
      let moved = 0;
      let dropped = 0;
      // 목록마다 그 순간의 최신 기록으로 다시 계산 (그사이 자동 급식 기록 등이 생겨도 잃지 않음)
      for (const c of MERGE_COLLECTIONS) {
        const plan = planMerge(ref.current, fromId, toId);
        const next = plan.lists[c] as { id: string; petId: string }[] | undefined;
        if (!next) continue;
        const prev = ref.current[c] as { id: string; petId: string }[];
        const kept = new Set(next.map((x) => x.id));
        const gone = prev.filter((x) => x.petId === fromId && !kept.has(x.id));
        moved += prev.filter((x) => x.petId === fromId).length - gone.length;
        dropped += gone.length;
        if (c === 'schedules') for (const s of gone as unknown as Schedule[]) await cancelReminder(s.notificationId);
        await deletePhotos(gone.flatMap(photosOf));
        await persist(c, next as never);
      }
      const from = ref.current.pets.find((p) => p.id === fromId);
      await deletePhotos(photosOf(from ?? {}));
      // 응급 카드 칸은 합칠 대상에 비어 있는 것만 채움
      await persist('pets', ref.current.pets.filter((p) => p.id !== fromId).map((p) => (p.id === toId && from ? fillEmergencyInfo(p, from) : p)));
      if (currentPetId === fromId) setCurrentPetId(toId);
      return { moved, dropped };
    },
    [persist, currentPetId, setCurrentPetId],
  );

  /** 일정 저장: 알림은 '일정 알림 맞추기'가 한 곳에서 순서대로 다시 검 (연타해도 알림이 두 번 걸리지 않게) */
  const saveSchedule = useCallback(
    async (s: Schedule) => {
      const prev = ref.current.schedules.find((x) => x.id === s.id);
      await persist('schedules', [{ ...s, notificationId: prev?.notificationId }, ...ref.current.schedules.filter((x) => x.id !== s.id)]);
    },
    [persist],
  );

  /** 이번 회차 끝: 반복 일정은 다음 회차로, 아니면 완료 */
  const finishOccurrence = (s: Schedule): Schedule =>
    s.repeat !== 'none' ? rollForward(s, new Date(new Date(s.dateTime).getTime() + 1)) : { ...s, done: true };

  /** 투약 일정 [줬어요]/[건너뜀]: 생활일지에 투약 기록을 남기고 이번 회차를 끝냄 */
  const recordDose = useCallback(
    async (id: string, status: DoseStatus) => {
      const s = ref.current.schedules.find((x) => x.id === id);
      if (!s || s.done) return;
      await upsert('logs', doseLog(s, status, new Date(), newId()));
      await saveSchedule(finishOccurrence(s));
    },
    [upsert, saveSchedule],
  );

  const toggleScheduleDone = useCallback(
    async (id: string) => {
      const s = ref.current.schedules.find((x) => x.id === id);
      if (!s) return;
      // 투약 일정 완료 = [줬어요] (시간을 생활일지에 남김)
      if (isDoseType(s.type) && !s.done) return recordDose(id, 'given');
      if (isDoseType(s.type) && s.done) {
        // 완료를 되돌리면 이 회차에 남긴 투약 기록도 지움
        const log = doseForOccurrence(ref.current.logs, s);
        if (log) await remove('logs', log.id);
      }
      // 반복 일정의 '완료' = 이번 회차 끝 → 다음 회차로 이동
      const next =
        s.repeat !== 'none' && !s.done
          ? rollForward(s, new Date(new Date(s.dateTime).getTime() + 1))
          : { ...s, done: !s.done };
      await saveSchedule(next);
    },
    [saveSchedule, recordDose, remove],
  );

  /** 접종 저장: 다음 접종일이 있으면 일정·알림 자동 등록 (하루 전 알림) */
  const saveVaccine = useCallback(
    async (v: Vaccination) => {
      let scheduleId = v.scheduleId;
      if (v.nextDate) {
        const [y, m, d] = v.nextDate.split('-').map(Number);
        scheduleId ??= newId();
        await saveSchedule({
          id: scheduleId,
          petId: v.petId,
          ...preventionSchedule(v.name),
          memo: v.hospital ? `병원: ${v.hospital}` : '',
          dateTime: new Date(y, m - 1, d, 10, 0).toISOString(),
          remindBefore: 1440,
          repeat: 'none',
          done: false,
        });
      } else if (scheduleId) {
        await remove('schedules', scheduleId);
        scheduleId = undefined;
      }
      await upsert('vaccines', { ...v, scheduleId });
    },
    [saveSchedule, remove, upsert],
  );

  /** 자동 급식기: 지난 급식 시간을 식사 기록으로 (앱 켤 때·1분마다·앞으로 돌아올 때) */
  const tickFeeders = useCallback(async () => {
    const r = runFeeders(ref.current.feeders, ref.current.logs, new Date());
    if (r.logs.length) await persist('logs', [...r.logs, ...ref.current.logs]);
    if (r.plans.length) {
      const next = new Map(r.plans.map((p) => [p.id, p]));
      // 그사이 바뀐 급식기 설정은 그대로 두고 '어디까지 기록했는지'만 갱신
      await persist('feeders', ref.current.feeders.map((p) => (next.has(p.id) ? { ...p, generatedUntil: next.get(p.id)!.generatedUntil } : p)));
    }
  }, [persist]);

  /**
   * 영양제 자동 기록: 시간이 지난 회차를 '줬어요'로 생활일지에 남기고 일정을 다음 회차로
   * (기록 ID 가 회차마다 정해져 있어 가족 폰 두 대가 같이 만들어도 한 줄)
   */
  const autoDoseChain = useRef<Promise<void>>(Promise.resolve());
  const tickAutoDoses = useCallback(() => {
    // 한 번에 하나씩 (앱 켤 때·1분마다·일정이 바뀔 때가 겹쳐도 기록이 두 번 생기지 않게)
    const next = autoDoseChain.current.then(autoDoseOnce, autoDoseOnce).catch(() => undefined);
    autoDoseChain.current = next;
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persist]);
  async function autoDoseOnce() {
    const before = ref.current.schedules;
    const r = runAutoDoses(before, ref.current.logs, new Date());
    if (!r.schedules.length) return;
    if (r.logs.length) {
      const have = new Set(ref.current.logs.map((l) => l.id));
      const fresh = r.logs.filter((l) => !have.has(l.id));
      if (fresh.length) await persist('logs', [...fresh, ...ref.current.logs]);
    }
    const next = new Map(r.schedules.map((s) => [s.id, s]));
    const was = new Map(before.map((s) => [s.id, s.dateTime]));
    // 그사이 바뀐 일정(시간을 고쳤거나 직접 [줬어요])은 건드리지 않음
    await persist(
      'schedules',
      ref.current.schedules.map((s) => {
        const n = next.get(s.id);
        return n && s.dateTime === was.get(s.id) && !s.done ? { ...s, dateTime: n.dateTime, done: n.done } : s;
      }),
    );
  }

  /** 급식 알림 다시 예약: 급식기·예외가 바뀌었거나 6시간이 지났을 때만 (앞으로 7일) */
  const planned = useRef<{ sig: string; at: number }>({ sig: '', at: 0 });
  const replanReminders = useCallback(async () => {
    const plans = ref.current.feeders;
    const sig = JSON.stringify(plans.map((p) => [p.id, p.enabled, p.slots, p.overrides ?? [], p.food, p.name]));
    if (sig === planned.current.sig && Date.now() - planned.current.at < REPLAN_MS) return;
    planned.current = { sig, at: Date.now() };
    const old = await loadList<string>(FEEDER_NOTIFS_KEY);
    for (const id of old) await cancelReminder(id);
    const name = (petId: string) => ref.current.pets.find((p) => p.id === petId)?.name ?? '';
    const ids: string[] = [];
    for (const r of feederReminders(plans, name, new Date())) {
      const id = await scheduleReminder({
        title: r.title,
        body: r.body,
        dateTime: r.at.toISOString(),
        remindBefore: 0,
        repeat: 'none',
        done: false,
        channelId: PET_CHANNEL,
      }).catch(() => undefined);
      if (id) ids.push(id);
    }
    await saveList(FEEDER_NOTIFS_KEY, ids);
  }, []);

  useEffect(() => {
    if (ready) void replanReminders();
  }, [ready, db.feeders, db.pets, replanReminders]);

  /**
   * 일정 알림 맞추기 (한 곳에서, 한 번에 하나씩)
   * - 장부에 적힌 이 폰의 알림과 지금 일정을 비교해서 바뀐 것만 취소·재예약
   * - 똑같은 일정이 여럿이면 알림은 하나만, 끝난·지운 일정의 알림은 취소
   * - '하루 요약'이면 일정별 알림은 모두 끄고 매일 정한 시각에 요약 알림 1개 (앞으로 7일)
   */
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const reminderChain = useRef<Promise<void>>(Promise.resolve());
  const summaryPlanned = useRef<{ sig: string; at: number }>({ sig: '', at: 0 });
  const syncScheduleReminders = useCallback(() => {
    const run = async () => {
      const cur = ref.current;
      const mode = notifyRef.current;
      const name = (id: string) => cur.pets.find((p) => p.id === id)?.name ?? '';
      const [rawBook] = await loadList<NotifBook>(SCHEDULE_NOTIFS_KEY);
      const book: NotifBook = { ...(rawBook && typeof rawBook === 'object' ? rawBook : {}) };
      // 예전 버전이 건 알림(장부에 없음)도 한 번 정리되도록 장부에 올림
      for (const x of cur.schedules) if (x.notificationId && !book[x.id]) book[x.id] = { id: x.notificationId, sig: '' };
      const wanted = mode.mode === 'each' ? reminderTargets(cur.schedules) : new Set<string>();
      const byId = new Map(cur.schedules.map((x) => [x.id, x]));
      let changed = false;
      for (const [sid, entry] of Object.entries(book)) {
        const x = byId.get(sid);
        if (x && wanted.has(sid) && entry.sig === reminderSig(x, name(x.petId))) continue;
        await cancelReminder(entry.id);
        delete book[sid];
        changed = true;
      }
      for (const sid of wanted) {
        if (book[sid]) continue;
        const x = byId.get(sid)!;
        const id = await schedulePetReminder(x, cur.pets).catch(() => undefined);
        if (id) {
          book[sid] = { id, sig: reminderSig(x, name(x.petId)) };
          changed = true;
        }
      }
      if (changed || rawBook === undefined) await saveList(SCHEDULE_NOTIFS_KEY, [book]);

      // 하루 요약 알림
      const summaries = mode.mode === 'summary' ? dailySummaries(cur.schedules, cur.pets, new Date(), mode.summaryHour) : [];
      const sumSig = JSON.stringify(summaries.map((n) => [n.at.getTime(), n.title, n.body]));
      if (sumSig !== summaryPlanned.current.sig || Date.now() - summaryPlanned.current.at > REPLAN_MS) {
        summaryPlanned.current = { sig: sumSig, at: Date.now() };
        const old = await loadList<string>(SUMMARY_NOTIFS_KEY);
        for (const id of old) await cancelReminder(id);
        const ids: string[] = [];
        for (const n of summaries) {
          const id = await scheduleReminder({ title: n.title, body: n.body, dateTime: n.at.toISOString(), remindBefore: 0, repeat: 'none', done: false, channelId: PET_CHANNEL }).catch(() => undefined);
          if (id) ids.push(id);
        }
        await saveList(SUMMARY_NOTIFS_KEY, ids);
      }

      // 일정 목록의 🔔 표시만 맞춤 (그사이 바뀐 일정 내용은 그대로 두고 알림 번호만)
      const latest = ref.current.schedules;
      if (latest.some((x) => (x.notificationId ?? undefined) !== book[x.id]?.id)) {
        await persist('schedules', latest.map((x) => (x.notificationId === book[x.id]?.id ? x : { ...x, notificationId: book[x.id]?.id })), true);
      }
    };
    const next = reminderChain.current.then(run, run).catch(() => undefined);
    reminderChain.current = next;
    return next;
  }, [persist]);

  useEffect(() => {
    if (ready) void syncScheduleReminders();
  }, [ready, db.schedules, db.pets, notify, syncScheduleReminders]);

  const setNotify = useCallback(async (n: NotifySettings) => {
    const v = readNotifySettings(n);
    setNotifyState(v);
    await saveList(NOTIFY_SETTINGS_KEY, [v]);
  }, []);

  /** 저녁 기록 알림 맞추기 (한 번에 하나씩): 앞으로 7일 치를 걸어 두고, 오늘 기록이 생기면 오늘 것을 취소 */
  const eveningRef = useRef(evening);
  eveningRef.current = evening;
  const eveningChain = useRef<Promise<void>>(Promise.resolve());
  /** 앱을 켠 뒤 한 번 다시 걸었는지 (폰이 예약을 지웠을 수 있어서) */
  const eveningFresh = useRef(false);
  const syncEvening = useCallback(() => {
    const run = async () => {
      const cur = ref.current;
      const [raw] = await loadList<EveningBook>(EVENING_NOTIFS_KEY);
      const book: EveningBook = { ...(raw && typeof raw === 'object' ? raw : {}) };
      const plan = planEvening(book, eveningNotices(eveningRef.current, cur.pets, cur.logs, cur.weights, new Date()), !eveningFresh.current);
      eveningFresh.current = true;
      if (!plan.cancel.length && !plan.add.length) return;
      for (const k of plan.cancel) {
        await cancelReminder(book[k].id);
        delete book[k];
      }
      for (const n of plan.add) {
        const id = await scheduleReminder({ title: n.title, body: n.body, dateTime: n.at.toISOString(), remindBefore: 0, repeat: 'none', done: false, channelId: PET_CHANNEL }).catch(() => undefined);
        if (id) book[n.key] = { id, sig: eveningSig(n) };
      }
      await saveList(EVENING_NOTIFS_KEY, [book]);
    };
    const next = eveningChain.current.then(run, run).catch(() => undefined);
    eveningChain.current = next;
    return next;
  }, []);

  useEffect(() => {
    if (ready) void syncEvening();
  }, [ready, db.pets, db.logs, db.weights, evening, syncEvening]);

  /** 시험 알림: 5초 뒤 하나. 권한이 없거나 예약에 실패하면 false */
  const testEvening = useCallback(async () => {
    if (!(await initNotifications('반려동물 일정', PET_CHANNEL).catch(() => false))) return false;
    const id = await scheduleReminder({ title: '🐾 다로펫 시험 알림', body: '이 폰에서 알림이 잘 와요.', dateTime: new Date(Date.now() + 5_000).toISOString(), remindBefore: 0, repeat: 'none', done: false, channelId: PET_CHANNEL }).catch(() => undefined);
    return !!id;
  }, []);

  const setEvening = useCallback(async (e: EveningSettings) => {
    const v = readEveningSettings(e);
    setEveningState(v);
    await saveList(EVENING_SETTINGS_KEY, [v]);
    return v.on ? initNotifications('반려동물 일정', PET_CHANNEL).catch(() => false) : true;
  }, []);

  useEffect(() => {
    if (ready) void tickAutoDoses();
  }, [ready, db.schedules, tickAutoDoses]);

  useEffect(() => {
    if (!ready) return;
    void tickFeeders();
    const timer = setInterval(() => {
      void tickFeeders();
      void tickAutoDoses();
      void replanReminders();
      void syncScheduleReminders();
      void syncEvening();
    }, 60_000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        void tickFeeders();
        void tickAutoDoses();
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [ready, tickFeeders, tickAutoDoses, syncScheduleReminders, syncEvening]);

  const saveFeeder = useCallback(
    async (f: FeederPlan) => {
      await tickFeeders(); // 바꾸기 전 급식까지 먼저 기록
      const saved: FeederPlan = { ...f, generatedUntil: new Date().toISOString() };
      await persist('feeders', [saved, ...ref.current.feeders.filter((x) => x.id !== f.id)]);
    },
    [persist, tickFeeders],
  );

  const loadSample = useCallback(async () => {
    const sample = buildSample(new Date());
    // 일정·접종은 알림 예약 경로를 그대로 타도록 별도 저장
    for (const c of ['pets', 'visits', 'labs', 'weights', 'logs', 'feeders'] as const) {
      await persist(c, [...(sample[c] as never[]), ...(ref.current[c] as never[])] as never);
    }
    for (const s of sample.schedules) await saveSchedule(s);
    for (const v of sample.vaccines) await saveVaccine(v);
    setCurrentPetId(sample.pets[0].id);
    await tickFeeders();
  }, [persist, saveSchedule, saveVaccine, setCurrentPetId, tickFeeders]);

  const restoreBackup = useCallback(
    async (backup: PetDb, opts: { keepPhotos?: boolean } = {}) => {
      let ok = true;
      // 백업 속 사진(data URI)도 IndexedDB 로 (못 옮기면 그대로)
      const incoming = await mapPhotos(backup, async (u) => (isDataUri(u) ? ((await webPhotos.put(u)) ?? u) : u));
      // 반려동물 먼저 (일정 알림 제목에 이름이 필요). 일정은 이 폰에서 알림을 다시 예약
      for (const c of BACKUP_COLLECTIONS) {
        if (c === 'schedules' || !incoming[c].length) continue;
        const merged = mergeRestore(ref.current, incoming, opts)[c];
        ok = (await persist(c, merged as never)) && ok;
      }
      for (const sch of incoming.schedules) await saveSchedule(sch);
      if (!ref.current.pets.some((p) => p.id === currentPetId) && ref.current.pets[0]) setCurrentPetId(firstPet(ref.current.pets)!.id);
      return ok;
    },
    [persist, saveSchedule, currentPetId, setCurrentPetId],
  );

  const importScan = useCallback(
    async (petId: string, items: ImportItem[], opts: ImportOptions): Promise<ImportSummary> => {
      const sum: ImportSummary = { vaccines: 0, visits: 0, labs: 0, weights: 0, schedules: 0 };
      const history: Schedule[] = [];
      const chosen = items.filter((i) => i.selected);
      // 같은 사진 파일을 여러 기록이 공유하면 삭제 시 함께 지워지므로 한 기록에만 첨부 (진료 우선, 없으면 검사)
      const photoTarget = chosen.find((i) => i.kind === 'visit') ?? chosen.find((i) => i.kind === 'lab');
      const photosFor = (it: ImportItem) => (it === photoTarget ? (opts.photoUris ?? []).slice(0, MAX_PHOTOS) : []);
      for (const it of chosen) {
        if (it.kind === 'vaccine') {
          const v = it.data;
          // 다음 접종일이 있으면 saveVaccine 이 일정·알림을 자동 등록
          await saveVaccine({ id: newId(), petId, name: v.name, date: v.date, nextDate: v.nextDate ?? undefined, hospital: v.hospital });
          sum.vaccines++;
          if (v.nextDate) sum.schedules++;
          history.push({ id: newId(), petId, ...preventionSchedule(v.name), memo: v.hospital, dateTime: at10(v.date), remindBefore: 0, repeat: 'none', done: true });
        } else if (it.kind === 'visit') {
          const v = it.data;
          await upsert('visits', {
            id: newId(),
            petId,
            date: v.date,
            hospital: v.hospital,
            reason: v.reason,
            diagnosis: v.diagnosis,
            treatment: v.treatment,
            cost: v.cost ?? undefined,
            photos: photosFor(it),
          });
          sum.visits++;
          history.push({ id: newId(), petId, type: 'hospital', title: `${v.reason} (진료)`, memo: v.hospital, dateTime: at10(v.date), remindBefore: 0, repeat: 'none', done: true });
        } else if (it.kind === 'lab') {
          const l = it.data;
          await upsert('labs', {
            id: newId(),
            petId,
            date: l.date,
            title: l.title,
            memo: '건강수첩 사진에서 가져옴',
            items: l.items.map((i) => ({ name: i.name, value: i.value, unit: i.unit, refMin: i.refMin ?? undefined, refMax: i.refMax ?? undefined })),
            photos: photosFor(it),
          });
          sum.labs++;
        } else if (it.kind === 'weight') {
          await upsert('weights', { id: newId(), petId, date: it.data.date, kg: it.data.kg });
          sum.weights++;
        } else {
          const f = it.data;
          await saveSchedule({
            id: newId(),
            petId,
            type: FOLLOW_TYPE[f.type] ?? 'etc',
            title: f.title,
            memo: '건강수첩 사진에서 등록',
            dateTime: at10(f.date),
            remindBefore: 1440,
            repeat: 'none',
            done: false,
          });
          sum.schedules++;
        }
      }
      // 과거 일정 동기화: 지난 진료·접종을 '완료' 일정으로 (같은 날 같은 제목은 건너뜀)
      if (opts.syncHistory) {
        const dayOf = (iso: string) => iso.slice(0, 10);
        for (const h of history) {
          const exists = ref.current.schedules.some((s) => s.petId === petId && s.title === h.title && dayOf(new Date(s.dateTime).toISOString()) === dayOf(h.dateTime));
          if (exists) continue;
          await saveSchedule(h);
          sum.schedules++;
        }
      }
      return sum;
    },
    [saveVaccine, upsert, saveSchedule],
  );

  /** 다른 가족이 바꾼 기록 반영: 형식 검사 → 내 사진·알림 유지 → 일정 알림은 이 폰에서 다시 예약 */
  const applyRemote = useCallback(
    async (changes: RemoteChange[]) => {
      // 최초 로드 전에 반영하면 로드가 끝날 때 옛 목록으로 덮여 기록이 사라짐
      await loadGate.promise;
      const byCol = new Map<Collection, RemoteChange[]>();
      for (const ch of changes) {
        if (!(ch.collection in COLLECTIONS)) continue;
        const c = ch.collection as Collection;
        byCol.set(c, [...(byCol.get(c) ?? []), ch]);
      }
      // 반려동물 먼저 (일정 알림 제목에 이름이 필요)
      const order = (Object.keys(COLLECTIONS) as Collection[]).filter((c) => byCol.has(c));
      for (const c of order) {
        let list = [...(ref.current[c] as unknown as Row[])];
        const edits: RowEdit<Row>[] = [];
        for (const ch of byCol.get(c)!) {
          const local = list.find((x) => x.id === ch.id);
          if (ch.data === null) {
            if (!local) continue;
            await deletePhotos(photosOf(local));
            if (c === 'schedules') await cancelReminder((local as unknown as Schedule).notificationId);
            list = list.filter((x) => x.id !== ch.id);
            edits.push({ id: ch.id, row: null });
            continue;
          }
          // 가족이 붙인 사진 아이디대로 이 폰의 사진 목록을 맞춤 (없는 사진은 가족 사진 보관함에서 받아 옴)
          const { row: merged, drop } = applyRemotePhotos(c, mergeLocal(ch.data, local, REMOTE_DEFAULTS[c] ?? {}), local) as { row: Row; drop: string[] };
          if (merged.id !== ch.id || !COLLECTIONS[c](merged)) continue; // 형식이 맞지 않으면 무시
          if (drop.length) await deletePhotos(drop);
          list = [merged, ...list.filter((x) => x.id !== ch.id)];
          edits.push({ id: ch.id, row: merged });
        }
        // 알림 예약 등을 기다리는 동안 이 폰에서 새로 저장한 기록이 사라지지 않게 최신 목록에 변경분만 적용
        const fresh = replayRows(ref.current[c] as unknown as Row[], edits);
        await persist(c, fresh as unknown as PetDb[typeof c], true);
      }
      const db = ref.current;
      const gotNewPet = (byCol.get('pets') ?? []).some((ch) => ch.data !== null);
      const counts = recordCounts(db);
      if (!db.pets.some((p) => p.id === currentPetId)) {
        const first = firstPet(db.pets)?.id;
        if (first) setCurrentPetId(first);
      } else if (gotNewPet && currentPetId && !counts.get(currentPetId)) {
        // 가족에 처음 들어간 폰: 기록 없는 내 반려동물 대신 가족 기록이 있는 반려동물을 보여 줌
        const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
        if (best && best[1] > 0) setCurrentPetId(best[0]);
      }
    },
    [persist, currentPetId, setCurrentPetId],
  );

  const syncSource = useMemo<SyncSource>(
    () => ({
      snapshot: () =>
        (Object.keys(COLLECTIONS) as Collection[]).flatMap((c) => diffList(c, [], ref.current[c] as unknown as Row[])),
      applyRemote,
      whenReady: () => loadGate.promise,
      photoIds: () => referencedPhotoIds(ref.current),
      subscribe: (fn) => {
        listeners.current.add(fn);
        if (pendingOps.current.length) {
          const ops = pendingOps.current;
          pendingOps.current = [];
          fn(ops);
        }
        return () => listeners.current.delete(fn);
      },
    }),
    [applyRemote],
  );

  const value = useMemo<AppData>(
    () => ({
      ready,
      db,
      currentPetId,
      setCurrentPetId,
      saveError,
      upsert,
      remove,
      removePet,
      mergePets,
      saveSchedule,
      toggleScheduleDone,
      recordDose,
      saveVaccine,
      saveFeeder,
      loadSample,
      restoreBackup,
      importScan,
      syncSource,
      notify,
      setNotify,
      evening,
      setEvening,
      testEvening,
    }),
    [ready, db, currentPetId, setCurrentPetId, saveError, upsert, remove, removePet, mergePets, saveSchedule, toggleScheduleDone, recordDose, saveVaccine, saveFeeder, loadSample, restoreBackup, importScan, syncSource, notify, setNotify, evening, setEvening, testEvening],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppData(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppDataProvider 가 필요해요');
  return v;
}

/** 현재 선택된 반려동물 */
export function useCurrentPet() {
  const { db, currentPetId } = useAppData();
  return db.pets.find((p) => p.id === currentPetId) ?? null;
}
