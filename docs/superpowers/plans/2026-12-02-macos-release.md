# Tally on macOS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every GitHub Release carries a Mac download (`Tally_<version>_universal.dmg`) next to the Windows installer. The Mac app runs properly: secrets go in the Keychain, the window has native traffic lights, and auto-update works.

**Architecture:** The Release workflow splits into three jobs. `prepare` tests the code and creates one draft release. `build` is a matrix (macOS, then Windows) where each leg uploads its installer and merges its entry into the draft's `latest.json`. `publish` checks that `latest.json` lists every platform, then commits the version, tags it and publishes. The Mac-only settings live in `src-tauri/tauri.macos.conf.json`, which Tauri merges in by itself on macOS: a native title bar, a separate app identifier and ad-hoc code signing. The frontend checks the WebView's user agent to hide the Windows-style buttons and use Mac wording.

**Tech Stack:** Tauri v2, `tauri-apps/tauri-action@v0`, the `keyring` crate v3 (`apple-native`), React 19 + Vitest, GitHub Actions (`macos-latest`, `windows-latest`, `ubuntu-latest`).

---

## Why each change is needed

| Problem on a Mac today | Fix | Task |
| --- | --- | --- |
| `keyring` is built with only `windows-native`. On macOS, keyring v3 with no native store falls back to an in-memory mock, so the SimpleFIN access key would be lost every time Tally quits. | Add the `apple-native` feature (macOS Keychain). | 1 |
| Settings and the SimpleFIN card say "Windows Credential Manager" and `%APPDATA%`, and the search box shows "Ctrl K". | A platform helper that gives the right wording. | 2, 3 |
| `decorations: false` gives a window with no traffic lights, and the app draws Windows-style minimise, maximise and close buttons at the right. | On macOS, use a native overlay title bar, hide the custom buttons and move the rail down below the traffic lights. | 4 |
| The identifier `com.tally.app` ends in `.app`. On macOS it names `~/Library/Application Support/com.tally.app`, which Finder shows as a broken app, and the Tauri CLI warns about it. | macOS uses `com.tally.desktop`. Windows keeps `com.tally.app`, so no Windows migration is needed. There are no Mac installs yet, so changing it now costs nothing. | 4 |
| The Release workflow runs only on `windows-latest` with an NSIS-only config. | Add a macOS universal build (Apple Silicon and Intel in one app) to a build matrix. | 5, 6 |
| Two builds write into one `latest.json`. If a platform goes missing, its installed copies never hear about updates. | The builds run one after the other (`max-parallel: 1`), and a checker script fails the release if any platform is missing. | 5, 6 |

## Decisions already made (change them here before starting, not halfway through)

- **No paid Apple Developer ID ($99/yr).** The app gets an ad-hoc signature (`signingIdentity: "-"`). This matches Windows, which also ships without a paid certificate. Without a signature at all, Apple Silicon Macs report the app as "damaged". With an ad-hoc one, the first launch shows "Apple could not verify 'Tally'", which the user clears once in System Settings (see the README text in Task 7). Known side effect: each update changes the signature, so macOS may ask "Tally wants to use your confidential information stored in 'Tally' in your keychain" once after an update. Clicking **Always Allow** clears it.
- **One universal `.dmg`**, not separate arm64 and x64 files.
- **No change to the Windows build** apart from the job structure around it.

## File map

| File | Change | Responsibility |
| --- | --- | --- |
| `src-tauri/Cargo.toml` | Modify | `keyring` gets `apple-native` |
| `src-tauri/Cargo.lock` | Modify (generated) | macOS Keychain crates |
| `src-tauri/src/secrets.rs` | Modify (comments) | Names both stores |
| `src/app/platform.ts` | Create | Detects mac or windows, plus the wording that differs |
| `src/app/platform.test.ts` | Create | Tests for the above |
| `src/app/CommandBar.tsx` | Modify | `⌘K` label on Mac |
| `src/features/settings/Settings.tsx` | Modify | OS name and data path |
| `src/features/settings/SimplefinCard.tsx` | Modify | Keychain wording |
| `src/app/WindowControls.tsx` | Modify | Draws nothing on Mac |
| `src/app/WindowControls.test.tsx` | Create | Tests for the above |
| `src/main.tsx` | Modify | Sets `<html data-platform>` |
| `src/styles.css` | Modify | Moves the rail down below the traffic lights on Mac |
| `src-tauri/tauri.macos.conf.json` | Create | Mac window, identifier and signing (merged in by Tauri) |
| `src-tauri/tauri.release.macos.conf.json` | Create | Mac release bundle targets and updater artifacts |
| `scripts/check-update-manifest.mjs` | Create | Fails a release whose `latest.json` misses a platform |
| `scripts/check-update-manifest.test.mjs` | Create | Tests for the above |
| `.github/workflows/release.yml` | Rewrite | prepare → build matrix → publish |
| `README.md`, `docs/HANDOFF.md` | Modify | Mac install, first launch, releasing |

