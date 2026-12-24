"use client";

import { Check, Copy, ExternalLink, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { GeometricBackground } from "@/components/decorations";
import { Logo } from "@/components/Logo";
import { ApiError, updateEventTheme } from "@/lib/api";
import { readHostToken } from "@/lib/hostToken";
import { resolveTheme, THEME_IDS, THEMES, type ThemeId } from "@/themes";
import { loadThemeFont } from "@/themes/loadThemeFont";
import { GuestPreview } from "@/themes/ThemePreview";

interface SetupClientProps {
  activityId: string;
  title?: string;
  initialThemeId?: string;
  isReachable: boolean;
  isDriveReadonly: boolean;
}

type SaveState = "idle" | "saving" | "saved" | "failed" | "denied";

const SAVE_MESSAGE: Record<SaveState, string> = {
  idle: "只換訪客手機上的樣子，投影播放畫面不變。活動進行中也能換。",
  saving: "套用中",
  saved: "已套用，正在使用的訪客手機也換好了。",
  failed: "沒有存成功，已換回原本的主題。請檢查網路後再選一次。",
  denied: "這台裝置沒有主辦人權限，所以沒有更改。",
};

export function SetupClient({
  activityId,
  title,
  initialThemeId,
  isReachable,
  isDriveReadonly,
}: SetupClientProps) {
  const [themeId, setThemeId] = useState(() => resolveTheme(initialThemeId).id);
  const [origin, setOrigin] = useState("");
  // undefined：還沒讀 localStorage，先不要閃出「沒有權限」
  const [hostToken, setHostToken] = useState<string | null>();
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const savedTheme = useRef<ThemeId>(themeId);
  const wantedTheme = useRef<ThemeId>(themeId);
  const isSaving = useRef(false);

  useEffect(() => {
    setOrigin(window.location.origin);
    setHostToken(readHostToken(activityId));
    for (const id of THEME_IDS) {
      loadThemeFont(
        THEMES[id],
        `${title ?? ""}活動照片牆回憶便利貼上傳`,
        "preview",
      );
    }
  }, [activityId, title]);

  const guestUrl = origin && `${origin}/event/${activityId}`;
  const displayUrl = origin && `${guestUrl}/display`;
  const eventTitle = title || "活動照片牆";

  const chooseTheme = async (id: ThemeId) => {
    if (!hostToken || id === themeId) return;
    setThemeId(id);
    setSaveState("saving");
    wantedTheme.current = id;
    if (isSaving.current) return;

    // 一次只送一個，送完再看要不要補送。同時送的話到達順序不保證，最後存的可能不是最後選的
    isSaving.current = true;
    try {
      while (wantedTheme.current !== savedTheme.current) {
        const next = wantedTheme.current;
        await updateEventTheme(activityId, next, hostToken);
        savedTheme.current = next;
      }
      setSaveState("saved");
    } catch (error) {
      wantedTheme.current = savedTheme.current;
      setThemeId(savedTheme.current);
      const status = error instanceof ApiError ? error.status : 0;
      setSaveState(status === 401 || status === 403 ? "denied" : "failed");
    } finally {
      isSaving.current = false;
    }
  };

  if (!isReachable) {
    return (
      <main className="relative grid min-h-dvh place-items-center px-4">
        <GeometricBackground variant="minimal" />
        <div className="card-sticker relative max-w-md p-8 text-center">
          <h1 className="mb-2 font-heading text-2xl font-bold">
            讀不到這個活動
          </h1>
          <p className="mb-6 text-text-muted">
            可能是網路不穩，或連結不完整。重新整理試試，或回首頁重貼 Google
            Drive 資料夾連結。
          </p>
          <Link href="/" className="btn-candy inline-block">
            回首頁
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="relative min-h-dvh overflow-hidden px-4 pt-20 pb-16 lg:px-10">
      <GeometricBackground variant="minimal" />
      <Logo pinned={false} />

      <div className="relative mx-auto grid max-w-6xl gap-x-16 gap-y-12 lg:grid-cols-[auto_minmax(0,1fr)]">
        <header className="lg:col-span-2">
          <h1 className="font-heading text-3xl font-bold tracking-tight text-balance lg:text-5xl">
            {eventTitle}
          </h1>
          <p className="mt-3 text-text-muted lg:text-lg">
            活動建立好了。選一個主題，再把兩個連結發出去就能開始。
          </p>
          {isDriveReadonly && (
            <p className="mt-5 flex max-w-2xl items-start gap-3 rounded-field border-2 border-danger-line bg-danger-soft p-4 text-sm font-bold text-danger">
              <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" />
              Memento 只能檢視這個 Drive
              資料夾，訪客的照片會存不進去。請到 Google Drive 把共用權限改成「編輯者」，再回首頁重貼一次連結。
            </p>
          )}
        </header>

        <fieldset disabled={!hostToken}>
          <legend className="mb-4 font-heading text-xl font-bold">
            選擇主題
          </legend>
          <div className="grid w-fit grid-cols-3 gap-x-3 gap-y-6 sm:gap-x-7 sm:gap-y-8">
            {THEME_IDS.map((id) => (
              <ThemeOption
                key={id}
                id={id}
                title={eventTitle}
                checked={themeId === id}
                onChoose={chooseTheme}
              />
            ))}
          </div>
          <p role="status" className="mt-4 text-sm text-text-muted">
            {hostToken !== null && SAVE_MESSAGE[saveState]}
          </p>
          {hostToken === null && (
            <p className="text-sm text-text-muted">
              這台裝置沒有主辦人權限，只能看不能改。
              <Link href="/" className="font-bold underline underline-offset-4">
                回首頁重貼同一個 Drive 資料夾連結
              </Link>
              ，就能拿回權限。
            </p>
          )}
        </fieldset>

        <div className="flex flex-col gap-10">
          <ShareLink
            heading="訪客連結"
            description="印在桌卡或傳到群組。掃碼就能丟彈幕、傳照片，不用登入。"
            url={guestUrl}
            qrCode
          />
          <ShareLink
            heading="投影連結"
            description="在接投影機的電腦打開，再切成全螢幕：Windows 按 F11，Mac 按 control、command 加 F。"
            url={displayUrl}
          />
        </div>
      </div>
    </main>
  );
}

function ThemeOption({
  id,
  title,
  checked,
  onChoose,
}: {
  id: ThemeId;
  title: string;
  checked: boolean;
  onChoose: (id: ThemeId) => void;
}) {
  const { name, description } = THEMES[id];
  return (
    <label className="theme-option">
      <input
        type="radio"
        name="theme"
        value={id}
        checked={checked}
        className="sr-only"
        onChange={() => onChoose(id)}
      />
      <span className="theme-option-phone">
        <GuestPreview themeId={id} title={title} />
      </span>
      <span className="mt-3 block font-heading font-bold">{name}</span>
      <span className="block text-sm text-text-muted">{description}</span>
    </label>
  );
}

function ShareLink({
  heading,
  description,
  url,
  qrCode = false,
}: {
  heading: string;
  description: string;
  url: string;
  qrCode?: boolean;
}) {
  return (
    <section>
      <h2 className="font-heading text-xl font-bold">{heading}</h2>
      <p className="mt-1 mb-4 max-w-prose text-sm text-text-muted">
        {description}
      </p>
      <div className="card-sticker flex items-center gap-5 p-5">
        {qrCode && (
          <div className="aspect-square w-28 shrink-0 bg-white p-2 sm:w-32">
            {url && <QRCodeSVG value={url} level="M" className="h-full w-full" />}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="mb-3 line-clamp-2 min-h-5 text-sm break-all select-all">
            {url}
          </p>
          <div className="flex flex-wrap gap-2">
            <CopyButton url={url}>複製</CopyButton>
            <a
              href={url || undefined}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-control border-2 border-field-line px-4 text-sm font-bold transition-transform active:scale-[0.97]"
            >
              <ExternalLink className="h-4 w-4" />
              打開
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

function CopyButton({ url, children }: { url: string; children: ReactNode }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      // http 網址或瀏覽器不給權限；網址本身點一下就會整段選取
      setState("failed");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2400);
  };

  return (
    <button
      type="button"
      onClick={copy}
      disabled={!url}
      className="inline-flex min-h-11 items-center gap-2 rounded-control bg-accent px-4 text-sm font-bold text-accent-foreground transition-transform active:scale-[0.97]"
    >
      {state === "copied" ? (
        <Check className="h-4 w-4" />
      ) : (
        <Copy className="h-4 w-4" />
      )}
      <span aria-live="polite">
        {state === "copied"
          ? "已複製"
          : state === "failed"
            ? "請手動選取網址"
            : children}
      </span>
    </button>
  );
}
