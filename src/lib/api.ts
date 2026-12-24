/**
 * API utilities for server and client-side data fetching
 */

import { cache } from "react";

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8787";
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8787";

const REQUEST_TIMEOUT_MS = 8000;

export interface EventData {
  id: string;
  title?: string;
  status: "active" | "ended";
  participantCount: number;
  photoCount: number;
  /** 舊版後端沒有這個欄位 */
  theme?: string;
}

export type DriveAccess = "ok" | "readonly" | "unknown";

export interface CreatedEvent {
  event: EventData;
  /** 舊版後端不會回傳 */
  hostToken?: string;
  driveAccess?: DriveAccess;
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** 後端或代理可能回 HTML 錯誤頁，不能假設 body 一定是 JSON */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init.headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError("NETWORK", "連不上伺服器，請檢查網路後再試一次", 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      body?.error ?? "UNKNOWN",
      body?.message ?? `伺服器回應 ${res.status}`,
      res.status,
    );
  }
  return body as T;
}

/**
 * 頁面用的活動資料；拿不到就回 null，由頁面自己顯示錯誤。
 * 不快取：主辦人換 theme 之後，新進來的訪客要直接看到新的。
 * cache() 讓同一次 SSR 裡的 metadata、layout、page 只打一次。
 */
export const fetchEvent = cache(
  async (activityId: string): Promise<EventData | null> => {
    try {
      const { event } = await request<{ event: EventData }>(
        `/events/${encodeURIComponent(activityId)}`,
        { cache: "no-store" },
      );
      return event;
    } catch {
      return null;
    }
  },
);

export function createEvent(driveFolderId: string): Promise<CreatedEvent> {
  return request("/events", {
    method: "POST",
    body: JSON.stringify({ driveFolderId }),
  });
}

export async function updateEventTheme(
  activityId: string,
  theme: string,
  hostToken: string,
): Promise<EventData> {
  const { event } = await request<{ event: EventData }>(
    `/events/${encodeURIComponent(activityId)}`,
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${hostToken}` },
      body: JSON.stringify({ theme }),
    },
  );
  return event;
}
