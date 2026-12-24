"use client";

import { useEffect } from "react";

/** 投影時不讓螢幕休眠。瀏覽器不支援或省電模式拒絕時安靜略過 */
export function useWakeLock(): void {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let isRequesting = false;
    let isUnmounted = false;

    const acquire = async () => {
      const isHeld = sentinel !== null && !sentinel.released;
      if (isHeld || isRequesting || document.visibilityState !== "visible") {
        return;
      }
      isRequesting = true;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (isUnmounted) await lock.release();
        else sentinel = lock;
      } catch {
        // 電量不足時會被拒絕，下次回到前景再試
      } finally {
        isRequesting = false;
      }
    };

    // 分頁切到背景時系統會自動收回，回來要重新申請
    document.addEventListener("visibilitychange", acquire);
    void acquire();
    return () => {
      isUnmounted = true;
      document.removeEventListener("visibilitychange", acquire);
      sentinel?.release().catch(() => {});
    };
  }, []);
}
