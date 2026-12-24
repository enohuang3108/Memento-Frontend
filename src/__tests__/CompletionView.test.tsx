// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompletionView } from "@/components/MessageBoard/CompletionView";
import {
  json,
  objectUrls,
  onRequest,
  requestsTo,
  setUpBrowser,
  tearDownBrowser,
  wait,
} from "./browser";

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));

const onUploadSuccess = vi.fn();
const onUploadError = vi.fn();
let downloads: string[];

const open = () =>
  render(
    <StrictMode>
      <CompletionView
        composedBlob={new Blob(["jpg"])}
        activityId="event-1"
        sessionId="s1"
        onUploadSuccess={onUploadSuccess}
        onUploadError={onUploadError}
        onBackToEdit={() => {}}
        onClose={() => {}}
      />
    </StrictMode>,
  );

beforeEach(() => {
  setUpBrowser();
  onUploadSuccess.mockClear();
  onUploadError.mockClear();
  downloads = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.href);
  });
});
afterEach(tearDownBrowser);

it("同一瞬間連點兩下只上傳一次", async () => {
  onRequest(() => json({ driveFileId: "d1" }));
  open();
  const button = screen.getByRole("button", { name: "下載並上傳" });
  act(() => {
    button.click();
    button.click();
  });
  await wait();
  expect(requestsTo("/upload")).toHaveLength(1);
  expect(onUploadSuccess).toHaveBeenCalledTimes(1);
  expect(downloads).toHaveLength(1);
});

it("失敗時給中文原因，重試不會再下載一份", async () => {
  onRequest(() => new Response("<html>", { status: 500 }));
  open();
  fireEvent.click(screen.getByRole("button", { name: "下載並上傳" }));
  await wait();
  expect(onUploadError.mock.lastCall?.[0]).toMatch(/沒有上傳成功/);

  onRequest(() => json({ driveFileId: "d1" }));
  fireEvent.click(screen.getByRole("button", { name: "重試上傳" }));
  await wait();
  expect(onUploadSuccess).toHaveBeenCalledTimes(1);
  expect(downloads).toHaveLength(1);
});

it("StrictMode 下預覽網址還有效，離開後釋放；進行中的下載不受影響", async () => {
  onRequest(() => json({ driveFileId: "d1" }));
  const { unmount } = open();
  const preview = screen.getByAltText<HTMLImageElement>("成品預覽").src;
  expect(objectUrls.has(preview)).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "僅下載" }));
  await wait();
  unmount();
  expect(objectUrls.has(preview)).toBe(false);
  expect(objectUrls.has(downloads[0])).toBe(true);
  await wait(2 * 60_000);
  expect(objectUrls.size).toBe(0);
});

it("不在 console 留除錯訊息", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  open();
  fireEvent.load(screen.getByAltText("成品預覽"));
  await wait();
  expect(log).not.toHaveBeenCalled();
});
