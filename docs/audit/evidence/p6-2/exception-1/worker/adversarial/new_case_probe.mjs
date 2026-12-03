import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { verifyWorkflowSecurity, verifyWorkflowsInRepo } from "/tmp/diary-p62-exception-1/scripts/verify-release.mjs";

const REPO = "/tmp/diary-p62-exception-1";
const goodCi = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8");
const goodRel = readFileSync(join(REPO, ".github/workflows/release-build.yml"), "utf8");
const pinnedCheckout = "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1";

const results = [];
function record(id, expected, res) {
	results.push({ id, expected, actual: res.ok ? "ACCEPTED" : "REJECTED", ok: (expected === "ACCEPT" ? res.ok : !res.ok), errors: res.errors });
}

const mustReject = [
	// secrets: dot / bare / bracket / function / nested function, lower/upper/mixed
	["secret-dot-lower", `${goodCi}\n      - run: echo "\${{ secrets.TOKEN }}"\n`],
	["secret-dot-upper", `${goodCi}\n      - run: echo "\${{ SECRETS.TOKEN }}"\n`],
	["secret-dot-mixed", `${goodCi}\n      - run: echo "\${{ Secrets.Token }}"\n`],
	["secret-bare-upper", `${goodCi}\n      - run: echo "\${{ SECRETS }}"\n`],
	["secret-bare-mixed", `${goodCi}\n      - run: echo "\${{ Secrets }}"\n`],
	["secret-bracket-upper", `${goodCi}\n      - run: echo "\${{ SECRETS['TOKEN'] }}"\n`],
	["secret-bracket-mixed", `${goodCi}\n      - run: echo "\${{ Secrets[\"TOKEN\"] }}"\n`],
	["secret-tojson-upper", `${goodCi}\n      - run: echo "\${{ toJSON(SECRETS) }}"\n`],
	["secret-tojson-mixed", `${goodCi}\n      - run: echo "\${{ toJson(Secrets) }}"\n`],
	["secret-nested-func-upper", `${goodCi}\n      - run: echo "\${{ format('{0}', toJSON(SECRETS)) }}"\n`],
	["secret-nested-func-mixed", `${goodCi}\n      - run: echo "\${{ contains(FORMAT('{0}', toJson(Secrets)), 'x') }}"\n`],
	["secret-env-upper", `${goodCi}\n      - name: Env case\n        env:\n          S: \${{ SECRETS.TOKEN }}\n        run: echo ok\n`],
	["secret-with-mixed", `${goodCi}\n      - name: With case\n        uses: ${pinnedCheckout}\n        with:\n          token: \${{ Secrets.Token }}\n`],
	["secret-job-if-bare-upper", goodCi.replace("    steps:", "    if: SECRETS.DEPLOY == '1'\n    steps:")],
	["secret-job-if-expr-mixed", goodCi.replace("    steps:", "    if: \${{ Secrets.DEPLOY == '1' }}\n    steps:")],
	["secret-step-if-bare-upper", `${goodCi}\n      - name: If bare case\n        if: SECRETS.DEPLOY == '1'\n        run: echo ok\n`],
	["secret-step-if-expr-mixed", `${goodCi}\n      - name: If expr case\n        if: \${{ Secrets.DEPLOY == '1' }}\n        run: echo ok\n`],
	// github / inputs untrusted run interpolation, lower/upper/mixed, dot/bracket/function/nested
	["github-event-dot-lower", `${goodCi}\n      - run: echo "\${{ github.event.issue.title }}"\n`],
	["github-event-dot-upper", `${goodCi}\n      - run: echo "\${{ GITHUB.EVENT.ISSUE.TITLE }}"\n`],
	["github-event-dot-mixed", `${goodCi}\n      - run: echo "\${{ Github.Event.Issue.Title }}"\n`],
	["github-event-bracket-lower", `${goodCi}\n      - run: echo "\${{ github['event']['issue']['title'] }}"\n`],
	["github-event-bracket-upper", `${goodCi}\n      - run: echo "\${{ GITHUB['EVENT'] }}"\n`],
	["github-tojson-upper", `${goodCi}\n      - run: echo "\${{ toJSON(GITHUB.EVENT) }}"\n`],
	["github-nested-func-mixed", `${goodCi}\n      - run: echo "\${{ format('{0}', toJSON(Github.Event)) }}"\n`],
	["github-head-ref-upper", `${goodCi}\n      - run: echo "\${{ GITHUB.HEAD_REF }}"\n`],
	["github-ref-name-mixed", `${goodCi}\n      - run: echo "\${{ Github.Ref_Name }}"\n`],
	["inputs-dot-lower", `${goodCi}\n      - run: echo "\${{ inputs.expected_sha }}"\n`],
	["inputs-dot-upper", `${goodCi}\n      - run: echo "\${{ INPUTS.expected_sha }}"\n`],
	["inputs-bracket-mixed", `${goodCi}\n      - run: echo "\${{ Inputs['expected_sha'] }}"\n`],
	["inputs-nested-func-upper", `${goodCi}\n      - run: echo "\${{ format('{0}', toJSON(INPUTS.foo)) }}"\n`],
];
for (const [id, wf] of mustReject) {
	record(id, "REJECT", verifyWorkflowSecurity(wf, "ci"));
}

