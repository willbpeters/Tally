import { describe, it, expect } from "vitest";
import { PLATFORMS, manifestProblems } from "./check-update-manifest.mjs";

const entry = (name) => ({
  url: `https://github.com/willbpeters/Tally/releases/download/v0.3.0/${name}`,
  signature: "c2ln",
});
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
    const m = full();
    m.version = "0.2.9";
    expect(manifestProblems(m, "0.3.0")).toEqual(['version is "0.2.9", expected "0.3.0"']);
  });

  it("names a download that follows /latest/ instead of this release", () => {
    const m = full();
    m.platforms["darwin-x86_64"].url = "https://github.com/willbpeters/Tally/releases/latest/download/Tally_universal.app.tar.gz";
    expect(manifestProblems(m, "0.3.0")).toEqual(["darwin-x86_64 doesn't download from the v0.3.0 release"]);
  });

  it("copes with an empty file", () => {
    expect(manifestProblems({}, "0.3.0")).toHaveLength(4);
  });
});
