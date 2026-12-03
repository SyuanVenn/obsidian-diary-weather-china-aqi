import fs from "node:fs";
import path from "node:path";

const root = "/tmp/diary-g7-docs-qa2";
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
let unresolved = 0;
let checked = 0;
const notes = [];

for (const rel of files) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) {
    console.log(`MISSING CHANGED FILE: ${rel}`);
    unresolved++;
    continue;
  }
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
process.exit(unresolved === 0 ? 0 : 1);
