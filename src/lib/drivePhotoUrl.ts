const MIN_SIZE = 1280;
const MAX_SIZE = 3840;

/** 投影畫面最長邊的實際像素。原圖一張 5 到 20 MB，現場 wifi 撐不住 */
export function targetPhotoSize(
  width: number,
  height: number,
  devicePixelRatio: number,
): number {
  const longest = Math.ceil(Math.max(width, height) * (devicePixelRatio || 1));
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, longest));
}

/** Drive 縮圖連結換成指定尺寸；其他網址原樣回傳 */
export function resizeDrivePhotoUrl(url: string, size: number): string {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return url;
  }
  const isThumbnail =
    hostname === "googleusercontent.com" ||
    hostname.endsWith(".googleusercontent.com");
  return isThumbnail ? url.replace(/=s\d+$/, `=s${size}`) : url;
}

export function fallbackPhotoUrl(driveFileId: string, size: number): string {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveFileId)}&sz=w${size}`;
}
