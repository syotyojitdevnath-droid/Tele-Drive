/**
 * Shows what an APK consists of, so that growth is noticed before a release.
 *
 *   node scripts/apk-size.cjs path/to/teledrive.apk
 *
 * Reads the ZIP directory of the APK itself and needs no Android tools. On GitHub the table is also
 * added to the run summary. Warns above the size target and about native code for emulators.
 */
const fs = require("fs");

const TARGET_MB = 100;
const MB = 1024 * 1024;

/** Entries of a ZIP file: name, packed and unpacked size. */
function readZipDirectory(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not an APK or ZIP file");
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error("damaged ZIP directory");
    const nameLength = buffer.readUInt16LE(at + 28);
    entries.push({
      packed: buffer.readUInt32LE(at + 20),
      unpacked: buffer.readUInt32LE(at + 24),
      name: buffer.toString("utf8", at + 46, at + 46 + nameLength),
    });
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return entries;
}

function groupOf(name) {
  const abi = /^lib\/([^/]+)\//.exec(name);
  if (abi) return `Native code (${abi[1]})`;
  if (/^classes\d*\.dex$/.test(name)) return "Kotlin and Java code";
  if (/^(res\/|resources\.arsc)/.test(name)) return "Android resources";
  if (/^assets\//.test(name)) return "Assets";
  return "Other";
}

function measure(buffer) {
  const groups = new Map();
  for (const entry of readZipDirectory(buffer)) {
    const key = groupOf(entry.name);
    const sum = groups.get(key) ?? { packed: 0, unpacked: 0 };
    sum.packed += entry.packed;
    sum.unpacked += entry.unpacked;
    groups.set(key, sum);
  }
  return [...groups].sort((a, b) => b[1].packed - a[1].packed);
}

function main(file) {
  if (!file || !fs.existsSync(file)) {
    console.error(`APK not found: ${file ?? "(no path given)"}`);
    return 1;
  }
  const buffer = fs.readFileSync(file);
  const groups = measure(buffer);
  const mb = (bytes) => (bytes / MB).toFixed(1);
  const lines = [
    "### APK size",
    "",
    "| Part | In the APK (MB) | Unpacked (MB) |",
    "| --- | ---: | ---: |",
    ...groups.map(([name, size]) => `| ${name} | ${mb(size.packed)} | ${mb(size.unpacked)} |`),
    `| **Whole file** | **${mb(buffer.length)}** | |`,
  ];
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  if (buffer.length > TARGET_MB * MB) {
    console.log(`::warning::The APK is ${mb(buffer.length)} MB. The target is below ${TARGET_MB} MB.`);
  }
  if (groups.some(([name]) => /x86/.test(name))) {
    console.log("::warning::The APK contains native code for emulators (x86).");
  }
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv[2]);

module.exports = { measure, readZipDirectory };
