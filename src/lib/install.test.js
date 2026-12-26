import { describe, expect, it } from "vitest";

import { installMethod } from "./install.js";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36";

describe("installMethod", () => {
  it("uses the browser's own install box when there is one", () => {
    expect(installMethod({ userAgent: ANDROID, canPrompt: true })).toBe("prompt");
  });

  it("gives steps to follow on iPhones and iPads", () => {
    expect(installMethod({ userAgent: IPHONE })).toBe("iphone");
    expect(installMethod({ userAgent: MAC, maxTouchPoints: 5 })).toBe("iphone");
  });

  it("gives steps to follow on Android browsers without an install box", () => {
    expect(installMethod({ userAgent: ANDROID })).toBe("android");
  });

  it("gives steps to follow on a computer without an install box", () => {
    expect(installMethod({ userAgent: MAC })).toBe("computer");
  });

  it("offers nothing once it's running as an app", () => {
    expect(installMethod({ userAgent: IPHONE, standalone: true })).toBeNull();
    expect(installMethod({ userAgent: ANDROID, standalone: true, canPrompt: true })).toBeNull();
  });
});
