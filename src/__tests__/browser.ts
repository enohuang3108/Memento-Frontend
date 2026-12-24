/** 元件測試共用的假瀏覽器環境：WebSocket、fetch、計時器與 jsdom 沒有的 API */
import { act, cleanup, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

export class FakeWebSocket {
  static all: FakeWebSocket[] = [];
  /** 收到 join 時回什麼；null 代表伺服器沒有反應 */
  static joined: Record<string, unknown> | null = { type: "joined" };
  static canConnect = true;

  readyState = 0;
  sent: { type: string; content?: string }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.all.push(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      if (!FakeWebSocket.canConnect) return this.end(1006);
      this.readyState = 1;
      this.onopen?.();
    }, 10);
  }

  static get latest() {
    return FakeWebSocket.all[FakeWebSocket.all.length - 1];
  }
  static get live() {
    return FakeWebSocket.all.filter((socket) => socket.readyState < 2);
  }

  send(data: string) {
    const message = JSON.parse(data);
    this.sent.push(message);
    if (message.type === "ping") this.receive({ type: "pong" });
    if (message.type === "join" && FakeWebSocket.joined) {
      this.receive(FakeWebSocket.joined);
    }
  }
  /** 跟瀏覽器一樣，close 事件晚一點才來，而且自己關的也會收到 */
  close() {
    if (this.readyState < 2) this.end(1005);
  }
  end(code: number, reason = "") {
    this.readyState = 3;
    setTimeout(() => this.onclose?.({ code, reason }), 0);
  }
  receive(message: Record<string, unknown>) {
    setTimeout(() => this.onmessage?.({ data: JSON.stringify(message) }), 0);
  }
  contents() {
    return this.sent
      .filter((message) => message.type === "danmaku")
      .map((message) => message.content);
  }
}

export interface FakeRequest {
  url: string;
  method: string;
  init: RequestInit;
}

export const requests: FakeRequest[] = [];
type Responder = (request: FakeRequest) => Response | Promise<Response>;
let respond: Responder;

export const onRequest = (responder: Responder) => {
  respond = responder;
};
export const requestsTo = (path: string) =>
  requests.filter(({ url }) => url.includes(path));
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

/** 目前還沒釋放的 object URL */
export const objectUrls = new Set<string>();

export function setUpBrowser() {
  vi.useFakeTimers();
  FakeWebSocket.all = [];
  FakeWebSocket.joined = { type: "joined" };
  FakeWebSocket.canConnect = true;
  requests.length = 0;
  objectUrls.clear();
  onRequest(() => json({}, 500));

  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const request = { url: String(url), method: init.method ?? "GET", init };
    requests.push(request);
    return respond(request);
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  let count = 0;
  URL.createObjectURL = () => {
    const url = `blob:test/${++count}`;
    objectUrls.add(url);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    objectUrls.delete(url);
  };
}

export function tearDownBrowser() {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
}

/** 讓時間前進。act 結束才會重新 render，所以要切成小段，畫面才跟得上時間 */
export async function wait(ms = 50) {
  for (let left = ms; left > 0; left -= 1_000) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, 1_000));
    });
  }
}

export const imageFile = (name: string) =>
  new File([name], name, { type: "image/jpeg" });

const selected = new WeakMap<HTMLInputElement, string>();

/** 真的瀏覽器在選到跟上次一樣的檔案時不會觸發 change，除非 value 被清空過 */
export async function chooseFiles(input: HTMLInputElement, files: File[]) {
  Object.defineProperty(input, "value", {
    configurable: true,
    get: () => (selected.has(input) ? "C:\\fakepath" : ""),
    set: (value: string) => {
      if (value === "") selected.delete(input);
    },
  });
  const names = files.map((file) => file.name).join("|");
  if (selected.get(input) === names) return;
  selected.set(input, names);
  fireEvent.change(input, { target: { files } });
  await wait();
}
