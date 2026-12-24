"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { resolveTheme, type Theme } from ".";
import { HEADING_TEXT } from "./headingText";
import { loadThemeFont } from "./loadThemeFont";

interface ThemeContextValue {
  theme: Theme;
  setThemeId: (id: string | null | undefined) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  initialThemeId,
  title = "",
  children,
}: {
  initialThemeId: string | null | undefined;
  /** 活動名稱，決定標題字型要下載哪些字 */
  title?: string;
  children: ReactNode;
}) {
  const [themeId, setId] = useState(() => resolveTheme(initialThemeId).id);
  const theme = resolveTheme(themeId);

  const currentId = useRef(themeId);

  const setThemeId = useCallback<ThemeContextValue["setThemeId"]>(
    (id) => {
      const nextId = resolveTheme(id).id;
      if (nextId === currentId.current) return;
      currentId.current = nextId;

      const still = window.matchMedia("(prefers-reduced-motion: reduce)");
      if (still.matches || !document.startViewTransition) {
        setId(nextId);
        return;
      }
      const transition = document.startViewTransition(() =>
        flushSync(() => setId(nextId)),
      );
      // 分頁在背景或又換了一次時瀏覽器會略過動畫並 reject，畫面仍然有換
      transition.ready.catch(() => {});
    },
    [],
  );

  // <html> 也要標記：Dialog 之類的 portal 會掛在 body 底下，不在這層 wrapper 裡
  useEffect(() => {
    const root = document.documentElement;
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    const previousColor = meta?.content;
    root.dataset.theme = theme.id;
    if (meta) meta.content = theme.browserColor;
    loadThemeFont(theme, HEADING_TEXT + title, "page");
    return () => {
      delete root.dataset.theme;
      if (meta && previousColor) meta.content = previousColor;
    };
  }, [theme, title]);

  const value = useMemo(() => ({ theme, setThemeId }), [theme, setThemeId]);

  return (
    <ThemeContext.Provider value={value}>
      <div data-theme={theme.id} className="theme-scope">
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme 必須在 ThemeProvider 裡使用");
  return value;
}
