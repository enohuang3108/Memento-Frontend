// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventClient } from "@/app/event/[id]/EventClient";
import type { EventData } from "@/lib/api";
import { ThemeProvider } from "@/themes/ThemeProvider";
import {
  chooseFiles,
  FakeWebSocket,
  imageFile,
  json,
  onRequest,
  requests,
  requestsTo,
  setUpBrowser,
  tearDownBrowser,
  wait,
} from "./browser";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("heic-to", () => ({ heicTo: vi.fn(), isHeic: async () => false }));

const MINUTE = 60_000;
const event: EventData = {
  id: "event-1",
  title: "阿明的婚禮",
  status: "active",
  participantCount: 3,
  photoCount: 9,
};

const open = (initialEvent: EventData | null = event) =>
  render(
    <StrictMode>
      <ThemeProvider initialThemeId={initialEvent?.theme}>
        <EventClient activityId="event-1" initialEvent={initialEvent} />
      </ThemeProvider>
    </StrictMode>,
  );
const currentTheme = () => document.documentElement.dataset.theme;
const isPageShown = () => screen.queryByText("阿明的婚禮") !== null;

beforeEach(setUpBrowser);
afterEach(tearDownBrowser);

describe("連線", () => {
  it("反覆進出頁面，離開後沒有任何連線留著或重連", async () => {
    for (let i = 0; i < 3; i++) {
      const page = open();
      await wait();
      expect(FakeWebSocket.live).toHaveLength(1);
      page.unmount();
      await wait();
    }
    const opened = FakeWebSocket.all.length;
    await wait(10 * MINUTE);
    expect(FakeWebSocket.live).toHaveLength(0);
    expect(FakeWebSocket.all).toHaveLength(opened);
  });

  it("斷線後顯示未連線與提示，會自己連回來", async () => {
    open();
    await wait();
    expect(screen.getByText("已連線")).toBeTruthy();
    FakeWebSocket.canConnect = false;
    FakeWebSocket.latest.end(1006);
    await wait(4_000);
    expect(screen.getByText("未連線")).toBeTruthy();
    expect(screen.getByText(/正在重新連線/)).toBeTruthy();
    FakeWebSocket.canConnect = true;
    await wait(MINUTE);
    expect(screen.getByText("已連線")).toBeTruthy();
    expect(screen.queryByText(/正在重新連線/)).toBeNull();
  });

  it("活動結束後不重連；查到復活才連回去", async () => {
    onRequest(() => json({ event: { ...event, status: "ended" } }));
    open();
    await wait();
    const opened = FakeWebSocket.all.length;
    FakeWebSocket.latest.end(1000, "Event ended");
    await wait(5 * MINUTE);
    expect(screen.getByText(/此活動已結束/)).toBeTruthy();
    expect(FakeWebSocket.all).toHaveLength(opened);

    onRequest(() => json({ event }));
    await wait(2 * MINUTE);
    expect(screen.queryByText(/此活動已結束/)).toBeNull();
    expect(FakeWebSocket.live).toHaveLength(1);
  });
});

