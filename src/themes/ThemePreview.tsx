import { ChevronDown, ChevronRight } from "lucide-react";
import { GeometricBackground } from "@/components/decorations";
import type { ThemeId } from ".";
import { ActionIcon } from "./ActionIcon";

/** 縮小版的訪客手機首頁，用的是跟真頁面同一組 class */
export function GuestPreview({
  themeId,
  title,
}: {
  themeId: ThemeId;
  title: string;
}) {
  return (
    <div data-theme={themeId} className="guest-preview" inert>
      {themeId === "playful" && <GeometricBackground />}
      <div className="guest-page relative px-4 pt-14">
        <div className="event-header mb-8 text-center">
          <p className="event-title mb-3 truncate font-heading text-3xl font-bold">
            {title}
          </p>
        </div>
        <div className="flex flex-col gap-6 py-4">
          <div className="sticker-row flex justify-center gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={n}
                src={`/assets/danmaku-icons/${n}.svg`}
                alt=""
                className="size-14 p-1"
              />
            ))}
          </div>
          <div className="danmaku-field elev relative rounded-control border-2 border-outline bg-card">
            <input
              readOnly
              tabIndex={-1}
              placeholder="發送彈幕..."
              className="w-full rounded-control border-none bg-transparent px-5 py-3 pr-36 text-lg placeholder:text-text-muted/50"
            />
          </div>
        </div>
        <PreviewCard themeId={themeId} icon="message" title="回憶便利貼" />
        <PreviewCard themeId={themeId} icon="photos" title="上傳照片" isLast />
      </div>
    </div>
  );
}

function PreviewCard({
  themeId,
  icon,
  title,
  isLast,
}: {
  themeId: ThemeId;
  icon: "message" | "photos";
  title: string;
  isLast?: boolean;
}) {
  const Chevron = isLast ? ChevronDown : ChevronRight;
  return (
    <div
      className="card-sticker action-card mb-6 flex items-center gap-4 p-5"
      aria-expanded={isLast ? false : undefined}
    >
      <div
        className={`action-tile flex h-16 w-16 shrink-0 items-center justify-center rounded-field ${icon === "message" ? "bg-tile-1" : "bg-tile-2"}`}
      >
        <ActionIcon name={icon} themeId={themeId} />
      </div>
      <p className="flex-1 font-heading text-lg font-bold">{title}</p>
      <Chevron
        className={`h-6 w-6 ${icon === "message" ? "text-tile-1-ink" : "text-tile-2-ink"}`}
      />
    </div>
  );
}
