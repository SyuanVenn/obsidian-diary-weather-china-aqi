import { spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { buildCleanRelease } from "/tmp/diary-p62-exception-1-qa/scripts/build-release.mjs";
import {
	sha256Buffer,
	sha256File,
	verifyReleaseDir,
	verifyRepoRelease,
	verifyWorkflowSecurity,
} from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";

const REPO = "/tmp/diary-p62-exception-1-qa";
const RESULTS = [];

function record(id, category, expectation, actual, detail) {
	RESULTS.push({ id, category, expectation, actual, detail });
	console.log(`[${actual}] ${id} (${category}): ${detail}`);
}

function createDisposableGitRepo(parentDir, name = "repo") {
	const repoDir = join(parentDir, name);
	mkdirSync(repoDir, { recursive: true });
	for (const item of [
		".github",
		".gitignore",
		"LICENSE",
		"PRD.md",
		"README.md",
		"esbuild.config.mjs",
		"manifest.json",
		"package-lock.json",
		"package.json",
		"scripts",
		"src",
		"styles.css",
		"test",
		"tsconfig.json",
		"versions.json",
	]) {
		cpSync(join(REPO, item), join(repoDir, item), { recursive: true });
	}
	for (const cmd of [
		["init"],
		["config", "user.email", "qa3@example.com"],
		["config", "user.name", "QA3 Probe"],
		["add", "-A"],
		["commit", "-m", "disposable"],
	]) {
		const r = spawnSync("git", cmd, { cwd: repoDir, encoding: "utf8" });
		if (r.status !== 0) throw new Error(`git ${cmd.join(" ")} failed: ${r.stderr}`);
	}
	const headSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoDir, encoding: "utf8" }).stdout.trim();
	return { repoDir, headSha };
}

function createMinimalValidRepo(dir) {
	mkdirSync(join(dir, "src"), { recursive: true });
	for (const f of ["LICENSE", "manifest.json", "package.json", "package-lock.json", "versions.json", "styles.css", "README.md"]) {
		cpSync(join(REPO, f), join(dir, f));
	}
	cpSync(join(REPO, "src/types.ts"), join(dir, "src/types.ts"));
	cpSync(join(REPO, "main.js"), join(dir, "main.js"));
}

function createValidStage(dir) {
	const assets = {
		"LICENSE": readFileSync(join(REPO, "LICENSE"), "utf8"),
		"main.js": readFileSync(join(REPO, "main.js"), "utf8"),
		"manifest.json": readFileSync(join(REPO, "manifest.json"), "utf8"),
		"styles.css": readFileSync(join(REPO, "styles.css"), "utf8"),
	};
	const artifacts = {};
	const sumLines = [];
	for (const name of Object.keys(assets).sort()) {
		const buf = Buffer.from(assets[name], "utf8");
		writeFileSync(join(dir, name), buf);
		const hash = sha256Buffer(buf);
		artifacts[name] = { sha256: hash, bytes: buf.length };
		sumLines.push(`${hash}  ${name}`);
	}
	writeFileSync(join(dir, "SHA256SUMS.txt"), `${sumLines.join("\n")}\n`, "utf8");
	const prov = {
		schemaVersion: 1,
		attestationType: "local-build-metadata-only",
		cryptographicAttestation: false,
		note: "Build metadata generated from a clean git archive checkout. Not a cryptographic or Sigstore build provenance attestation.",
		generatedAt: "2026-12-03T05:00:00.000Z",
		repository: "SyuanVenn/obsidian-diary-weather-china-aqi",
		source: {
			commitSha: "a".repeat(40),
			treeSha: "b".repeat(40),
			workingTreeClean: true,
			expectedShaVerified: true,
		},
		environment: {
			nodeVersion: process.version,
			npmVersion: "12.2.3",
			platform: process.platform,
			arch: process.arch,
		},
		lockfile: {
			path: "package-lock.json",
			lockfileVersion: 3,
			sha256: sha256File(join(REPO, "package-lock.json")),
		},
		pluginMetadata: {
			id: "diary-weather-china-aqi",
			name: "Diary Weather & China AQI",
			version: "0.1.0",
			minAppVersion: "1.5.0",
			author: "SyuanVenn",
			license: "MIT",
			isDesktopOnly: false,
			provenanceWriter: "diary-weather-china-aqi",
			provenanceWriterVersion: "0.1.0",
		},
		verificationComplete: true,
		skippedSteps: [],
		skips: { tests: false, workflows: false },
		commands: [
			{ command: "npm ci", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "npm run typecheck", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "npm test", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "npm run build", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "verifyRepoRelease", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "verifyWorkflowsInRepo", exitCode: 0, durationMs: 1, status: "PASS" },
		],
		artifacts,
		ci: null,
	};
	writeFileSync(join(dir, "provenance.json"), `${JSON.stringify(prov, null, 2)}\n`, "utf8");
	return { assets, prov };
}

