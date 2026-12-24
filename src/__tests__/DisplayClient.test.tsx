// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DisplayClient } from "@/app/event/[id]/display/DisplayClient";
import { ThemeProvider } from "@/themes/ThemeProvider";
import {
  FakeWebSocket,
  setUpBrowser,
  tearDownBrowser,
  wait,
} from "./browser";

const { engines, FakeDanmaku } = vi.hoisted(() => {
  const engines: InstanceType<typeof FakeDanmaku>[] = [];
  class FakeDanmaku {
    emitted: unknown[] = [];
    resizeCount = 0;
    isDestroyed = false;
    constructor() {
      engines.push(this);
    }
    emit(comment: unknown) {
      this.emitted.push(comment);
    }
    resize() {
      this.resizeCount += 1;
    }
    destroy() {
      this.isDestroyed = true;
    }
  }
  return { engines, FakeDanmaku };
});
vi.mock("danmaku", () => ({ default: FakeDanmaku }));

let imageRequests: string[];
let areImagesDown: boolean;

/** jsdom 不會載入圖片 */
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  referrerPolicy = "";
  private url = "";
  get src() {
    return this.url;
  }
  set src(url: string) {
    this.url = url;
    if (!url) return;
    imageRequests.push(url);
    setTimeout(() => (areImagesDown ? this.onerror?.() : this.onload?.()), 5);
  }
  decode() {
    return Promise.resolve();
  }
}

const photos = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    driveFileId: `p${i}`,
    fullUrl: `https://lh3.googleusercontent.com/p${i}=s0`,
    uploadedAt: i,
  }));
const open = () =>
  render(
    <StrictMode>
      <ThemeProvider initialThemeId="playful">
        <DisplayClient activityId="event-1" />
      </ThemeProvider>
    </StrictMode>,
  );
const currentPhoto = () =>
  document.querySelector<HTMLImageElement>("img.object-contain")?.src ?? null;
const receive = async (message: Record<string, unknown>) => {
  FakeWebSocket.latest.receive(message);
  await wait();
};
const engine = () => engines[engines.length - 1];

let visibility: DocumentVisibilityState;
const setVisibility = async (state: DocumentVisibilityState) => {
  visibility = state;
  fireEvent(document, new Event("visibilitychange"));
  await wait();
};

beforeEach(() => {
  setUpBrowser();
  engines.length = 0;
  imageRequests = [];
  areImagesDown = false;
  visibility = "visible";
  vi.stubGlobal("Image", FakeImage);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(
    () => visibility,
  );
  vi.spyOn(document, "hidden", "get").mockImplementation(
    () => visibility === "hidden",
  );
  FakeWebSocket.joined = {
    type: "joined",
    photosReady: true,
    photos: photos(4),
  };
});
afterEach(() => {
  tearDownBrowser();
  Reflect.deleteProperty(navigator, "wakeLock");
});

describe("螢幕不休眠", () => {
  const install = (request: () => Promise<unknown>) => {
    const spy = vi.fn(request);
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: { request: spy },
    });
    return spy;
  };

  it("開啟時申請；切到背景被收回，回到前景重新申請；離開時釋放", async () => {
    const locks: { released: boolean; release: () => Promise<void> }[] = [];
    const request = install(async () => {
      const lock = {
        released: false,
        release: async () => {
          lock.released = true;
        },
      };
      locks.push(lock);
      return lock;
    });
    const held = () => locks.filter((lock) => !lock.released).length;

    const { unmount } = open();
    await wait();
    expect(request).toHaveBeenCalledWith("screen");
    expect(held()).toBe(1);

    for (const lock of locks) lock.released = true;
    await setVisibility("hidden");
    expect(held()).toBe(0);
    await setVisibility("visible");
    expect(held()).toBe(1);

    const count = request.mock.calls.length;
    await setVisibility("visible");
    expect(request).toHaveBeenCalledTimes(count);
    unmount();
    await wait();
    expect(held()).toBe(0);
  });

  it("瀏覽器不支援時照常播放", async () => {
    expect("wakeLock" in navigator).toBe(false);
    open();
    await setVisibility("visible");
    expect(currentPhoto()).not.toBeNull();
  });

  it("省電模式拒絕時照常播放，下次回到前景再試", async () => {
    const request = install(() => Promise.reject(new Error("NotAllowed")));
    open();
    await wait();
    const count = request.mock.calls.length;
    await setVisibility("visible");
    expect(request.mock.calls.length).toBeGreaterThan(count);
    expect(currentPhoto()).not.toBeNull();
  });
});

