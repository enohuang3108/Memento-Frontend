"use client";

/**
 * PhotoUpload Component
 * Handles multiple photo file selection, preview, compression, and batch upload
 * Playful Geometric Design System
 */

import { AlertTriangle, Check, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { API_URL } from "@/lib/api";
import { uploadErrorMessage } from "@/lib/errorMessages";
import { convertHeic, isHeicFile } from "@/lib/heicConverter";
import { UploadError, uploadPhoto } from "@/lib/uploadPhoto";

const MAX_PHOTOS = 50;
const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB
const SUCCESS_DISPLAY_MS = 1_500;
const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/heic",
  "image/heif",
];

interface PhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  status: "pending" | "uploading" | "success" | "error";
  error?: string;
}

interface PhotoUploadProps {
  activityId: string;
  sessionId: string;
  /** 一批傳完後呼叫一次，count 是成功的張數 */
  onUploaded?: (count: number) => void;
}

function invalidReason(file: File): string | null {
  // 有些瀏覽器不會給 HEIC 正確的 MIME type，所以也看副檔名
  if (!ALLOWED_TYPES.includes(file.type) && !isHeicFile(file)) {
    return "不支援的檔案格式";
  }
  return file.size > MAX_FILE_SIZE ? "檔案大小超過 20MB" : null;
}

/** 相同原因合併成一行，50 張一起失敗時才不會洗版 */
function summarizeErrors(items: PhotoItem[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const { error } of items) {
    if (error) counts.set(error, (counts.get(error) ?? 0) + 1);
  }
  return [...counts];
}

