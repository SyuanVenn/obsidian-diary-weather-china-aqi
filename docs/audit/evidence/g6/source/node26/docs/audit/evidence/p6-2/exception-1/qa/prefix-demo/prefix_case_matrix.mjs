// Independent QA4 case-sensitivity matrix for P62-QA3-B1 on candidate b538cfd.
// Imports the verifier from THIS checkout only. No writes outside disposable temp fixtures.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// (all fs helpers imported above)
import os from "node:os";
import { join } from "node:path";
import {
  verifyWorkflowSecurity,
  verifyWorkflowsInRepo,
} from "/tmp/diary-p62-exception-1-qa-evidence/prefix-demo/repo/scripts/verify-release.mjs";

const REPO = "/tmp/diary-p62-exception-1-qa-evidence/prefix-demo/repo";
const goodCi = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8");
const goodRel = readFileSync(join(REPO, ".github/workflows/release-build.yml"), "utf8");
const PIN = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1";
const INSERT = "      - name: Install dependencies cleanly";

function withStep(stepYaml, base = goodCi) {
  const mutated = base.replace(INSERT, `${stepYaml}\n\n${INSERT}`);
  if (mutated === base) throw new Error("insertion point missing");
  return mutated;
}
function stepRun(expr) {
  return `      - name: Probe\n        run: echo "${expr}"`;
}
function stepEnv(expr) {
  return `      - name: Probe\n        env:\n          K: ${expr}\n        run: echo ok`;
}
function stepWith(expr) {
  return `      - name: Probe\n        uses: ${PIN}\n        with:\n          token: ${expr}`;
}
function stepIf(cond) {
  return `      - name: Probe\n        if: ${cond}\n        run: echo ok`;
}

// expected: true => must be accepted (ok:true); false => must be rejected (ok:false)
const cases = [];
function add(label, kind, yaml, expected) {
  cases.push({ label, kind, yaml, expected });
}

// ---------- MUST REJECT: secrets context, case variants ----------
add("R-secrets-lower-run-control", "ci", withStep(stepRun("${{ secrets.TOKEN }}")), false);
add("R-secrets-UPPER-dot", "ci", withStep(stepRun("${{ SECRETS.TOKEN }}")), false);
add("R-secrets-Mixed-dot", "ci", withStep(stepRun("${{ Secrets.Token }}")), false);
add("R-secrets-weird-case", "ci", withStep(stepRun("${{ sEcReTs.ToKeN }}")), false);
add("R-secrets-UPPER-bare-context", "ci", withStep(stepRun("${{ SECRETS }}")), false);
add("R-secrets-bracket-single-upper", "ci", withStep(stepRun("${{ SECRETS['TOKEN'] }}")), false);
add("R-secrets-bracket-double-upper", "ci", withStep(stepRun("${{ SECRETS[\"TOKEN\"] }}")), false);
add("R-secrets-bracket-mixed", "ci", withStep(stepRun("${{ SeCrEtS['ToKeN'] }}")), false);
add("R-secrets-toJSON-upper", "ci", withStep(stepRun("${{ toJSON(SECRETS) }}")), false);
add("R-secrets-toJson-mixed", "ci", withStep(stepRun("${{ toJson(Secrets) }}")), false);
add("R-secrets-nested-format", "ci", withStep(stepRun("${{ format('{0}', toJSON(SECRETS)) }}")), false);
add("R-secrets-nested-contains", "ci", withStep(stepRun("${{ contains(FORMAT('{0}', toJson(Secrets)), 'x') }}")), false);
add("R-secrets-uppercase-space-dot", "ci", withStep(stepRun("${{ SECRETS . TOKEN }}")), false);
add("R-secrets-upper-env", "ci", withStep(stepEnv("${{ SECRETS.TOKEN }}")), false);
add("R-secrets-mixed-env", "ci", withStep(stepEnv("${{ Secrets.Token }}")), false);
add("R-secrets-upper-with", "ci", withStep(stepWith("${{ SECRETS.TOKEN }}")), false);
add("R-secrets-mixed-with", "ci", withStep(stepWith("${{ Secrets.Token }}")), false);
add("R-secrets-upper-bare-step-if", "ci", withStep(stepIf("SECRETS.DEPLOY == '1'")), false);
add("R-secrets-mixed-bare-step-if", "ci", withStep(stepIf("Secrets.DEPLOY == '1'")), false);
add("R-secrets-upper-braced-step-if", "ci", withStep(stepIf("${{ SECRETS.DEPLOY == '1' }}")), false);
add("R-secrets-mixed-braced-step-if", "ci", withStep(stepIf("${{ Secrets.DEPLOY == '1' }}")), false);
add("R-secrets-upper-bare-job-if", "ci", goodCi.replace("    steps:", "    if: SECRETS.DEPLOY == '1'\n    steps:"), false);
add("R-secrets-mixed-braced-job-if", "ci", goodCi.replace("    steps:", "    if: ${{ Secrets.DEPLOY == '1' }}\n    steps:"), false);
add("R-secrets-upper-in-name-key", "ci", withStep("      - name: Uses ${{ SECRETS.TOKEN }}\n        run: echo ok"), false);

