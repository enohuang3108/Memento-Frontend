"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { WS_URL } from "@/lib/api";
import { EventSocket, type SocketStatus } from "@/lib/eventSocket";
import type { ClientMessage, ClientRole, ServerMessage } from "@/lib/protocol";

interface UseEventSocketOptions {
  activityId: string;
  sessionId: string;
  role: ClientRole;
  /** false 時不連線；從 false 變 true 會重新開始 */
  enabled?: boolean;
  onMessage: (message: ServerMessage) => void;
  onStatusChange?: (status: SocketStatus) => void;
}

export function useEventSocket({
  activityId,
  sessionId,
  role,
  enabled = true,
  onMessage,
  onStatusChange,
}: UseEventSocketOptions) {
  const [status, setStatus] = useState<SocketStatus>("closed");
  const socketRef = useRef<EventSocket | null>(null);
  const handleMessage = useEffectEvent(onMessage);
  const handleStatus = useEffectEvent((next: SocketStatus) => {
    setStatus(next);
    onStatusChange?.(next);
  });

  useEffect(() => {
    if (!enabled) return;
    const socket = new EventSocket({
      url: `${WS_URL}/events/${encodeURIComponent(activityId)}/ws`,
      sessionId,
      role,
      onMessage: (message) => handleMessage(message),
      onStatusChange: (next) => handleStatus(next),
    });
    socketRef.current = socket;
    socket.start();

    const wake = () => socket.wake();
    const wakeIfVisible = () => {
      if (document.visibilityState === "visible") socket.wake();
    };
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wakeIfVisible);

    return () => {
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wakeIfVisible);
      socket.dispose();
      socketRef.current = null;
    };
  }, [activityId, sessionId, role, enabled]);

  const send = useCallback(
    (message: ClientMessage) => socketRef.current?.send(message) ?? false,
    [],
  );

  return { status, send };
}