export function PhotoUpload({
  activityId,
  sessionId,
  onUploaded,
}: PhotoUploadProps) {
  const [items, setItems] = useState<PhotoItem[]>([]);
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [isConverting, setIsConverting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadedNotice, setUploadedNotice] = useState<string | null>(null);

  const isUploadingRef = useRef(false);
  const previewUrlsRef = useRef(new Set<string>());

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const isUploading = batch !== null;
  const waiting = items.filter((item) => item.status !== "success");
  const failed = items.filter((item) => item.status === "error");
  const isRetryOnly = failed.length > 0 && failed.length === waiting.length;

  const removeItems = (shouldRemove: (item: PhotoItem) => boolean) => {
    for (const item of items) {
      if (!shouldRemove(item)) continue;
      URL.revokeObjectURL(item.previewUrl);
      previewUrlsRef.current.delete(item.previewUrl);
    }
    setItems((prev) => prev.filter((item) => !shouldRemove(item)));
  };

  const updateItem = (id: string, patch: Partial<PhotoItem>) =>
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    // 清空之後，再選同一個檔案才會觸發 change
    e.target.value = "";
    if (files.length === 0) return;

    const room = MAX_PHOTOS - items.length;
    const accepted = files.slice(0, room);
    const errors =
      files.length > room
        ? [`一次最多 ${MAX_PHOTOS} 張，有 ${files.length - room} 張沒有加入`]
        : [];

    setIsConverting(true);
    setError(null);
    setUploadedNotice(null);

    const added: PhotoItem[] = [];
    // 一張一張轉，HEIC 同時轉換會把手機記憶體用光
    for (const original of accepted) {
      const reason = invalidReason(original);
      if (reason) {
        errors.push(`${original.name}：${reason}`);
        continue;
      }
      try {
        const file = await convertHeic(original);
        const previewUrl = URL.createObjectURL(file);
        previewUrlsRef.current.add(previewUrl);
        added.push({
          id: previewUrl,
          file,
          previewUrl,
          status: "pending",
        });
      } catch {
        errors.push(`${original.name}：這張 HEIC 打不開，請改選 JPEG`);
      }
    }

    setIsConverting(false);
    setItems((prev) => [...prev, ...added]);
    if (errors.length > 0) setError(errors.join("\n"));
  };

  const handleUpload = async () => {
    // state 要到下次 render 才會更新，連點兩下得靠 ref 擋
    if (isUploadingRef.current || waiting.length === 0) return;
    isUploadingRef.current = true;

    const queue = waiting;
    setError(null);
    setUploadedNotice(null);
    setBatch({ done: 0, total: queue.length });
    setItems((prev) =>
      prev.map((item) =>
        item.status === "error"
          ? { ...item, status: "pending", error: undefined }
          : item,
      ),
    );

    const succeeded = new Set<string>();
    for (const { id, file } of queue) {
      updateItem(id, { status: "uploading" });
      try {
        await uploadPhoto({ apiUrl: API_URL, file, activityId, sessionId });
        succeeded.add(id);
        updateItem(id, { status: "success" });
        setBatch({ done: succeeded.size, total: queue.length });
      } catch (err) {
        updateItem(id, {
          status: "error",
          error:
            err instanceof UploadError
              ? err.message
              : uploadErrorMessage("UPLOAD_FAILED"),
        });
      }
    }

    if (succeeded.size > 0) onUploaded?.(succeeded.size);
    if (succeeded.size === queue.length) {
      await new Promise((resolve) => setTimeout(resolve, SUCCESS_DISPLAY_MS));
    }
    // 傳成功的移出清單，再按一次就只會重試失敗的
    for (const { id, previewUrl } of queue) {
      if (!succeeded.has(id)) continue;
      URL.revokeObjectURL(previewUrl);
      previewUrlsRef.current.delete(previewUrl);
    }
    setItems((prev) => prev.filter((item) => !succeeded.has(item.id)));
    if (succeeded.size > 0) {
      setUploadedNotice(`已上傳 ${succeeded.size} 張照片`);
    }
    setBatch(null);
    isUploadingRef.current = false;
  };

  const handleCancel = () => {
    removeItems(() => true);
    setError(null);
    setUploadedNotice(null);
  };

  const errorBox = error && (
    <div
      role="alert"
      className="mt-4 p-3 bg-danger-soft border-2 border-danger-line rounded-field"
    >
      <p className="text-sm text-danger font-bold whitespace-pre-line">
        {error}
      </p>
    </div>
  );

  return (
    <div className="card-sticker p-6 relative overflow-hidden">
      <div className="relative z-10">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-heading font-bold text-text-main flex items-center gap-2">
            上傳照片
          </h2>
          {items.length > 0 && (
            <span className="text-sm font-bold text-text-muted bg-muted px-3 py-1 rounded-full border-2 border-border">
              {items.length} / {MAX_PHOTOS} 張
            </span>
          )}
        </div>

        {/* 一直留在畫面上，內容改變時螢幕閱讀器才會念 */}
        <div role="status">
          {batch ? (
            <div className="mb-4 p-3 bg-accent/10 border-2 border-accent rounded-field">
              <p className="text-sm text-accent font-heading font-bold">
                上傳中... {batch.done} / {batch.total}
              </p>
            </div>
          ) : (
            uploadedNotice && (
              <p className="mb-4 flex items-center gap-2 text-sm font-bold text-text-main">
                <Check aria-hidden className="size-4 shrink-0 text-quaternary" />
                {uploadedNotice}
              </p>
            )
          )}
        </div>

        {items.length === 0 ? (
          /* File Selector */
          <div>
            {isConverting ? (
              <div
                role="status"
                className="flex flex-col items-center justify-center w-full h-64 border-3 border-dashed border-accent/50 rounded-card"
              >
                <Loader2
                  aria-hidden
                  className="size-14 mb-4 text-accent animate-spin"
                />
                <p className="text-sm text-text-main font-heading font-bold">
                  正在處理照片...
                </p>
                <p className="text-xs text-text-muted mt-2">
                  HEIC 照片需要轉換格式，請稍候
                </p>
              </div>
            ) : (
              <label
                htmlFor="photo-upload"
                className="relative flex flex-col items-center justify-center w-full h-64 border-3 border-dashed border-accent/50 rounded-card cursor-pointer hover:border-accent hover:bg-accent/5 has-focus-visible:border-accent transition-[border-color,background-color] group"
              >
                <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center">
                  <img
                    src="/assets/icons/photos.svg"
                    alt=""
                    className="w-16 h-16 mb-4 group-hover:animate-bounce-slight"
                  />
                  <p className="mb-2 text-sm text-text-main font-heading font-bold">
                    點擊選擇照片
                  </p>
                  <p className="text-xs text-text-muted">
                    JPEG, PNG, GIF, WebP, HEIC (最大 20MB)
                  </p>
                  <p className="text-xs text-text-muted mt-1">
                    一次最多可選擇 {MAX_PHOTOS} 張照片
                  </p>
                </div>
                <input
                  id="photo-upload"
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={handleFileSelect}
                />
              </label>
            )}

            {errorBox}
          </div>
        ) : (
          /* Preview Grid and Upload */
          <div>
            {/* Preview Grid */}
            <div className="mb-4 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3 max-h-96 overflow-y-auto">
              {items.map((item) => (
                <PhotoTile
                  key={item.id}
                  item={item}
                  onRemove={
                    isUploading
                      ? undefined
                      : () => removeItems(({ id }) => id === item.id)
                  }
                />
              ))}
            </div>

            {/* Add more photos button */}
            {!isUploading && items.length < MAX_PHOTOS && (
              <div className="mb-4">
                <label
                  htmlFor="photo-upload-more"
                  className={`relative inline-flex items-center px-4 py-2 bg-muted hover:bg-border text-text-main font-heading font-bold rounded-control transition-colors border-2 border-border has-focus-visible:border-accent ${
                    isConverting ? "cursor-wait opacity-60" : "cursor-pointer"
                  }`}
                >
                  {isConverting ? (
                    <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />
                  ) : (
                    <span aria-hidden className="mr-2">
                      +
                    </span>
                  )}
                  <span>{isConverting ? "正在處理照片..." : "新增更多照片"}</span>
                  <input
                    id="photo-upload-more"
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={isConverting}
                    className="sr-only"
                    onChange={handleFileSelect}
                  />
                </label>
              </div>
            )}

            {/* Error Message */}
            {errorBox && <div className="-mt-4 mb-4">{errorBox}</div>}
            {failed.length > 0 && !isUploading && (
              <div
                role="alert"
                className="mb-4 p-3 bg-danger-soft border-2 border-danger-line rounded-field text-sm text-danger font-bold"
              >
                <p>有 {failed.length} 張沒有上傳成功</p>
                <ul className="mt-1 space-y-1 font-normal">
                  {summarizeErrors(failed).map(([message, count]) => (
                    <li key={message}>
                      {count < failed.length && `${count} 張：`}
                      {message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={handleUpload}
                disabled={isUploading || isConverting}
                className="flex-1 btn-candy"
              >
                {batch
                  ? `上傳中 (${batch.done}/${batch.total})`
                  : isRetryOnly
                    ? `重試失敗的 ${failed.length} 張`
                    : `上傳 ${waiting.length} 張照片`}
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={isUploading || isConverting}
                className="px-6 py-3 bg-muted hover:bg-border disabled:bg-muted text-text-main font-heading font-bold rounded-control transition-[background-color,scale] active:scale-[0.97] border-2 border-border disabled:opacity-60"
              >
                取消
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PhotoTile({
  item,
  onRemove,
}: {
  item: PhotoItem;
  onRemove?: () => void;
}) {
  const { file, previewUrl, status, error } = item;
  return (
    <div className="relative">
      <div className="aspect-square rounded-field overflow-hidden bg-muted border-2 border-border">
        <img
          src={previewUrl}
          alt={file.name}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover"
        />
      </div>

      {status !== "pending" && (
        <div className="absolute inset-0 bg-foreground/60 flex items-center justify-center rounded-field">
          {status === "uploading" && (
            <Loader2
              role="img"
              aria-label="上傳中"
              className="size-8 text-white animate-spin"
            />
          )}
          {status === "success" && (
            <Check
              role="img"
              aria-label="已上傳"
              strokeWidth={3}
              className="size-8 text-quaternary"
            />
          )}
          {status === "error" && (
            <AlertTriangle
              role="img"
              aria-label={`上傳失敗：${error}`}
              className="size-8 text-secondary"
            />
          )}
        </div>
      )}

      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`移除 ${file.name}`}
          className="absolute top-1 right-1 bg-secondary hover:bg-secondary/80 text-secondary-foreground rounded-full w-6 h-6 flex items-center justify-center transition-[background-color,scale] active:scale-[0.97] border-2 border-outline elev-xs after:absolute after:-inset-2.5 after:content-['']"
        >
          <X aria-hidden strokeWidth={3} className="size-3" />
        </button>
      )}
    </div>
  );
}
