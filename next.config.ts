import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

// 預覽版一律連 beta。沿用正式環境的設定的話，在預覽版測試會寫進正式資料
if (process.env.VERCEL_ENV === "preview") {
  process.env.NEXT_PUBLIC_API_URL = "https://beta.memento-api.oddlab.cc";
  process.env.NEXT_PUBLIC_WS_URL = "wss://beta.memento-api.oddlab.cc";
}

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
});

const nextConfig: NextConfig = {
  turbopack: {},
};

export default withPWA(nextConfig);
