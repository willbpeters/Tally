// Which desktop Tally is running on, and the words that change with it.
// The Mac WebView (WKWebView) puts "Macintosh" in its user agent; Windows'
// WebView2 says "Windows NT". Anything else is treated as Windows, the
// platform Tally started on.
export type Platform = "mac" | "windows";

export function detectPlatform(ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent): Platform {
  return /Macintosh|Mac OS X/.test(ua) ? "mac" : "windows";
}

export const isMac = () => detectPlatform() === "mac";

// The data folder is named after the app identifier: com.tally.app on Windows,
// com.tally.desktop on macOS (src-tauri/tauri.macos.conf.json says why).
export function platformText(p: Platform = detectPlatform()) {
  return p === "mac"
    ? {
        os: "macOS",
        searchShortcut: "⌘K",
        credentialStore: "your Mac's Keychain",
        dataFile: "~/Library/Application Support/com.tally.desktop/finance.sqlite",
      }
    : {
        os: "Windows",
        searchShortcut: "Ctrl K",
        credentialStore: "Windows Credential Manager",
        dataFile: "%APPDATA%\\com.tally.app\\finance.sqlite",
      };
}