// ---------- MUST REJECT: untrusted github/inputs in run, case variants ----------
add("R-github-event-lower-control", "ci", withStep(stepRun("${{ github.event.pull_request.title }}")), false);
add("R-github-event-UPPER", "ci", withStep(stepRun("${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}")), false);
add("R-github-event-Mixed", "ci", withStep(stepRun("${{ Github.Event.Pull_Request.Title }}")), false);
add("R-github-event-weird", "ci", withStep(stepRun("${{ gItHuB.eVeNt.issue.body }}")), false);
add("R-github-event-bracket-single-upper", "ci", withStep(stepRun("${{ GITHUB['EVENT'] }}")), false);
add("R-github-event-bracket-mixed", "ci", withStep(stepRun("${{ Github['Event']['pull_request']['title'] }}")), false);
add("R-github-event-bracket-double-upper", "ci", withStep(stepRun("${{ GITHUB[\"EVENT\"] }}")), false);
add("R-github-event-toJSON-upper", "ci", withStep(stepRun("${{ toJSON(GITHUB.EVENT) }}")), false);
add("R-github-event-nested-format", "ci", withStep(stepRun("${{ format('{0}', toJSON(Github.Event)) }}")), false);
add("R-github-head-ref-upper", "ci", withStep(stepRun("${{ GITHUB.HEAD_REF }}")), false);
add("R-github-head-ref-mixed", "ci", withStep(stepRun("${{ Github.Head_Ref }}")), false);
add("R-github-head-ref-bracket-upper", "ci", withStep(stepRun("${{ GITHUB['HEAD_REF'] }}")), false);
add("R-github-ref-name-upper", "ci", withStep(stepRun("${{ GITHUB.REF_NAME }}")), false);
add("R-github-ref-name-mixed", "ci", withStep(stepRun("${{ Github.Ref_Name }}")), false);
add("R-github-ref-name-bracket-upper", "ci", withStep(stepRun("${{ GITHUB['REF_NAME'] }}")), false);
add("R-inputs-upper-dot", "ci", withStep(stepRun("${{ INPUTS.expected_sha }}")), false);
add("R-inputs-mixed-dot", "ci", withStep(stepRun("${{ Inputs.Expected_Sha }}")), false);
add("R-inputs-upper-bracket", "ci", withStep(stepRun("${{ INPUTS['expected_sha'] }}")), false);
add("R-inputs-mixed-bracket", "ci", withStep(stepRun("${{ Inputs['Expected_Sha'] }}")), false);
add("R-inputs-upper-spaced-bracket", "ci", withStep(stepRun("${{ INPUTS [ 'expected_sha' ] }}")), false);
add("R-inputs-nested-format", "ci", withStep(stepRun("${{ format('{0}', toJSON(INPUTS.expected_sha)) }}")), false);
add("R-inputs-upper-brace", "ci", withStep(stepRun("${{ toJSON(INPUTS['expected_sha']) }}")), false);

// ---------- MUST REJECT: same guard in release-build.yml kind ----------
add("R-rel-secrets-upper-run", "release-build", withStep(stepRun("${{ SECRETS.TOKEN }}"), goodRel), false);
add("R-rel-github-event-mixed-run", "release-build", withStep(stepRun("${{ Github.Event.Issue.Title }}"), goodRel), false);
add("R-rel-secrets-mixed-braced-if", "release-build", withStep(stepIf("${{ Secrets.DEPLOY == '1' }}"), goodRel), false);

