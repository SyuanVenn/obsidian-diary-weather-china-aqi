// Independent targeted adjudication probes for P6.2 attempt3 / rework2.
// Read-only against /tmp/diary-p62-qa3; all fixtures are disposable mkdtemp dirs.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import {
	verifyReleaseDir,
	verifyRepoRelease,
	verifyWorkflowSecurity,
	verifyWorkflowsInRepo,
} from "/tmp/diary-p62-qa3/scripts/verify-release.mjs";

const REPO = "/tmp/diary-p62-qa3";
const VALID_STAGE = "/tmp/diary-p62-qa3-claude-evidence/clean-release-node26";
const out = { ran_at_utc: new Date().toISOString(), node: process.version, results: [] };

function rec(id, detail) {
	out.results.push({ id, ...detail });
	console.log(`[${id}] ${JSON.stringify(detail)}`);
}

function freshStage(name) {
	const tmp = mkdtempSync(join(os.tmpdir(), `p62-targeted-${name}-`));
	const stage = join(tmp, "stage");
	cpSync(VALID_STAGE, stage, { recursive: true });
	return { tmp, stage };
}

// ---- A. Non-regular staged asset handling (Q3-F1 boundary) ----------------
for (const asset of ["LICENSE", "styles.css", "main.js", "manifest.json", "provenance.json", "SHA256SUMS.txt"]) {
	const { tmp, stage } = freshStage(`asset-${asset.replace(/\W/g, "_")}`);
	try {
		rmSync(join(stage, asset), { force: true });
		mkdirSync(join(stage, asset));
		let result;
		try {
			const r = verifyReleaseDir(stage);
			result = { threw: false, ok: r.ok, errors: r.errors.slice(0, 3) };
		} catch (e) {
			result = { threw: true, message: e.message };
		}
		rec(`STAGED-${asset}-IS-DIR`, result);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// ---- A2. CLI fail-closed observation on staged LICENSE-as-directory -------
{
	const { tmp, stage } = freshStage("cli-license-dir");
	try {
		rmSync(join(stage, "LICENSE"), { force: true });
		mkdirSync(join(stage, "LICENSE"));
		const cli = spawnSync("node", [join(REPO, "scripts/verify-release.mjs"), "--root", REPO, "--release-dir", stage, "--json"], {
			cwd: REPO,
			encoding: "utf8",
		});
		rec("CLI-STAGED-LICENSE-DIR", {
			exit: cli.status,
			stderr_first: (cli.stderr || "").split("\n").find((l) => l.trim().length > 0) ?? null,
			stdout_head: (cli.stdout || "").slice(0, 160),
		});
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// ---- A3. Root metadata non-regular assets (repo root) --------------------
for (const asset of ["LICENSE", "styles.css", "manifest.json"]) {
	const tmp = mkdtempSync(join(os.tmpdir(), `p62-targeted-root-${asset.replace(/\W/g, "_")}-`));
	const repo = join(tmp, "repo");
	try {
		cpSync(REPO, repo, {
			recursive: true,
			filter: (src) => {
				const rel = src.slice(REPO.length);
				return !rel.startsWith("/.git/") && rel !== "/.git" && !rel.startsWith("/node_modules/") && !rel.startsWith("/.test-dist/");
			},
		});
		rmSync(join(repo, asset), { force: true });
		mkdirSync(join(repo, asset));
		let result;
		try {
			const r = verifyRepoRelease(repo, { skipBundle: true });
			result = { threw: false, ok: r.ok, errors: r.errors.slice(0, 3) };
		} catch (e) {
			result = { threw: true, message: e.message };
		}
		rec(`ROOT-${asset}-IS-DIR`, result);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// ---- B. Workflow expression matrix (Q3-F4 boundary) ----------------------
const goodCi = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8");
const wfCases = [
	["bare-if-secrets", `${goodCi}\n      - if: secrets.DEPLOY == '1'\n        run: echo ok\n`, true],
	["bare-if-tojson-secrets", `${goodCi}\n      - if: toJSON(secrets) != ''\n        run: echo ok\n`, true],
	["expr-if-tojson-secrets", `${goodCi}\n      - if: \${{ toJSON(secrets) != '' }}\n        run: echo ok\n`, true],
	["mixed-if-literal-tojson-secrets", `${goodCi}\n      - if: \${{ true }} && toJSON(secrets) != ''\n        run: echo ok\n`, false],
	["run-tojson-secrets", `${goodCi}\n      - run: echo "\${{ toJSON(secrets) }}"\n`, true],
	["env-tojson-secrets", `${goodCi.replace("    steps:", "    env:\n      K: \${{ toJSON(secrets) }}\n    steps:")}`, true],
	["prose-secrets-word", `${goodCi}\n      - name: Ensure no secrets leak\n        run: echo "secrets check passed"\n`, false],
	["literal-secrets-word", `${goodCi}\n      - env:\n          LIT: \${{ 'foo''secrets''bar' }}\n        run: echo ok\n`, false],
];
for (const [label, yaml, expectReject] of wfCases) {
	const res = verifyWorkflowSecurity(yaml, "ci");
	rec(`WF-${label}`, { ok: res.ok, rejected: !res.ok, expectReject, errors: res.errors.slice(0, 2) });
}

// ---- C. Actual repo workflows must pass ---------------------------------
{
	const res = verifyWorkflowsInRepo(REPO);
	rec("WF-ACTUAL-REPO", { ok: res.ok, errors: res.errors });
}

writeFileSync(
	"/tmp/diary-p62-qa3-claude-evidence/adversarial/targeted_adjudication.json",
	`${JSON.stringify(out, null, 2)}\n`,
	"utf8",
);
