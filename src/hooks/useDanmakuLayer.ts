"use client";

import type Danmaku from "danmaku";
import { useCallback, useEffect, useRef } from "react";

const SPEED = 144;
/** 一則就是一個每格都在移動的 DOM 節點，太多會讓整頁卡住 */
const MAX_VISIBLE = 80;

const COLORS = ["#ff595e", "#ffca3a", "#8ac926", "#1982c4", "#6a4c93"];
/** 白色描邊：不管底下是哪張照片都讀得到 */
const TEXT_SHADOW = [
  "-2px -2px 0 #fff, 2px -2px 0 #fff",
  "-2px 2px 0 #fff, 2px 2px 0 #fff",
  "0 -2px 0 #fff, 0 2px 0 #fff",
  "-2px 0 0 #fff, 2px 0 0 #fff",
  "3px 3px 8px rgba(0,0,0,0.3)",
].join(", ");

const STICKERS: Record<string, string> = {
  "sticker:1": "/assets/danmaku-icons/1.svg",
  "sticker:2": "/assets/danmaku-icons/2.svg",
  "sticker:3": "/assets/danmaku-icons/3.svg",
  "sticker:4": "/assets/danmaku-icons/4.svg",
  "sticker:5": "/assets/danmaku-icons/5.svg",
};

function createSticker(src: string): HTMLImageElement {
  const img = document.createElement("img");
  img.src = src;
  img.alt = "";
  img.style.height = "80px";
  img.style.width = "auto";
  img.style.filter = "drop-shadow(3px 3px 4px rgba(0,0,0,0.3))";
  return img;
}

export function useDanmakuLayer() {
  const containerRef = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<Danmaku | null>(null);
  const expiriesRef = useRef<number[]>([]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let isUnmounted = false;
    const resize = () => instanceRef.current?.resize();

    // 這個套件一載入就會碰 document，不能在伺服器端 import
    import("danmaku")
      .then(({ default: DanmakuEngine }) => {
        if (isUnmounted) return;
        instanceRef.current = new DanmakuEngine({ container, speed: SPEED });
      })
      .catch((error) => console.warn("彈幕載入失敗", error));
    window.addEventListener("resize", resize);

    return () => {
      isUnmounted = true;
      window.removeEventListener("resize", resize);
      instanceRef.current?.destroy();
      instanceRef.current = null;
      expiriesRef.current = [];
    };
  }, []);

  const emit = useCallback((content: string) => {
    const instance = instanceRef.current;
    const container = containerRef.current;
    // 分頁在背景時動畫停住，收再多也只是堆著
    if (!instance || !container || document.hidden) return;

    const now = performance.now();
    const visible = expiriesRef.current.filter((expiry) => expiry > now);
    expiriesRef.current = visible;
    if (visible.length >= MAX_VISIBLE) return;
    visible.push(now + (container.offsetWidth / SPEED) * 1000);

    const sticker = STICKERS[content];
    if (sticker) {
      instance.emit({ render: () => createSticker(sticker) });
      return;
    }
    instance.emit({
      text: content,
      style: {
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        fontSize: "48px",
        fontFamily: "'LINE Seed TW', sans-serif",
        fontWeight: "bold",
        textShadow: TEXT_SHADOW,
      },
    });
  }, []);

  return { containerRef, emit };
}
