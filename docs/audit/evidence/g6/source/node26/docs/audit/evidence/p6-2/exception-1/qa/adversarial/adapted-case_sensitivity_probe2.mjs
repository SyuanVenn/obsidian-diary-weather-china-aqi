import { readFileSync } from "node:fs";
import { verifyWorkflowSecurity } from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";
const goodCi = readFileSync("/tmp/diary-p62-exception-1-qa/.github/workflows/ci.yml", "utf8");
const cases = [
  ["lower-github-event-run", `\n      - run: echo "\${{ github.event.pull_request.title }}"\n`],
  ["UPPER-GITHUB-EVENT-run", `\n      - run: echo "\${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}"\n`],
  ["Mixed-Github-Event-run", `\n      - run: echo "\${{ Github.Event.Pull_Request.Title }}"\n`],
  ["UPPER-inputs-run", `\n      - run: echo "\${{ INPUTS.foo }}"\n`],
  ["UPPER-head_ref-run", `\n      - run: echo "\${{ GITHUB.HEAD_REF }}"\n`],
  ["UPPER-ref_name-run", `\n      - run: echo "\${{ GITHUB.REF_NAME }}"\n`],
];
for (const [label, add] of cases) {
  const res = verifyWorkflowSecurity(goodCi + add, "ci");
  console.log(`[${res.ok ? "ACCEPTED" : "REJECTED"}] ${label}: ${JSON.stringify(res.errors.slice(0,1))}`);
}
