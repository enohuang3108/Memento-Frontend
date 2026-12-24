"use client";

import { Image as ImageIcon, StickyNote } from "lucide-react";
import type { ThemeId } from ".";

const ICONS = {
  message: StickyNote,
  photos: ImageIcon,
};

/** 活動頁兩張大卡的圖示：預設 theme 用彩色插圖，其他用線條圖示 */
export function ActionIcon({
  name,
  themeId,
}: {
  name: keyof typeof ICONS;
  themeId: ThemeId;
}) {
  if (themeId === "playful") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`/assets/icons/${name}.svg`} alt="" className="h-10 w-10" />
    );
  }
  const Icon = ICONS[name];
  const color = name === "message" ? "text-tile-1-ink" : "text-tile-2-ink";
  return (
    <Icon aria-hidden className={`h-[26px] w-[26px] ${color}`} strokeWidth={1.5} />
  );
}
