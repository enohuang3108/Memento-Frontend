"use client";

import { GeometricBackground } from "@/components/decorations";
import { useTheme } from "./ThemeProvider";

/** 頁面背景圖案。只有預設 theme 有，其他 theme 就是乾淨的底色 */
export function ThemeBackdrop({
  variant = "default",
}: {
  variant?: "default" | "minimal";
}) {
  const { theme } = useTheme();
  return theme.id === "playful" ? (
    <GeometricBackground variant={variant} />
  ) : null;
}
