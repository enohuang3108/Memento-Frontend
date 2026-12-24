/**
 * Theme 清單。新增一個 theme：在這裡加一筆、在 themes.css 加一段變數、
 * 需要背景圖案的話改 ThemeBackdrop。後端不用改。投影播放畫面不分 theme。
 */

export const THEME_IDS = [
  "playful",
  "lotus",
  "rounded",
  "chunky",
  "butter",
] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME_ID: ThemeId = "playful";

export interface Theme {
  id: ThemeId;
  name: string;
  /** 主辦人挑選時看的一句話 */
  description: string;
  /** 瀏覽器網址列的顏色，跟頁面底色一致 */
  browserColor: string;
  /** 標題要載入的 Google Fonts；預設 theme 用專案自帶的字型檔 */
  webFonts?: string[];
}

export const THEMES: Record<ThemeId, Theme> = {
  playful: {
    id: "playful",
    name: "活潑幾何",
    description: "色彩多",
    browserColor: "#FFFDF6",
  },
  lotus: {
    id: "lotus",
    name: "藕",
    description: "藕粉、灰紫",
    browserColor: "#f3ecec",
    webFonts: ["Chiron Sung HK:wght@400;500"],
  },
  rounded: {
    id: "rounded",
    name: "圓卡",
    description: "圓角、柔影",
    browserColor: "#ffffff",
    webFonts: ["Noto Sans TC:wght@700"],
  },
  chunky: {
    id: "chunky",
    name: "厚鈕",
    description: "粗字、厚度",
    browserColor: "#ffffff",
    webFonts: ["Chiron GoRound TC:wght@900"],
  },
  butter: {
    id: "butter",
    name: "奶油黃",
    description: "黃配可可棕",
    browserColor: "#fffdf4",
    webFonts: ["Noto Sans TC:wght@700;900"],
  },
};

/** 後端可能比前端舊（沒有 theme）或比前端新（不認得的 id），都退回預設 */
export function resolveTheme(id: string | null | undefined): Theme {
  // 只認自己的 key，"constructor" 這種 id 也符合後端的格式
  return Object.hasOwn(THEMES, id ?? "")
    ? THEMES[id as ThemeId]
    : THEMES[DEFAULT_THEME_ID];
}
