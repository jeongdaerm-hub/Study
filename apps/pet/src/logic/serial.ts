/**
 * 저장 안정성 도우미 (React 없이 테스트 가능한 순수 로직)
 * - createGate: 저장 버튼 연타 시 두 번째 실행을 무시 (중복 기록 방지)
 * - createKeyedQueue: 같은 저장소 키에 대한 쓰기를 순서대로 실행 (늦게 끝난 옛 쓰기가 새 값을 덮지 않게)
 * - replayRows: 기다리는 동안 바뀐 최신 목록 위에 변경분만 다시 적용 (동시 변경 유실 방지)
 */

export interface Gate {
  readonly busy: boolean;
  /** 실행 중이면 무시하고 undefined, 아니면 task 결과 */
  run<T>(task: () => Promise<T> | T): Promise<T | undefined>;
}

export function createGate(): Gate {
  let busy = false;
  return {
    get busy() {
      return busy;
    },
    async run<T>(task: () => Promise<T> | T) {
      if (busy) return undefined;
      busy = true;
      try {
        return await task();
      } finally {
        busy = false;
      }
    },
  };
}

export interface KeyedQueue {
  /** 같은 key 의 작업은 앞 작업이 끝난 뒤 실행 (앞 작업이 실패해도 이어서 실행) */
  run<T>(key: string, task: () => Promise<T> | T): Promise<T>;
}

export function createKeyedQueue(): KeyedQueue {
  const tails = new Map<string, Promise<void>>();
  return {
    run<T>(key: string, task: () => Promise<T> | T) {
      const prev = tails.get(key) ?? Promise.resolve();
      const result = prev.then(() => task());
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(key, tail);
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      return result;
    },
  };
}

/** id 하나에 대한 변경: row 가 null 이면 삭제, 아니면 맨 앞에 넣기(같은 id 는 교체) */
export interface RowEdit<T extends { id: string }> {
  id: string;
  row: T | null;
}

/** 최신 목록(base)에 변경분을 순서대로 적용. 변경과 상관없는 항목은 그대로 유지 */
export function replayRows<T extends { id: string }>(base: readonly T[], edits: readonly RowEdit<T>[]): T[] {
  let list = [...base];
  for (const e of edits) {
    list = e.row === null ? list.filter((x) => x.id !== e.id) : [e.row, ...list.filter((x) => x.id !== e.id)];
  }
  return list;
}
