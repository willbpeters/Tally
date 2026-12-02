import { afterEach, describe, expect, it, vi } from "vitest";
import { detectPlatform, isMac, platformText } from "./platform";
import { MAC_UA, WINDOWS_UA } from "./userAgents";

afterEach(() => vi.restoreAllMocks());

describe("detectPlatform", () => {
  it("reads a Mac WebView as mac", () => {
    expect(detectPlatform(MAC_UA)).toBe("mac");
  });

  it("reads WebView2 as windows", () => {
    expect(detectPlatform(WINDOWS_UA)).toBe("windows");
  });

  it("falls back to windows for anything it doesn't recognise", () => {
    expect(detectPlatform("")).toBe("windows");
  });

  it("reads the running WebView when given nothing", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(MAC_UA);
    expect(isMac()).toBe(true);
  });
});

describe("platformText", () => {
  it("speaks Mac on a Mac", () => {
    expect(platformText("mac")).toEqual({
      os: "macOS",
      searchShortcut: "⌘K",
      credentialStore: "your Mac's Keychain",
      dataFile: "~/Library/Application Support/com.tally.desktop/finance.sqlite",
    });
  });

  it("speaks Windows on Windows", () => {
    expect(platformText("windows")).toEqual({
      os: "Windows",
      searchShortcut: "Ctrl K",
      credentialStore: "Windows Credential Manager",
      dataFile: "%APPDATA%\\com.tally.app\\finance.sqlite",
    });
  });
});
