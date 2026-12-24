import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSlideshowState,
  LEGACY_SYNC_MS,
  LOAD_TIMEOUT_MS,
  POOL_SIZE,
  reduceSlideshow,
  SLIDE_MS,
  Slideshow,
  type ImageLoader,
  type WallPhoto,
} from "../slideshow";

const photo = (key: string, uploadedAt = 0, version = ""): WallPhoto => ({
  key,
  src: `${key}${version}`,
  fallbackSrc: `${key}-fallback`,
  uploadedAt,
});
const album = (count: number, prefix = "p") =>
  Array.from({ length: count }, (_, i) => photo(`${prefix}${i}`, i));

class FakeLoader implements ImageLoader {
  requested: string[] = [];
  inFlight = 0;
  maxInFlight = 0;
  retained: ReadonlySet<string> = new Set();
  cached = new Set<string>();
  delay = 100;
  /** 回 'fail' 立刻失敗，'hang' 永遠不回應 */
  behave: (src: string) => "ok" | "fail" | "hang" = () => "ok";

  load(src: string, signal: AbortSignal): Promise<void> {
    this.requested.push(src);
    if (this.cached.has(src)) return Promise.resolve();
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    return new Promise<void>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("aborted")));
      const outcome = this.behave(src);
      if (outcome === "hang") return;
      setTimeout(() => {
        if (outcome === "fail") return reject(new Error("offline"));
        this.cached.add(src);
        resolve();
      }, this.delay);
    }).finally(() => {
      this.inFlight -= 1;
    });
  }
  retain(srcs: ReadonlySet<string>) {
    this.retained = srcs;
    for (const src of this.cached) if (!srcs.has(src)) this.cached.delete(src);
  }
}

let loader: FakeLoader;
let show: Slideshow;
let shown: { key: string; at: number }[];

const currentKey = () => show.getView()?.id ?? null;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const keysShown = () => shown.map(({ key }) => key);

beforeEach(() => {
  vi.useFakeTimers();
  loader = new FakeLoader();
  show = new Slideshow({ loader, seed: 42 });
  shown = [];
  show.subscribe(() => {
    const key = currentKey();
    if (key && shown[shown.length - 1]?.key !== key) {
      shown.push({ key, at: performance.now() });
    }
  });
  show.start();
});
afterEach(() => {
  show.stop();
  vi.useRealTimers();
});

describe("計時", () => {
  it("每 2 秒有人上傳，還是每 5 秒換一張", async () => {
    show.receiveList(album(3), "complete");
    await wait(200);
    for (let i = 0; i < 30; i++) {
      show.addPhoto(photo(`new${i}`, 100 + i), false);
      await wait(2_000);
    }
    expect(shown.length).toBeGreaterThanOrEqual(12);
    for (let i = 1; i < shown.length; i++) {
      expect(shown[i].at - shown[i - 1].at).toBe(SLIDE_MS);
    }
  });

  it("下一張還沒載好，現在這張就留著；載好後立刻換", async () => {
    loader.delay = 8_000;
    show.receiveList(album(2), "complete");
    await wait(8_000);
    const first = currentKey();
    await wait(7_900);
    expect(currentKey()).toBe(first);
    await wait(200);
    expect(currentKey()).not.toBe(first);
  });

  it("stop 之後不再計時也不再載入，start 可以接著播", async () => {
    show.receiveList(album(3), "complete");
    await wait(200);
    show.stop();
    expect(vi.getTimerCount()).toBe(0);
    const before = currentKey();
    await wait(60_000);
    expect(currentKey()).toBe(before);
    show.start();
    await wait(SLIDE_MS);
    expect(currentKey()).not.toBe(before);
  });
});

