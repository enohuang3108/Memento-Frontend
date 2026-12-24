"use client";

/**
 * Event/Activity Page - Participant View (Client Component)
 * Participants can upload photos and send danmaku messages
 * Playful Geometric Design System
 */

import { DanmakuInput } from "@/components/DanmakuInput";
import { InfoDrawer } from "@/components/InfoDrawer";
import { Logo } from "@/components/Logo";
import { PhotoUpload } from "@/components/PhotoUpload";
import { useDanmakuSender } from "@/hooks/useDanmakuSender";
import { useLiveEvent } from "@/hooks/useLiveEvent";
import type { EventData } from "@/lib/api";
import { convertHeic, isHeicFile } from "@/lib/heicConverter";
import { storePhoto } from "@/lib/photoStorage";
import { ActionIcon } from "@/themes/ActionIcon";
import { ThemeBackdrop } from "@/themes/ThemeBackdrop";
import { useTheme } from "@/themes/ThemeProvider";
import { ChevronDown, ChevronUp, Frown, Loader2 } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

/** 短暫斷線多半一兩秒就好，等一下再說，免得提示閃一下 */
const RECONNECT_NOTICE_DELAY_MS = 1500;

function generateSessionId() {
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

interface EventClientProps {
  activityId: string;
  initialEvent: EventData | null;
}

export function EventClient({ activityId, initialEvent }: EventClientProps) {
  const router = useRouter();
  const { theme } = useTheme();

  const [sessionId] = useState(() => generateSessionId());
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isConvertingHeic, setIsConvertingHeic] = useState(false);
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [isPhotoUploadExpanded, setIsPhotoUploadExpanded] = useState(false);
  const [hasOpenedPhotoUpload, setHasOpenedPhotoUpload] = useState(false);

  const danmaku = useDanmakuSender();
  const {
    event,
    isMissing,
    hasFailedToLoad,
    isConnected,
    isReconnecting,
    refreshCounts,
    send,
  } = useLiveEvent({
    activityId,
    sessionId,
    initialEvent,
    onMessage: danmaku.handleMessage,
    onStatusChange: danmaku.handleStatus,
  });

  const handleDanmakuSend = (content: string): boolean => {
    const isSent = send({ type: "danmaku", content });
    if (isSent) danmaku.track(content);
    return isSent;
  };

  const togglePhotoUpload = () => {
    setHasOpenedPhotoUpload(true);
    setIsPhotoUploadExpanded((isExpanded) => !isExpanded);
  };

  // Message Board handler - select photo and navigate to edit page
  const handleMessageBoardFileSelect = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const originalFile = e.target.files?.[0];
      if (!originalFile) return;

      // Reset input for re-selection
      e.target.value = "";
      setPhotoError(null);

      try {
        // Convert HEIC/HEIF to PNG if needed
        let file = originalFile;
        if (isHeicFile(originalFile)) {
          setIsConvertingHeic(true);
          file = await convertHeic(originalFile);
          setIsConvertingHeic(false);
        }

        // Show loading while storing file
        setIsPreparingPhoto(true);

        // Store file in IndexedDB and navigate to message-board page
        await storePhoto(file);
        router.push(`/event/${activityId}/message-board`);
      } catch (err) {
        setIsConvertingHeic(false);
        setIsPreparingPhoto(false);
        console.warn("照片處理失敗", err);
        setPhotoError("這張照片打不開，請換一張，或改選 JPEG 格式。");
      }
    },
    [activityId, router],
  );

  if (isMissing) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center relative overflow-hidden">
        <Logo />
        <ThemeBackdrop variant="minimal" />
        <div className="text-center relative z-10 max-w-md mx-auto px-4">
          <div className="card-sticker p-8">
            <Frown
              aria-hidden
              className="size-16 mx-auto mb-4 text-text-muted"
              strokeWidth={1.5}
            />
            <h1 className="text-2xl font-heading font-bold text-text-main mb-2">
              找不到活動
            </h1>
            <p className="text-text-muted mb-6">
              連結可能不完整，請重新掃描現場的 QR Code
            </p>
            <a href="/" className="btn-candy inline-block">
              返回首頁
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center relative overflow-hidden">
        <ThemeBackdrop variant="minimal" />
        <div role="status" className="text-center relative z-10 px-4">
          <Loader2
            aria-hidden
            className="w-12 h-12 text-accent animate-spin mx-auto mb-4"
          />
          <p className="text-text-muted font-heading font-bold">
            {hasFailedToLoad ? "網路不穩，正在重新連線..." : "載入中..."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-24 pt-8 relative overflow-hidden">
      {/* Decorative Background */}
      <ThemeBackdrop variant="default" />

      <div className="guest-page max-w-2xl mx-auto px-4 py-6 relative z-10">
        {/* Enhanced Header */}
        <div className="event-header mb-8 text-center animate-pop-in">
          <h1 className="event-title text-3xl font-heading font-bold text-text-main mb-3 tracking-tight">
            {event.title || "活動照片牆"}
          </h1>

          {event.status !== "active" && (
            <div className="mt-4 p-4 bg-muted border-2 border-border rounded-card text-center elev-soft">
              <p className="text-text-muted font-bold text-sm">
                此活動已結束，點擊下方「活動資訊」查看詳情
              </p>
            </div>
          )}
          {/* 不佔高度，出現時底下的按鈕才不會跳動 */}
          <div role="status" className="relative h-0">
            <ReconnectNotice
              isActive={isReconnecting && event.status === "active"}
            />
          </div>
        </div>

        {/* Primary Actions - Messages */}
        {event.status === "active" && (
          <div
            className="mb-6 animate-pop-in"
            style={{ animationDelay: "0.1s" }}
          >
            <DanmakuInput
              onSend={handleDanmakuSend}
              rejection={danmaku.rejection}
              disabled={!isConnected}
            />
          </div>
        )}

        {/* Message Board - Compact horizontal card */}
        {event.status === "active" && (
          <div
            className="mb-6 animate-pop-in"
            style={{ animationDelay: "0.3s" }}
          >
            {isConvertingHeic || isPreparingPhoto ? (
              <div
                role="status"
                className="action-card card-sticker p-5 flex items-center gap-4"
              >
                <div className="action-tile shrink-0 w-16 h-16 bg-tile-1 rounded-field flex items-center justify-center">
                  <Loader2 className="w-8 h-8 text-tile-1-ink animate-spin" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="text-lg font-heading font-bold text-text-main">
                    {isConvertingHeic ? "正在處理照片..." : "準備中..."}
                  </h2>
                  <p className="text-sm text-text-muted">
                    {isConvertingHeic
                      ? "HEIC 照片需要轉換格式，請稍候"
                      : "即將開啟編輯器"}
                  </p>
                </div>
              </div>
            ) : (
              <label
                htmlFor="message-board-photo"
                className="action-card relative card-sticker p-5 flex items-center gap-4 cursor-pointer hover:bg-tile-1/30 has-focus-visible:border-accent transition-[background-color,border-color,scale] active:scale-[0.97] group"
              >
                <div className="action-tile shrink-0 w-16 h-16 bg-tile-1 rounded-field flex items-center justify-center group-hover:scale-110 transition-transform">
                  <ActionIcon name="message" themeId={theme.id} />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="text-lg font-heading font-bold text-text-main">
                    回憶便利貼
                  </h2>
                  <p className="text-sm text-text-muted">
                    分享一張照片並留下一段訊息
                  </p>
                </div>
                <div className="shrink-0 text-tile-1-ink group-hover:translate-x-1 transition-transform">
                  <svg
                    aria-hidden
                    className="w-6 h-6"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 5l7 7-7 7"
                    />
                  </svg>
                </div>
                <input
                  id="message-board-photo"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={handleMessageBoardFileSelect}
                />
              </label>
            )}

            {photoError && (
              <div
                role="alert"
                className="mt-3 p-3 bg-danger-soft border-2 border-danger-line rounded-field animate-wiggle"
              >
                <p className="text-sm text-danger text-center font-bold">
                  {photoError}
                </p>
              </div>
            )}
          </div>
        )}
        {/* Photo Upload - Collapsible */}
        {event.status === "active" && (
          <div
            className="mb-6 animate-pop-in"
            style={{ animationDelay: "0.2s" }}
          >
            {/* Collapsed trigger button */}
            <button
              type="button"
              onClick={togglePhotoUpload}
              aria-expanded={isPhotoUploadExpanded}
              className="action-card w-full card-sticker p-5 flex items-center gap-4 cursor-pointer hover:bg-tile-2/30 transition-[background-color,scale] active:scale-[0.97] group"
            >
              <div className="action-tile shrink-0 w-16 h-16 bg-tile-2 rounded-field flex items-center justify-center group-hover:scale-110 transition-transform">
                <ActionIcon name="photos" themeId={theme.id} />
              </div>
              <div className="flex-1 min-w-0 text-left">
                <h2 className="text-base font-heading font-bold text-text-main">
                  上傳照片
                </h2>
                <p className="text-xs text-text-muted">一次上傳多張照片，最多 50 張</p>
              </div>
              <div className="shrink-0 text-tile-2-ink transition-transform">
                {isPhotoUploadExpanded ? (
                  <ChevronUp className="w-6 h-6" />
                ) : (
                  <ChevronDown className="w-6 h-6" />
                )}
              </div>
            </button>

            {/* 收合時只藏起來不卸載，不然傳到一半的進度與失敗清單會不見 */}
            {hasOpenedPhotoUpload && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={
                  isPhotoUploadExpanded
                    ? { opacity: 1, height: "auto" }
                    : { opacity: 0, height: 0 }
                }
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="overflow-hidden"
                inert={!isPhotoUploadExpanded}
              >
                <div className="pt-4">
                  <PhotoUpload
                    activityId={activityId}
                    sessionId={sessionId}
                    onUploaded={refreshCounts}
                  />
                </div>
              </motion.div>
            )}
          </div>
        )}
      </div>

      {/* Info Drawer - Shows all event details */}
      <InfoDrawer
        activityId={activityId}
        event={{
          title: event.title,
          participantCount: event.participantCount,
          photoCount: event.photoCount,
          status: event.status,
        }}
        isConnected={isConnected}
      />
    </div>
  );
}

function ReconnectNotice({ isActive }: { isActive: boolean }) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (!isActive) return;
    const timer = setTimeout(
      () => setIsVisible(true),
      RECONNECT_NOTICE_DELAY_MS,
    );
    return () => {
      clearTimeout(timer);
      setIsVisible(false);
    };
  }, [isActive]);

  if (!isVisible) return null;
  return (
    <p className="absolute left-1/2 top-0 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border-2 border-border bg-muted px-3 py-1 text-sm font-bold text-text-muted">
      <Loader2 aria-hidden className="size-4 animate-spin" />
      連線中斷，正在重新連線...
    </p>
  );
}
