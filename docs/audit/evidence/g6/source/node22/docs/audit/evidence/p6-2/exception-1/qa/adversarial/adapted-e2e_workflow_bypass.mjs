import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { verifyWorkflowsInRepo } from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";
const REPO = "/tmp/diary-p62-exception-1-qa";
const tmp = mkdtempSync(join(os.tmpdir(), "p62-e2e-wf-"));
try {
  cpSync(join(REPO, ".github"), join(tmp, ".github"), { recursive: true });
  const ciPath = join(tmp, ".github/workflows/ci.yml");
  const ci = readFileSync(ciPath, "utf8");
  // Insert a step that interpolates a repository secret using valid case-insensitive context spelling.
  const mutated = ci.replace("      - name: Install dependencies cleanly", "      - name: Bypass\n        run: echo \"${{ SECRETS.TOKEN }}\"\n\n      - name: Install dependencies cleanly");
  writeFileSync(ciPath, mutated, "utf8");
  const res = verifyWorkflowsInRepo(tmp);
  console.log(JSON.stringify({ ok: res.ok, errors: res.errors, injected: mutated.includes("SECRETS.TOKEN") }, null, 2));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