describe("播放順序", () => {
  it("新照片依到達順序優先播", async () => {
    show.receiveList(album(20), "complete");
    await wait(200);
    for (const key of ["a", "b", "c"]) show.addPhoto(photo(key, 100), false);
    await wait(3 * SLIDE_MS + 100);
    expect(keysShown().slice(1, 4)).toEqual(["a", "b", "c"]);
  });

  it("全部播過一輪之前不重複，而且不會連播同一張", async () => {
    show.receiveList(album(8), "complete");
    await wait(200 + SLIDE_MS * 40);
    const keys = keysShown();
    expect(new Set(keys.slice(0, 8)).size).toBe(8);
    keys.forEach((key, i) => expect(key).not.toBe(keys[i + 1]));
  });

  it("只有一張時不會閃，第二張進來就接著播", async () => {
    show.receiveList(album(1), "complete");
    await wait(60_000);
    expect(keysShown()).toEqual(["p0"]);
    show.addPhoto(photo("a", 9), false);
    await wait(100);
    expect(currentKey()).toBe("a");
  });

  it("一口氣上傳 50 張，同時最多載兩張", async () => {
    show.receiveList(album(5), "complete");
    await wait(200);
    loader.delay = 1_000;
    const before = loader.requested.length;
    for (let i = 0; i < 50; i++) show.addPhoto(photo(`burst${i}`, 100 + i), false);
    await wait(500);
    expect(loader.requested.length - before).toBeLessThanOrEqual(2);
    await wait(30_000);
    expect(loader.maxInFlight).toBeLessThanOrEqual(2);
  });
});

describe("清單更新", () => {
  it("後端確認資料夾已清空才清牆，之後上傳的新照片照常播", async () => {
    show.receiveList(album(3), "complete");
    await wait(200);
    show.receiveList([], "cleared");
    expect(show.getView()).toBeNull();

    show.addPhoto(photo("new", 99), false);
    await wait(SLIDE_MS);
    expect(currentKey()).toBe("new");
    expect([...show.getState().photos.keys()]).toEqual(["new"]);
  });

  it("重連後收到空清單或還沒同步好的清單，畫面不變", async () => {
    show.receiveList(album(3), "complete");
    await wait(200);
    const before = currentKey();
    show.receiveList([], "unknown");
    show.receiveList([], "syncing");
    show.receiveList([], "complete");
    show.receiveList([photo("p0")], "syncing");
    expect(currentKey()).toBe(before);
    expect(show.getState().photos.size).toBe(3);
    await wait(SLIDE_MS);
    expect(currentKey()).not.toBe(before);
  });

  it("清單順序改變時不會跳到別張", async () => {
    show.receiveList(album(6), "complete");
    await wait(200);
    const before = currentKey();
    show.receiveList(album(6).reverse(), "complete");
    expect(currentKey()).toBe(before);
  });

  it("重啟後補送的舊照片不當成新照片", async () => {
    show.receiveList(album(10), "unknown");
    await wait(200);
    show.receiveList([], "unknown");
    for (const old of album(10)) {
      show.addPhoto({ ...old, uploadedAt: 9_999 }, true);
    }
    // 訪客端與同步各通知一次時，標記可能不同
    show.addPhoto(photo("p2", 9_999), false);
    expect(show.getState().fresh).toEqual([]);
    expect(show.getState().photos.size).toBe(10);
    expect(show.getState().photos.get("p1")?.uploadedAt).toBe(1);
  });

  it("舊版後端剛醒來逐張補送的照片不佔優先，之後才放進 Drive 的才算新", async () => {
    show.receiveList([], "unknown");
    for (const old of album(5)) show.addPhoto(old, true);
    expect(show.getState().fresh).toEqual([]);
    show.addPhoto(photo("guest", 50), false);
    expect(show.getState().fresh).toEqual(["guest"]);
    await wait(LEGACY_SYNC_MS + SLIDE_MS);
    show.addPhoto(photo("later", 60), true);
    expect(show.getState().fresh).toContain("later");
  });

  it("斷線期間上傳的照片，重連後優先播", async () => {
    show.receiveList(album(10), "complete");
    await wait(200);
    show.receiveList([...album(10), photo("y", 21), photo("x", 20)], "complete");
    expect(show.getState().fresh).toEqual(["x", "y"]);
  });

  it("主辦人刪掉的照片會消失，正在播的馬上換掉", async () => {
    show.receiveList(album(3), "complete");
    await wait(200);
    const deleted = currentKey()!;
    show.receiveList(
      album(3).filter(({ key }) => key !== deleted),
      "complete",
    );
    expect(currentKey()).not.toBe(deleted);
    expect(currentKey()).not.toBeNull();
    shown = [];
    await wait(SLIDE_MS * 10);
    expect(keysShown()).not.toContain(deleted);
  });

  it("不完整的清單不會刪照片", async () => {
    show.receiveList(album(3), "complete");
    show.receiveList([photo("p0")], "unknown");
    expect(show.getState().photos.size).toBe(3);
  });

  it("縮圖網址更新後改用新的", async () => {
    show.receiveList(album(3), "complete");
    await wait(200);
    show.receiveList(
      [0, 1, 2].map((i) => photo(`p${i}`, i, "-v2")),
      "complete",
    );
    loader.requested = [];
    await wait(SLIDE_MS * 4);
    expect(loader.requested.some((src) => src.endsWith("-v2"))).toBe(true);
  });
});

