import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { majorFromVersionText, resolveJavaHome } = require("./android-wrapper.cjs") as {
  majorFromVersionText: (text: string) => number;
  resolveJavaHome: (options?: {
    env?: { JAVA_HOME?: string };
    versionOf?: (home: string) => number;
  }) => string;
};

const LINUX_17 = "/usr/lib/jvm/java-17-openjdk-amd64";
const LINUX_21 = "/usr/lib/jvm/java-21-openjdk-amd64";

describe("Android JAVA_HOME on Linux", () => {
  it("reads JDK 17 and 21 from java -version", () => {
    expect(majorFromVersionText('openjdk version "17.0.20"')).toBe(17);
    expect(majorFromVersionText('openjdk version "21.0.2"')).toBe(21);
    expect(majorFromVersionText('java version "1.8.0_392"')).toBe(8);
  });

  it("keeps a JDK that Gradle can use", () => {
    expect(resolveJavaHome({ env: { JAVA_HOME: LINUX_17 }, versionOf: () => 17 })).toBe(LINUX_17);
  });

  it("replaces Java 26 with the Linux JDK 21, then 17", () => {
    const versionOf = (home: string) => (home === LINUX_21 ? 21 : home.endsWith("java-26") ? 26 : 0);
    expect(resolveJavaHome({ env: { JAVA_HOME: "/usr/lib/jvm/java-26" }, versionOf })).toBe(LINUX_21);
    const only17 = (home: string) => (home === LINUX_17 ? 17 : 0);
    expect(resolveJavaHome({ env: {}, versionOf: only17 })).toBe(LINUX_17);
  });
});
