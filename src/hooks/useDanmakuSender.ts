"use client";

import { useCallback, useRef, useState } from "react";
import { danmakuErrorMessage } from "@/lib/errorMessages";
import type { SocketStatus } from "@/lib/eventSocket";
import type { ServerMessage } from "@/lib/protocol";

export interface DanmakuRejection {
  /** 每次都不同，同樣的錯誤連續發生兩次也要重新顯示 */
  id: number;
  message: string;
  tone: "info" | "error";
  /** 要放回輸入框的文字；貼圖沒有 */
  content: string | null;
  retryAfterMs?: number;
}

const isSticker = (content: string) => content.startsWith("sticker:");

/** 伺服器的錯誤沒有標明是哪一則，但會照送出順序回，所以記著還沒有下文的 */
export function useDanmakuSender() {
  const pendingRef = useRef<string[]>([]);
  const nextIdRef = useRef(1);
  const [rejection, setRejection] = useState<DanmakuRejection | null>(null);

  const reject = useCallback((details: Omit<DanmakuRejection, "id">) => {
    setRejection({ ...details, id: nextIdRef.current++ });
  }, []);

  const track = useCallback((content: string) => {
    pendingRef.current.push(content);
  }, []);

  const handleMessage = useCallback(
    (msg: ServerMessage) => {
      const pending = pendingRef.current;
      if (msg.type === "danmaku") {
        const index = pending.indexOf(msg.content);
        if (index !== -1) pending.splice(index, 1);
        return;
      }
      if (msg.type !== "error" || pending.length === 0) return;

      const message = danmakuErrorMessage(msg.code, msg.message);
      if (!message) return;
      const content = pending.shift()!;
      reject({
        message,
        tone: msg.code === "RATE_LIMIT_EXCEEDED" ? "info" : "error",
        content: isSticker(content) ? null : content,
        retryAfterMs: msg.retryAfter,
      });
    },
    [reject],
  );

  const handleStatus = useCallback(
    (status: SocketStatus) => {
      if (status === "connected" || pendingRef.current.length === 0) return;
      const text = pendingRef.current.findLast((item) => !isSticker(item));
      pendingRef.current = [];
      reject({
        message: text
          ? "剛才斷線了，這則可能沒送出，連上後可以再送一次。"
          : "剛才斷線了，貼圖可能沒送出。",
        tone: "info",
        content: text ?? null,
      });
    },
    [reject],
  );

  return { rejection, track, handleMessage, handleStatus };
}