describe("彈幕", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1440);
  });
  const flood = async (count: number) => {
    for (let i = 0; i < count; i++) {
      FakeWebSocket.latest.receive({ type: "danmaku", content: `彈幕${i}` });
    }
    await wait();
  };

  it("StrictMode 下只留一個畫布，視窗改變大小時跟著調整", async () => {
    open();
    await wait();
    expect(engines.filter((item) => !item.isDestroyed)).toHaveLength(1);
    fireEvent(window, new Event("resize"));
    expect(engine().resizeCount).toBe(1);
  });

  it("同時最多 80 則，飛完之後才接受新的", async () => {
    open();
    await wait();
    await flood(300);
    expect(engine().emitted).toHaveLength(80);
    await flood(10);
    expect(engine().emitted).toHaveLength(80);
    // 1440px 以每秒 144px 飛完要 10 秒
    await wait(10_000);
    await flood(10);
    expect(engine().emitted).toHaveLength(90);
  });

  it("分頁在背景時不堆積", async () => {
    open();
    await wait();
    await setVisibility("hidden");
    await flood(10);
    expect(engine().emitted).toHaveLength(0);
  });
});

describe("投影畫面", () => {
  it("joined.theme 與 theme_changed 都不影響投影", async () => {
    FakeWebSocket.joined = { ...FakeWebSocket.joined, theme: "lotus" };
    const { container } = open();
    await wait();
    expect(document.documentElement.dataset.theme).toBe("playful");
    const before = container.innerHTML;
    await receive({ type: "theme_changed", theme: "lotus" });
    expect(document.documentElement.dataset.theme).toBe("playful");
    expect(container.innerHTML).toBe(before);
  });

  it("載入螢幕尺寸的圖，不抓原圖", async () => {
    open();
    await wait(20_000);
    expect(imageRequests.length).toBeGreaterThan(2);
    for (const url of imageRequests) expect(url).toMatch(/=s1280$/);
  });

  it("重連收到空清單又載不到圖，照片還在", async () => {
    open();
    await wait(12_000);
    FakeWebSocket.joined = { type: "joined", photosReady: true, photos: [] };
    areImagesDown = true;
    const socket = FakeWebSocket.latest;
    socket.end(1012);
    for (let i = 0; i < 60; i++) {
      await wait(1_000);
      expect(currentPhoto()).not.toBeNull();
    }
    expect(FakeWebSocket.latest).not.toBe(socket);
  });

  it("空的 photos_synced 不清牆，帶 confirmedEmpty 才清", async () => {
    open();
    await wait();
    await receive({ type: "photos_synced", photos: [] });
    await receive({ type: "photos_synced", photos: [], confirmedEmpty: false });
    expect(currentPhoto()).not.toBeNull();

    await receive({ type: "photos_synced", photos: [], confirmedEmpty: true });
    expect(currentPhoto()).toBeNull();
    expect(screen.getByText("等待照片上傳...")).toBeTruthy();
    await wait(60_000);
    expect(currentPhoto()).toBeNull();
  });

  it("離開頁面後不再重連", async () => {
    const { unmount } = open();
    await wait();
    unmount();
    const opened = FakeWebSocket.all.length;
    await wait(10 * 60_000);
    expect(FakeWebSocket.live).toHaveLength(0);
    expect(FakeWebSocket.all).toHaveLength(opened);
  });
});
