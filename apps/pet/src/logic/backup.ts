/**
 * 백업 파일 (내보내기·복원)
 * - 내보내기: 이 폰의 모든 기록을 JSON 한 파일로 (사진은 기록 안에 그대로 포함)
 * - 복원: 형식 검사를 통과한 기록만 받아들이고, 기존 기록은 지우지 않음
 *   (같은 기록은 백업 내용으로 바꾸고, 없는 기록은 더함)
 * - 폰마다 다른 값(일정 알림 번호)은 백업에 넣지 않음
 * - '기록만' 백업(photos: false)은 사진을 빼고 만듦 → 복원할 때 지금 있는 사진은 그대로 둠
 */
import type { Collection, PetDb } from '../types.ts';
import { isFeeder, isLab, isLog, isPet, isSchedule, isVaccine, isVisit, isWeight } from './validate.ts';

export const BACKUP_FORMAT = 'daro-pet-backup';
export const BACKUP_VERSION = 1;
/** 너무 큰 파일은 열지 않음 (웹 저장 공간 한도보다 넉넉히) */
export const MAX_BACKUP_CHARS = 50_000_000;

export const BACKUP_COLLECTIONS: Collection[] = ['pets', 'visits', 'labs', 'vaccines', 'weights', 'logs', 'schedules', 'feeders'];

const VALIDATORS: { [K in Collection]: (x: unknown) => x is PetDb[K][number] } = {
  pets: isPet,
  visits: isVisit,
  labs: isLab,
  vaccines: isVaccine,
  weights: isWeight,
  logs: isLog,
  schedules: isSchedule,
  feeders: isFeeder,
};

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  /** false = 사진을 뺀 '기록만' 백업 (없으면 사진 포함) */
  photos?: boolean;
  data: PetDb;
}

export function emptyDb(): PetDb {
  return { pets: [], visits: [], labs: [], vaccines: [], weights: [], logs: [], schedules: [], feeders: [] };
}

export function buildBackup(db: PetDb, now: Date = new Date(), opts: { photos?: boolean } = {}): BackupFile {
  const data = emptyDb();
  for (const c of BACKUP_COLLECTIONS) (data[c] as unknown[]) = [...(db[c] as unknown[])];
  // 알림 번호는 이 폰에서만 의미가 있음
  data.schedules = db.schedules.map(({ notificationId: _n, ...rest }) => rest);
  const file: BackupFile = { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
  if (opts.photos === false) file.photos = false;
  return file;
}

/** 파일 이름: daro-pet-backup-2026-12-15.json */
export function backupFileName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${BACKUP_FORMAT}-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`;
}

export type ParseResult =
  | { ok: true; db: PetDb; exportedAt: string; skipped: number; withPhotos: boolean }
  | { ok: false; error: string };

/** 백업 파일 읽기: 형식 검사 통과한 항목만, 같은 id 중복은 첫 항목만 */
export function parseBackup(text: string): ParseResult {
  if (text.length > MAX_BACKUP_CHARS) return { ok: false, error: '파일이 너무 커요.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: '백업 파일 형식이 아니에요.' };
  }
  const o = raw as Partial<BackupFile> | null;
  if (!o || typeof o !== 'object' || o.format !== BACKUP_FORMAT || typeof o.data !== 'object' || o.data === null) {
    return { ok: false, error: '다로펫 백업 파일이 아니에요.' };
  }
  if (typeof o.version !== 'number' || o.version > BACKUP_VERSION) {
    return { ok: false, error: '더 새 버전 앱에서 만든 백업이에요. 앱을 업데이트한 뒤 다시 시도해 주세요.' };
  }
  const db = emptyDb();
  let skipped = 0;
  for (const c of BACKUP_COLLECTIONS) {
    const list = (o.data as unknown as Record<string, unknown>)[c];
    if (list === undefined) continue;
    if (!Array.isArray(list)) return { ok: false, error: '백업 파일이 손상됐어요.' };
    const seen = new Set<string>();
    for (const item of list) {
      if (!VALIDATORS[c](item) || seen.has((item as { id: string }).id)) {
        skipped++;
        continue;
      }
      seen.add((item as { id: string }).id);
      const clean = c === 'schedules' ? (({ notificationId: _n, ...rest }) => rest)(item as { notificationId?: string }) : item;
      (db[c] as unknown[]).push(clean);
    }
  }
  return { ok: true, db, exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : '', skipped, withPhotos: o.photos !== false };
}

export interface RestorePlan {
  /** 새로 더해지는 기록 수 */
  added: number;
  /** 같은 기록이 있어 백업 내용으로 바뀌는 수 */
  replaced: number;
  /** 반려동물 이름 (확인 창에 보여 줌) */
  petNames: string[];
}

export function planRestore(current: PetDb, incoming: PetDb): RestorePlan {
  let added = 0;
  let replaced = 0;
  for (const c of BACKUP_COLLECTIONS) {
    const have = new Set((current[c] as { id: string }[]).map((x) => x.id));
    for (const x of incoming[c] as { id: string }[]) {
      if (have.has(x.id)) replaced++;
      else added++;
    }
  }
  return { added, replaced, petNames: incoming.pets.map((p) => p.name) };
}

type WithPhotos = { id: string; photo?: unknown; photos?: unknown };

/**
 * 복원 결과 계산 (기존 기록은 지우지 않음)
 * - 백업에 없는 반려동물의 기록이 백업에 있으면 그대로 받음 (형식 검사는 이미 통과)
 * - keepPhotos: '기록만' 백업을 복원할 때 → 같은 기록의 지금 사진은 그대로 둠
 */
export function mergeRestore(current: PetDb, incoming: PetDb, opts: { keepPhotos?: boolean } = {}): PetDb {
  const out = emptyDb();
  for (const c of BACKUP_COLLECTIONS) {
    const cur = current[c] as WithPhotos[];
    let inc = incoming[c] as WithPhotos[];
    if (opts.keepPhotos) {
      const byId = new Map(cur.map((x) => [x.id, x]));
      inc = inc.map((x) => {
        const old = byId.get(x.id);
        if (!old) return x;
        const next: WithPhotos = { ...x };
        if (old.photo !== undefined) next.photo = old.photo;
        if (old.photos !== undefined) next.photos = old.photos;
        return next;
      });
    }
    const ids = new Set(inc.map((x) => x.id));
    (out[c] as unknown[]) = [...inc, ...cur.filter((x) => !ids.has(x.id))];
  }
  return out;
}
