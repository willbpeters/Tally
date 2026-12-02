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
    // A /latest/download/ link would fetch whichever release is latest when
    // the update runs, not necessarily the one this signature was made for.
    else if (!entry.url.includes(`/download/v${version}/`)) {
      problems.push(`${p} doesn't download from the v${version} release`);
    }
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
