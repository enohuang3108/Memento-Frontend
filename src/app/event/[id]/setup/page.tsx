import type { Metadata } from "next";
import { fetchEvent } from "@/lib/api";
import { SetupClient } from "./SetupClient";

export const metadata: Metadata = {
  title: "活動設定",
  robots: { index: false },
};

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ drive?: string }>;
}

export default async function SetupPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const [event, { drive }] = await Promise.all([fetchEvent(id), searchParams]);
  return (
    <SetupClient
      activityId={id}
      title={event?.title}
      initialThemeId={event?.theme}
      isReachable={event !== null}
      isDriveReadonly={drive === "readonly"}
    />
  );
}