---

### Task 0: Set up the machine for local checks (Mac only; skip on Windows)

The Mac this plan was written on has Node but no Rust. You need Rust for Task 1's lockfile update and for Task 8's local checks. On a Windows PC, Rust is already installed (`%USERPROFILE%\.cargo\bin`). Skip this task there; CI runs the Mac checks.

- [ ] **Step 1: Install Xcode's command-line tools** (a no-op if already present)

Run: `xcode-select --install`
Expected: either an install dialog, or "command line tools are already installed".

- [ ] **Step 2: Install Rust**

Run: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y && source "$HOME/.cargo/env"`
Then: `cargo --version`
Expected: `cargo 1.x.y (...)`

- [ ] **Step 3: Install npm packages**

Run: `npm ci`
Expected: exits 0.

---

### Task 1: Store secrets in the macOS Keychain

**Files:**
- Modify: `src-tauri/Cargo.toml` (the `keyring = ...` line)
- Modify: `src-tauri/src/secrets.rs:1-3` and `:62-65` (comments only)
- Modify: `src-tauri/Cargo.lock` (generated)

There's no new unit test because the behaviour is the OS store itself. The existing ignored test `credential_store_round_trip` in `src-tauri/src/secrets.rs` exercises it against the real store, and on a Mac it now hits the Keychain.

- [ ] **Step 1: Show that the test fails on a Mac first** (Mac only)

Run: `cargo test --manifest-path src-tauri/Cargo.toml credential_store_round_trip -- --ignored`
Expected: FAIL. The mock store is per-`Entry`, so `get` after `set` returns `None` and the assertion after `set(KEY, ...)` fails. (If it passes, keyring already chose a native store. Note that and carry on.)

- [ ] **Step 2: Enable the Keychain backend**

In `src-tauri/Cargo.toml`, replace:

```toml
keyring = { version = "3", features = ["windows-native"] }
```

with:

```toml
# Each feature only applies on its own OS: Credential Manager on Windows,
# Keychain on macOS. Without a native one, keyring silently uses an in-memory
# mock and every secret is lost on quit.
keyring = { version = "3", features = ["windows-native", "apple-native"] }
```

- [ ] **Step 3: Update the comments in `src-tauri/src/secrets.rs`**

Replace lines 1-3:

```rust
//! Secrets live in the OS credential store (Windows Credential Manager),
//! never in SQLite or logs. Keys are short identifiers like
//! "simplefin_access_url".
```

with:

```rust
//! Secrets live in the OS credential store (Windows Credential Manager, or the
//! login Keychain on macOS), never in SQLite or logs. Keys are short
//! identifiers like "simplefin_access_url".
```

In the test's doc comment, replace `/// Round-trips a value through the real Windows Credential Manager under a` with `/// Round-trips a value through the real OS credential store under a`.

- [ ] **Step 4: Update the lockfile and check it builds**

Run: `cargo check --manifest-path src-tauri/Cargo.toml`
Expected: `Finished` with no errors. `git diff --stat src-tauri/Cargo.lock` shows new `security-framework` entries.

(On a Windows PC this check still updates `Cargo.lock` with the macOS-only crates, because Cargo resolves for every target.)

- [ ] **Step 5: Run the Keychain test again** (Mac only)