describe("查詢活動資料", () => {
  it.each([
    ["500", () => json({}, 500)],
    ["404", () => json({}, 404)],
    ["HTML 錯誤頁", () => new Response("<html>")],
    ["斷網", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("已經載入的頁面，之後查詢遇到 %s 還是留著", async (_name, responder) => {
    FakeWebSocket.canConnect = false;
    onRequest(responder);
    open();
    await wait(3 * MINUTE);
    expect(requests.length).toBeGreaterThanOrEqual(3);
    expect(isPageShown()).toBe(true);
    expect(screen.queryByText("找不到活動")).toBeNull();
  });

  it("第一次載入就 404 才顯示找不到活動，也不連線", async () => {
    onRequest(() => json({ error: "EVENT_NOT_FOUND" }, 404));
    open(null);
    await wait();
    expect(screen.getByText("找不到活動")).toBeTruthy();
    expect(FakeWebSocket.all).toHaveLength(0);
  });

  it("第一次載入遇到斷網，恢復後自己載入", async () => {
    onRequest(() => Promise.reject(new TypeError("Failed to fetch")));
    open(null);
    await wait();
    expect(screen.queryByText("找不到活動")).toBeNull();
    expect(screen.getByText(/網路不穩/)).toBeTruthy();
    onRequest(() => json({ event }));
    await wait(10_000);
    expect(isPageShown()).toBe(true);
    expect(screen.getByText("已連線")).toBeTruthy();
  });

  it("持續收到 event_updated 時完全不輪詢，數字照樣更新", async () => {
    open();
    await wait();
    for (let i = 1; i <= 60; i++) {
      FakeWebSocket.latest.receive({
        type: "event_updated",
        photoCount: 100 + i,
        participantCount: 3,
      });
      await wait(10_000);
    }
    expect(requests).toHaveLength(0);
    expect(screen.getByText("160")).toBeTruthy();
  });

  it("舊版後端不送 event_updated，約每 2 分鐘才問一次", async () => {
    onRequest(() => json({ event }));
    open();
    await wait(10 * MINUTE);
    expect(requests.length).toBeGreaterThanOrEqual(4);
    expect(requests.length).toBeLessThanOrEqual(7);
  });
});

describe("theme", () => {
  it("joined 與 theme_changed 會換；沒帶 theme 的訊息不動它", async () => {
    FakeWebSocket.joined = { type: "joined", theme: "lotus" };
    open();
    await wait();
    expect(currentTheme()).toBe("lotus");

    FakeWebSocket.latest.receive({ type: "joined" });
    FakeWebSocket.latest.receive({ type: "event_updated", photoCount: 1 });
    FakeWebSocket.latest.receive({ type: "theme_changed" });
    await wait();
    expect(currentTheme()).toBe("lotus");

    FakeWebSocket.latest.receive({ type: "theme_changed", theme: "playful" });
    await wait();
    expect(currentTheme()).toBe("playful");
  });
});

describe("上傳照片", () => {
  const upload = async (container: HTMLElement) => {
    fireEvent.click(screen.getByRole("button", { name: /上傳照片/ }));
    await chooseFiles(container.querySelector("#photo-upload")!, [
      imageFile("a.jpg"),
    ]);
    fireEvent.click(screen.getByRole("button", { name: "上傳 1 張照片" }));
    await wait();
  };

  it("上傳後不再從 WebSocket 重複通知 photo_added", async () => {
    onRequest(({ url }) =>
      url.endsWith("/upload") ? json({ driveFileId: "d1" }) : json({ event }),
    );
    const { container } = open();
    await wait();
    await upload(container);
    expect(requestsTo("/upload")).toHaveLength(1);
    const sent = FakeWebSocket.all.flatMap((socket) => socket.sent);
    expect(sent.map(({ type }) => type)).not.toContain("photo_added");
  });

  it("收合再打開，失敗的照片還在", async () => {
    onRequest(() => json({}, 500));
    const { container } = open();
    await wait();
    await upload(container);
    const toggle = screen.getByRole("button", { name: /一次上傳多張照片/ });
    fireEvent.click(toggle);
    await wait(1_000);
    fireEvent.click(toggle);
    await wait(1_000);
    expect(
      screen.getByRole("button", { name: "重試失敗的 1 張" }),
    ).toBeTruthy();
  });
});

describe("彈幕", () => {
  const input = () => screen.getByPlaceholderText<HTMLInputElement>("發送彈幕...");
  const sendButton = () => screen.getByRole("button", { name: "發送" });
  const type = (value: string) =>
    fireEvent.change(input(), { target: { value } });
  const sendText = async (text: string) => {
    type(text);
    fireEvent.click(sendButton());
    await wait();
  };
  const sendSticker = async () => {
    fireEvent.click(screen.getByRole("button", { name: "貼圖 1" }));
    await wait();
  };
  const reply = async (message: Record<string, unknown>) => {
    FakeWebSocket.latest.receive(message);
    await wait();
  };

  beforeEach(async () => {
    open();
    await wait();
  });

  it("送出後清空輸入框", async () => {
    await sendText("新婚快樂");
    expect(FakeWebSocket.latest.contents()).toEqual(["新婚快樂"]);
    expect(input().value).toBe("");
  });

  it("連線已經死了但還沒發現，文字要留著並說明", async () => {
    FakeWebSocket.latest.readyState = 3;
    await sendText("新婚快樂");
    expect(FakeWebSocket.latest.contents()).toEqual([]);
    expect(input().value).toBe("新婚快樂");
    expect(screen.getByText(/沒有連上/)).toBeTruthy();
  });

  it("斷線時按 Enter，文字也留著", async () => {
    FakeWebSocket.canConnect = false;
    FakeWebSocket.latest.end(1006);
    await wait();
    type("新婚快樂");
    fireEvent.submit(input().form!);
    await wait();
    expect(input().value).toBe("新婚快樂");
  });

  it("送出後沒有下文就斷線，文字放回輸入框", async () => {
    await sendText("新婚快樂");
    FakeWebSocket.latest.end(1006);
    await wait();
    expect(input().value).toBe("新婚快樂");
    expect(screen.getByText(/可能沒送出/)).toBeTruthy();
  });

  it("貼圖與文字共用約 2 秒的冷卻", async () => {
    const { latest } = FakeWebSocket;
    await sendSticker();
    await sendText("太快了");
    await sendSticker();
    expect(latest.contents()).toEqual(["sticker:1"]);
    expect(input().value).toBe("太快了");

    await wait(1_700);
    await sendText("太快了");
    expect(latest.contents()).toHaveLength(1);

    await wait(500);
    await sendText("可以了");
    await sendSticker();
    expect(latest.contents()).toEqual(["sticker:1", "可以了"]);
  });

  it.each([
    ["PROFANITY_DETECTED", "Message contains inappropriate content", /不適合/],
    ["INVALID_DANMAKU", "彈幕長度不可超過 50 字元", /最多 50 個字/],
    ["RATE_LIMIT_EXCEEDED", "Please wait before sending", /太快/],
  ])("伺服器以 %s 擋下，文字放回並顯示中文原因", async (code, message, reason) => {
    await sendText("原本的字");
    await reply({ type: "error", code, message });
    expect(input().value).toBe("原本的字");
    expect(screen.getByText(reason)).toBeTruthy();
    expect(document.body.textContent).not.toContain(message);
  });

  it("已經在打下一則時，不蓋掉它，把被擋的那則寫在提示裡", async () => {
    await sendText("第一則");
    type("第二則");
    await reply({ type: "error", code: "PROFANITY_DETECTED" });
    expect(input().value).toBe("第二則");
    expect(screen.getByText(/「第一則」/)).toBeTruthy();
  });

  it("伺服器要求多等，就等到那個時間才能再送", async () => {
    await sendText("第一則");
    await reply({
      type: "error",
      code: "RATE_LIMIT_EXCEEDED",
      retryAfter: 5_000,
    });
    await wait(3_000);
    fireEvent.click(sendButton());
    expect(FakeWebSocket.latest.contents()).toHaveLength(1);
    await wait(2_000);
    fireEvent.click(sendButton());
    expect(FakeWebSocket.latest.contents()).toHaveLength(2);
  });

  it("點貼圖不會清掉打到一半的字", async () => {
    type("打到一半");
    await sendSticker();
    expect(FakeWebSocket.latest.contents()).toEqual(["sticker:1"]);
    expect(input().value).toBe("打到一半");
  });
});
