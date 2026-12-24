import { describe, expect, it } from "vitest";
import {
  fallbackPhotoUrl,
  resizeDrivePhotoUrl,
  targetPhotoSize,
} from "../drivePhotoUrl";

describe("targetPhotoSize", () => {
  it("用最長邊的實際像素", () => {
    expect(targetPhotoSize(1920, 1080, 1)).toBe(1920);
    expect(targetPhotoSize(1080, 1920, 1.5)).toBe(2880);
  });
  it("限制在 1280 到 3840 之間", () => {
    expect(targetPhotoSize(800, 600, 1)).toBe(1280);
    expect(targetPhotoSize(3840, 2160, 2)).toBe(3840);
  });
});

describe("resizeDrivePhotoUrl", () => {
  it("把原圖尺寸換成螢幕尺寸", () => {
    expect(
      resizeDrivePhotoUrl("https://lh3.googleusercontent.com/drive/abc=s0", 1920),
    ).toBe("https://lh3.googleusercontent.com/drive/abc=s1920");
  });
  it.each([
    "https://lh3.googleusercontent.com/drive/abc",
    "https://lh3.googleusercontent.com/drive/abc=w200-h100",
    "https://drive.google.com/thumbnail?id=abc&sz=s0",
    "https://googleusercontent.com.evil.test/abc=s0",
    "http://localhost:9900/img/abc=s0",
    "不是網址=s0",
  ])("其他網址原樣回傳：%s", (url) => {
    expect(resizeDrivePhotoUrl(url, 1920)).toBe(url);
  });
});

it("備援網址", () => {
  expect(fallbackPhotoUrl("a b", 1920)).toBe(
    "https://drive.google.com/thumbnail?id=a%20b&sz=w1920",
  );
});
