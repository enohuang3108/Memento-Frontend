/** 伺服器錯誤代碼對應的訪客文字。沒列到的一律用通用說法，不把伺服器的英文訊息露出來 */

const GENERIC_UPLOAD_ERROR = "這張照片沒有上傳成功，請稍後再試一次。";

const UPLOAD_ERRORS: Record<string, string> = {
  EVENT_ENDED: "活動已經結束，不能再上傳照片了。",
  EVENT_NOT_FOUND: "找不到這個活動，請重新掃描 QR Code。",
  RATE_LIMIT_EXCEEDED: "上傳的人比較多，請等一分鐘再試。",
  EVENT_PHOTO_LIMIT: "這場活動今天的照片已經收滿了，請告訴主辦人。",
  FILE_TOO_LARGE: "照片超過 20MB，請換一張或先縮小。",
  UNSUPPORTED_TYPE: "這個檔案不是圖片，請換一張。",
  OFFLINE: "目前沒有網路，連上之後再重試。",
  // 伺服器可能已經收到，直接重傳會讓主辦人的相簿多出一張
  TIMEOUT:
    "等太久沒有回應，照片可能已經傳上去了。先看一下大螢幕，沒出現再重試。",
  NETWORK:
    "網路中斷，不確定有沒有傳成功。先看一下大螢幕，沒出現再重試。",
  BAD_RESPONSE:
    "伺服器的回應不完整，照片可能已經傳上去了。先看一下大螢幕，沒出現再重試。",
};

const STATUS_CODES: Record<number, string> = {
  404: "EVENT_NOT_FOUND",
  413: "FILE_TOO_LARGE",
  415: "UNSUPPORTED_TYPE",
  429: "RATE_LIMIT_EXCEEDED",
};

/** 舊版與新版後端對這幾種情況都只回 upload_failed，只能看訊息分辨 */
const UPLOAD_MESSAGE_PATTERNS: [RegExp, string][] = [
  [/20\s?MB/i, "FILE_TOO_LARGE"],
  [/only image|只能上傳圖片/i, "UNSUPPORTED_TYPE"],
  [/event not found|invalid activity|活動代碼|找不到活動/i, "EVENT_NOT_FOUND"],
];

export function uploadErrorCode(
  status: number,
  code?: string,
  message = "",
): string {
  if (code && code in UPLOAD_ERRORS) return code;
  const matched = UPLOAD_MESSAGE_PATTERNS.find(([pattern]) =>
    pattern.test(message),
  );
  return matched?.[1] ?? STATUS_CODES[status] ?? "UPLOAD_FAILED";
}

export function uploadErrorMessage(code: string): string {
  return UPLOAD_ERRORS[code] ?? GENERIC_UPLOAD_ERROR;
}

const DANMAKU_ERRORS: Record<string, string> = {
  RATE_LIMIT_EXCEEDED: "送得太快了，等一下再按發送。",
  PROFANITY_DETECTED: "這則有不適合上大螢幕的字，改一下再送。",
  EVENT_INACTIVE: "活動已經結束，彈幕送不出去了。",
};

/** null 代表這個錯誤跟彈幕無關 */
export function danmakuErrorMessage(
  code: string,
  message = "",
): string | null {
  if (code === "INVALID_DANMAKU") {
    if (/50/.test(message)) return "彈幕最多 50 個字，縮短一點再送。";
    if (/不當/.test(message)) return DANMAKU_ERRORS.PROFANITY_DETECTED;
    return "這則彈幕送不出去，改一下再試。";
  }
  return DANMAKU_ERRORS[code] ?? null;
}
