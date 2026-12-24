"use client";

/**
 * DanmakuInput Component
 * Input for sending danmaku messages with quick emoji sticker buttons
 * Playful Geometric Design System - SVG icons with hover effects
 */

import type { DanmakuRejection } from "@/hooks/useDanmakuSender";
import { motion } from "motion/react";
import { useEffect, useState, type FormEvent } from "react";

interface DanmakuInputProps {
  /** 回傳有沒有真的送出去 */
  onSend: (content: string) => boolean;
  /** 伺服器擋下來或斷線時沒送成的那一則 */
  rejection?: DanmakuRejection | null;
  disabled?: boolean;
}

interface QuickEmoji {
  emoji: string;
  icon: string;
  alt: string;
}

const QUICK_EMOJIS: QuickEmoji[] = [
  { emoji: "sticker:1", icon: "/assets/danmaku-icons/1.svg", alt: "貼圖 1" },
  { emoji: "sticker:2", icon: "/assets/danmaku-icons/2.svg", alt: "貼圖 2" },
  { emoji: "sticker:3", icon: "/assets/danmaku-icons/3.svg", alt: "貼圖 3" },
  { emoji: "sticker:4", icon: "/assets/danmaku-icons/4.svg", alt: "貼圖 4" },
  { emoji: "sticker:5", icon: "/assets/danmaku-icons/5.svg", alt: "貼圖 5" },
];
/** 伺服器限制每人 2 秒一則；多留一點，網路快慢不一時才不會被擋 */
const COOLDOWN_MS = 2_150;
const MAX_DANMAKU_LENGTH = 50;

interface Notice {
  message: string;
  tone: "info" | "error";
}

export function DanmakuInput({
  onSend,
  rejection = null,
  disabled = false,
}: DanmakuInputProps) {
  const [content, setContent] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [cooldown, setCooldown] = useState<{ id: number; ms: number } | null>(
    null,
  );
  const [handledRejection, setHandledRejection] = useState(0);

  if (rejection && rejection.id !== handledRejection) {
    setHandledRejection(rejection.id);
    // 對方已經在打下一則時不能蓋掉，改成把原文寫在提示裡
    const hasDraft = content.trim() !== "";
    const quoted =
      hasDraft && rejection.content ? `（「${rejection.content}」）` : "";
    setNotice({ message: rejection.message + quoted, tone: rejection.tone });
    if (rejection.content && !hasDraft) setContent(rejection.content);
    if (rejection.retryAfterMs) {
      setCooldown({ id: rejection.id, ms: rejection.retryAfterMs });
    }
  }

  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(null), cooldown.ms);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const isCoolingDown = cooldown !== null;
  const hasText = content.trim() !== "";
  const canSend = !disabled && hasText;

  const send = (text: string): boolean => {
    if (disabled || isCoolingDown) return false;
    if (!onSend(text)) {
      setNotice({
        message: "現在沒有連上，等連線恢復再送一次。",
        tone: "info",
      });
      return false;
    }
    setNotice(null);
    setCooldown({ id: Date.now(), ms: COOLDOWN_MS });
    return true;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (hasText && send(content.trim())) setContent("");
  };

  return (
    <div className="flex flex-col gap-6 w-full mx-auto py-4">
      {/* Quick Emoji SVG Buttons */}
      <div className="sticker-row flex gap-2 justify-center">
        {QUICK_EMOJIS.map(({ emoji, icon, alt }) => (
          <button
            key={emoji}
            type="button"
            onClick={() => send(emoji)}
            disabled={disabled}
            aria-disabled={isCoolingDown || undefined}
            className={`
              p-1 size-14
              transition-[scale,rotate,opacity] duration-150 ease-out
              disabled:opacity-30 disabled:cursor-not-allowed
              select-none
              ${
                isCoolingDown
                  ? "opacity-50 cursor-default"
                  : "cursor-pointer enabled:hover:scale-110 enabled:hover:-rotate-6 enabled:active:scale-[0.97]"
              }
            `}
          >
            <img
              src={icon}
              alt={alt}
              className="size-full object-contain"
              draggable={false}
            />
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="relative">
        <div className="danmaku-field relative bg-card rounded-control border-2 border-outline elev">
          <input
            type="text"
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              setNotice(null);
            }}
            placeholder="發送彈幕..."
            aria-label="彈幕內容"
            enterKeyHint="send"
            maxLength={MAX_DANMAKU_LENGTH}
            className="w-full bg-transparent border-none focus:outline-none text-text-main placeholder:text-text-muted/50 text-lg px-5 py-3 pr-36 rounded-control font-body"
          />
          {content.length > 0 && (
            <span
              className={`absolute right-22 top-1/2 -translate-y-1/2 text-xs font-body transition-colors ${
                content.length >= MAX_DANMAKU_LENGTH
                  ? "text-danger font-bold"
                  : content.length >= MAX_DANMAKU_LENGTH - 10
                    ? "text-warning"
                    : "text-text-muted/50"
              }`}
            >
              {content.length}/{MAX_DANMAKU_LENGTH}
            </span>
          )}
          <button
            type="submit"
            disabled={!canSend}
            aria-disabled={isCoolingDown || undefined}
            className={`danmaku-send absolute right-2 top-1/2 -translate-y-1/2 flex-shrink-0 font-heading font-bold transition-[color,background-color,opacity,scale] whitespace-nowrap px-4 py-1.5 rounded-control
              after:absolute after:-inset-x-1 after:-inset-y-2 after:content-['']
              ${
                canSend
                  ? "text-accent-foreground bg-accent hover:bg-primary-hover border-2 border-outline elev-xs active:scale-[0.97]"
                  : "text-text-muted/30 cursor-not-allowed"
              } ${canSend && isCoolingDown ? "opacity-60" : ""}`}
          >
            {/* 由左往右填滿，填滿就能再送下一則 */}
            {cooldown && (
              <span
                aria-hidden
                className="absolute inset-0 overflow-hidden rounded-control motion-reduce:hidden"
              >
                <motion.span
                  key={cooldown.id}
                  className="absolute inset-0 bg-accent/25"
                  initial={{ x: "-100%" }}
                  animate={{ x: "0%" }}
                  transition={{ duration: cooldown.ms / 1000, ease: "linear" }}
                />
              </span>
            )}
            發送
          </button>
        </div>
        <div role="status">
          {notice && (
            <p
              className={`mt-3 px-5 text-sm font-bold ${
                notice.tone === "error" ? "text-danger" : "text-text-muted"
              }`}
            >
              {notice.message}
            </p>
          )}
        </div>
      </form>
    </div>
  );
}