// =========================================================================
// QA3-1 (F1): Nested JSON null/array/primitive/parse-error & non-file entry
// =========================================================================
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa3-f1-"));
	try {
		const repo = join(tmp, "repo");
		createMinimalValidRepo(repo);
		const validRepo = verifyRepoRelease(repo);

		const acceptedRepo = [];
		const uncaughtRepo = [];
		const checkRepoMut = (label, fn) => {
			try {
				const r = fn();
				if (r.ok) acceptedRepo.push(label);
			} catch (e) {
				uncaughtRepo.push(`${label}: ${e.message}`);
			}
		};

		const origLock = readFileSync(join(repo, "package-lock.json"), "utf8");
		const parsedLock = JSON.parse(origLock);
		for (const [label, obj] of [
			["lock-packages-null", { ...parsedLock, packages: null }],
			["lock-packages-array", { ...parsedLock, packages: [] }],
			["lock-root-null", { ...parsedLock, packages: { "": null } }],
			["lock-root-array", { ...parsedLock, packages: { "": [] } }],
			["lock-v2.5", { ...parsedLock, lockfileVersion: 2.5 }],
		]) {
			writeFileSync(join(repo, "package-lock.json"), JSON.stringify(obj), "utf8");
			checkRepoMut(label, () => verifyRepoRelease(repo));
		}
		writeFileSync(join(repo, "package-lock.json"), origLock, "utf8");

		const origPkg = readFileSync(join(repo, "package.json"), "utf8");
		const parsedPkg = JSON.parse(origPkg);
		for (const [label, depVal] of [
			["pkg-deps-null", null],
			["pkg-deps-array", []],
			["pkg-deps-string", "obsidian"],
		]) {
			writeFileSync(join(repo, "package.json"), JSON.stringify({ ...parsedPkg, dependencies: depVal }), "utf8");
			checkRepoMut(label, () => verifyRepoRelease(repo));
		}
		writeFileSync(join(repo, "package.json"), origPkg, "utf8");

		const origVers = readFileSync(join(repo, "versions.json"), "utf8");
		for (const [label, raw] of [
			["versions-empty", "{}"],
			["versions-proto", '{"__proto__":"1.5.0"}'],
			["versions-constructor", '{"constructor":"1.5.0"}'],
		]) {
			writeFileSync(join(repo, "versions.json"), raw, "utf8");
			checkRepoMut(label, () => verifyRepoRelease(repo));
		}
		writeFileSync(join(repo, "versions.json"), origVers, "utf8");

		// Staged provenance nested non-objects + non-regular directory replacement of staged file
		const stage = join(tmp, "stage");
		mkdirSync(stage);
		const { prov } = createValidStage(stage);
		const acceptedStage = [];
		const uncaughtStage = [];
		const checkStageMut = (label, fn) => {
			try {
				const r = fn();
				if (r.ok) acceptedStage.push(label);
			} catch (e) {
				uncaughtStage.push(`${label}: ${e.message}`);
			}
		};

		for (const [label, mut] of [
			["skips-null", { ...prov, skips: null }],
			["skips-array", { ...prov, skips: [] }],
			["skippedSteps-null", { ...prov, skippedSteps: null }],
			["commands-null", { ...prov, commands: null }],
			["commands-entry-null", { ...prov, commands: [null] }],
			["commands-entry-string", { ...prov, commands: ["npm test"] }],
			["source-null", { ...prov, source: null }],
			["env-null", { ...prov, environment: null }],
			["lockfile-null", { ...prov, lockfile: null }],
			["pluginMeta-null", { ...prov, pluginMetadata: null }],
			["artifacts-null", { ...prov, artifacts: null }],
			["artifacts-main-null", { ...prov, artifacts: { ...prov.artifacts, "main.js": null } }],
			["ci-string", { ...prov, ci: "github-actions" }],
		]) {
			writeFileSync(join(stage, "provenance.json"), JSON.stringify(mut), "utf8");
			checkStageMut(label, () => verifyReleaseDir(stage));
		}
		writeFileSync(join(stage, "provenance.json"), JSON.stringify(prov, null, 2));

		// Directory named LICENSE in stage should return ok:false cleanly without uncaught EISDIR
		const stageDirEntry = join(tmp, "stage-dir-entry");
		mkdirSync(stageDirEntry);
		createValidStage(stageDirEntry);
		rmSync(join(stageDirEntry, "LICENSE"));
		mkdirSync(join(stageDirEntry, "LICENSE"));
		checkStageMut("license-is-dir", () => verifyReleaseDir(stageDirEntry));

		const ok = validRepo.ok && acceptedRepo.length === 0 && uncaughtRepo.length === 0 && acceptedStage.length === 0 && uncaughtStage.length === 0;
		record("Q3-F1-NESTED-JSON-AND-NONFILE", "F1-json-types", "FAIL_CLOSED_NO_UNCAUGHT", ok ? "PASS" : "FAIL",
			`validRepo=${validRepo.ok}, acceptedRepo=${JSON.stringify(acceptedRepo)}, uncaughtRepo=${JSON.stringify(uncaughtRepo)}, acceptedStage=${JSON.stringify(acceptedStage)}, uncaughtStage=${JSON.stringify(uncaughtStage)}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// QA3-2 (F2): Command order, duplicates, collisions, strict vs allowIncomplete
// =========================================================================
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa3-f2-"));
	try {
		const dir = join(tmp, "stage");
		mkdirSync(dir);
		const { prov } = createValidStage(dir);

		// Reordered valid commands must PASS
		const reorderedProv = { ...prov, commands: [...prov.commands].reverse() };
		writeFileSync(join(dir, "provenance.json"), JSON.stringify(reorderedProv, null, 2));
		const reorderedOk = verifyReleaseDir(dir).ok;

		// Valid partial with combined verify PASS + npm test SKIPPED must pass allowIncomplete, fail strict
		const partialWithCombined = {
			...prov,
			verificationComplete: false,
			skippedSteps: ["npm test"],
			skips: { tests: true, workflows: false },
			commands: [
				{ command: "npm ci --offline", exitCode: 0, durationMs: 1, status: "PASS" },
				{ command: "npm run typecheck", exitCode: 0, durationMs: 1, status: "PASS" },
				{ command: "npm test", exitCode: null, durationMs: 0, status: "SKIPPED" },
				{ command: "npm run build", exitCode: 0, durationMs: 1, status: "PASS" },
				{ command: "verifyRepoRelease + verifyWorkflowsInRepo", exitCode: 0, durationMs: 1, status: "PASS" },
			],
		};
		writeFileSync(join(dir, "provenance.json"), JSON.stringify(partialWithCombined, null, 2));
		const partialStrictOk = verifyReleaseDir(dir).ok;
		const partialAllowOk = verifyReleaseDir(dir, { allowIncomplete: true }).ok;

		// CLI verify-release.mjs --release-dir on partial stage must fail closed (exit != 0)
		const cliRes = spawnSync("node", [join(REPO, "scripts/verify-release.mjs"), "--root", REPO, "--release-dir", dir], {
			cwd: REPO,
			encoding: "utf8",
		});

		const badCases = [
			["dup-npm-test", false, { ...prov, commands: [...prov.commands, { command: "npm test", exitCode: 0, durationMs: 1, status: "PASS" }] }],
			["dup-npm-ci-same", false, { ...prov, commands: [...prov.commands, { command: "npm ci", exitCode: 0, durationMs: 1, status: "PASS" }] }],
			["combined-plus-verifyRepo", false, {
				...prov,
				commands: [
					...prov.commands.filter((c) => c.command !== "verifyWorkflowsInRepo"),
					{ command: "verifyRepoRelease + verifyWorkflowsInRepo", exitCode: 0, durationMs: 1, status: "PASS" },
				],
			}],
			["combined-skipped", true, {
				...partialWithCombined,
				commands: partialWithCombined.commands.map((c) =>
					c.command === "verifyRepoRelease + verifyWorkflowsInRepo" ? { ...c, status: "SKIPPED", exitCode: null } : c
				),
			}],
			["skippedTests-true-when-PASS", true, { ...prov, skippedTests: true }],
			["skippedTests-false-when-SKIPPED", true, {
				...prov, verificationComplete: false, skippedSteps: ["npm test"], skippedTests: false,
				commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, status: "SKIPPED", exitCode: null } : c),
			}],
			["verificationComplete-missing-when-SKIPPED", true, (() => {
				const c = structuredClone(partialWithCombined);
				delete c.verificationComplete;
				return c;
			})()],
			["skippedSteps-dup", true, {
				...prov, verificationComplete: false, skippedSteps: ["npm test", "npm test"],
				commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, status: "SKIPPED", exitCode: null } : c),
			}],
			["skips-extra-key", false, { ...prov, skips: { tests: false, workflows: false, build: false } }],
			["strict-rejects-skippedTests-even-if-PASS", false, { ...prov, skippedTests: true }],
			["strict-rejects-skips-workflows-even-if-PASS", false, { ...prov, skips: { tests: false, workflows: true } }],
			["exitCode-string-0", false, { ...prov, commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, exitCode: "0" } : c) }],
			["duration-negative", false, { ...prov, commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, durationMs: -0.1 } : c) }],
		];

		const accepted = [];
		for (const [label, allowInc, badProv] of badCases) {
			writeFileSync(join(dir, "provenance.json"), JSON.stringify(badProv, null, 2));
			if (verifyReleaseDir(dir, { allowIncomplete: allowInc }).ok) accepted.push(label);
		}

		const ok = reorderedOk && !partialStrictOk && partialAllowOk && cliRes.status !== 0 && accepted.length === 0;
		record("Q3-F2-COMMANDS-AND-PARTIAL-BOUNDARIES", "F2-commands", "PASS", ok ? "PASS" : "FAIL",
			`reorderedOk=${reorderedOk}, partialStrictOk=${partialStrictOk}, partialAllowOk=${partialAllowOk}, cliPartialExit=${cliRes.status}, accepted=${JSON.stringify(accepted)}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// QA3-3 (F3): Backup non-collision, tampered prior release during build, nested tracked overlap, empty outDir race
// =========================================================================
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa3-f3-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const realNpm = spawnSync("which", ["npm"], { encoding: "utf8" }).stdout.trim();

		// Case A: Prior valid release has styles.css overwritten with user CSS during npm ci (tampered release dir)
		const outTamper = join(tmp, "out-tamper-during-build");
		mkdirSync(outTamper, { recursive: true });
		createValidStage(outTamper);
		const fakeBinA = join(tmp, "bin-a");
		mkdirSync(fakeBinA, { recursive: true });
		writeFileSync(
			join(fakeBinA, "npm"),
			`#!/bin/sh\nif [ "$1" = "ci" ]; then\n  printf "/* user custom css */\\n" > "${outTamper}/styles.css"\nfi\nexec "${realNpm}" "$@"\n`,
			{ mode: 0o755 },
		);
		const resA = spawnSync(
			"node",
			[join(REPO, "scripts/build-release.mjs"), "--repo-dir", repoDir, "--out-dir", outTamper, "--expected-sha", headSha, "--offline", "--skip-tests"],
			{ cwd: repoDir, env: { ...process.env, PATH: `${fakeBinA}:${process.env.PATH}` }, encoding: "utf8" },
		);
		const customCssPreserved = readFileSync(join(outTamper, "styles.css"), "utf8") === "/* user custom css */\n";

		// Case B: Empty existing outDir receives a user file during npm ci -> must abort and preserve user file
		const outEmptyRace = join(tmp, "out-empty-race");
		mkdirSync(outEmptyRace, { recursive: true });
		const emptyRaceFile = join(outEmptyRace, "user.txt");
		const fakeBinB = join(tmp, "bin-b");
		mkdirSync(fakeBinB, { recursive: true });
		writeFileSync(
			join(fakeBinB, "npm"),
			`#!/bin/sh\nif [ "$1" = "ci" ]; then\n  printf "important\\n" > "${emptyRaceFile}"\nfi\nexec "${realNpm}" "$@"\n`,
			{ mode: 0o755 },
		);
		const resB = spawnSync(
			"node",
			[join(REPO, "scripts/build-release.mjs"), "--repo-dir", repoDir, "--out-dir", outEmptyRace, "--expected-sha", headSha, "--offline", "--skip-tests"],
			{ cwd: repoDir, env: { ...process.env, PATH: `${fakeBinB}:${process.env.PATH}` }, encoding: "utf8" },
		);
		const emptyRacePreserved = existsSync(emptyRaceFile) && readFileSync(emptyRaceFile, "utf8") === "important\n";

		// Case C: Pre-existing .diary-release-backup-sentinel directory in parentDir is NOT collided with or deleted!
		const backupParent = join(tmp, "backup-parent");
		const outNormal = join(backupParent, "release");
		mkdirSync(outNormal, { recursive: true });
		createValidStage(outNormal);
		const decoyBackup = join(backupParent, ".diary-release-backup-decoy");
		mkdirSync(decoyBackup, { recursive: true });
		writeFileSync(join(decoyBackup, "keep.txt"), "decoy\n", "utf8");
		const swapRes = buildCleanRelease({ repoDir, outDir: outNormal, expectedSha: headSha, offline: true, skipTests: true });
		const decoyPreserved = existsSync(join(decoyBackup, "keep.txt")) && readFileSync(join(decoyBackup, "keep.txt"), "utf8") === "decoy\n";
		const ownedLeftovers = readdirSync(backupParent).filter((n) => n.startsWith(".diary-release-") && n !== ".diary-release-backup-decoy");

		// Case D: Nested tracked subdirs (.github/workflows, src/core, docs) rejected
		const trackedAccepted = [];
		for (const p of [join(repoDir, "src", "core"), join(repoDir, ".github"), join(repoDir, ".github", "workflows")]) {
			try {
				buildCleanRelease({ repoDir, outDir: p, expectedSha: headSha, offline: true, skipTests: true });
				trackedAccepted.push(p);
			} catch {
				// expected
			}
		}

		const ok = resA.status !== 0 && customCssPreserved && resB.status !== 0 && emptyRacePreserved && swapRes.ok && decoyPreserved && ownedLeftovers.length === 0 && trackedAccepted.length === 0;
		record("Q3-F3-RACE-BACKUP-AND-TRACKED", "F3-outDir-safety", "PASS", ok ? "PASS" : "FAIL",
			`tamperExit=${resA.status}, customCssPreserved=${customCssPreserved}, emptyRaceExit=${resB.status}, emptyRacePreserved=${emptyRacePreserved}, decoyPreserved=${decoyPreserved}, ownedLeftovers=${JSON.stringify(ownedLeftovers)}, trackedAccepted=${JSON.stringify(trackedAccepted)}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// QA3-4 (F4): Complex GH expressions, nested YAML, keys, unclosed, quotes
// =========================================================================
{
	const goodCi = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8");

	const mustReject = [
		["bare-secrets-no-space", `${goodCi}\n      - run: echo "\${{secrets}}"\n`, "ci"],
		["bare-secrets-extra-space", `${goodCi}\n      - run: echo "\${{   secrets   }}"\n`, "ci"],
		["secrets-space-dot", `${goodCi}\n      - run: echo "\${{ secrets . TOKEN }}"\n`, "ci"],
		["nested-func-tojson", `${goodCi}\n      - run: echo "\${{ contains(toJSON(secrets), 'A') }}"\n`, "ci"],
		["unclosed-expr-secrets", `${goodCi}\n      - run: echo "\${{ secrets.TOKEN"\n`, "ci"],
		["escaped-quotes-before-secrets", `${goodCi}\n      - run: echo "\${{ format('''}}''', toJSON(secrets)) }}"\n`, "ci"],
		["nested-matrix-secrets", `${goodCi}\n    strategy:\n      matrix:\n        token: [\${{ secrets.T }}]\n`, "ci"],
		["job-env-secrets", `${goodCi.replace("    steps:", "    env:\n      K: ${{ toJSON(secrets) }}\n    steps:")}`, "ci"],
		["yaml-key-secrets", `${goodCi}\n      - env:\n          "\${{ secrets.K }}": val\n        run: echo ok\n`, "ci"],
		["step-if-bare-secrets", `${goodCi}\n      - if: secrets.DEPLOY == '1'\n        run: echo ok\n`, "ci"],
		["job-if-expr-secrets", `${goodCi.replace("    steps:", "    if: ${{ secrets.RUN == 'true' }}\n    steps:")}`, "ci"],
		["step-if-mixed-expr-and-bare-secrets", `${goodCi}\n      - if: \${{ true }} && toJSON(secrets) != ''\n        run: echo ok\n`, "ci"],
		["run-untrusted-tojson-event", `${goodCi}\n      - run: echo "\${{ toJSON(github.event) }}"\n`, "ci"],
	];

	const mustAllow = [
		["doubled-single-quote-literal", `${goodCi}\n      - env:\n          LIT: \${{ 'foo''secrets''bar' }}\n        run: echo ok\n`, "ci"],
		["closing-braces-in-literal", `${goodCi}\n      - env:\n          LIT: \${{ '}} secrets {{' }}\n        run: echo ok\n`, "ci"],
		["property-named-secrets-on-other-obj", `${goodCi}\n      - env:\n          LIT: \${{ github.event.secrets }}\n        run: echo ok\n`, "ci"],
		["prose-with-secrets-word", `${goodCi}\n      - name: Ensure no secrets leak\n        run: echo "secrets check passed"\n`, "ci"],
	];

	const missed = mustReject.filter(([, y, k]) => verifyWorkflowSecurity(y, k).ok).map(([l]) => l);
	const falsePos = mustAllow.filter(([, y, k]) => !verifyWorkflowSecurity(y, k).ok).map(([l]) => l);

	record("Q3-F4-EXPRESSION-MATRIX", "F4-workflows", "PASS",
		missed.length === 0 && falsePos.length === 0 ? "PASS" : "FAIL",
		`missed=${JSON.stringify(missed)}, falsePos=${JSON.stringify(falsePos)}`);
}

writeFileSync(
	"/tmp/diary-p62-exception-1-qa-evidence/adversarial/qa3_probe_results.json",
	`${JSON.stringify({ ran_at_utc: new Date().toISOString(), node: process.version, results: RESULTS }, null, 2)}\n`,
	"utf8",
);