// ---------- MUST ACCEPT: false-positive controls ----------
add("A-prose-run-secrets", "ci", withStep(`      - name: Prose\n        run: echo "no secrets here, SECRETS are never interpolated"`), true);
add("A-prose-name-secrets", "ci", withStep(`      - name: Notes about SECRETS handling\n        run: echo ok`), true);
add("A-quoted-literal-upper", "ci", withStep(stepRun("${{ 'SECRETS' }}")), true);
add("A-quoted-literal-mixed", "ci", withStep(stepRun("${{ 'Secrets.TOKEN' }}")), true);
add("A-quoted-literal-doubled", "ci", withStep(stepRun("${{ 'foo''Secrets''bar' }}")), true);
add("A-quoted-literal-in-format", "ci", withStep(stepRun("${{ format('{0}', 'SECRETS.TOKEN') }}")), true);
// Property names on OTHER contexts. Note: in a run step any github.event.* / inputs.* is
// unconditionally rejected by the pre-existing run-injection guard (UNTRUSTED_RUN_EXPR_RE),
// so the "not the secrets context" controls belong in env/with/if where that run guard does
// not apply but the secrets detector still scans every scalar.
add("A-property-other-context-event-secrets-env", "ci", withStep(stepEnv("${{ github.event.secrets }}")), true);
add("A-property-other-context-event-SECRETS-env", "ci", withStep(stepEnv("${{ github.event.SECRETS }}")), true);
add("A-property-other-context-inputs-secrets-env", "ci", withStep(stepEnv("${{ inputs.secrets }}")), true);
add("A-property-other-context-event-secrets-with", "ci", withStep(stepWith("${{ github.event.secrets }}")), true);
add("A-property-other-context-event-SECRETS-braced-if", "ci", withStep(stepIf("${{ github.event.SECRETS }}")), true);
add("A-property-other-context-event-secrets-bare-if", "ci", withStep(stepIf("github.event.secrets == null")), true);
add("A-property-other-context-inputs-secrets-bare-if", "ci", withStep(stepIf("inputs.secrets == null")), true);
add("A-run-guard-event-secrets-control", "ci", withStep(stepRun("${{ github.event.secrets }}")), false);
add("A-property-other-context-steps-SECRETS", "ci", withStep(stepRun("${{ steps.SECRETS.outputs.value }}")), true);
add("A-property-other-context-env-SECRETS", "ci", withStep(stepRun("${{ env.SECRETS }}")), true);
add("A-property-other-context-vars-secrets", "ci", withStep(stepRun("${{ vars.secrets }}")), true);
add("A-safe-env-github-event-upper", "ci", withStep(stepEnv("${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}")), true);
add("A-safe-env-inputs-mixed", "ci", withStep(stepEnv("${{ Inputs.expected_sha }}")), true);
add("A-safe-env-prose-run", "ci", withStep(`      - name: Safe env\n        env:\n          TITLE: \${{ Github.Event.Pull_Request.Title }}\n        run: node -e "console.log(Boolean(process.env.TITLE))"`), true);
add("A-safe-if-event-name-bare", "ci", withStep(stepIf("github.event_name == 'push'")), true);
add("A-safe-if-event-name-upper-bare", "ci", withStep(stepIf("GITHUB.EVENT_NAME == 'push'")), true);
add("A-safe-if-success", "ci", withStep(stepIf("success()")), true);
add("A-safe-if-braced-event-name", "ci", withStep(stepIf("${{ GITHUB.EVENT_NAME == 'push' }}")), true);
add("A-safe-if-step-property-SECRETS", "ci", withStep(stepIf("steps.SECRETS.outcome == 'success'")), true);
add("A-safe-run-steps-output", "ci", withStep(stepRun("${{ steps.build.outputs.sha }}")), true);
add("A-safe-run-env", "ci", withStep(stepRun("${{ env.PR_TITLE }}")), true);
add("A-safe-run-event-name-upper", "ci", withStep(stepRun("${{ GITHUB.EVENT_NAME }}")), true);
// QA3 formal adjudication: literal text outside replacement tokens is not evaluated as an expression.
add("A-adjudicated-mixed-literal-if", "ci", withStep(stepIf("${{ true }} && toJSON(secrets) != ''")), true);

// ---------- Extra structural-form controls ----------
add("R-secrets-upper-folded-run-scalar", "ci", withStep(`      - name: Folded\n        run: >\n          echo "\${{ SECRETS.TOKEN }}"`), false);
add("R-secrets-upper-literal-block-run", "ci", withStep(`      - name: Literal\n        run: |\n          echo "\${{ SECRETS.TOKEN }}"\n          echo "\${{ GITHUB.REF_NAME }}"`), false);
add("R-secrets-mixed-negated-braced-if", "ci", withStep(stepIf("${{ !Secrets.FOO }}")), false);
add("R-secrets-upper-jobs-env", "ci", goodCi.replace("    steps:", "    env:\n      K: ${{ SECRETS.TOKEN }}\n    steps:"), false);
add("R-secrets-upper-double-quoted-yaml-escape", "ci", withStep(`      - name: Escaped\n        run: "echo \\"\${{ SECRETS.TOKEN }}\\""`), false);
add("A-safe-jobs-env-github-event-upper", "ci", goodCi.replace("    steps:", "    env:\n      TITLE: ${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}\n    steps:"), true);

