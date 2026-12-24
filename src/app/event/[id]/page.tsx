import type { Metadata, Viewport } from "next";
import { fetchEvent } from "@/lib/api";
import { resolveTheme } from "@/themes";
import { ThemeProvider } from "@/themes/ThemeProvider";
import { EventClient } from "./EventClient";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateViewport({
  params,
}: PageProps): Promise<Viewport> {
  const event = await fetchEvent((await params).id);
  return { themeColor: resolveTheme(event?.theme).browserColor };
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { id } = await params;
  const event = await fetchEvent(id);

  const title = event?.title || "活動照片牆";
  const description = event
    ? `加入「${event.title}」，一起上傳照片和發送彈幕！`
    : "加入活動，一起上傳照片和發送彈幕！";

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      images: ["/og-image.png"],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.png"],
    },
  };
}

export default async function EventPage({ params }: PageProps) {
  const { id } = await params;
  const event = await fetchEvent(id);

  return (
    <ThemeProvider initialThemeId={event?.theme} title={event?.title}>
      <EventClient activityId={id} initialEvent={event} />
    </ThemeProvider>
  );
}