Run: `cargo test --manifest-path src-tauri/Cargo.toml credential_store_round_trip -- --ignored`
Expected: PASS. macOS may show a Keychain prompt for the test binary; click **Always Allow**.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/src/secrets.rs
git commit -m "fix(secrets): keep secrets in the macOS Keychain, not a mock that forgets them"
```

---

### Task 2: A platform helper for what differs between Mac and Windows

**Files:**
- Create: `src/app/platform.ts`
- Create: `src/app/userAgents.ts` (test fixtures, shared with Task 4)
- Test: `src/app/platform.test.ts`

- [ ] **Step 1: Write the failing test**

Create `src/app/userAgents.ts`:

```ts
// Real user agents, for tests: WKWebView on macOS, WebView2 on Windows 11.
export const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
export const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
```

Create `src/app/platform.test.ts`:

```ts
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
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/app/platform.test.ts`
Expected: FAIL with `Failed to resolve import "./platform"`.

- [ ] **Step 3: Write the helper**

Create `src/app/platform.ts`:

```ts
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
```

- [ ] **Step 4: Run the tests and make sure they pass**

Run: `npx vitest run src/app/platform.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add src/app/platform.ts src/app/userAgents.ts src/app/platform.test.ts
git commit -m "feat(platform): tell Mac from Windows, with the wording that differs"
```

---

### Task 3: Use the platform wording in the UI

**Files:**
- Modify: `src/app/CommandBar.tsx:78`
- Modify: `src/features/settings/Settings.tsx:19` and `:31`
- Modify: `src/features/settings/SimplefinCard.tsx:213`

These are text-only swaps driven by `platformText`, which Task 2 already tests. They need no new tests; the type check and full suite in Step 4 catch mistakes.

- [ ] **Step 1: Command bar shortcut label**

In `src/app/CommandBar.tsx`, add next to the other imports:

```ts
import { platformText } from "./platform";
```

Replace:

```tsx
        <span className="kbd">Ctrl K</span>
```

with:

```tsx
        <span className="kbd">{platformText().searchShortcut}</span>
```

- [ ] **Step 2: Settings**

In `src/features/settings/Settings.tsx`, add with the other imports:

```ts
import { platformText } from "../../app/platform";
```

Replace:

```tsx
      <Card title="Appearance" subtitle="Light, dark, or follow Windows.">
```

with:

```tsx
      <Card title="Appearance" subtitle={`Light, dark, or follow ${platformText().os}.`}>
```

Replace:

```tsx
          <div><span className="muted">Data</span> · stored locally in <code>%APPDATA%\com.tally.app\finance.sqlite</code>, backed up to the <code>backups</code> folder beside it</div>
```

with:

```tsx
          <div><span className="muted">Data</span> · stored locally in <code>{platformText().dataFile}</code>, backed up to the <code>backups</code> folder beside it</div>
```

- [ ] **Step 3: SimpleFIN card**

In `src/features/settings/SimplefinCard.tsx`, add with the other imports:

```ts
import { platformText } from "../../app/platform";
```

Replace:

```tsx
          Your access credentials are kept in Windows Credential Manager, never in the database. Only account balances and holdings are downloaded.
```

with:

```tsx
          Your access credentials are kept in {platformText().credentialStore}, never in the database. Only account balances and holdings are downloaded.
```

- [ ] **Step 4: Type-check and run the full suite**

Run: `npm run build && npm test`
Expected: `tsc` reports no errors and all Vitest tests pass. If a test asserted the old "Windows Credential Manager" text, change its expectation to `platformText().credentialStore` (jsdom's user agent counts as Windows, so the text it renders is unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/app/CommandBar.tsx src/features/settings/Settings.tsx src/features/settings/SimplefinCard.tsx
git commit -m "feat(ui): say Keychain, ⌘K and the Mac data path on a Mac"
```

---

### Task 4: A native Mac window

**Files:**
- Create: `src-tauri/tauri.macos.conf.json`
- Modify: `src/app/WindowControls.tsx`
- Test: `src/app/WindowControls.test.tsx`
- Modify: `src/main.tsx`
- Modify: `src/styles.css` (the Shell section, after `.rail-foot`)

- [ ] **Step 1: Write the failing test**

Create `src/app/WindowControls.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WindowControls } from "./WindowControls";
import { MAC_UA, WINDOWS_UA } from "./userAgents";

afterEach(() => vi.restoreAllMocks());

describe("WindowControls", () => {
  it("draws minimise, maximise and close on Windows", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(WINDOWS_UA);
    render(<WindowControls />);
    expect(screen.getByRole("button", { name: "Minimise" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("draws nothing on a Mac, whose window has its own traffic lights", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(MAC_UA);
    const { container } = render(<WindowControls />);
    expect(container).toBeEmptyDOMElement();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run src/app/WindowControls.test.tsx`
Expected: the Windows test PASSES and the Mac test FAILS (`expected <div>…</div> to be empty`).

- [ ] **Step 3: Hide the controls on a Mac**

In `src/app/WindowControls.tsx`, add the import:

```ts
import { isMac } from "./platform";
```

Rename the existing `export function WindowControls()` to `function WindowsButtons()`, keeping its body unchanged. Then add below it:

```tsx
// macOS draws its own traffic lights (src-tauri/tauri.macos.conf.json), so the
// Windows-style buttons would only duplicate them. A separate component keeps
// WindowsButtons' hooks from running conditionally.
export function WindowControls() {
  return isMac() ? null : <WindowsButtons />;
}
```

