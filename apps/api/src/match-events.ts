import { MatchEvent, matchChannel } from "@haggle/schema";
import type { Redis } from "ioredis";

export type MatchEventListener = (event: MatchEvent) => void;

// 관전 이벤트 구독. 구독이 끝난 뒤에 DB를 읽어야 그 사이에 온 턴을 놓치지 않으므로 subscribe는 구독 완료까지 기다린다.
export interface MatchEvents {
  subscribe(matchId: string, listener: MatchEventListener): Promise<() => Promise<void>>;
}

// 관전자마다 Redis 연결을 만들지 않고, 연결 하나로 받은 메시지를 경기별 관전자에게 나눠 준다.
export class RedisMatchEvents implements MatchEvents {
  private readonly listeners = new Map<string, Set<MatchEventListener>>();

  constructor(private readonly subscriber: Redis) {
    subscriber.on("message", (channel: string, raw: string) => {
      const parsed = MatchEvent.safeParse(safeJson(raw));
      if (!parsed.success) return;
      for (const listener of this.listeners.get(channel) ?? []) listener(parsed.data);
    });
  }

  async subscribe(matchId: string, listener: MatchEventListener) {
    const channel = matchChannel(matchId);
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
      await this.subscriber.subscribe(channel);
    }
    set.add(listener);
    return async () => {
      set.delete(listener);
      if (set.size === 0 && this.listeners.get(channel) === set) {
        this.listeners.delete(channel);
        await this.subscriber.unsubscribe(channel);
      }
    };
  }
}

// 테스트용. 같은 프로세스 안에서 바로 전달한다.
export class MemoryMatchEvents implements MatchEvents {
  private readonly listeners = new Map<string, Set<MatchEventListener>>();

  async subscribe(matchId: string, listener: MatchEventListener) {
    const set = this.listeners.get(matchId) ?? new Set();
    this.listeners.set(matchId, set);
    set.add(listener);
    return async () => void set.delete(listener);
  }

  publish(matchId: string, event: MatchEvent) {
    for (const listener of this.listeners.get(matchId) ?? []) listener(event);
  }

  subscriberCount(matchId: string) {
    return this.listeners.get(matchId)?.size ?? 0;
  }
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