describe("載入失敗", () => {
  it("先試備援網址", async () => {
    loader.behave = (src) => (src.endsWith("-fallback") ? "ok" : "fail");
    show.receiveList(album(1), "complete");
    await wait(300);
    expect(show.getView()?.src).toBe("p0-fallback");
  });

  it("壞掉的那張跳過但不刪，修好之後會再出現", async () => {
    loader.behave = (src) => (src.startsWith("p1") ? "fail" : "ok");
    show.receiveList(album(4), "complete");
    await wait(SLIDE_MS * 8);
    expect(keysShown()).not.toContain("p1");
    expect(show.getState().photos.has("p1")).toBe(true);
    loader.behave = () => "ok";
    await wait(6 * 60_000);
    expect(keysShown()).toContain("p1");
  });

  it("斷網時繼續輪播載過的照片，間隔不變，也不會狂發請求", async () => {
    show.receiveList(album(60), "complete");
    await wait(200 + SLIDE_MS * 5);
    loader.behave = () => "fail";
    loader.delay = 5;
    shown = [];
    loader.requested = [];
    await wait(10 * 60_000);
    expect(show.getState().photos.size).toBe(60);
    expect(shown.length).toBeGreaterThan(100);
    expect(new Set(keysShown()).size).toBeGreaterThanOrEqual(5);
    keysShown().forEach((key, i, all) => expect(key).not.toBe(all[i + 1]));
    const failing = loader.requested.filter((src) => !loader.cached.has(src));
    expect(failing.length).toBeLessThan(200);

    loader.behave = () => "ok";
    show.retryNow();
    shown = [];
    await wait(SLIDE_MS * 20);
    expect(new Set(keysShown()).size).toBeGreaterThan(15);
  });

  it("網路連得上但不回應時，不會永遠卡在同一張", async () => {
    show.receiveList(album(30), "complete");
    await wait(200 + SLIDE_MS * 4);
    loader.behave = () => "hang";
    shown = [];
    await wait(LOAD_TIMEOUT_MS * 6);
    expect(shown.length).toBeGreaterThan(8);
  });

  it("全部都載不到，清單還在；網路恢復就能播", async () => {
    loader.behave = () => "fail";
    show.receiveList(album(5), "complete");
    await wait(5 * 60_000);
    expect(show.getState().photos.size).toBe(5);
    expect(show.getView()).toBeNull();
    loader.behave = () => "ok";
    show.retryNow();
    await wait(200);
    expect(currentKey()).not.toBeNull();
  });

  it("剛上傳的縮圖還沒產生，稍後會再優先試一次", async () => {
    show.receiveList(album(20), "complete");
    await wait(200);
    let isReady = false;
    loader.behave = (src) => (src.startsWith("a") && !isReady ? "fail" : "ok");
    show.addPhoto(photo("a", 99), false);
    await wait(1_000);
    isReady = true;
    await wait(25_000);
    expect(keysShown()).toContain("a");
  });
});

describe("記憶體與狀態", () => {
  it("只保留最近的圖片", async () => {
    show.receiveList(album(100), "complete");
    await wait(SLIDE_MS * 60);
    expect(loader.retained.size).toBeLessThanOrEqual(POOL_SIZE + 3);
  });

  it("reducer 是純函式：同樣輸入得到同樣結果，也不改動原本的 state", () => {
    const state = createSlideshowState(7);
    const action = {
      type: "list",
      photos: album(10),
      completeness: "complete",
      now: 1,
    } as const;
    const first = reduceSlideshow(state, action);
    expect(reduceSlideshow(state, action)).toEqual(first);
    expect(state).toEqual(createSlideshowState(7));
  });
});
