import type { Theme } from ".";

/**
 * 只抓 `text` 裡那些字，而且不擋畫面：現場網路慢或連不到 Google Fonts 時，
 * 先用系統字型顯示。`scope` 區分同一個字型的不同字集。
 */
export function loadThemeFont(
  theme: Theme,
  text: string,
  scope: "page" | "preview",
): void {
  if (!theme.webFonts) return;
  const id = `theme-font-${theme.id}-${scope}`;
  if (document.getElementById(id)) return;

  const params = new URLSearchParams({
    display: "swap",
    text: [...new Set(text)].join(""),
  });
  for (const family of theme.webFonts) params.append("family", family);
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?${params}`;
  document.head.appendChild(link);
}
