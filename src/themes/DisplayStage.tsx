"use client";

export interface StagePhoto {
  id: string;
  src: string;
}

/** 投影播放畫面。所有 theme 都一樣，刻意不讀 theme */
export function DisplayStage({ photo }: { photo: StagePhoto | null }) {
  if (!photo) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <p className="text-2xl text-zinc-500">等待照片上傳...</p>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={photo.id}
      src={photo.src}
      alt=""
      referrerPolicy="no-referrer"
      className="absolute inset-0 h-full w-full animate-fade-in object-contain"
    />
  );
}
