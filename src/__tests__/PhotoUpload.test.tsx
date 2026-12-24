// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhotoUpload } from "@/components/PhotoUpload";
import {
  chooseFiles,
  imageFile,
  json,
  objectUrls,
  onRequest,
  requestsTo,
  setUpBrowser,
  tearDownBrowser,
  wait,
  type FakeRequest,
} from "./browser";

vi.mock("heic-to", () => ({ heicTo: vi.fn(), isHeic: async () => false }));

const uploaded = () => json({ driveFileId: "d", thumbnailUrl: "", fullUrl: "" });
const fileName = ({ init }: FakeRequest) =>
  ((init.body as FormData).get("file") as File).name;
const uploadNames = () => requestsTo("/upload").map(fileName);
const button = (name: string | RegExp) => screen.getByRole("button", { name });

function open() {
  const view = render(<PhotoUpload activityId="event-1" sessionId="s1" />);
  const input = (id: string) =>
    view.container.querySelector<HTMLInputElement>(id)!;
  return {
    ...view,
    choose: (...names: string[]) =>
      chooseFiles(
        input("#photo-upload") ?? input("#photo-upload-more"),
        names.map(imageFile),
      ),
  };
}

beforeEach(setUpBrowser);
afterEach(tearDownBrowser);

it("3 張失敗 1 張，重試只送失敗的那一張", async () => {
  onRequest((request) =>
    fileName(request) === "b.jpg" ? json({}, 500) : uploaded(),
  );
  const { choose } = open();
  await choose("a.jpg", "b.jpg", "c.jpg");
  fireEvent.click(button("上傳 3 張照片"));
  await wait(2_000);
  expect(uploadNames()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
  expect(screen.getByText("有 1 張沒有上傳成功")).toBeTruthy();
  expect(screen.getByAltText("b.jpg")).toBeTruthy();

  onRequest(uploaded);
  fireEvent.click(button("重試失敗的 1 張"));
  await wait(2_000);
  expect(uploadNames()).toEqual(["a.jpg", "b.jpg", "c.jpg", "b.jpg"]);
  expect(screen.getByText("已上傳 1 張照片")).toBeTruthy();
});

it("伺服器回 HTML 錯誤頁，顯示中文而不是 SyntaxError", async () => {
  onRequest(() => new Response("<html>Bad Request</html>", { status: 400 }));
  const { choose, container } = open();
  await choose("a.jpg");
  fireEvent.click(button("上傳 1 張照片"));
  await wait();
  expect(screen.getByText(/沒有上傳成功，請稍後再試/)).toBeTruthy();
  expect(container.textContent).not.toMatch(/SyntaxError|JSON|Unexpected|Bad/);
});

it("上傳中不顯示編出來的百分比", async () => {
  onRequest(() => new Promise<Response>(() => {}));
  const { choose, container } = open();
  await choose("a.jpg", "b.jpg");
  fireEvent.click(button("上傳 2 張照片"));
  await wait(3_000);
  expect(screen.getByText("上傳中... 0 / 2")).toBeTruthy();
  expect(container.textContent).not.toContain("%");
});

it("同一瞬間連點兩下，每張只送一次", async () => {
  onRequest(uploaded);
  const { choose } = open();
  await choose("a.jpg");
  const upload = button("上傳 1 張照片");
  act(() => {
    upload.click();
    upload.click();
  });
  await wait(2_000);
  expect(uploadNames()).toEqual(["a.jpg"]);
});

it("連續選同一個檔案，兩次都會加入", async () => {
  const { choose } = open();
  await choose("a.jpg");
  await choose("a.jpg");
  await choose("a.jpg");
  expect(screen.getAllByAltText("a.jpg")).toHaveLength(3);
});

it("選超過 50 張時收下前 50 張，並說明有幾張沒加入", async () => {
  const { choose } = open();
  await choose(...Array.from({ length: 53 }, (_, i) => `${i}.jpg`));
  expect(screen.getByText("50 / 50 張")).toBeTruthy();
  expect(screen.getByText(/有 3 張沒有加入/)).toBeTruthy();
  expect(screen.getByAltText("49.jpg")).toBeTruthy();
  expect(screen.queryByAltText("50.jpg")).toBeNull();
});

it("預覽用 object URL，移除、上傳完、取消、離開頁面都會釋放", async () => {
  onRequest(uploaded);
  const { choose, unmount } = open();
  await choose("a.jpg", "b.jpg", "c.jpg");
  expect(objectUrls.size).toBe(3);
  expect(screen.getByAltText<HTMLImageElement>("a.jpg").src).toMatch(/^blob:/);

  fireEvent.click(button("移除 a.jpg"));
  expect(objectUrls.size).toBe(2);
  fireEvent.click(button("上傳 2 張照片"));
  await wait(3_000);
  expect(objectUrls.size).toBe(0);

  await choose("d.jpg", "e.jpg");
  fireEvent.click(button("取消"));
  expect(objectUrls.size).toBe(0);

  await choose("f.jpg", "g.jpg");
  expect(objectUrls.size).toBe(2);
  unmount();
  expect(objectUrls.size).toBe(0);
});

it("移除鈕不必 hover 就看得到、按得到", async () => {
  const { choose } = open();
  await choose("a.jpg", "b.jpg");
  const remove = button("移除 a.jpg");
  for (
    let node: HTMLElement | null = remove;
    node;
    node = node.parentElement
  ) {
    const classes = node.className.split(/\s+/);
    for (const hidden of ["opacity-0", "invisible", "hidden", "pointer-events-none"]) {
      expect(classes).not.toContain(hidden);
    }
  }
  fireEvent.click(remove);
  expect(screen.queryByAltText("a.jpg")).toBeNull();
  expect(screen.getByAltText("b.jpg")).toBeTruthy();
});
