"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL, type EventData } from "@/lib/api";
import type { SocketStatus } from "@/lib/eventSocket";
import type { ServerMessage } from "@/lib/protocol";
import { useTheme } from "@/themes/ThemeProvider";
import { useEventSocket } from "./useEventSocket";

const REQUEST_TIMEOUT_MS = 8_000;
const POLL_FIRST_LOAD_MS = 5_000;
const POLL_DISCONNECTED_MS = 30_000;
const POLL_ENDED_MS = 60_000;
/** 舊版後端不會送 event_updated，連著的時候也要偶爾問一次 */
const POLL_LEGACY_MS = 120_000;

type FetchResult =
  | { kind: "ok"; event: EventData }
  | { kind: "missing" }
  | { kind: "failed" };

async function fetchEventStatus(activityId: string): Promise<FetchResult> {
  try {
    const res = await fetch(
      `${API_URL}/events/${encodeURIComponent(activityId)}`,
      { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    );
    // 400 是活動代碼本身就不對，重試也不會變好
    if (res.status === 404 || res.status === 400) return { kind: "missing" };
    if (!res.ok) return { kind: "failed" };
    const { event } = (await res.json()) as { event?: EventData };
    return event ? { kind: "ok", event } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}

type EventPatch = { [K in keyof EventData]?: EventData[K] | undefined };

/** 舊版後端會少送欄位，沒送的保留原本的值 */
function mergeEvent(
  event: EventData | null,
  { title, status, photoCount, participantCount }: EventPatch,
): EventData | null {
  if (!event) return event;
  return {
    ...event,
    title: title || event.title,
    status: status ?? event.status,
    photoCount: photoCount ?? event.photoCount,
    participantCount: participantCount ?? event.participantCount,
  };
}

interface UseLiveEventOptions {
  activityId: string;
  sessionId: string;
  initialEvent: EventData | null;
  onMessage: (message: ServerMessage) => void;
  onStatusChange: (status: SocketStatus) => void;
}

/** 活動資料以 WebSocket 為準，斷線或後端太舊時才輪詢 */
export function useLiveEvent({
  activityId,
  sessionId,
  initialEvent,
  onMessage,
  onStatusChange,
}: UseLiveEventOptions) {
  const { setThemeId } = useTheme();
  const [event, setEvent] = useState(initialEvent);
  const [isMissing, setIsMissing] = useState(false);
  const [hasFailedToLoad, setHasFailedToLoad] = useState(false);
  const [hasServerUpdates, setHasServerUpdates] = useState(false);
  // 舊版後端只要有人連線就會讓活動復活，所以已結束的活動先不連
  const [shouldConnect, setShouldConnect] = useState(
    initialEvent?.status !== "ended",
  );
  const hasEventRef = useRef(initialEvent !== null);

  const refresh = useCallback(async () => {
    const result = await fetchEventStatus(activityId);
    if (result.kind === "ok") {
      const isFirstLoad = !hasEventRef.current;
      hasEventRef.current = true;
      setEvent(result.event);
      setHasFailedToLoad(false);
      if (result.event.theme) setThemeId(result.event.theme);
      if (result.event.status === "active") setShouldConnect(true);
      else if (isFirstLoad) setShouldConnect(false);
    } else if (!hasEventRef.current) {
      // 已經看得到的頁面不能因為一次查詢失敗就換成「找不到活動」
      if (result.kind === "missing") setIsMissing(true);
      else setHasFailedToLoad(true);
    }
  }, [activityId, setThemeId]);

  const handleMessage = (msg: ServerMessage) => {
    switch (msg.type) {
      case "joined":
        setEvent((prev) => mergeEvent(prev, msg));
        if (msg.theme) setThemeId(msg.theme);
        break;
      case "event_updated":
        setHasServerUpdates(true);
        setEvent((prev) => mergeEvent(prev, msg));
        // 這個訊息沒帶 status，活動可能已經復活
        if (event?.status === "ended") void refresh();
        break;
      case "theme_changed":
        setThemeId(msg.theme);
        break;
      case "activity_ended":
        setEvent((prev) => mergeEvent(prev, { status: "ended" }));
        break;
    }
    onMessage(msg);
  };

  const handleStatus = (status: SocketStatus) => {
    if (status === "ended") {
      setEvent((prev) => mergeEvent(prev, { status: "ended" }));
      setShouldConnect(false);
    }
    onStatusChange(status);
  };

  const { status, send } = useEventSocket({
    activityId,
    sessionId,
    role: "participant",
    enabled: event !== null && shouldConnect,
    onMessage: handleMessage,
    onStatusChange: handleStatus,
  });
  const isConnected = shouldConnect && status === "connected";

  const pollMs = isMissing
    ? null
    : !event
      ? POLL_FIRST_LOAD_MS
      : event.status === "ended"
        ? POLL_ENDED_MS
        : !isConnected
          ? POLL_DISCONNECTED_MS
          : hasServerUpdates
            ? null
            : POLL_LEGACY_MS;

  useEffect(() => {
    if (!hasEventRef.current) void refresh();
  }, [refresh]);

  useEffect(() => {
    if (pollMs === null) return;
    let isCancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      // 錯開時間，全場同時斷線時才不會每 30 秒一起打一次
      const wait = pollMs * (0.8 + Math.random() * 0.4);
      timer = setTimeout(async () => {
        await refresh();
        if (!isCancelled) schedule();
      }, wait);
    };
    schedule();
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [pollMs, refresh]);

  return {
    event,
    isMissing,
    hasFailedToLoad,
    isConnected,
    isReconnecting: shouldConnect && status === "reconnecting",
    /** 後端會自己推送張數時不必再問一次 */
    refreshCounts: useCallback(() => {
      if (!hasServerUpdates) void refresh();
    }, [hasServerUpdates, refresh]),
    send,
  };
}
