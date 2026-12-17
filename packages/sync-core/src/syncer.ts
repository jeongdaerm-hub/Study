import type { SyncConfig } from './config.ts';
import {
  fetchFamily,
  fetchItems,
  friendly,
  PAGE,
  refreshSession,
  rpc,
  signUpAnonymous,
  sendEmailCode,
  signOut,
  SyncError,
  upsertItem,
  upsertItems,
  BATCH,
  verifyEmailCode,
  type FamilyInfo,
  type Session,
} from './client.ts';
import { deletePhoto, downloadPhoto, uploadPhoto, type UploadResult } from './photos.ts';
import { EMPTY_STATE, enqueue, keyOf, planPull, pullFrom, sameShared, sanitizeState, type OutboxOp, type RemoteChange, type SyncState } from './engine.ts';

/** 앱이 주는 저장소 (AsyncStorage 등) */
export interface KeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface SyncStatus {
  configured: boolean;
  session: { email: string; userId: string } | null;
  family: FamilyInfo | null;
  syncing: boolean;
  pending: number;
  lastSyncedAt: number | null;
  error: string | null;
  /** 다른 가족이 먼저 바꿔서 그쪽 값으로 맞춘 횟수 (이번 실행) */
  conflicts: number;
}

export interface SyncerOptions {
  config: SyncConfig | null;
  kv: KeyValue;
  /** 저장 키 앞부분 (앱별) */
  namespace: string;
  /** 받은 변경을 앱에 반영 (이때는 다시 보내지 않음) */
  applyRemote: (changes: RemoteChange[]) => Promise<void>;
  /** 처음 가족에 들어갈 때 이 폰의 기록 전체 */
  snapshot: () => OutboxOp[];
  /** 앱이 저장된 기록을 다 읽을 때까지 기다림. 그 전에 받은 기록을 반영하면 최초 로드가 덮어써서 사라짐 */
  whenReady?: () => Promise<void>;
  onStatus?: (s: SyncStatus) => void;
}

/**
 * 가족 공유 동기화 관리자
 *  sync() = ① 보낼 목록 전송(버전 검사) → ② 새 기록 받기
 */
export class Syncer {
  private opts: SyncerOptions;
  private state: SyncState = EMPTY_STATE;
  private session: Session | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  /** 다음 동기화에서 가족 기록을 처음부터 다시 받기 */
  private refetch = false;
  status: SyncStatus;

  constructor(opts: SyncerOptions) {
    this.opts = opts;
    this.status = { configured: !!opts.config, session: null, family: null, syncing: false, pending: 0, lastSyncedAt: null, error: null, conflicts: 0 };
  }

  private get kState() {
    return `${this.opts.namespace}:sync-state:v1`;
  }
  private get kSession() {
    return `${this.opts.namespace}:sync-session:v1`;
  }
  private kRefetch(tag: string) {
    return `${this.opts.namespace}:sync-refetch:${tag}`;
  }

