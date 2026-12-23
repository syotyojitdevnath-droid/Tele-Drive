#!/usr/bin/env node
/*
 * Version consistency check for TeleDrive.
 *
 * Every version declaration must name the same X.Y.Z, the Android versionCode fallback must equal the
 * code the Tauri CLI derives from that version (major * 1000000 + minor * 1000 + patch), and a release
 * tag, when one is given, must be vX.Y.Z with the same version.
 *
 *   node scripts/version-check.cjs            declarations only (run on every workflow)
 *   node scripts/version-check.cjs v0.1.7     declarations and the tag (run for tag builds)
 *
 * Exit code 1 with one line per problem. Also used by src/lib/__tests__/versionConsistency.test.ts.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "..");
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Reads a repository-relative file as UTF-8 text. */
function readRepoFile(rel, root = REPO_ROOT) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

/** Returns the first capture group of the pattern, or throws when it is missing. */
function capture(text, pattern, label) {
  const match = pattern.exec(text);
  if (!match) throw new Error(`could not find ${label}`);
  return match[1];
}

/** Android versionCode that the Tauri CLI derives from a version when bundle.android.versionCode is unset. */
function expectedVersionCode(version) {
  const match = SEMVER.exec(version);
  if (!match) throw new Error(`not a plain X.Y.Z version: ${version}`);
  return Number(match[1]) * 1000000 + Number(match[2]) * 1000 + Number(match[3]);
}

/** Every place the version is written, keyed by a label used in the messages. */
function collectDeclarations(read) {
  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  const tauriConf = JSON.parse(read("src-tauri/tauri.conf.json"));
  const cargoToml = read("src-tauri/Cargo.toml");
  const cargoLock = read("src-tauri/Cargo.lock");
  const config = read("src/lib/telegram/config.ts");
  const gradle = read("src-tauri/gen/android/app/build.gradle.kts");
  const plist = read("src-tauri/gen/apple/teledrive_iOS/Info.plist");
  const projectYml = read("src-tauri/gen/apple/project.yml");

  const versions = {
    "package.json": pkg.version,
    "package-lock.json": lock.version,
    'package-lock.json packages[""]': lock.packages[""].version,
    "src-tauri/tauri.conf.json": tauriConf.version,
    "src-tauri/Cargo.toml": capture(cargoToml, /^name = "teledrive"\r?\nversion = "([^"]+)"/m, "teledrive version in Cargo.toml"),
    "src-tauri/Cargo.lock (teledrive)": capture(cargoLock, /^name = "teledrive"\r?\nversion = "([^"]+)"/m, "teledrive entry in Cargo.lock"),
    "src/lib/telegram/config.ts (APP_VERSION)": capture(config, /export const APP_VERSION = "([^"]+)";/, "APP_VERSION"),
    "build.gradle.kts (versionName fallback)": capture(gradle, /"tauri\.android\.versionName",\s*"([^"]+)"/, "Android versionName fallback"),
    "Info.plist (CFBundleShortVersionString)": capture(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/, "iOS short version"),
    "Info.plist (CFBundleVersion)": capture(plist, /<key>CFBundleVersion<\/key>\s*<string>([^<]+)<\/string>/, "iOS build version"),
    "project.yml (CFBundleShortVersionString)": capture(projectYml, /CFBundleShortVersionString:\s*"?([^"\s]+)"?/, "project.yml short version"),
    "project.yml (CFBundleVersion)": capture(projectYml, /CFBundleVersion:\s*"?([^"\s]+)"?/, "project.yml build version"),
  };
  const androidVersionCode = Number(
    capture(gradle, /"tauri\.android\.versionCode",\s*"([^"]+)"/, "Android versionCode fallback"),
  );
  return { versions, androidVersionCode };
}

/** Runs every check and returns the result; `read` can be replaced in tests. */
function checkVersions({ tag, read = readRepoFile } = {}) {
  const { versions, androidVersionCode } = collectDeclarations(read);
  const version = versions["package.json"];
  const problems = [];

  if (!SEMVER.test(version)) problems.push(`package.json version "${version}" is not X.Y.Z`);
  for (const [label, value] of Object.entries(versions)) {
    if (value !== version) problems.push(`${label} is "${value}", expected "${version}"`);
  }

  let code = null;
  try {
    code = expectedVersionCode(version);
  } catch (error) {
    problems.push(error.message);
  }
  if (code !== null && androidVersionCode !== code) {
    problems.push(`build.gradle.kts versionCode fallback is ${androidVersionCode}, expected ${code} for ${version}`);
  }

  if (tag !== undefined) {
    const match = /^v(.+)$/.exec(tag);
    if (!match || !SEMVER.test(match[1])) problems.push(`tag "${tag}" must look like vX.Y.Z`);
    else if (match[1] !== version) problems.push(`tag ${tag} does not match the project version ${version}`);
  }

  return { ok: problems.length === 0, version, versions, androidVersionCode, problems };
}

function main(argv) {
  const tag = argv[0];
  const result = checkVersions(tag === undefined ? {} : { tag });
  const annotate = process.env.GITHUB_ACTIONS === "true";
  if (!result.ok) {
    for (const problem of result.problems) console.error(annotate ? `::error::${problem}` : `ERROR: ${problem}`);
    return 1;
  }
  const count = Object.keys(result.versions).length;
  const tagNote = tag === undefined ? "" : ` and matches tag ${tag}`;
  console.log(`Version ${result.version} is consistent in ${count} declarations${tagNote}; Android versionCode ${result.androidVersionCode}.`);
  return 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { SEMVER, checkVersions, collectDeclarations, expectedVersionCode, readRepoFile };
