const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

// JDK 21 matches CI. JDK 17 also builds this project. Anything else, including
// Java 26, is left unused so Gradle does not pick it up by accident.
const JDK_CANDIDATES = [
  "/usr/lib/jvm/java-21-openjdk-amd64",
  "/usr/lib/jvm/java-21-openjdk-arm64",
  "/usr/lib/jvm/temurin-21-jdk-amd64",
  "/usr/lib/jvm/java-17-openjdk-amd64",
  "/usr/lib/jvm/java-17-openjdk-arm64",
  "/usr/lib/jvm/temurin-17-jdk-amd64",
  "/opt/homebrew/opt/openjdk@21",
  "/opt/homebrew/opt/openjdk@17",
  "/usr/local/opt/openjdk@21",
  "/usr/local/opt/openjdk@17",
  "/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home",
  "/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home",
];

function majorFromVersionText(text) {
  const match = /version "(?:1\.)?(\d+)/.exec(text || "");
  return match ? Number(match[1]) : 0;
}

function jdkMajor(home) {
  const java = path.join(home, "bin", process.platform === "win32" ? "java.exe" : "java");
  if (!fs.existsSync(java)) return 0;
  const result = spawnSync(java, ["-version"], { encoding: "utf8" });
  return majorFromVersionText(`${result.stdout || ""}\n${result.stderr || ""}`);
}

function usableJdk(home, versionOf) {
  if (!home) return false;
  const major = versionOf(home);
  return major === 17 || major === 21;
}

/**
 * Keep an already valid JAVA_HOME. Otherwise use the first installed JDK 21,
 * then JDK 17, on Linux or macOS.
 */
function resolveJavaHome(options = {}) {
  const env = options.env || process.env;
  const versionOf = options.versionOf || jdkMajor;
  if (usableJdk(env.JAVA_HOME, versionOf)) return env.JAVA_HOME;
  return JDK_CANDIDATES.find((candidate) => usableJdk(candidate, versionOf)) || "";
}

function main() {
  const env = { ...process.env };
  const home = resolveJavaHome({ env });
  if (home) {
    env.JAVA_HOME = home;
    env.PATH = `${path.join(home, "bin")}${path.delimiter}${env.PATH || ""}`;
  }

  const args = process.argv.slice(2);
  const cmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const result = spawnSync(cmd, ["tauri", "android", ...args], {
    stdio: "inherit",
    env,
  });
  process.exit(result.status ?? 0);
}

module.exports = { JDK_CANDIDATES, majorFromVersionText, resolveJavaHome };

if (require.main === module) main();
