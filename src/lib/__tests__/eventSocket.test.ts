import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EventSocket,
  HEARTBEAT_MS,
  JOIN_TIMEOUT_MS,
  MAX_RETRY_MS,
  MIN_RETRY_MS,
  PONG_TIMEOUT_MS,
  PROBE_TIMEOUT_MS,
  REPLY_TIMEOUT_MS,
  retryDelay,
  STABLE_AFTER_MS,
  type SocketLike,
  type SocketStatus,
} from "../eventSocket";
import type { ServerMessage } from "../protocol";

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: { type: string }[] = [];
  closeCalls = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closeCalls += 1;
    this.readyState = 3;
    // 跟真的瀏覽器一樣，自己關也會收到 close 事件
    this.onclose?.({ code: 1005, reason: "" });
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(message: unknown) {
    this.onmessage?.({
      data: typeof message === "string" ? message : JSON.stringify(message),
    });
  }
  serverClose(code: number, reason = "") {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
  count(type: string) {
    return this.sent.filter((message) => message.type === type).length;
  }
}

let sockets: FakeSocket[];
let statuses: SocketStatus[];
let messages: ServerMessage[];

function create(role: "participant" | "display" = "participant") {
  return new EventSocket({
    url: "ws://test",
    sessionId: "session-1",
    role,
    random: () => 0.5,
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    onStatusChange: (status) => statuses.push(status),
    onMessage: (message) => messages.push(message),
  });
}

/** 第一次重試一定在這之前，又還不到 join 逾時 */
const FIRST_RETRY_MS = 3 * MIN_RETRY_MS;

const latest = () => sockets[sockets.length - 1];