const results = [];
for (const c of cases) {
  let actual;
  let errors;
  try {
    const res = verifyWorkflowSecurity(c.yaml, c.kind);
    actual = res.ok;
    errors = res.errors;
  } catch (err) {
    actual = "THREW:" + (err && err.message ? err.message : String(err));
    errors = [];
  }
  const pass = actual === c.expected;
  results.push({ label: c.label, kind: c.kind, expectedOk: c.expected, actualOk: actual, pass, errors: (errors || []).slice(0, 3) });
  console.log(`[${pass ? "PASS" : "FAIL"}] ${c.label} expected ok=${c.expected} actual=${actual}`);
  if (!pass && errors && errors.length) console.log("   errors=" + JSON.stringify(errors.slice(0, 4)));
}

// ---------- Shipped workflows actual verification ----------
const shipped = verifyWorkflowsInRepo(REPO);
const shippedPass = shipped.ok === true;
console.log(`[${shippedPass ? "PASS" : "FAIL"}] shipped-workflows verifyWorkflowsInRepo ok=${shipped.ok}`);
results.push({ label: "A-shipped-workflows-ok", kind: "repo", expectedOk: true, actualOk: shipped.ok, pass: shippedPass, errors: shipped.errors });

// ---------- End-to-end YAML mutations on disposable copies ----------
const e2e = [];
const injections = [
  ["SECRETS.TOKEN-run", `      - name: Bypass\n        run: echo "\${{ SECRETS.TOKEN }}"\n\n`],
  ["GITHUB.EVENT.PULL_REQUEST.TITLE-run", `      - name: Bypass\n        run: echo "\${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}"\n\n`],
  ["Secrets-mixed-braced-if", `      - name: Bypass\n        if: \${{ Secrets.DEPLOY == '1' }}\n        run: echo ok\n\n`],
  ["INPUTS.expected_sha-run", `      - name: Bypass\n        run: echo "\${{ INPUTS.expected_sha }}"\n\n`],
  ["SECRETS-bracket-double-run", `      - name: Bypass\n        run: echo "\${{ SECRETS[\"DEPLOY_TOKEN\"] }}"\n\n`],
  ["SECRETS-upper-bare-if", `      - name: Bypass\n        if: SECRETS.DEPLOY == '1'\n        run: echo ok\n\n`],
];
for (const [label, injection] of injections) {
  const tmp = mkdtempSync(join(os.tmpdir(), "p62-qa4-e2e-"));
  try {
    cpSync(join(REPO, ".github"), join(tmp, ".github"), { recursive: true });
    const ciPath = join(tmp, ".github", "workflows", "ci.yml");
    const original = readFileSync(ciPath, "utf8");
    const mutated = original.replace(INSERT, `${injection}${INSERT}`);
    writeFileSync(ciPath, mutated, "utf8");
    const injectedPresent = mutated !== original;
    const res = verifyWorkflowsInRepo(tmp);
    const pass = injectedPresent && res.ok === false;
    e2e.push({ label, injectedPresent, ok: res.ok, pass, errors: res.errors.slice(0, 4) });
    console.log(`[${pass ? "PASS" : "FAIL"}] e2e ${label}: injected=${injectedPresent} ok=${res.ok}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
// Disposable unmutated copy must still pass.
{
  const tmp = mkdtempSync(join(os.tmpdir(), "p62-qa4-e2e-clean-"));
  try {
    cpSync(join(REPO, ".github"), join(tmp, ".github"), { recursive: true });
    const res = verifyWorkflowsInRepo(tmp);
    e2e.push({ label: "clean-copy-ok", injectedPresent: false, ok: res.ok, pass: res.ok === true, errors: res.errors });
    console.log(`[${res.ok === true ? "PASS" : "FAIL"}] e2e clean-copy ok=${res.ok}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const total = results.length + e2e.length;
const passed = results.filter((r) => r.pass).length + e2e.filter((r) => r.pass).length;
const summary = {
  candidate_sha: "b538cfdef004e14542362c472239cf0c9a5cec52",
  checkout: REPO,
  generated_at: new Date().toISOString(),
  workflow_cases_total: results.length,
  workflow_cases_passed: results.filter((r) => r.pass).length,
  e2e_total: e2e.length,
  e2e_passed: e2e.filter((r) => r.pass).length,
  total,
  passed,
  failed: total - passed,
  results,
  e2e,
};
console.log(JSON.stringify({ total, passed, failed: total - passed }));
writeFileSync("/tmp/diary-p62-exception-1-qa-evidence/prefix-demo/prefix_case_matrix_results.json", JSON.stringify(summary, null, 2), "utf8");
process.exitCode = total === passed ? 0 : 1;
