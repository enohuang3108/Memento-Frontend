"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  fallbackPhotoUrl,
  resizeDrivePhotoUrl,
  targetPhotoSize,
} from "@/lib/drivePhotoUrl";
import type { ServerPhoto } from "@/lib/protocol";
import { Slideshow, type ImageLoader, type WallPhoto } from "@/lib/slideshow";

/** 留著 Image 物件，之後畫面上用同一個網址就不必再連網路 */
function createImageLoader(): ImageLoader {
  const loaded = new Map<string, HTMLImageElement>();
  return {
    async load(src, signal) {
      const existing = loaded.get(src);
      const img = existing ?? new Image();
      if (!existing) {
        // 帶著 referrer 時 Google 的圖片主機可能會拒絕
        img.referrerPolicy = "no-referrer";
        signal.addEventListener("abort", () => {
          if (!loaded.has(src)) img.src = "";
        });
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("照片載入失敗"));
          img.src = src;
        });
      }
      // 大圖偶爾會 decode 失敗但仍然畫得出來，onload 成功就算數
      await img.decode().catch(() => {});
      if (!signal.aborted) loaded.set(src, img);
    },
    retain(srcs) {
      for (const src of loaded.keys()) if (!srcs.has(src)) loaded.delete(src);
    },
  };
}

export function toWallPhoto(photo: ServerPhoto): WallPhoto {
  const { width, height } = window.screen;
  const size = targetPhotoSize(width, height, window.devicePixelRatio);
  const key = photo.driveFileId || photo.id;
  const fallbackSrc = fallbackPhotoUrl(key, size);
  return {
    key,
    src: photo.fullUrl ? resizeDrivePhotoUrl(photo.fullUrl, size) : fallbackSrc,
    fallbackSrc,
    uploadedAt: Number(photo.uploadedAt) || Date.now(),
  };
}

export function useSlideshow() {
  const [slideshow] = useState(
    () => new Slideshow({ loader: createImageLoader() }),
  );
  const view = useSyncExternalStore(
    slideshow.subscribe,
    slideshow.getView,
    slideshow.getView,
  );

  useEffect(() => {
    slideshow.start();
    const retry = () => slideshow.retryNow();
    window.addEventListener("online", retry);
    return () => {
      window.removeEventListener("online", retry);
      slideshow.stop();
    };
  }, [slideshow]);

  return { slideshow, view };
}