  private emit(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch, pending: this.state.outbox.length };
    this.opts.onStatus?.(this.status);
  }

  private async saveState() {
    await this.opts.kv.set(this.kState, JSON.stringify(this.state)).catch(() => undefined);
  }

  private async saveSession() {
    if (this.session) await this.opts.kv.set(this.kSession, JSON.stringify(this.session)).catch(() => undefined);
    else await this.opts.kv.remove(this.kSession).catch(() => undefined);
  }

  /** 앱 시작 시: 저장된 로그인·동기화 상태 불러오기 */
  async init(): Promise<void> {
    try {
      this.state = sanitizeState(JSON.parse((await this.opts.kv.get(this.kState)) ?? 'null'));
      const s = JSON.parse((await this.opts.kv.get(this.kSession)) ?? 'null') as Session | null;
      if (s && typeof s.refreshToken === 'string' && typeof s.userId === 'string') this.session = s;
    } catch {
      this.state = EMPTY_STATE;
    }
    this.emit({ session: this.session ? { email: this.session.email, userId: this.session.userId } : null });
  }

  private cfg(): SyncConfig {
    if (!this.opts.config) throw new SyncError('server', '가족 공유 서버가 아직 연결되지 않았어요.');
    return this.opts.config;
  }

  /** 만료 1분 전이면 새로 고침 */
  private async token(): Promise<string> {
    if (!this.session) throw new SyncError('unauthorized', friendly('unauthorized'));
    if (Date.now() > this.session.expiresAt - 60_000) {
      try {
        this.session = await refreshSession(this.cfg(), this.session);
        await this.saveSession();
      } catch (e) {
        if (e instanceof SyncError && e.code === 'unauthorized') await this.forgetSession();
        throw e;
      }
    }
    return this.session.accessToken;
  }

  private async forgetSession() {
    this.session = null;
    await this.saveSession();
    this.emit({ session: null, family: null });
  }

  // ── 로그인 ──
  async sendCode(email: string) {
    await sendEmailCode(this.cfg(), email);
  }

  async verifyCode(email: string, code: string) {
    this.session = await verifyEmailCode(this.cfg(), email, code);
    await this.saveSession();
    this.emit({ session: { email: this.session.email, userId: this.session.userId }, error: null });
    await this.refreshFamily();
  }

  /** 계정이 없으면 이메일 없는 계정을 만듦 (가족 만들기·참여 직전) */
  private async ensureSession() {
    if (this.session) return;
    this.session = await signUpAnonymous(this.cfg());
    await this.saveSession();
    this.emit({ session: { email: this.session.email, userId: this.session.userId }, error: null });
  }

  /** 다른 서버 기능(사진 인식 등)에 쓸 로그인 토큰. 로그인이 없으면 익명으로 만듦 */
  async accessToken(): Promise<string> {
    await this.ensureSession();
    return this.token();
  }

  async logout() {
    if (this.session && this.opts.config) await signOut(this.opts.config, this.session);
    this.state = EMPTY_STATE;
    await this.saveState();
    await this.forgetSession();
  }

  // ── 가족 ──
  async refreshFamily(): Promise<FamilyInfo | null> {
    const family = await fetchFamily(this.cfg(), await this.token());
    // 처음 들어간 가족이면 이 폰의 기록 전체(snapshot)를 보냄 → 앱이 기록을 다 읽은 뒤여야 함
    if (family && this.state.familyId !== family.id) await this.opts.whenReady?.();
    if (family && this.state.familyId !== family.id) {
      // 처음 들어간 가족: 이 폰의 기록을 가족에 합치고 처음부터 받기
      this.state = { familyId: family.id, cursor: 0, revs: {}, outbox: enqueue([], this.opts.snapshot()) };
      await this.saveState();
    } else if (!family && this.state.familyId) {
      this.state = EMPTY_STATE;
      await this.saveState();
    }
    this.emit({ family });
    return family;
  }

  async createFamily(familyName: string, myName: string) {
    await this.ensureSession();
    await rpc(this.cfg(), await this.token(), 'create_family', { family_name: familyName, my_name: myName });
    await this.refreshFamily();
    await this.sync();
  }

  async joinFamily(code: string, myName: string) {
    await this.ensureSession();
    await rpc(this.cfg(), await this.token(), 'join_family', { invite_code: code, my_name: myName });
    await this.refreshFamily();
    await this.sync();
  }

  async createInvite(): Promise<string> {
    return rpc<string>(this.cfg(), await this.token(), 'create_invite');
  }

  /** 우리 가족의 초대 코드를 모두 중지 (코드가 모르는 사람에게 퍼졌을 때) */
  async revokeInvites(): Promise<number> {
    return rpc<number>(this.cfg(), await this.token(), 'revoke_invites');
  }

  /** 방장만: 멤버 내보내기 */
  async removeMember(userId: string) {
    await rpc(this.cfg(), await this.token(), 'remove_member', { target: userId });
    await this.refreshFamily();
  }

  /** 가족 나가기: 이 폰의 기록은 그대로 남음 (가족 기록에서만 빠짐) */
  async leaveFamily() {
    await rpc(this.cfg(), await this.token(), 'leave_family');
    this.state = EMPTY_STATE;
    await this.saveState();
    this.emit({ family: null });
  }

  // ── 가족 사진 보관함 ──
  /** 사진을 주고받을 수 있는 가족 (로그인 + 가족 있음, 없으면 null). 계정을 새로 만들지 않음 */
  get photoFamilyId(): string | null {
    return this.opts.config && this.session && this.state.familyId ? this.state.familyId : null;
  }

  async uploadPhoto(id: string, jpeg: Blob): Promise<UploadResult> {
    const fid = this.photoFamilyId;
    if (!fid) throw new SyncError('not_in_family', friendly('not_in_family'));
    return uploadPhoto(this.cfg(), await this.token(), fid, id, jpeg);
  }

  async downloadPhoto(id: string): Promise<Blob | null> {
    const fid = this.photoFamilyId;
    if (!fid) return null;
    return downloadPhoto(this.cfg(), await this.token(), fid, id);
  }

  async deletePhoto(id: string): Promise<void> {
    const fid = this.photoFamilyId;
    if (!fid) return;
    await deletePhoto(this.cfg(), await this.token(), fid, id);
  }

  // ── 동기화 ──
  /** 내 변경 기록 (AppData 저장 때마다) */
  async record(ops: OutboxOp[]) {
    if (!this.state.familyId || ops.length === 0) return;
    this.state = { ...this.state, outbox: enqueue(this.state.outbox, ops) };
    await this.saveState();
    this.emit({});
  }

  /** 동시에 여러 번 불러도 한 번씩 차례로 */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.syncOnce();
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * 가족 기록을 처음부터 다시 받기 (폰에서 빠진 기록 채우기)
   *  - 보낼 기록을 먼저 다 보낸 뒤에만 받음. 이 폰에서 삭제를 보내지 않음
   *  - 서버 값으로 폰의 같은 기록을 맞춤 (사진처럼 폰에만 있는 값은 앱이 유지)
   *  - true = 끝까지 받음, false = 가족이 없거나 보낼 기록이 남았거나 오류 (다음 동기화에서 다시 시도)
   */
  async refetchAll(): Promise<boolean> {
    if (!this.state.familyId) return false;
    this.refetch = true;
    await this.sync();
    return !this.refetch;
  }

  /** 업데이트 뒤 한 번만 자동으로 다시 받기 (tag 별로 한 번). 가족이 없으면 할 일이 없어서 끝난 것으로 표시 */
  async refetchOnce(tag: string): Promise<boolean> {
    const key = this.kRefetch(tag);
    if ((await this.opts.kv.get(key).catch(() => null)) === 'done') return false;
    if (this.state.familyId && !(await this.refetchAll())) return false;
    await this.opts.kv.set(key, 'done').catch(() => undefined);
    return true;
  }

  private async syncOnce() {
    if (!this.opts.config || !this.session || !this.state.familyId) return;
    await this.opts.whenReady?.();
    if (!this.state.familyId) return;
    this.emit({ syncing: true, error: null });
    try {
      const cfg = this.cfg();
      // ① 보내기 (서버가 지원하면 50개씩 한 번에, 아니면 하나씩)
      let conflicts = 0;
      let batchOk = true;
      while (this.state.outbox.length) {
        const chunk = this.state.outbox.slice(0, batchOk ? BATCH : 1);
        const withRev = chunk.map((op) => ({ ...op, baseRev: this.state.revs[keyOf(op.collection, op.id)] ?? 0 }));
        let results: { status: 'ok' | 'conflict'; rev: number; data: Record<string, unknown> | null; deleted: boolean }[] | null = null;
        if (batchOk && chunk.length > 1) {
          results = await upsertItems(cfg, await this.token(), withRev);
          if (!results) batchOk = false;
        }
        if (!results) results = [await upsertItem(cfg, await this.token(), withRev[0])];
        const done = chunk.slice(0, results.length);
        const revs = { ...this.state.revs };
        for (let i = 0; i < done.length; i++) {
          const op = done[i];
          const r = results[i];
          const k = keyOf(op.collection, op.id);
          if (r.rev > 0) revs[k] = r.rev;
          if (r.status === 'conflict') {
            const server = r.deleted ? null : (r.data ?? {});
            // 가족 폰이 같은 내용을 먼저 저장한 경우(예: 자동 급식 기록)는 알릴 필요 없음
            if (!sameShared(server, op.data)) conflicts++;
            await this.opts.applyRemote([{ collection: op.collection, id: op.id, data: server }]);
          }
        }
        // 보낸 변경만 지움 (전송 중에 같은 항목이 또 바뀌었으면 새 변경은 남겨 둠)
        const sent = new Set(done);
        this.state = { ...this.state, revs, outbox: this.state.outbox.filter((o) => !sent.has(o)) };
        await this.saveState();
        this.emit({});
      }
      // ② 받기 (다시 받기 요청이 있고 보낼 기록이 없으면 처음부터, 이미 받은 버전도 다시 반영)
      const force = this.refetch && this.state.outbox.length === 0;
      if (force) {
        this.state = { ...this.state, cursor: 0 };
        await this.saveState();
      }
      for (;;) {
        const familyId = this.state.familyId;
        if (!familyId) break; // 동기화 중에 가족을 나간 경우
        const rows = await fetchItems(cfg, await this.token(), familyId, pullFrom(this.state.cursor));
        const { changes, state } = planPull(this.state, rows, force);
        if (changes.length) await this.opts.applyRemote(changes);
        const advanced = state.cursor > this.state.cursor;
        this.state = state;
        await this.saveState();
        if (rows.length < PAGE || !advanced) break;
      }
      if (force) this.refetch = false;
      this.emit({ syncing: false, lastSyncedAt: Date.now(), conflicts: this.status.conflicts + conflicts });
    } catch (e) {
      const err = e instanceof SyncError ? e : new SyncError('server', friendly('server'));
      if (err.code === 'not_in_family') {
        this.state = EMPTY_STATE;
        await this.saveState();
        this.emit({ family: null });
      }
      this.emit({ syncing: false, error: err.message });
    }
  }
}