Update the file's top comment to: `// On Windows the window has no native title bar (tauri.conf.json: decorations false), so the command bar carries minimise, maximise and close itself.`

- [ ] **Step 4: Run the tests and make sure they pass**

Run: `npx vitest run src/app/WindowControls.test.tsx src/app/platform.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Tag the page with its platform**

Replace `src/main.tsx` with:

```tsx
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { detectPlatform } from "./app/platform";

// Lets styles.css make room for the Mac traffic lights.
document.documentElement.dataset.platform = detectPlatform();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

- [ ] **Step 6: Make room for the traffic lights**

In `src/styles.css`, directly after the `.rail-foot { ... }` line, add:

```css
/* macOS: the traffic lights sit over the rail's top (trafficLightPosition in
   src-tauri/tauri.macos.conf.json), level with the command bar's title, so the
   rail's content starts below the command bar's bottom edge. */
:root[data-platform="mac"] .rail { width: 84px; padding-top: 56px; }
```

- [ ] **Step 7: Mac window config**

Create `src-tauri/tauri.macos.conf.json`. Tauri merges it over `tauri.conf.json` on macOS only. Arrays are replaced, not merged, so the window is copied out in full:

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "identifier": "com.tally.desktop",
  "app": {
    "windows": [
      {
        "title": "Tally",
        "width": 1360,
        "height": 880,
        "minWidth": 960,
        "minHeight": 640,
        "decorations": true,
        "titleBarStyle": "Overlay",
        "hiddenTitle": true,
        "trafficLightPosition": { "x": 12, "y": 30 }
      }
    ]
  },
  "bundle": {
    "macOS": {
      "signingIdentity": "-"
    }
  }
}
```

Why each key: `identifier` is a Mac-only one, because `com.tally.app` would name `~/Library/Application Support/com.tally.app`, which Finder shows as a broken app bundle. Windows keeps its identifier and data. `titleBarStyle: Overlay` with `hiddenTitle` puts native traffic lights over the web content, and the existing `data-tauri-drag-region` attributes keep the command bar draggable. `signingIdentity: "-"` is an ad-hoc signature; without it, Apple Silicon refuses to open a downloaded app ("is damaged").

- [ ] **Step 8: Run the full suite**

Run: `npm run build && npm test`
Expected: no type errors, all tests pass.

- [ ] **Step 9: Look at it** (Mac only)

Run: `npm run tauri dev`
Expected: Tally opens with red, yellow and green traffic lights at the top-left, centred on the command bar's height and clear of the ◆ mark. There are no square buttons at the top-right. Dragging the command bar moves the window. Settings → About shows `~/Library/Application Support/com.tally.desktop/finance.sqlite`, and that file exists:

```bash
ls ~/Library/Application\ Support/com.tally.desktop/
```

If the lights sit off-centre, change `trafficLightPosition.y` (and `padding-top` in Step 6 if they overlap the ◆), restart `tauri dev` and check again.

- [ ] **Step 10: Commit**

```bash
git add src-tauri/tauri.macos.conf.json src/app/WindowControls.tsx src/app/WindowControls.test.tsx src/main.tsx src/styles.css
git commit -m "feat(mac): native traffic lights, its own data folder, ad-hoc signed"
```

---

### Task 5: A check that every platform made it into `latest.json`

**Files:**
- Create: `scripts/check-update-manifest.mjs`
- Test: `scripts/check-update-manifest.test.mjs`

`tauri-action` merges each build's entry into the release's `latest.json`. Installed copies find updates through that file. If one platform is missing, those copies silently never update, so the release must fail instead.

- [ ] **Step 1: Write the failing test**

Create `scripts/check-update-manifest.test.mjs`:

```js
import { describe, it, expect } from "vitest";
import { PLATFORMS, manifestProblems } from "./check-update-manifest.mjs";

const entry = (name) => ({ url: `https://example.com/${name}`, signature: "c2ln" });
const full = () => ({
  version: "0.3.0",
  platforms: Object.fromEntries(PLATFORMS.map((p) => [p, entry(p)])),
});

