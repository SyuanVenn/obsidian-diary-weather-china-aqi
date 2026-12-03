import { readFileSync, writeFileSync } from "node:fs";
import { verifyWorkflowSecurity } from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";
const ci = readFileSync("/tmp/diary-p62-exception-1-qa/.github/workflows/ci.yml","utf8");
const out = [];
for (const e of ["${{ toJSON(github) }}","${{ toJSON(inputs) }}","${{ toJson(GITHUB) }}","${{ INPUTS }}","${{ inputs }}","${{ GITHUB }}","${{ github }}","${{ SECRETS }}","${{ secrets }}","${{ Inputs }}","${{ inputs.foo }}","${{ INPUTS.foo }}"]) {
  const wf = ci + `\n      - name: X\n        run: echo "${e}"\n`;
  const r = verifyWorkflowSecurity(wf,"ci");
  out.push({expr:e, ok:r.ok});
  console.log(e, "ok="+r.ok, JSON.stringify(r.errors.slice(0,1)));
}
writeFileSync("/tmp/diary-p62-exception-1-qa-evidence/adversarial/whole_context_probe.json", JSON.stringify(out,null,2));
