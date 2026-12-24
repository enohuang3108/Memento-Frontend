import { uploadErrorCode, uploadErrorMessage } from "./errorMessages";

export const UPLOAD_TIMEOUT_MS = 90_000;
const DEFAULT_RETRY_WAIT_MS = 2_000;
/** 後端的額度每 10 秒更新一次，再加上隨機錯開的時間 */
const MAX_RETRY_WAIT_MS = 14_000;
/** 429 代表還沒存就被擋下，多試幾次也不會重複。503 不確定，只試一次 */
const MAX_RETRIES: Record<number, number> = { 429: 6, 503: 1 };

export interface UploadedPhoto {
  driveFileId: string;
  thumbnailUrl: string;
  fullUrl: string;
  width?: number;
  height?: number;
}

export interface UploadRequest {
  apiUrl: string;
  file: File;
  activityId: string;
  sessionId: string;
}

export interface UploadDeps {
  fetch?: typeof fetch;
  random?: () => number;
  isOnline?: () => boolean;
}

/** message 已經是可以直接顯示的中文 */
export class UploadError extends Error {
  constructor(readonly code: string) {
    super(uploadErrorMessage(code));
    this.name = "UploadError";
  }
}

interface ErrorBody {
  error?: string;
  message?: string;
  /** 毫秒 */
  retryAfter?: number;
}

type Attempt =
  | { kind: "ok"; photo: UploadedPhoto }
  | { kind: "rejected"; status: number; body: ErrorBody };

export async function uploadPhoto(
  request: UploadRequest,
  deps: UploadDeps = {},
): Promise<UploadedPhoto> {
  const {
    fetch: send = fetch,
    random = Math.random,
    isOnline = () => navigator.onLine !== false,
  } = deps;
  if (!isOnline()) throw new UploadError("OFFLINE");

  for (let retries = 0; ; retries++) {
    const attempt = await attemptUpload(request, send);
    if (attempt.kind === "ok") return attempt.photo;
    if (retries >= (MAX_RETRIES[attempt.status] ?? 0)) throw rejection(attempt);

    const wait = retryWait(attempt.body, random);
    if (wait > MAX_RETRY_WAIT_MS) throw rejection(attempt);
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

function rejection({ status, body }: Extract<Attempt, { kind: "rejected" }>) {
  return new UploadError(uploadErrorCode(status, body.error, body.message));
}

/** 加一點隨機，同時被擋下來的人才不會又同時重試 */
function retryWait(body: ErrorBody, random: () => number): number {
  const base =
    typeof body.retryAfter === "number"
      ? body.retryAfter
      : DEFAULT_RETRY_WAIT_MS;
  return base + random() * 3_000;
}

async function attemptUpload(
  { apiUrl, file, activityId, sessionId }: UploadRequest,
  send: typeof fetch,
): Promise<Attempt> {
  const form = new FormData();
  form.append("file", file);
  form.append("activityId", activityId);
  form.append("sessionId", sessionId);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const res = await send(`${apiUrl}/upload`, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    // 代理或邊緣節點的錯誤頁是 HTML，不能假設 body 是 JSON
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        kind: "rejected",
        status: res.status,
        body: (body ?? {}) as ErrorBody,
      };
    }
    if (controller.signal.aborted) throw new UploadError("TIMEOUT");
    if (!isUploadedPhoto(body)) throw new UploadError("BAD_RESPONSE");
    return { kind: "ok", photo: body };
  } catch (error) {
    if (error instanceof UploadError) throw error;
    throw new UploadError(controller.signal.aborted ? "TIMEOUT" : "NETWORK");
  } finally {
    clearTimeout(timer);
  }
}

function isUploadedPhoto(body: unknown): body is UploadedPhoto {
  return (
    typeof body === "object" &&
    body !== null &&
    typeof (body as UploadedPhoto).driveFileId === "string"
  );
}