function connect(role?: "participant" | "display") {
  const client = create(role);
  client.start();
  latest().open();
  latest().receive({ type: "joined" });
  return client;
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  statuses = [];
  messages = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe("連線", () => {
  it("open 時送 join，收到 joined 才算連上", () => {
    const client = create();
    client.start();
    latest().open();
    expect(latest().sent).toEqual([
      { type: "join", sessionId: "session-1", role: "participant" },
    ]);
    expect(client.status).toBe("connecting");
    latest().receive({ type: "joined" });
    expect(client.status).toBe("connected");
  });

  it("open 了卻一直沒有 joined，逾時後重連", () => {
    create().start();
    latest().open();
    vi.advanceTimersByTime(JOIN_TIMEOUT_MS + MAX_RETRY_MS);
    expect(sockets.length).toBeGreaterThan(1);
  });

  it("壞掉的 JSON 與不認得的訊息不會丟錯，也不會往外送", () => {
    connect();
    latest().receive("<html>");
    latest().receive("null");
    latest().receive({ type: "from_the_future" });
    expect(messages.map((message) => message.type)).toEqual(["joined"]);
  });

  it("重複呼叫 start 不會多開連線", () => {
    const client = connect();
    client.start();
    expect(sockets).toHaveLength(1);
  });
});

describe("dispose", () => {
  it("連著的時候 dispose，之後再也不會重連", () => {
    const client = connect();
    client.dispose();
    vi.advanceTimersByTime(10 * 60_000);
    client.wake();
    client.start();
    expect(sockets).toHaveLength(1);
    expect(latest().closeCalls).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("等重連的時候 dispose，也不會再連", () => {
    const client = connect();
    latest().serverClose(1006);
    client.dispose();
    vi.advanceTimersByTime(10 * 60_000);
    expect(sockets).toHaveLength(1);
  });

  it("StrictMode 重複掛載：先 dispose 的不影響後面那個", () => {
    const first = create();
    first.start();
    first.dispose();
    const second = connect();
    vi.advanceTimersByTime(STABLE_AFTER_MS);
    expect(sockets).toHaveLength(2);
    expect(second.status).toBe("connected");
  });
});

describe("心跳", () => {
  it("定時送 ping，有回應就不斷線", () => {
    const client = connect();
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(HEARTBEAT_MS);
      latest().receive({ type: "pong" });
    }
    expect(latest().count("ping")).toBe(5);
    expect(client.status).toBe("connected");
    expect(sockets).toHaveLength(1);
  });

  it("pong 逾時就重連", () => {
    const client = connect();
    vi.advanceTimersByTime(HEARTBEAT_MS + PONG_TIMEOUT_MS);
    expect(client.status).toBe("reconnecting");
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(2);
  });

  it("活動結束時舊版後端回的是 error，也算活著", () => {
    const client = connect();
    vi.advanceTimersByTime(HEARTBEAT_MS);
    latest().receive({ type: "error", code: "EVENT_INACTIVE" });
    vi.advanceTimersByTime(PONG_TIMEOUT_MS);
    expect(client.status).toBe("connected");
  });
});

describe("重試間隔", () => {
  it("永遠落在 1 到 30 秒之間，而且上限會變大", () => {
    for (let attempt = 0; attempt < 12; attempt++) {
      expect(retryDelay(attempt, () => 0)).toBe(MIN_RETRY_MS);
      const longest = retryDelay(attempt, () => 1);
      expect(longest).toBeLessThanOrEqual(MAX_RETRY_MS);
      expect(longest).toBeGreaterThan(MIN_RETRY_MS);
    }
    expect(retryDelay(0, () => 1)).toBeLessThan(retryDelay(2, () => 1));
  });

  it("連上之後馬上又斷，間隔要繼續拉長；穩定一陣子才歸零", () => {
    connect();
    const nextWait = () => {
      const count = sockets.length;
      latest().serverClose(1006);
      let waited = 0;
      while (sockets.length === count) {
        vi.advanceTimersByTime(100);
        waited += 100;
      }
      latest().open();
      latest().receive({ type: "joined" });
      return waited;
    };
    const first = nextWait();
    const second = nextWait();
    expect(second).toBeGreaterThan(first);
    vi.advanceTimersByTime(STABLE_AFTER_MS);
    expect(nextWait()).toBe(first);
  });
});

describe("wake", () => {
  it("等重連時立刻連", () => {
    const client = connect();
    latest().serverClose(1006);
    client.wake();
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(MAX_RETRY_MS);
    expect(sockets).toHaveLength(3); // 第二條一直沒 joined，照常逾時
  });

  it("看似連著就快速確認，沒回應就重連", () => {
    const client = connect();
    client.wake();
    expect(latest().count("ping")).toBe(1);
    vi.advanceTimersByTime(PROBE_TIMEOUT_MS);
    expect(client.status).toBe("reconnecting");
  });
});

describe("伺服器關閉連線", () => {
  it("活動結束：訪客停下來，再 start 才會連", () => {
    const client = connect();
    latest().serverClose(1000, "Event ended");
    expect(client.status).toBe("ended");
    vi.advanceTimersByTime(10 * 60_000);
    client.wake();
    expect(sockets).toHaveLength(1);
    client.start();
    expect(sockets).toHaveLength(2);
  });

  it("宣布結束之後才斷線，close reason 掉了也不會重連", () => {
    const client = connect();
    latest().receive({ type: "activity_ended" });
    latest().serverClose(1006);
    vi.advanceTimersByTime(10 * 60_000);
    expect(client.status).toBe("ended");
    expect(sockets).toHaveLength(1);
  });

  it("活動結束：投影頁會重連", () => {
    connect("display");
    latest().serverClose(1000, "Event ended");
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(2);
  });

  it.each([1000, 1006, 4000, 4001])("其他關閉代碼 %i 會重連", (code) => {
    connect();
    latest().serverClose(code);
    vi.advanceTimersByTime(MAX_RETRY_MS);
    expect(sockets.length).toBeGreaterThan(1);
  });

  it("SESSION_EXPIRED 會換一條新連線重新 join", () => {
    connect();
    latest().receive({ type: "error", code: "SESSION_EXPIRED" });
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(sockets).toHaveLength(2);
    latest().open();
    expect(latest().count("join")).toBe(1);
  });

  it("被丟掉的舊連線晚來的事件不影響新連線", () => {
    const client = connect();
    const old = latest();
    const lateClose = old.onclose;
    client.wake();
    vi.advanceTimersByTime(PROBE_TIMEOUT_MS + FIRST_RETRY_MS);
    latest().open();
    latest().receive({ type: "joined" });
    expect(old.onclose).toBeNull();
    expect(lateClose).not.toBeNull();
    expect(client.status).toBe("connected");
    expect(sockets).toHaveLength(2);
  });
});

describe("send", () => {
  it("沒連上時回 false，不會偷偷丟掉", () => {
    const client = create();
    client.start();
    expect(client.send({ type: "danmaku", content: "嗨" })).toBe(false);
    latest().open();
    latest().receive({ type: "joined" });
    expect(client.send({ type: "danmaku", content: "嗨" })).toBe(true);
    latest().readyState = 3;
    expect(client.send({ type: "danmaku", content: "嗨" })).toBe(false);
  });

  it("送出後太久沒動靜就確認連線，死了就重連", () => {
    const client = connect();
    client.send({ type: "danmaku", content: "嗨" });
    vi.advanceTimersByTime(REPLY_TIMEOUT_MS);
    expect(latest().count("ping")).toBe(1);
    vi.advanceTimersByTime(PROBE_TIMEOUT_MS);
    expect(client.status).toBe("reconnecting");
  });
});