const mustAllow = [
	["safe-env-upper-contexts", `${goodCi}\n      - name: Safe env case\n        env:\n          PR_TITLE: \${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}\n          INPUT_VALUE: \${{ Inputs.expected_sha }}\n        run: node -e "console.log(Boolean(process.env.PR_TITLE))"\n`],
	["quoted-literal-lower", `${goodCi}\n      - env:\n          LIT: \${{ 'secrets' }}\n        run: echo ok\n`],
	["quoted-literal-upper", `${goodCi}\n      - env:\n          LIT: \${{ 'SECRETS' }}\n        run: echo ok\n`],
	["doubled-quote-literal", `${goodCi}\n      - env:\n          LIT: \${{ 'foo''Secrets''bar' }}\n        run: echo ok\n`],
	["property-named-secrets", `${goodCi}\n      - env:\n          LIT: \${{ github.event.secrets }}\n        run: echo ok\n`],
	["prose-uppercase-word", `${goodCi}\n      - name: Ensure no SECRETS leak\n        run: echo "SECRETS check passed"\n`],
];
for (const [id, wf] of mustAllow) {
	record(id, "ACCEPT", verifyWorkflowSecurity(wf, "ci"));
}

// Shipped workflows must verify clean, end-to-end.
record("shipped-ci", "ACCEPT", verifyWorkflowSecurity(goodCi, "ci"));
record("shipped-release-build", "ACCEPT", verifyWorkflowSecurity(goodRel, "release-build"));
record("shipped-repo", "ACCEPT", verifyWorkflowsInRepo(REPO));

// Real YAML end-to-end case variants must be rejected.
const tmp = mkdtempSync(join(os.tmpdir(), "p62-exc1-e2e-"));
try {
	cpSync(join(REPO, ".github"), join(tmp, ".github"), { recursive: true });
	const ciPath = join(tmp, ".github/workflows/ci.yml");
	const original = readFileSync(ciPath, "utf8");
	const injections = [
		["e2e-secret-upper", `      - name: Bypass\n        run: echo "\${{ SECRETS.TOKEN }}"\n\n`],
		["e2e-secret-mixed-if", `      - name: Bypass\n        if: \${{ Secrets.DEPLOY == '1' }}\n        run: echo ok\n\n`],
		["e2e-github-upper", `      - name: Bypass\n        run: echo "\${{ GITHUB.EVENT.PULL_REQUEST.TITLE }}"\n\n`],
		["e2e-inputs-upper", `      - name: Bypass\n        run: echo "\${{ INPUTS.expected_sha }}"\n\n`],
	];
	for (const [id, injection] of injections) {
		const mutated = original.replace("      - name: Install dependencies cleanly", `${injection}      - name: Install dependencies cleanly`);
		writeFileSync(ciPath, mutated, "utf8");
		record(id, "REJECT", verifyWorkflowsInRepo(tmp));
	}
} finally {
	rmSync(tmp, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ ran_at_utc: new Date().toISOString(), node: process.version, total: results.length, failed: failed.length, failed_ids: failed.map((f) => f.id) }, null, 2));
for (const r of results) {
	console.log(`[${r.ok ? "OK" : "FAIL"}] ${r.id}: expected=${r.expected} actual=${r.actual}`);
}
writeFileSync(
	"/tmp/diary-p62-exception-1-evidence/adversarial/new_case_probe_results.json",
	`${JSON.stringify({ ran_at_utc: new Date().toISOString(), node: process.version, results }, null, 2)}\n`,
	"utf8",
);
process.exitCode = failed.length === 0 ? 0 : 1;
