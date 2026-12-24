import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  UPLOAD_TIMEOUT_MS,
  UploadError,
  uploadPhoto,
  type UploadRequest,
} from "../uploadPhoto";

const photo = { driveFileId: "d1", thumbnailUrl: "t", fullUrl: "f" };
const request: UploadRequest = {
  apiUrl: "http://api",
  file: new File(["x"], "a.jpg", { type: "image/jpeg" }),
  activityId: "event-1",
  sessionId: "session-1",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

/** 依序回應；函式就呼叫它 */
function run(
  responses: (Response | (() => Promise<Response>))[],
  isOnline = true,
) {
  const send = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("多送了一次");
    if (typeof next !== "function") return next;
    return Promise.race([
      next(),
      new Promise<never>((_, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
    ]);
  });
  const outcome = uploadPhoto(request, {
    fetch: send as unknown as typeof fetch,
    random: () => 0,
    isOnline: () => isOnline,
  }).then(
    (value) => ({ value, error: null }),
    (error: UploadError) => ({ value: null, error }),
  );
  return { send, outcome };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("uploadPhoto", () => {
  it("成功時回傳照片資料，並帶上活動與 session", async () => {
    const { send, outcome } = run([json(photo)]);
    expect((await outcome).value).toEqual(photo);
    const form = send.mock.calls[0][1]?.body as FormData;
    expect(form.get("activityId")).toBe("event-1");
    expect(form.get("sessionId")).toBe("session-1");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("503 只自動重試一次", async () => {
    const { send, outcome } = run([json({}, 503), json(photo)]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await outcome).value).toEqual(photo);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("429 是還沒存就被擋，照伺服器說的時間多等幾輪，最後只存一張", async () => {
    const busy = () => json({ error: "RATE_LIMIT_EXCEEDED", retryAfter: 9_000 }, 429);
    const { send, outcome } = run([busy(), busy(), busy(), json(photo)]);
    await vi.advanceTimersByTimeAsync(40_000);
    expect((await outcome).value).toEqual(photo);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("一直 429 也會停，並說明原因", async () => {
    const busy = () => json({ error: "RATE_LIMIT_EXCEEDED", retryAfter: 9_000 }, 429);
    const { send, outcome } = run(Array.from({ length: 9 }, busy));
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await outcome).error?.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(send).toHaveBeenCalledTimes(7);
  });

  it("活動照片收滿了：不重試，請訪客告訴主辦人", async () => {
    const { send, outcome } = run([json({ error: "EVENT_PHOTO_LIMIT" }, 409)]);
    const { error } = await outcome;
    expect(error?.code).toBe("EVENT_PHOTO_LIMIT");
    expect(error?.message).toContain("收滿了");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("重試也失敗就停，不會一直試", async () => {
    const { send, outcome } = run([json({}, 503), json({}, 503)]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await outcome).error).toBeInstanceOf(UploadError);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("伺服器要求等很久時不在背景偷等", async () => {
    const { send, outcome } = run([
      json({ error: "RATE_LIMIT_EXCEEDED", retryAfter: 45_000 }, 429),
    ]);
    expect((await outcome).error?.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(send).toHaveBeenCalledTimes(1);
  });

  // 502、504 時後端可能已經存進 Drive，再傳會多一張
  it.each([400, 409, 500, 502, 504])("%i 不自動重試", async (status) => {
    const { send, outcome } = run([json({}, status)]);
    expect((await outcome).error).toBeInstanceOf(UploadError);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("網路中斷時不自動重試，免得 Drive 多一張", async () => {
    const { send, outcome } = run([
      () => Promise.reject(new TypeError("Failed to fetch")),
    ]);
    expect((await outcome).error?.code).toBe("NETWORK");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("90 秒沒有回應就放棄，也不自動重試", async () => {
    const { send, outcome } = run([() => new Promise<Response>(() => {})]);
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS);
    expect((await outcome).error?.code).toBe("TIMEOUT");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("沒有網路時不送出", async () => {
    const { send, outcome } = run([], false);
    expect((await outcome).error?.code).toBe("OFFLINE");
    expect(send).not.toHaveBeenCalled();
  });

  it("成功但內容不是 JSON，提醒先看有沒有傳上去", async () => {
    const { outcome } = run([new Response("<html>")]);
    expect((await outcome).error?.code).toBe("BAD_RESPONSE");
  });
});

describe("錯誤訊息", () => {
  it.each([
    [new Response("<html>Bad gateway</html>", { status: 500 }), "UPLOAD_FAILED"],
    [json({ error: "upload_failed", message: "File size must not exceed 20MB" }, 400), "FILE_TOO_LARGE"],
    [json({ error: "upload_failed", message: "只能上傳圖片檔" }, 400), "UNSUPPORTED_TYPE"],
    [json({ error: "upload_failed", message: "Event not found" }, 400), "EVENT_NOT_FOUND"],
    [json({ error: "EVENT_ENDED", message: "x" }, 409), "EVENT_ENDED"],
    [new Response(null, { status: 413 }), "FILE_TOO_LARGE"],
  ])("一律是中文，不露出伺服器原文 (%#)", async (response, code) => {
    const { error } = await run([response]).outcome;
    expect(error?.code).toBe(code);
    expect(error?.message).toMatch(/[\u4e00-\u9fff]/);
    expect(error?.message).not.toMatch(/failed|must|error|SyntaxError/i);
  });
});
