"use client";

/**
 * CompletionView Component
 * Shows the final result with download and upload buttons
 */

import { Download, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { API_URL } from "@/lib/api";
import { uploadErrorMessage } from "@/lib/errorMessages";
import {
  UploadError,
  uploadPhoto,
  type UploadedPhoto,
} from "@/lib/uploadPhoto";

/** 太早釋放網址，手機瀏覽器會下載到空檔 */
const DOWNLOAD_URL_LIFETIME_MS = 60_000;

interface CompletionViewProps {
  composedBlob: Blob;
  activityId: string;
  sessionId: string;
  onUploadSuccess: (photoData: UploadedPhoto) => void;
  onUploadError: (error: string) => void;
  onBackToEdit: () => void;
  onClose: () => void;
}

export function CompletionView({
  composedBlob,
  activityId,
  sessionId,
  onUploadSuccess,
  onUploadError,
  onBackToEdit,
  onClose,
}: CompletionViewProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [isUploaded, setIsUploaded] = useState(false);
  const [hasUploadFailed, setHasUploadFailed] = useState(false);
  const isUploadingRef = useRef(false);
  const [previewUrl, setPreviewUrl] = useState<string>();

  useEffect(() => {
    const url = URL.createObjectURL(composedBlob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [composedBlob]);

  // Trigger confetti only when upload succeeds
  useEffect(() => {
    if (!isUploaded) return;

    const runConfetti = async () => {
      const confettiModule = await import("canvas-confetti");
      const confetti = confettiModule.default;

      const count = 200;
      const defaults = {
        origin: { y: 0.7 },
        disableForReducedMotion: true,
      };

      function fire(
        particleRatio: number,
        opts: {
          spread: number;
          startVelocity?: number;
          decay?: number;
          scalar?: number;
        },
      ) {
        confetti({
          ...defaults,
          ...opts,
          particleCount: Math.floor(count * particleRatio),
        });
      }

      fire(0.25, {
        spread: 26,
        startVelocity: 55,
      });
      fire(0.2, {
        spread: 60,
      });
      fire(0.35, {
        spread: 100,
        decay: 0.91,
        scalar: 0.8,
      });
      fire(0.1, {
        spread: 120,
        startVelocity: 25,
        decay: 0.92,
        scalar: 1.2,
      });
      fire(0.1, {
        spread: 120,
        startVelocity: 45,
      });
    };

    runConfetti();
  }, [isUploaded]);

  const handleDownload = async () => {
    const fileName = `memento-${Date.now()}.jpg`;
    const file = new File([composedBlob], fileName, { type: "image/jpeg" });

    // 嘗試使用 Web Share API（手機可直接儲存到相簿）
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: "Memento 照片",
        });
        return;
      } catch (error) {
        // 用戶取消分享或發生錯誤，改用傳統下載
        if ((error as Error).name === "AbortError") {
          return; // 用戶取消，不做任何事
        }
      }
    }

    // 傳統下載方式（桌機或不支援 Share API 的裝置）
    // 上傳成功會立刻離開這一頁，下載不能跟預覽共用同一個網址
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_LIFETIME_MS);
  };

  const handleUpload = async () => {
    // state 要到下次 render 才會更新，連點兩下得靠 ref 擋
    if (isUploadingRef.current) return;
    isUploadingRef.current = true;
    setIsUploading(true);

    try {
      const file = new File([composedBlob], `message-board-${Date.now()}.jpg`, {
        type: "image/jpeg",
      });
      const uploaded = await uploadPhoto({
        apiUrl: API_URL,
        file,
        activityId,
        sessionId,
      });
      setIsUploaded(true);
      onUploadSuccess(uploaded);
    } catch (error) {
      isUploadingRef.current = false;
      setHasUploadFailed(true);
      onUploadError(
        error instanceof UploadError
          ? error.message
          : uploadErrorMessage("UPLOAD_FAILED"),
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownloadAndUpload = () => {
    if (isUploadingRef.current) return;
    // 重試時檔案已經存過了，不必再下載一份
    if (!hasUploadFailed) void handleDownload();
    void handleUpload();
  };

  return (
    <div className="text-center">
      {/* Preview */}
      <div className="mb-6 shadow-lg">
        <img
          src={previewUrl}
          alt="成品預覽"
          className="w-full h-auto"
        />
      </div>

      {/* Actions */}
      {isUploaded ? (
        <div className="space-y-4">
          <button
            onClick={handleDownload}
            className="btn-candy-yellow w-full flex items-center justify-center gap-2"
          >
            <Download aria-hidden className="w-5 h-5" /> 下載照片
          </button>
          <button onClick={onClose} className="btn-candy w-full">
            完成
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <button
            onClick={handleDownloadAndUpload}
            disabled={isUploading}
            className="btn-candy-yellow w-full flex items-center justify-center gap-2"
          >
            {isUploading ? (
              <>
                <Loader2 aria-hidden className="w-5 h-5 animate-spin" />
                上傳中...
              </>
            ) : hasUploadFailed ? (
              "重試上傳"
            ) : (
              "下載並上傳"
            )}
          </button>
          <button
            onClick={handleDownload}
            disabled={isUploading}
            className="btn-candy w-full"
          >
            僅下載
          </button>

          <button
            onClick={onBackToEdit}
            disabled={isUploading}
            className="w-full px-6 py-3 bg-muted hover:bg-border text-text-main font-heading font-bold rounded-control transition-[background-color,scale] active:scale-[0.97] border-2 border-border"
          >
            返回編輯
          </button>
        </div>
      )}
    </div>
  );
}