describe("check-update-manifest", () => {
  it("wants Windows and both kinds of Mac", () => {
    expect(PLATFORMS).toEqual(["windows-x86_64", "darwin-aarch64", "darwin-x86_64"]);
  });

  it("passes a manifest with every platform, signed, at the right version", () => {
    expect(manifestProblems(full(), "0.3.0")).toEqual([]);
  });

  it("accepts a v-prefixed version and extra platforms", () => {
    const m = full();
    m.version = "v0.3.0";
    m.platforms["windows-x86_64-nsis"] = entry("nsis");
    expect(manifestProblems(m, "0.3.0")).toEqual([]);
  });

  it("names a missing platform", () => {
    const m = full();
    delete m.platforms["darwin-aarch64"];
    expect(manifestProblems(m, "0.3.0")).toEqual(["darwin-aarch64 has no download"]);
  });

  it("names an unsigned platform", () => {
    const m = full();
    m.platforms["windows-x86_64"].signature = "";
    expect(manifestProblems(m, "0.3.0")).toEqual(["windows-x86_64 is unsigned"]);
  });

  it("names a wrong version", () => {
    expect(manifestProblems(full(), "0.3.1")).toEqual(['version is "0.3.0", expected "0.3.1"']);
  });

  it("copes with an empty file", () => {
    expect(manifestProblems({}, "0.3.0")).toHaveLength(4);
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx vitest run scripts/check-update-manifest.test.mjs`
Expected: FAIL with `Failed to resolve import "./check-update-manifest.mjs"`.

- [ ] **Step 3: Write the script**

Create `scripts/check-update-manifest.mjs`:

```js
// Checks the latest.json a release is about to publish. Installed copies of
// Tally read it to find their update, so a platform missing here would never
// hear of a new version. The Release workflow runs this before publishing.
// Usage: node scripts/check-update-manifest.mjs path/to/latest.json 0.3.0
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// The Mac build is universal; tauri-action lists it under both architectures.
export const PLATFORMS = ["windows-x86_64", "darwin-aarch64", "darwin-x86_64"];

export function manifestProblems(manifest, version) {
  const problems = [];
  const got = manifest?.version;
  if (got !== version && got !== `v${version}`) {
    problems.push(`version is "${got ?? ""}", expected "${version}"`);
  }
  for (const p of PLATFORMS) {
    const entry = manifest?.platforms?.[p];
    if (!entry?.url) problems.push(`${p} has no download`);
    else if (!entry.signature) problems.push(`${p} is unsigned`);
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [file, version] = process.argv.slice(2);
  const problems = manifestProblems(JSON.parse(readFileSync(file, "utf8")), version);
  if (problems.length) {
    for (const p of problems) console.error(`::error::latest.json: ${p}`);
    process.exit(1);
  }
  console.log(`latest.json offers ${version} to ${PLATFORMS.join(", ")}.`);
}
```

- [ ] **Step 4: Run the tests and make sure they pass**

Run: `npx vitest run scripts/check-update-manifest.test.mjs`
Expected: PASS (7 tests).

- [ ] **Step 5: Check the command-line form against the live release**

Run:

```bash
curl -sL https://github.com/willbpeters/Tally/releases/latest/download/latest.json -o /tmp/latest.json
node scripts/check-update-manifest.mjs /tmp/latest.json 0.2.3
```

Expected: exit code 1, with `::error::latest.json: darwin-aarch64 has no download` and the same for `darwin-x86_64`. That's correct: v0.2.3 is Windows-only. It proves the script reads a real file.

- [ ] **Step 6: Commit**

```bash
git add scripts/check-update-manifest.mjs scripts/check-update-manifest.test.mjs
git commit -m "ci: a check that every platform is in a release's latest.json"
```

---

### Task 6: Build the Mac app in the Release workflow

**Files:**
- Create: `src-tauri/tauri.release.macos.conf.json`
- Rewrite: `.github/workflows/release.yml`

- [ ] **Step 1: Mac release bundle config**

Create `src-tauri/tauri.release.macos.conf.json` (the Mac counterpart of `tauri.release.conf.json`, which stays NSIS-only for Windows):

```json
{
  "bundle": { "targets": ["app", "dmg"], "createUpdaterArtifacts": true }
}
```

`app` is needed as well as `dmg` because the updater downloads `Tally.app.tar.gz`, which is built from the `.app`.

- [ ] **Step 2: Rewrite the workflow**

Replace `.github/workflows/release.yml` with:

```yaml
# Actions → Release → Run workflow, with a version like 0.3.0.
# Builds the Mac app and the Windows installer, signs the updates, and publishes
# a GitHub Release that installed copies of Tally offer on their next launch.
name: Release

on:
  workflow_dispatch:
    inputs:
      version:
        description: "New version, three numbers like 0.3.0"
        required: true

permissions:
  contents: write

concurrency: release

env:
  VERSION: ${{ inputs.version }}

jobs:
  # Tests once, then makes the one draft release both builds upload into.
  prepare:
    runs-on: windows-latest
    outputs:
      release_id: ${{ steps.draft.outputs.release_id }}
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0

      - name: Refuse a version that's already released
        shell: bash
        run: |
          if git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then
            echo "::error::v$VERSION already exists. Pick a higher version."
            exit 1
          fi

      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm

      - run: npm ci
      - run: npm test

      # A draft, so a failed build never leaves a half-made release that
      # installed copies would try to download. A draft left by an earlier
      # failed run of this version is deleted first; `concurrency` means no
      # other run is using it.
      - name: Create the draft release
        id: draft
        shell: bash
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          BODY: |
            **Mac:** download `Tally_${{ inputs.version }}_universal.dmg`, open it and drag Tally to Applications. The first time, see "Install on a Mac" in the README.
            **Windows:** download and run `Tally_${{ inputs.version }}_x64-setup.exe`.
            Already installed? Tally offers this update when it opens.
        run: |
          gh api "repos/$GITHUB_REPOSITORY/releases" --paginate \
            --jq ".[] | select(.draft and .tag_name == \"v$VERSION\") | .id" |
          while read -r id; do gh api -X DELETE "repos/$GITHUB_REPOSITORY/releases/$id"; done
          id=$(gh api -X POST "repos/$GITHUB_REPOSITORY/releases" \
            -f tag_name="v$VERSION" -f target_commitish="$GITHUB_SHA" \
            -f name="Tally v$VERSION" -f body="$BODY" -F draft=true --jq .id)
          echo "release_id=$id" >> "$GITHUB_OUTPUT"

  build:
    needs: prepare
    strategy:
      fail-fast: true
      # Each build merges its entry into the draft's latest.json; one at a time
      # so neither overwrites the other's. The Mac goes first: its Rust tests
      # are new, so it's the likelier leg to fail.
      max-parallel: 1
      matrix:
        include:
          - os: macos-latest
            rust_targets: aarch64-apple-darwin,x86_64-apple-darwin
            args: --target universal-apple-darwin --config src-tauri/tauri.release.macos.conf.json
          - os: windows-latest
            rust_targets: ""
            args: --config src-tauri/tauri.release.conf.json
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v7

      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm

      - uses: dtolnay/rust-toolchain@stable
        with:
          targets: ${{ matrix.rust_targets }}

      - uses: swatinem/rust-cache@v2
        with:
          workspaces: "src-tauri -> target"

      - run: npm ci

      - name: Set the version
        shell: bash
        run: node scripts/set-version.mjs "$VERSION"

      # The Windows build has shipped for months; the Mac one is new, so its
      # Rust code is tested here, on a real Mac, before it's packaged.
      # (tauri-build needs dist/ to exist, hence the frontend build first.)
      - name: Rust tests on macOS
        if: runner.os == 'macOS'
        run: |
          npm run build
          cargo test --manifest-path src-tauri/Cargo.toml

      - uses: tauri-apps/tauri-action@v0
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
        with:
          releaseId: ${{ needs.prepare.outputs.release_id }}
          args: ${{ matrix.args }}

  publish:
    needs: [prepare, build]
    runs-on: ubuntu-latest
    env:
      RELEASE_ID: ${{ needs.prepare.outputs.release_id }}
      GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0

      - uses: actions/setup-node@v7
        with:
          node-version: 24

      - name: Check every platform is in latest.json
        run: |
          asset=$(gh api "repos/$GITHUB_REPOSITORY/releases/$RELEASE_ID" \
            --jq '.assets[] | select(.name == "latest.json") | .id')
          if [ -z "$asset" ]; then echo "::error::The draft release has no latest.json."; exit 1; fi
          gh api "repos/$GITHUB_REPOSITORY/releases/assets/$asset" \
            -H "Accept: application/octet-stream" > "$RUNNER_TEMP/latest.json"
          node scripts/check-update-manifest.mjs "$RUNNER_TEMP/latest.json" "$VERSION"

      - name: Set the version
        run: node scripts/set-version.mjs "$VERSION"

      - name: Commit, tag and publish
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git commit -am "chore(release): v$VERSION"
          git tag "v$VERSION"
          git push origin "HEAD:${GITHUB_REF_NAME}" "v$VERSION"
          gh api -X PATCH "repos/$GITHUB_REPOSITORY/releases/$RELEASE_ID" \
            -F draft=false -f make_latest=true
```

Notes for the implementer:
- The `publish` job commits only the version bump. `Cargo.lock` must already include Task 1's Keychain crates, so commit the lockfile from Task 1. Don't rely on CI to update it.
- `set-version.mjs` and `check-update-manifest.mjs` use only Node built-ins, so `publish` needs no `npm ci`.
- A draft has no tag yet. The tag is pushed in the last step, before the release is published, so the release attaches to the version-bump commit, as before.

- [ ] **Step 3: Check the YAML parses**

Run: `node -e "const y=require('fs').readFileSync('.github/workflows/release.yml','utf8'); if(/\t/.test(y)) throw 'tab in YAML'; console.log('ok')" && npx --yes yaml-lint .github/workflows/release.yml`
Expected: `ok`, then `✔ YAML Lint successful.`

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/release.yml src-tauri/tauri.release.macos.conf.json
git commit -m "ci: build a universal Mac app alongside the Windows installer"
```

---

### Task 7: Docs

**Files:**
- Modify: `README.md` (the "Works on" row, the Install section, the FAQ, Releasing)
- Modify: `docs/HANDOFF.md` (the intro line "for Windows" and the *Releasing* section)

- [ ] **Step 1: README, "Is Tally for me?" table**

Replace:

```markdown
| **Works on** | Windows 10 and 11. There is no Mac or phone version. |
| **Account needed** | No. Nothing to sign up for. |
| **Where your data lives** | On your PC, in a file you can back up, copy or delete. |
```

with:

```markdown
| **Works on** | Windows 10 and 11, and macOS (Apple Silicon and Intel). There is no phone version. |
| **Account needed** | No. Nothing to sign up for. |
| **Where your data lives** | On your computer, in a file you can back up, copy or delete. |
```

- [ ] **Step 2: README, Install section**

Replace everything from `### 1. Install` up to (not including) `### 2. Add your accounts` with:

```markdown
### 1. Install

Open the [latest release](https://github.com/willbpeters/Tally/releases/latest)
and look under **Assets**.

**On Windows**

1. Download `Tally_<version>_x64-setup.exe` and run it.
2. Windows may show a blue **"Windows protected your PC"** box. This appears
   for any program whose author hasn't bought a code-signing certificate; it
   does not mean anything is wrong. Click **More info**, then **Run anyway**.

Tally installs for your user only (no administrator prompt) and adds Start
Menu and Desktop shortcuts.

**On a Mac**

1. Download `Tally_<version>_universal.dmg`, open it, and drag **Tally** into
   **Applications**.
2. Open Tally from Applications. The first time, macOS says **"Apple could not
   verify 'Tally'…"**, for the same reason as the Windows box above. Click
   **Done**, then open **System Settings → Privacy & Security**, scroll down to
   *"Tally" was blocked*, click **Open Anyway** and confirm. You only do this
   once.
3. If you connect a bank, macOS may ask whether Tally can use its item in your
   Keychain. Click **Always Allow**. It can ask once more after an update.

When a new version comes out, Tally offers it the next time you open the app,
on either system. Your data is kept through every update.
```

- [ ] **Step 3: README, FAQ**

Replace:

```markdown
**Does it work on a Mac, or my phone?**
No. Tally is a Windows desktop app. The code could be built for macOS and
Linux one day, but that is not planned yet.
```

with:

```markdown
**Does it work on a Mac, or my phone?**
On a Mac, yes: see [Install](#1-install). There is no phone version. Each
computer keeps its own data; device sync can share it between them.
```

Replace:

```markdown
**Why does Windows warn me when I install it?**
Windows warns about any installer that isn't signed with a paid commercial
certificate. Tally's installer is built and signed on GitHub from the code in
this repository, which you can read in full.
```

with:

```markdown
**Why does Windows or macOS warn me when I install it?**
Both warn about any app that isn't signed with a paid certificate from
Microsoft or Apple. Tally is built on GitHub from the code in this repository,
which you can read in full, and its updates are signed with Tally's own key.
```

- [ ] **Step 4: README, Releasing**

Replace:

```markdown
3. The workflow runs the tests, builds and signs the installer, publishes the
   GitHub Release, and commits the version bump back to `master`. It takes
   about eight minutes. Run `git pull` afterwards.
```

with:

```markdown
3. The workflow runs the tests, builds the Mac app and the Windows installer
   one after the other, checks both are in the update manifest, publishes the
   GitHub Release, and commits the version bump back to `master`. It takes
   about 25 minutes. Run `git pull` afterwards.
```

- [ ] **Step 5: HANDOFF**

In `docs/HANDOFF.md`, replace `A **local-first personal finance desktop app** for Windows, packaged as an \`.exe\`.` with `A **local-first personal finance desktop app** for Windows (an \`.exe\` installer) and macOS (a universal \`.dmg\`).`

In the *Releasing* section, replace the bullets **What the workflow does** and **A failed run** with:

```markdown
- **What the workflow does** (`.github/workflows/release.yml`): job `prepare`
  refuses a version whose tag exists, runs `npm test` and creates a **draft**
  release (deleting any draft a failed run of the same version left). Job
  `build` runs twice, one leg after the other (`max-parallel: 1`, because each
  leg merges itself into the draft's `latest.json`): **macOS** runs
  `cargo test`, then builds a universal `.app` + `.dmg` (config
  `src-tauri/tauri.release.macos.conf.json`); **Windows** builds the NSIS
  installer (`src-tauri/tauri.release.conf.json`). Job `publish` fails unless
  `scripts/check-update-manifest.mjs` finds `windows-x86_64`,
  `darwin-aarch64` and `darwin-x86_64` in `latest.json`, then commits
  `chore(release): vX.Y.Z` to `master`, tags it and publishes. Pull after a
  release: the bot's version commit is on GitHub, not your laptop.
- **A failed run** leaves at most a draft release. Run again with the same
  version: the new run deletes the old draft itself.
- **macOS specifics** (`src-tauri/tauri.macos.conf.json`, merged by Tauri on
  macOS only): identifier `com.tally.desktop`, because `com.tally.app` would
  name a data folder Finder shows as a broken app, so the Mac database is
  `~/Library/Application Support/com.tally.desktop/finance.sqlite`; native
  overlay title bar (`WindowControls` draws nothing on a Mac); **ad-hoc
  signed** (`signingIdentity: "-"`), with no Apple Developer ID, so first
  launch needs System Settings → Privacy & Security → Open Anyway, and macOS
  may re-ask for Keychain access after an update. Secrets use the Keychain via
  keyring's `apple-native` feature; without it keyring falls back to a mock
  that forgets everything on quit.
```

- [ ] **Step 6: Commit**

```bash
git add README.md docs/HANDOFF.md
git commit -m "docs: installing and releasing on macOS"
```

---

### Task 8: Verify end to end

- [ ] **Step 1: Full local suite**

Run: `npm run build && npm test`
Expected: no type errors; every Vitest test passes. That's the previous count plus 15 (6 platform, 2 window controls, 7 manifest).

- [ ] **Step 2: Rust on a Mac** (Mac only; CI repeats it in the release)

Run: `npm run build && cargo test --manifest-path src-tauri/Cargo.toml`
Expected: all tests pass (515 at the last count, with the ignored ones skipped). If any fail, use superpowers:systematic-debugging before changing anything. The likely suspects are tests that build Windows-style paths or expect `\r\n`. Fix the test or code to be platform-neutral, re-run, and commit as `fix(mac): …`.

- [ ] **Step 3: A local Mac bundle** (Mac only)

Run: `npm run tauri build -- --bundles app,dmg`
Expected: `src-tauri/target/release/bundle/dmg/Tally_<version>_aarch64.dmg`. Open it, drag Tally to Applications, launch it, and check what Task 4 Step 9 checked. Then in Settings, connect the SimpleFIN demo with **Try the demo** → **Connect and sync**. Quit Tally, reopen it, and confirm it is still connected (this proves the Keychain is used).

- [ ] **Step 4: Push and run a release**

```bash
git push origin master
```

Then go to GitHub → Actions → **Release** → Run workflow with the next version (`0.3.0`: a new platform is worth a minor bump).
Expected: `prepare`, then `build (macos-latest)`, then `build (windows-latest)`, then `publish` all go green. The release lists `Tally_0.3.0_universal.dmg`, `Tally_universal.app.tar.gz`, `Tally_universal.app.tar.gz.sig`, `Tally_0.3.0_x64-setup.exe`, its `.sig` and `latest.json`.

- [ ] **Step 5: Install from the release on a Mac**

Download the `.dmg` from the release page in a browser, so it gets quarantined the way a user's would. Install it and follow the README's Mac steps word for word.
Expected: the steps match what macOS actually shows. If the wording differs, fix the README.

- [ ] **Step 6: Windows still updates**

On the Windows PC, open the installed Tally (0.2.3).
Expected: "Version 0.3.0 is ready". Install it; Tally restarts on 0.3.0 with its data intact.

- [ ] **Step 7: Mac auto-update** (at the next release)

At the next release, open the Mac copy.
Expected: it offers the update, installs it and relaunches. If macOS asks about the Keychain, **Always Allow** works.
