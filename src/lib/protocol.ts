/**
 * 與後端 EventRoom 之間的 WebSocket 訊息。
 * 前後端分開部署，舊版後端會少送欄位，所以除了 type 以外幾乎都是選填。
 */

export type ClientRole = "participant" | "display";
export type EventStatus = "active" | "ended";

export interface ServerPhoto {
  id: string;
  driveFileId?: string;
  /** 'system'：從 Drive 同步進來的，不是訪客剛上傳的 */
  sessionId?: string;
  fullUrl?: string;
  thumbnailUrl?: string;
  uploadedAt?: number;
}

export type ServerMessage =
  | {
      type: "joined";
      title?: string;
      theme?: string;
      status?: EventStatus;
      photos?: ServerPhoto[];
      photosReady?: boolean;
      photoCount?: number;
      participantCount?: number;
    }
  | { type: "photos_synced"; photos: ServerPhoto[]; confirmedEmpty: boolean }
  | { type: "photo_added"; photo: ServerPhoto }
  | { type: "theme_changed"; theme: string }
  | {
      type: "event_updated";
      title?: string;
      photoCount?: number;
      participantCount?: number;
    }
  | { type: "danmaku"; content: string }
  | { type: "activity_ended" }
  | { type: "pong" }
  /** retryAfter 單位是毫秒 */
  | { type: "error"; code: string; message?: string; retryAfter?: number };

export type ClientMessage =
  | { type: "join"; sessionId: string; role: ClientRole }
  | { type: "ping" }
  | { type: "danmaku"; content: string };

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null;

const isPhoto = (value: unknown): value is ServerPhoto =>
  isObject(value) && typeof value.id === "string";

/** 看不懂的訊息回 null，由呼叫端略過；較新的後端可能會送新的 type */
export function parseServerMessage(data: unknown): ServerMessage | null {
  if (typeof data !== "string") return null;
  let msg: unknown;
  try {
    msg = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isObject(msg)) return null;

  switch (msg.type) {
    case "joined":
      return {
        ...msg,
        photos: Array.isArray(msg.photos) ? msg.photos.filter(isPhoto) : [],
      } as ServerMessage;
    case "photos_synced":
      return Array.isArray(msg.photos)
        ? {
            type: "photos_synced",
            photos: msg.photos.filter(isPhoto),
            confirmedEmpty: msg.confirmedEmpty === true,
          }
        : null;
    case "photo_added":
      return isPhoto(msg.photo)
        ? { type: "photo_added", photo: msg.photo }
        : null;
    case "danmaku":
      return typeof msg.content === "string"
        ? { type: "danmaku", content: msg.content }
        : null;
    case "theme_changed":
      return typeof msg.theme === "string"
        ? { type: "theme_changed", theme: msg.theme }
        : null;
    case "error":
      return typeof msg.code === "string"
        ? (msg as unknown as ServerMessage)
        : null;
    case "event_updated":
    case "activity_ended":
    case "pong":
      return msg as unknown as ServerMessage;
    default:
      return null;
  }
}
