import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = "/tmp/diary-g7-docs-qa3";
const files = [
  "README.md",
  "docs/ci.md",
  "docs/release-checklist.md",
  "docs/maintainer-decisions.md",
  "docs/audit/issue-register.md",
  "docs/manual-validation-kit.md",
  "docs/platform-signoff.json",
  "docs/rollback-runbook.md",
];
const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g;
let unresolved = 0, checked = 0;
for (const rel of files) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) { console.log(`MISSING CHANGED FILE: ${rel}`); unresolved++; continue; }
  const text = fs.readFileSync(abs, "utf8");
  let m;
  while ((m = linkRe.exec(text)) !== null) {
    let target = m[1];
    if (target.startsWith("#")) continue;
    if (/^(https?:|mailto:|tel:)/i.test(target)) continue;
    target = target.replace(/^<|>$/g, "");
    const [beforeHash] = target.split("#");
    if (beforeHash === "") continue;
    const resolved = path.resolve(path.dirname(abs), decodeURIComponent(beforeHash));
    checked++;
    if (!fs.existsSync(resolved)) {
      unresolved++;
      const line = text.slice(0, m.index).split("\n").length;
      console.log(`UNRESOLVED ${rel}:${line} -> ${m[1]}`);
    }
  }
}
console.log(`checked=${checked} unresolved=${unresolved}`);

// JSON parse
const signoffPath = path.join(root, "docs/platform-signoff.json");
const signoff = JSON.parse(fs.readFileSync(signoffPath, "utf8"));
const platforms = Object.entries(signoff.platforms);
const allScenarioNotExecuted = platforms.every(([, p]) =>
  Object.values(p.scenarios).every((s) => s === "NOT_EXECUTED"));
console.log(`JSON_VALID overall_status=${signoff.overall_status} release_status=${signoff.release_status}`);
console.log(`desktop_status=${signoff.platforms.desktop.status} ios_status=${signoff.platforms.ios.status} android_status=${signoff.platforms.android.status}`);
console.log(`all_scenarios_NOT_EXECUTED=${allScenarioNotExecuted}`);
console.log(`is_desktop_only=${signoff.artifact.is_desktop_only}`);

// Artifact hash cross-check against independently extracted QA2 artifact and kit text
const extractDir = "/tmp/diary-g7-docs-qa2-evidence/artifact-extract";
const expected = { "main.js": [367137, "16cf06b4221de3e8ce315e4bb8fe6ff7b7d2c06670d959e0401b633635ee56b6"],
  "manifest.json": [314, "32395b50d6e41a2a1ad3ab3b615b1f41e4f892b05819cf016e25ee079ecac4df"],
  "styles.css": [2507, "7b6e4779619338548ee7a3f2bb07b27080c26316d9421e85a2edf35a0a9298e1"],
  "LICENSE": [1066, "20879a247fcba2954c79a19a8d528d52ede357307ed847e43cdd740b076d7788"] };
let hashOk = true;
for (const [name, [bytes, sha]] of Object.entries(expected)) {
  const p = path.join(extractDir, name);
  if (!fs.existsSync(p)) { console.log(`ARTIFACT_MISSING ${name}`); hashOk = false; continue; }
  const buf = fs.readFileSync(p);
  const actual = crypto.createHash("sha256").update(buf).digest("hex");
  const ok = buf.length === bytes && actual === sha;
  console.log(`artifact ${name} bytes=${buf.length} sha256=${actual} kit_match=${ok}`);
  if (!ok) hashOk = false;
}
const kit = fs.readFileSync(path.join(root, "docs/manual-validation-kit.md"), "utf8");
for (const [name, [bytes, sha]] of Object.entries(expected)) {
  if (!kit.includes(sha) || !kit.includes(bytes.toLocaleString("en-US"))) {
    console.log(`KIT_HASH_TEXT_MISMATCH ${name}`); hashOk = false;
  }
}
console.log(`artifact_hash_crosscheck_ok=${hashOk}`);
process.exit(unresolved === 0 && hashOk ? 0 : 1);
