import {
  parseServerMessage,
  type ClientMessage,
  type ClientRole,
  type ServerMessage,
} from "./protocol";

export const HEARTBEAT_MS = 25_000;
export const PONG_TIMEOUT_MS = 10_000;
/** 回到前景或剛切換網路時，連線多半已經死了，不用等那麼久 */
export const PROBE_TIMEOUT_MS = 4_000;
/** 送出彈幕後伺服器一定會廣播回來或回錯誤，太安靜就確認一下連線 */
export const REPLY_TIMEOUT_MS = 5_000;
export const JOIN_TIMEOUT_MS = 12_000;
export const STABLE_AFTER_MS = 10_000;
export const MIN_RETRY_MS = 1_000;
export const MAX_RETRY_MS = 30_000;

const OPEN = 1;

/**
 * connecting：第一次連線中。reconnecting：連不上或斷線，會自動重試。
 * ended：活動結束，要再呼叫 start() 才會連。closed：還沒開始或已經 dispose。
 */
export type SocketStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "ended"
  | "closed";

export interface SocketLike {
  readonly readyState: number;
  onopen: ((event: never) => void) | null;
  onmessage: ((event: never) => void) | null;
  onclose: ((event: never) => void) | null;
  onerror: ((event: never) => void) | null;
  send(data: string): void;
  close(): void;
}

type TimerId = ReturnType<typeof setTimeout>;

export interface SocketTimers {
  set(callback: () => void, ms: number): TimerId;
  clear(id: TimerId): void;
}

export interface EventSocketOptions {
  url: string;
  sessionId: string;
  role: ClientRole;
  onMessage?: (message: ServerMessage) => void;
  onStatusChange?: (status: SocketStatus) => void;
  createSocket?: (url: string) => SocketLike;
  timers?: SocketTimers;
  random?: () => number;
}

const systemTimers: SocketTimers = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (id) => clearTimeout(id),
};

/** 隨機分散在整個區間，後端重新部署時幾百人才不會同時連回來 */
export function retryDelay(attempt: number, random: () => number): number {
  const ceiling = Math.min(MAX_RETRY_MS, 3 * MIN_RETRY_MS * 2 ** attempt);
  return MIN_RETRY_MS + random() * (ceiling - MIN_RETRY_MS);
}

type TimerName = "join" | "heartbeat" | "pong" | "reply" | "stable" | "retry";

export class EventSocket {
  private socket: SocketLike | null = null;
  private currentStatus: SocketStatus = "closed";
  private attempt = 0;
  private disposed = false;
  private announcedEnd = false;
  private readonly pending = new Map<TimerName, TimerId>();
  private readonly timers: SocketTimers;
  private readonly random: () => number;
  private readonly createSocket: (url: string) => SocketLike;

  constructor(private readonly options: EventSocketOptions) {
    this.timers = options.timers ?? systemTimers;
    this.random = options.random ?? Math.random;
    this.createSocket =
      options.createSocket ?? ((url) => new WebSocket(url) as SocketLike);
  }

  get status(): SocketStatus {
    return this.currentStatus;
  }

  start(): void {
    if (this.disposed || this.socket || this.pending.has("retry")) return;
    this.setStatus("connecting");
    this.connect();
  }

  dispose(): void {
    this.disposed = true;
    this.discardSocket();
    this.clearAllTimers();
    this.currentStatus = "closed";
  }

  /** 回傳有沒有真的送出去；false 時呼叫端要自己留著內容 */
  send(message: ClientMessage): boolean {
    if (this.currentStatus !== "connected" || !this.transmit(message)) {
      return false;
    }
    if (!this.pending.has("reply")) {
      this.after("reply", REPLY_TIMEOUT_MS, () => this.ping(PROBE_TIMEOUT_MS));
    }
    return true;
  }

  /** 網路恢復或頁面回到前景：在等重試就立刻連，看似連著就確認它還活著 */
  wake(): void {
    if (this.pending.has("retry")) {
      this.cancel("retry");
      this.connect();
    } else if (this.currentStatus === "connected") {
      this.ping(PROBE_TIMEOUT_MS);
    }
  }

