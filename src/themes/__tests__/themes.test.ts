import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME_ID, resolveTheme, THEME_IDS } from "..";
import { HEADING_TEXT } from "../headingText";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const globals = read("../../app/globals.css");
const themes = read("../themes.css");

const declarations = (css: string) =>
  new Map(
    [...css.matchAll(/^\s+(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [
      name,
      value.trim().replace(/\s+/g, " "),
    ]),
  );

const themeBlock = (id: string) => {
  const start = themes.indexOf(`[data-theme="${id}"] {`);
  return declarations(themes.slice(start, themes.indexOf("\n}", start)));
};

describe("resolveTheme", () => {
  it.each([undefined, null, "", "default", "還沒部署的新theme", "constructor"])(
    "%s 退回預設",
    (id) => expect(resolveTheme(id).id).toBe(DEFAULT_THEME_ID),
  );

  it.each(THEME_IDS)("%s 對得到自己", (id) =>
    expect(resolveTheme(id).id).toBe(id),
  );

  it.each(THEME_IDS)("%s 的 id 符合後端接受的格式", (id) =>
    expect(id).toMatch(/^[a-z0-9-]{1,32}$/),
  );
});

describe("themes.css", () => {
  const defaults = declarations(globals);

  it.each(THEME_IDS.filter((id) => id !== DEFAULT_THEME_ID))(
    "%s 覆寫的變數在 globals.css 都有預設值",
    (id) => {
      const block = themeBlock(id);
      expect(block.size).toBeGreaterThan(40);
      expect([...block.keys()].filter((name) => !defaults.has(name))).toEqual([]);
    },
  );

  it("每個 theme 覆寫同一組顏色，不會有哪個漏掉", () => {
    const colors = (id: string) =>
      [...themeBlock(id).keys()].filter((name) => name.startsWith("--color-")).sort();
    for (const id of THEME_IDS.filter((id) => id !== DEFAULT_THEME_ID)) {
      expect([id, colors(id)]).toEqual([id, colors("lotus")]);
    }
  });
});

describe("HEADING_TEXT", () => {
  it("涵蓋介面上所有的中文字，不然缺的字會變成系統字型", () => {
    const src = new URL("../../", import.meta.url).pathname;
    const used = new Set(
      [
        ...readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
          (file) => file.endsWith(".tsx") && !file.includes("__tests__"),
        ),
        "lib/errorMessages.ts",
      ].flatMap(
        (file) => {
          const code = readFileSync(src + file, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/(^|\s)\/\/.*$/gm, "");
          return code.match(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/g) ?? [];
        },
      ),
    );
    expect([...used].filter((char) => !HEADING_TEXT.includes(char))).toEqual([]);
  });
});
