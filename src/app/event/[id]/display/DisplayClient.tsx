"use client";

import { useState } from "react";
import { useDanmakuLayer } from "@/hooks/useDanmakuLayer";
import { useEventSocket } from "@/hooks/useEventSocket";
import { toWallPhoto, useSlideshow } from "@/hooks/useSlideshow";
import { useWakeLock } from "@/hooks/useWakeLock";
import type { ServerMessage } from "@/lib/protocol";
import type { Slideshow } from "@/lib/slideshow";
import { DisplayStage } from "@/themes/DisplayStage";

function generateSessionId() {
  return `display-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

interface DisplayClientProps {
  activityId: string;
}

export function DisplayClient({ activityId }: DisplayClientProps) {
  const [sessionId] = useState(generateSessionId);
  const { slideshow, view } = useSlideshow();
  const { containerRef, emit } = useDanmakuLayer();
  useWakeLock();

  const handleMessage = (msg: ServerMessage) => {
    switch (msg.type) {
      case "joined":
        slideshow.receiveList(
          (msg.photos ?? []).map(toWallPhoto),
          msg.photosReady === undefined
            ? "unknown"
            : msg.photosReady
              ? "complete"
              : "syncing",
        );
        // 連得上伺服器代表網路回來了，先前失敗的照片可以再試
        slideshow.retryNow();
        break;
      case "photos_synced":
        slideshow.receiveList(
          msg.photos.map(toWallPhoto),
          msg.confirmedEmpty ? "cleared" : "complete",
        );
        break;
      case "photo_added":
        slideshow.addPhoto(
          toWallPhoto(msg.photo),
          msg.photo.sessionId === "system",
        );
        break;
      case "danmaku":
        emit(msg.content);
        break;
    }
  };

  const { status } = useEventSocket({
    activityId,
    sessionId,
    role: "display",
    onMessage: handleMessage,
  });
  const isConnected = status === "connected";

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black">
      <DisplayStage photo={view} />

      <div
        ref={containerRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />

      {process.env.NODE_ENV !== "production" && view && (
        <DevCounter slideshow={slideshow} />
      )}

      {/* Connection Status */}
      <div
        role="status"
        className={`absolute left-4 bottom-4 rounded-full size-1.5 ${
          isConnected ? "bg-green-700" : "bg-yellow-700"
        }`}
      >
        <span className="sr-only">
          {isConnected ? "已連線" : "連線中斷，正在重新連線"}
        </span>
      </div>
    </div>
  );
}

function DevCounter({ slideshow }: { slideshow: Slideshow }) {
  const { photos, played, fresh, pool, current } = slideshow.getState();
  return (
    <div className="absolute bottom-4 right-4 rounded-lg bg-black/50 px-3 py-2 text-white text-sm font-mono space-y-1">
      <div>
        已播 {played.size} / {photos.size}，排隊 {fresh.length}，備用{" "}
        {pool.length}
      </div>
      <div>{current?.key.slice(-8)}</div>
    </div>
  );
}