  private connect(): void {
    if (this.disposed) return;
    this.discardSocket();

    let socket: SocketLike;
    try {
      socket = this.createSocket(this.options.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = socket;
    // 等到 joined 才算連上；只有 open 但伺服器沒反應，一樣要放棄重來
    this.after("join", JOIN_TIMEOUT_MS, () => this.drop());

    socket.onopen = () => {
      const { sessionId, role } = this.options;
      this.transmit({ type: "join", sessionId, role });
    };
    socket.onmessage = (event: { data: unknown }) =>
      this.handleMessage(event.data);
    socket.onclose = (event: { code: number; reason: string }) => {
      const ended = event.code === 1000 && event.reason === "Event ended";
      if (ended || this.announcedEnd) {
        this.handleEnded();
      } else {
        this.drop();
      }
    };
    socket.onerror = () => this.drop();
  }

  private handleMessage(data: unknown): void {
    // 收到任何訊息都代表連線還活著，不必非得是 pong
    this.cancel("pong");
    this.cancel("reply");

    const message = parseServerMessage(data);
    if (!message) return;

    if (message.type === "error" && message.code === "SESSION_EXPIRED") {
      this.drop();
      return;
    }
    if (message.type === "joined") this.handleJoined();
    // 舊版後端會因為有人連線就讓活動復活，宣布結束後不能再自動連
    if (message.type === "activity_ended") this.announcedEnd = true;
    this.options.onMessage?.(message);
  }

  private handleJoined(): void {
    this.cancel("join");
    this.announcedEnd = false;
    // 活動復活時後端會在同一條連線上再送一次 joined
    if (this.currentStatus === "connected") return;
    this.after("stable", STABLE_AFTER_MS, () => {
      this.attempt = 0;
    });
    this.scheduleHeartbeat();
    this.setStatus("connected");
  }

  /** 投影頁會讓已結束的活動復活，所以只有訪客停在這裡 */
  private handleEnded(): void {
    if (this.options.role === "display") {
      this.drop();
      return;
    }
    this.discardSocket();
    this.clearAllTimers();
    this.attempt = 0;
    this.setStatus("ended");
  }

  private scheduleHeartbeat(): void {
    this.after("heartbeat", HEARTBEAT_MS, () => {
      this.scheduleHeartbeat();
      this.ping(PONG_TIMEOUT_MS);
    });
  }

  private ping(timeoutMs: number): void {
    if (!this.transmit({ type: "ping" })) {
      this.drop();
      return;
    }
    this.after("pong", timeoutMs, () => this.drop());
  }

  private transmit(message: ClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false;
    try {
      this.socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  private drop(): void {
    this.discardSocket();
    this.clearAllTimers();
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    this.clearAllTimers();
    if (this.disposed) return;
    this.after("retry", retryDelay(this.attempt, this.random), () =>
      this.connect(),
    );
    this.attempt += 1;
    this.setStatus("reconnecting");
  }

  /** 先拆掉 handler 再關：網路死掉時 close 事件可能幾十秒後才來 */
  private discardSocket(): void {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close();
    } catch {
      // 還沒連上就關，有些瀏覽器會丟錯
    }
  }

  private setStatus(status: SocketStatus): void {
    if (this.currentStatus === status) return;
    this.currentStatus = status;
    this.options.onStatusChange?.(status);
  }

  private after(name: TimerName, ms: number, callback: () => void): void {
    this.cancel(name);
    this.pending.set(
      name,
      this.timers.set(() => {
        this.pending.delete(name);
        callback();
      }, ms),
    );
  }

  private cancel(name: TimerName): void {
    const id = this.pending.get(name);
    if (id === undefined) return;
    this.timers.clear(id);
    this.pending.delete(name);
  }

  private clearAllTimers(): void {
    for (const id of this.pending.values()) this.timers.clear(id);
    this.pending.clear();
  }
}
