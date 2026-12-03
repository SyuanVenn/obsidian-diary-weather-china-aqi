import { readFileSync } from "node:fs";
import { verifyWorkflowSecurity } from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";
const goodCi = readFileSync("/tmp/diary-p62-exception-1-qa/.github/workflows/ci.yml", "utf8");
const cases = [
  ["lower-run", `\n      - run: echo "\${{ secrets.TOKEN }}"\n`],
  ["UPPER-run", `\n      - run: echo "\${{ SECRETS.TOKEN }}"\n`],
  ["Mixed-run", `\n      - run: echo "\${{ Secrets.Token }}"\n`],
  ["UPPER-toJSON", `\n      - run: echo "\${{ toJSON(SECRETS) }}"\n`],
  ["UPPER-bracket", `\n      - run: echo "\${{ SECRETS['TOKEN'] }}"\n`],
  ["UPPER-env", `\n      - env:\n          K: \${{ SECRETS.TOKEN }}\n        run: echo ok\n`],
  ["UPPER-bare-if", `\n      - if: SECRETS.DEPLOY == '1'\n        run: echo ok\n`],
  ["UPPER-expr-if", `\n      - if: \${{ SECRETS.DEPLOY == '1' }}\n        run: echo ok\n`],
];
const out = [];
for (const [label, add] of cases) {
  const res = verifyWorkflowSecurity(goodCi + add, "ci");
  out.push({ label, ok: res.ok, rejected: !res.ok, errors: res.errors.slice(0, 1) });
  console.log(`[${res.ok ? "ACCEPTED" : "REJECTED"}] ${label}: ${JSON.stringify(res.errors.slice(0,1))}`);
}
