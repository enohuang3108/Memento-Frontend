// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SetupClient } from "@/app/event/[id]/setup/SetupClient";
import { saveHostToken } from "@/lib/hostToken";
import {
  json,
  onRequest,
  requests,
  setUpBrowser,
  tearDownBrowser,
  wait,
} from "./browser";

const open = async () => {
  render(
    <SetupClient
      activityId="event-1"
      title="阿明的婚禮"
      initialThemeId="playful"
      isReachable
      isDriveReadonly={false}
    />,
  );
  await wait();
};
const radios = () =>
  screen.getAllByRole<HTMLInputElement>("radio", { hidden: true });
const radio = (id: string) => radios().find(({ value }) => value === id)!;
const checked = () => radios().find((item) => item.checked)?.value;
const choose = (id: string) => fireEvent.click(radio(id));
const savedThemes = () =>
  requests.map(({ init }) => JSON.parse(init.body as string).theme);

/** 每個請求都停著，等測試決定怎麼回 */
const holdRequests = () => {
  const waiting: ((response: Response) => void)[] = [];
  onRequest(() => new Promise((resolve) => waiting.push(resolve)));
  return {
    count: () => waiting.length,
    answer: async (response = json({ event: {} })) => {
      waiting.shift()?.(response);
      await wait();
    },
  };
};

beforeEach(() => {
  setUpBrowser();
  localStorage.clear();
});
afterEach(tearDownBrowser);

it("快速連選四次，一次只送一個請求，最後存的是最後選的", async () => {
  saveHostToken("event-1", "host-token");
  const server = holdRequests();
  await open();
  const [first, second] = radios()
    .map(({ value }) => value)
    .filter((id) => id !== "playful" && id !== "lotus");

  for (const id of [first, second ?? "lotus", "playful", "lotus"]) choose(id);
  await wait();
  expect(server.count()).toBe(1);
  expect(checked()).toBe("lotus");

  while (server.count() > 0) {
    expect(server.count()).toBe(1);
    await server.answer();
  }
  expect(savedThemes().at(-1)).toBe("lotus");
  expect(savedThemes().length).toBeLessThanOrEqual(2);
  expect(checked()).toBe("lotus");
  expect(screen.getByText(/已套用/)).toBeTruthy();
  expect(requests[0].method).toBe("PATCH");
  expect(requests[0].init.headers).toMatchObject({
    Authorization: "Bearer host-token",
  });
});

it("存失敗時退回上一個存成功的 theme 並說明，之後可以再選", async () => {
  saveHostToken("event-1", "host-token");
  onRequest(() => json({ event: {} }));
  await open();
  choose("lotus");
  await wait();

  onRequest(() => json({}, 500));
  choose("playful");
  await wait();
  expect(checked()).toBe("lotus");
  expect(screen.getByText(/沒有存成功/)).toBeTruthy();

  onRequest(() => json({ event: {} }));
  choose("playful");
  await wait();
  expect(checked()).toBe("playful");
  expect(screen.getByText(/已套用/)).toBeTruthy();
});

it.each([401, 403])("%i 顯示沒有主辦人權限，並退回原本的", async (status) => {
  saveHostToken("event-1", "wrong-token");
  onRequest(() => json({ error: "HOST_TOKEN_INVALID" }, status));
  await open();
  choose("lotus");
  await wait();
  expect(checked()).toBe("playful");
  expect(screen.getByText(/沒有主辦人權限，所以沒有更改/)).toBeTruthy();
});

it("這台裝置沒有主辦人 token，整組選項停用並說明怎麼拿回權限", async () => {
  await open();
  expect(radio("lotus").matches(":disabled")).toBe(true);
  expect(screen.getByText(/只能看不能改/)).toBeTruthy();
  expect(requests).toHaveLength(0);
});
