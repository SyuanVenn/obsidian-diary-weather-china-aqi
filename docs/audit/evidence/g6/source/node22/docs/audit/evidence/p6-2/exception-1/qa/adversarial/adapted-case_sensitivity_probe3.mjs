import { readFileSync } from "node:fs";
import { verifyWorkflowSecurity } from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";
const goodCi = readFileSync("/tmp/diary-p62-exception-1-qa/.github/workflows/ci.yml", "utf8");
const cases = [
  ["lower-github-event", `\n      - run: echo "\${{ github.event.pull_request.title }}"\n`],
  ["UPPER-context-lower-prop-github-event", `\n      - run: echo "\${{ GITHUB.event.pull_request.title }}"\n`],
  ["Mixed-context-lower-prop", `\n      - run: echo "\${{ Github.event.pull_request.title }}"\n`],
  ["UPPER-inputs-lower-prop", `\n      - run: echo "\${{ INPUTS.expected_sha }}"\n`],
  ["UPPER-secrets-lower-prop", `\n      - run: echo "\${{ SECRETS.token }}"\n`],
];
for (const [label, add] of cases) {
  const res = verifyWorkflowSecurity(goodCi + add, "ci");
  console.log(`[${res.ok ? "ACCEPTED" : "REJECTED"}] ${label}: ${JSON.stringify(res.errors.slice(0,1))}`);
}
