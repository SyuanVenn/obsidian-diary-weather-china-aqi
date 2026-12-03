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
		["config", "user.email", "qa2@example.com"],
		["config", "user.name", "QA2 Probe"],
		["add", "-A"],
		["commit", "-m", "disposable"],
	]) {
		const r = spawnSync("git", cmd, { cwd: repoDir, encoding: "utf8" });
		if (r.status !== 0) throw new Error(`git ${cmd.join(" ")} failed: ${r.stderr}`);
	}
	const headSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoDir, encoding: "utf8" }).stdout.trim();
	return { repoDir, headSha };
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
		generatedAt: "2026-12-03T04:00:00.000Z",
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

function restageAssets(dir, prov) {
	const artifacts = {};
	const sumLines = [];
	for (const name of ["LICENSE", "main.js", "manifest.json", "styles.css"]) {
		const buf = readFileSync(join(dir, name));
		const hash = sha256Buffer(buf);
		artifacts[name] = { sha256: hash, bytes: buf.length };
		sumLines.push(`${hash}  ${name}`);
	}
	writeFileSync(join(dir, "SHA256SUMS.txt"), `${sumLines.join("\n")}\n`, "utf8");
	writeFileSync(join(dir, "provenance.json"), `${JSON.stringify({ ...prov, artifacts }, null, 2)}\n`, "utf8");
}

// =========================================================================
// B1 New Probes
// =========================================================================

// N1A: Canonical repoDir + disposable worktree gitfile
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n1a-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const wtDir = join(tmp, "wt");
		const wtRes = spawnSync("git", ["worktree", "add", "--detach", wtDir, "HEAD"], { cwd: repoDir, encoding: "utf8" });
		if (wtRes.status !== 0) throw new Error(`worktree add failed: ${wtRes.stderr}`);

		const fileRepo = join(tmp, "afile.txt");
		writeFileSync(fileRepo, "x", "utf8");
		const linkRepo = join(tmp, "link-repo");
		symlinkSync(repoDir, linkRepo);

		const badRepos = [
			["empty", ""],
			["nonexistent", join(tmp, "missing")],
			["file", fileRepo],
			["symlink", linkRepo],
			["subdir-src", join(repoDir, "src")],
		];
		const acceptedBad = [];
		for (const [label, r] of badRepos) {
			try {
				buildCleanRelease({ repoDir: r, outDir: join(tmp, "out"), expectedSha: headSha, offline: true, skipTests: true });
				acceptedBad.push(label);
			} catch {
				// expected
			}
		}

		// Worktree .git file target must be rejected; valid outDir on worktree must succeed
		let wtDotGitRejected = false;
		try {
			buildCleanRelease({ repoDir: wtDir, outDir: join(wtDir, ".git"), expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			wtDotGitRejected = true;
		}
		const wtDotGitIntact = lstatSync(join(wtDir, ".git")).isFile();
		const wtOut = join(tmp, "wt-out");
		const wtBuild = buildCleanRelease({ repoDir: wtDir, outDir: wtOut, expectedSha: headSha, offline: true, skipTests: true });
		const ok = acceptedBad.length === 0 && wtDotGitRejected && wtDotGitIntact && wtBuild.ok && wtBuild.provenance.source.commitSha === headSha;
		record("N1A-REPODIR-WORKTREE", "B1-outDir-safety", "PASS", ok ? "PASS" : "FAIL",
			`acceptedBad=${JSON.stringify(acceptedBad)}, wtDotGitRejected=${wtDotGitRejected}, wtDotGitIntact=${wtDotGitIntact}, wtBuildOk=${wtBuild.ok}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// N1B: Canonical aliases, relative paths, symlink ancestor, CLI flag-like args, default outDir user files
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n1b-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const userDir = join(tmp, "user-vault");
		mkdirSync(userDir, { recursive: true });
		writeFileSync(join(userDir, "note.md"), "user\n", "utf8");

		const realParent = join(tmp, "real-parent");
		mkdirSync(realParent, { recursive: true });
		writeFileSync(join(realParent, "keep.txt"), "keep", "utf8");
		const symParent = join(tmp, "sym-parent");
		symlinkSync(realParent, symParent);

		// Put non-release user file in default release/ dir (ignored by gitignore, check default outDir guard)
		const defaultRel = join(repoDir, "release");
		mkdirSync(defaultRel, { recursive: true });
		writeFileSync(join(defaultRel, "private.txt"), "secret\n", "utf8");
		let defaultRejected = false;
		try {
			buildCleanRelease({ repoDir, expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			defaultRejected = true;
		}
		const privateIntact = existsSync(join(defaultRel, "private.txt"));
		rmSync(defaultRel, { recursive: true, force: true });

		const badApiOuts = [
			["alias-src", join(repoDir, "release", "..", "src")],
			["alias-dot-src", join(repoDir, "src", ".")],
			["alias-user-vault", join(tmp, "nonexistent", "..", "user-vault")],
			["deep-sym-ancestor", join(symParent, "a", "b", "out")],
		];
		const acceptedApi = [];
		for (const [label, o] of badApiOuts) {
			try {
				buildCleanRelease({ repoDir, outDir: o, expectedSha: headSha, offline: true, skipTests: true });
				acceptedApi.push(label);
			} catch {
				// expected
			}
		}

		// Relative CLI & flag-like CLI args (verify npm is NEVER invoked before guard rejects!)
		const cliBadArgv = [
			["--repo-dir", repoDir, "--out-dir", "-f", "--expected-sha", headSha],
			["--repo-dir", repoDir, "--out-dir", "--skip-tests", "--expected-sha", headSha],
			["--repo-dir", repoDir, "--out-dir=./out", "--expected-sha", headSha],
			["--repo-dir", repoDir, "--out-dir", ".", "--expected-sha", headSha],
			["--repo-dir", repoDir, "--out-dir", "..", "--expected-sha", headSha],
			["--repo-dir", repoDir, "--out-dir", "./src", "--expected-sha", headSha],
			["--repo-dir", repoDir, "--expected-sha", "--offline"],
			["--repo-dir", "--out-dir", join(tmp, "ok-out")],
			["--repo-dir", repoDir, "--unknown-flag"],
		];
		const cliAccepted = [];
		for (const argv of cliBadArgv) {
			const r = spawnSync("node", [join(REPO, "scripts/build-release.mjs"), ...argv], { cwd: repoDir, encoding: "utf8" });
			if (r.status === 0) cliAccepted.push(argv.join(" "));
		}

		const deepNotCreated = !existsSync(join(realParent, "a"));
		const userIntact = existsSync(join(userDir, "note.md"));
		const ok = defaultRejected && privateIntact && acceptedApi.length === 0 && cliAccepted.length === 0 && deepNotCreated && userIntact;
		record("N1B-ALIASES-CLI-DEFAULT", "B1-outDir-safety", "PASS", ok ? "PASS" : "FAIL",
			`defaultRejected=${defaultRejected}, privateIntact=${privateIntact}, acceptedApi=${JSON.stringify(acceptedApi)}, cliAccepted=${JSON.stringify(cliAccepted)}, deepNotCreated=${deepNotCreated}, userIntact=${userIntact}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// N1C: Pre-build guard executes BEFORE npm ci + prior symlinked release rejected + backup cleanup + fault injection
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n1c-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		// Prior release tampered with symlinked asset
		const symRelease = join(tmp, "sym-release");
		mkdirSync(symRelease, { recursive: true });
		createValidStage(symRelease);
		const extMain = join(tmp, "ext-main.js");
		cpSync(join(symRelease, "main.js"), extMain);
		rmSync(join(symRelease, "main.js"));
		symlinkSync(extMain, join(symRelease, "main.js"));
		let symReleaseRejected = false;
		try {
			buildCleanRelease({ repoDir, outDir: symRelease, expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			symReleaseRejected = true;
		}
		const extMainIntact = existsSync(extMain);

		// Read-only parent fault injection preserves prior valid release
		const roParent = join(tmp, "ro-parent");
		const roOut = join(roParent, "release");
		mkdirSync(roOut, { recursive: true });
		createValidStage(roOut);
		chmodSync(roParent, 0o555);
		let roThrew = false;
		try {
			buildCleanRelease({ repoDir, outDir: roOut, expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			roThrew = true;
		} finally {
			chmodSync(roParent, 0o755);
		}
		const roPreserved = verifyReleaseDir(roOut).ok;

		// Valid replacement leaves zero leftover .diary-release-* temp dirs
		const swapParent = join(tmp, "swap-parent");
		const swapOut = join(swapParent, "release");
		mkdirSync(swapOut, { recursive: true });
		createValidStage(swapOut);
		const swapRes = buildCleanRelease({ repoDir, outDir: swapOut, expectedSha: headSha, offline: true, skipTests: true });
		const leftovers = readdirSync(swapParent).filter((n) => n.startsWith(".diary-release-"));

		const ok = symReleaseRejected && extMainIntact && roThrew && roPreserved && swapRes.ok && leftovers.length === 0;
		record("N1C-SYMLINK-PRIOR-AND-CLEANUP", "B1-outDir-safety", "PASS", ok ? "PASS" : "FAIL",
			`symReleaseRejected=${symReleaseRejected}, extMainIntact=${extMainIntact}, roThrew=${roThrew}, roPreserved=${roPreserved}, leftovers=${JSON.stringify(leftovers)}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// N1D: Concurrent modification (TOCTOU) during build: user file created in outDir while build runs
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n1d-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const outDir = join(tmp, "race-out");
		const raceFile = join(outDir, "user-created-during-build.txt");

		// Create a fake npm wrapper in tmp/bin that delegates to real npm AND writes raceFile during `npm ci`
		const realNpm = spawnSync("which", ["npm"], { encoding: "utf8" }).stdout.trim();
		const fakeBin = join(tmp, "bin");
		mkdirSync(fakeBin, { recursive: true });
		writeFileSync(
			join(fakeBin, "npm"),
			`#!/bin/sh\nif [ "$1" = "ci" ]; then\n  mkdir -p "${outDir}"\n  printf "do-not-delete\\n" > "${raceFile}"\nfi\nexec "${realNpm}" "$@"\n`,
			{ mode: 0o755 },
		);

		const res = spawnSync(
			"node",
			[join(REPO, "scripts/build-release.mjs"), "--repo-dir", repoDir, "--out-dir", outDir, "--expected-sha", headSha, "--offline", "--skip-tests"],
			{ cwd: repoDir, env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH}` }, encoding: "utf8" },
		);
		const raceFilePreserved = existsSync(raceFile);
		record("N1D-TOCTOU-OUTDIR-RACE", "B1-outDir-race", "PRESERVE_CONCURRENT_USER_FILE",
			res.status !== 0 && raceFilePreserved ? "PASS" : "FAIL",
			`exit=${res.status}, raceFilePreserved=${raceFilePreserved} (stageAndVerifyReleaseDir did not revalidate outDir before backup+rmSync)`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// B2 New Probes
// =========================================================================

// N2A: Individual skip flags (--skip-tests only, --skip-workflows only)
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n2a-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const outT = join(tmp, "skip-tests");
		const rT = buildCleanRelease({ repoDir, outDir: outT, expectedSha: headSha, offline: true, skipTests: true });
		const tCmdT = rT.provenance.commands.find((c) => c.command === "npm test");
		const wCmdT = rT.provenance.commands.find((c) => c.command === "verifyWorkflowsInRepo");

		const outW = join(tmp, "skip-wf");
		const rW = buildCleanRelease({ repoDir, outDir: outW, expectedSha: headSha, offline: true, skipWorkflows: true });
		const tCmdW = rW.provenance.commands.find((c) => c.command === "npm test");
		const wCmdW = rW.provenance.commands.find((c) => c.command === "verifyWorkflowsInRepo");

		const ok =
			rT.provenance.verificationComplete === false &&
			JSON.stringify(rT.provenance.skippedSteps) === JSON.stringify(["npm test"]) &&
			tCmdT?.status === "SKIPPED" && tCmdT?.exitCode === null &&
			wCmdT?.status === "PASS" && wCmdT?.exitCode === 0 &&
			verifyReleaseDir(outT).ok === false &&
			verifyReleaseDir(outT, { allowIncomplete: true }).ok === true &&
			rW.provenance.verificationComplete === false &&
			JSON.stringify(rW.provenance.skippedSteps) === JSON.stringify(["verifyWorkflowsInRepo"]) &&
			wCmdW?.status === "SKIPPED" && wCmdW?.exitCode === null &&
			tCmdW?.status === "PASS" && tCmdW?.exitCode === 0 &&
			verifyReleaseDir(outW).ok === false &&
			verifyReleaseDir(outW, { allowIncomplete: true }).ok === true;

		record("N2A-INDIVIDUAL-SKIPS", "B2-skips", "PASS", ok ? "PASS" : "FAIL",
			`skipTestsStrict=${verifyReleaseDir(outT).ok}, skipTestsAllow=${verifyReleaseDir(outT, { allowIncomplete: true }).ok}, skipWfStrict=${verifyReleaseDir(outW).ok}, skipWfAllow=${verifyReleaseDir(outW, { allowIncomplete: true }).ok}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// N2B: Conflicting / forged commands & inconsistent skip metadata under strict & allowIncomplete
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n2b-"));
	try {
		const dir = join(tmp, "stage");
		mkdirSync(dir);
		const { prov } = createValidStage(dir);

		const cases = [
			["skipped-exitcode-0", true, {
				...prov, verificationComplete: false, skippedSteps: ["npm test"],
				commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, status: "SKIPPED", exitCode: 0 } : c),
			}],
			["skipped-without-skippedSteps", true, {
				...prov, verificationComplete: false, skippedSteps: [],
				commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, status: "SKIPPED", exitCode: null } : c),
			}],
			["skipped-with-verificationComplete-true", true, {
				...prov, verificationComplete: true, skippedSteps: ["npm test"],
				commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, status: "SKIPPED", exitCode: null } : c),
			}],
			["skip-flag-claims-skipped-while-cmd-PASS", true, {
				...prov, verificationComplete: false, skippedSteps: ["npm test"], skips: { tests: true, workflows: false },
			}],
			["forged-unknown-command-PASS", false, {
				...prov, commands: [...prov.commands, { command: "forged-unknown-check", exitCode: 0, durationMs: 1, status: "PASS" }],
			}],
			["conflicting-duplicate-npm-ci", false, {
				...prov, commands: [...prov.commands, { command: "npm ci --offline", exitCode: 0, durationMs: 1, status: "PASS" }],
			}],
			["conflicting-combined-and-skipped-wf", true, {
				...prov, verificationComplete: false, skippedSteps: ["verifyWorkflowsInRepo"],
				commands: [
					{ command: "npm ci", exitCode: 0, durationMs: 1, status: "PASS" },
					{ command: "npm run typecheck", exitCode: 0, durationMs: 1, status: "PASS" },
					{ command: "npm test", exitCode: 0, durationMs: 1, status: "PASS" },
					{ command: "npm run build", exitCode: 0, durationMs: 1, status: "PASS" },
					{ command: "verifyRepoRelease + verifyWorkflowsInRepo", exitCode: 0, durationMs: 1, status: "PASS" },
					{ command: "verifyWorkflowsInRepo", exitCode: null, durationMs: 0, status: "SKIPPED" },
				],
			}],
		];

		const accepted = [];
		for (const [label, allowInc, badProv] of cases) {
			writeFileSync(join(dir, "provenance.json"), JSON.stringify(badProv, null, 2));
			if (verifyReleaseDir(dir, { allowIncomplete: allowInc }).ok) {
				accepted.push(label);
			}
		}
		record("N2B-COMMANDS-AND-PARTIAL-CONSISTENCY", "B2-B3-commands", "REJECT_ALL_INCONSISTENT_OR_FORGED",
			accepted.length === 0 ? "PASS" : "FAIL",
			`Accepted inconsistent/forged command cases (${accepted.length}/${cases.length}): ${accepted.join(", ")}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// B3 New Probes: null JSON, nested types, arrays, NaN-like, metadata/assets
// =========================================================================

// N3A: JSON `null` / primitive / array bypasses on provenance.json & manifest.json
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n3a-"));
	try {
		const dir = join(tmp, "stage");
		mkdirSync(dir);
		const { prov } = createValidStage(dir);

		const accepted = [];
		for (const [label, raw] of [
			["prov-null", "null\n"],
			["prov-array", "[]\n"],
			["prov-string", '"ok"\n'],
			["prov-number", "1\n"],
		]) {
			writeFileSync(join(dir, "provenance.json"), raw, "utf8");
			if (verifyReleaseDir(dir).ok) accepted.push(label);
		}
		writeFileSync(join(dir, "provenance.json"), JSON.stringify(prov, null, 2));

		writeFileSync(join(dir, "manifest.json"), "null\n", "utf8");
		restageAssets(dir, prov);
		if (verifyReleaseDir(dir).ok) accepted.push("staged-manifest-null");

		// Also test verifyRepoRelease when manifest.json / package.json is `null`
		const repo = join(tmp, "repo");
		mkdirSync(join(repo, "src"), { recursive: true });
		for (const f of ["LICENSE", "manifest.json", "package.json", "package-lock.json", "versions.json", "styles.css", "README.md"]) {
			cpSync(join(REPO, f), join(repo, f));
		}
		cpSync(join(REPO, "src/types.ts"), join(repo, "src/types.ts"));
		cpSync(join(REPO, "main.js"), join(repo, "main.js"));
		writeFileSync(join(repo, "manifest.json"), "null\n", "utf8");
		if (verifyRepoRelease(repo).ok) accepted.push("repo-manifest-null");
		cpSync(join(REPO, "manifest.json"), join(repo, "manifest.json"));
		writeFileSync(join(repo, "package.json"), "null\n", "utf8");
		if (verifyRepoRelease(repo).ok) accepted.push("repo-package-null");

		record("N3A-NULL-JSON-BYPASS", "B3-schema", "REJECT_NULL_OR_NONOBJECT_JSON",
			accepted.length === 0 ? "PASS" : "FAIL",
			`Accepted null/non-object JSON cases (${accepted.length}): ${accepted.join(", ")}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// N3B: Nested types, arrays, deleted required records, NaN-like values, license/bundle tampering
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa2-n3b-"));
	try {
		const dir = join(tmp, "stage");
		mkdirSync(dir);
		const { prov } = createValidStage(dir);

		const badProvs = [
			["source-array", { ...prov, source: [] }],
			["env-array", { ...prov, environment: [] }],
			["lockfile-array", { ...prov, lockfile: [] }],
			["lockfile-v1", { ...prov, lockfile: { ...prov.lockfile, lockfileVersion: 1 } }],
			["lockfile-str", { ...prov, lockfile: { ...prov.lockfile, lockfileVersion: "3" } }],
			["pluginMeta-array", { ...prov, pluginMetadata: [] }],
			["artifacts-array", { ...prov, artifacts: [] }],
			["commands-empty", { ...prov, commands: [] }],
			["ci-array", { ...prov, ci: [] }],
			["cmd-neg-duration", { ...prov, commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, durationMs: -1 } : c) }],
			["cmd-pass-null-exit", { ...prov, commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, exitCode: null } : c) }],
			["cmd-fail-exit0", { ...prov, commands: prov.commands.map((c) => c.command === "npm test" ? { ...c, status: "FAIL" } : c) }],
			["missing-npm-ci", { ...prov, commands: prov.commands.filter((c) => c.command !== "npm ci") }],
			["missing-typecheck", { ...prov, commands: prov.commands.filter((c) => c.command !== "npm run typecheck") }],
			["missing-build", { ...prov, commands: prov.commands.filter((c) => c.command !== "npm run build") }],
			["missing-repoVerify", { ...prov, commands: prov.commands.filter((c) => c.command !== "verifyRepoRelease") }],
			["bytes-zero", { ...prov, artifacts: { ...prov.artifacts, "main.js": { ...prov.artifacts["main.js"], bytes: 0 } } }],
			["bytes-float", { ...prov, artifacts: { ...prov.artifacts, "main.js": { ...prov.artifacts["main.js"], bytes: 1.5 } } }],
			["bytes-null", { ...prov, artifacts: { ...prov.artifacts, "main.js": { ...prov.artifacts["main.js"], bytes: null } } }],
			["bad-date", { ...prov, generatedAt: "not-a-date" }],
			["bad-repo", { ...prov, repository: "other/repo" }],
			["raw-host-path", { ...prov, note: "/tmp/leak" }],
		];

		const accepted = [];
		for (const [label, mutated] of badProvs) {
			writeFileSync(join(dir, "provenance.json"), JSON.stringify(mutated, null, 2));
			if (verifyReleaseDir(dir).ok) accepted.push(label);
		}
		writeFileSync(join(dir, "provenance.json"), JSON.stringify(prov, null, 2));

		// Asset tampering with recomputed hashes
		writeFileSync(join(dir, "LICENSE"), readFileSync(join(REPO, "LICENSE"), "utf8").replace("SyuanVenn", "WrongAuthor"), "utf8");
		restageAssets(dir, prov);
		if (verifyReleaseDir(dir).ok) accepted.push("wrong-license-holder");

		cpSync(join(REPO, "LICENSE"), join(dir, "LICENSE"));
		writeFileSync(join(dir, "main.js"), `${readFileSync(join(REPO, "main.js"), "utf8")}\nconst x = require("node:fs");\n`, "utf8");
		restageAssets(dir, prov);
		if (verifyReleaseDir(dir).ok) accepted.push("staged-bundle-node-fs");

		// Canonical approved MIT must NOT false-positive
		cpSync(join(REPO, "main.js"), join(dir, "main.js"));
		restageAssets(dir, prov);
		const validOk = verifyReleaseDir(dir).ok;

		record("N3B-DEEP-SCHEMA-AND-ASSETS", "B3-schema-assets", "PASS",
			accepted.length === 0 && validOk ? "PASS" : "FAIL",
			`accepted=${JSON.stringify(accepted)}, canonicalValidOk=${validOk}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// B4 New Probes: triggers, secrets, untrusted run, YAML merge/anchors/perms
// =========================================================================
{
	const goodCi = readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8");
	const goodRel = readFileSync(join(REPO, ".github/workflows/release-build.yml"), "utf8");
	const replaceCiOn = (val) =>
		goodCi.replace(/on:\n  push:\n    branches:\n      - main\n  pull_request:\n  workflow_dispatch:/, val);
	const replaceRelOn = (val) =>
		goodRel.replace(/on:\n  workflow_dispatch:[\s\S]*?(?=\npermissions:)/, val);

	const mustPass = [
		["ci-scalar-push", replaceCiOn("on: push"), "ci"],
		["ci-array-allowed", replaceCiOn("on: [push, pull_request]"), "ci"],
		["rel-array-wd", replaceRelOn("on: [workflow_dispatch]"), "release-build"],
		["ci-safe-env", `${goodCi}\n      - env:\n          T: \${{ github.event.pull_request.title }}\n        run: node -e "console.log(process.env.T)"\n`, "ci"],
	];
	const mustFail = [
		["ci-on-empty-arr", replaceCiOn("on: []"), "ci"],
		["ci-on-null", replaceCiOn("on: null"), "ci"],
		["ci-on-mapping-pr-target", replaceCiOn("on:\n  pull_request_target:"), "ci"],
		["rel-on-push", replaceRelOn("on: push"), "release-build"],
		["ci-missing-top-perms", goodCi.replace("permissions:\n  contents: read\n", ""), "ci"],
		["ci-missing-job-perms", goodCi.replace("    permissions:\n      contents: read\n", ""), "ci"],
		["ci-alias-write-perms", goodCi.replace("    permissions:\n      contents: read", "    permissions: *elev\nx-e: &elev\n  contents: write"), "ci"],
		["rel-extra-perm", goodRel.replace("attestations: write", "attestations: write\n      packages: write"), "release-build"],
		["rel-missing-attest", goodRel.replace(/      - name: Generate build provenance attestation[\s\S]*?(?=      - name: Upload)/, ""), "release-build"],
		["ci-with-attest", `${goodCi}\n      - uses: actions/attest@1e69f48acb82d1966a394da916b4c1698aa569d6\n`, "ci"],
		["ci-run-inputs", `${goodCi}\n      - run: echo "\${{ inputs.foo }}"\n`, "ci"],
		["ci-run-github-bracket-event", `${goodCi}\n      - run: echo "\${{ github['event']['issue']['title'] }}"\n`, "ci"],
		["ci-run-multiline-event", `${goodCi}\n      - run: |\n          echo "\${{\n            github.event.comment.body\n          }}"\n`, "ci"],
		["ci-run-ref-name", `${goodCi}\n      - run: echo "\${{ github.ref_name }}"\n`, "ci"],
		["ci-tojson-secrets", `${goodCi}\n      - run: echo "\${{ toJSON(secrets) }}"\n`, "ci"],
	];

	const badPass = mustPass.filter(([, y, k]) => !verifyWorkflowSecurity(y, k).ok).map(([l]) => l);
	const badFail = mustFail.filter(([, y, k]) => verifyWorkflowSecurity(y, k).ok).map(([l]) => l);
	record("N4-WORKFLOW-SECURITY-BOUNDARIES", "B4-workflows", "PASS",
		badPass.length === 0 && badFail.length === 0 ? "PASS" : "FAIL",
		`falseRejects=${JSON.stringify(badPass)}, missedRejects=${JSON.stringify(badFail)}`);
}

writeFileSync(
	"/tmp/diary-p62-exception-1-qa-evidence/adversarial/new_probe_results.json",
	`${JSON.stringify({ ran_at_utc: new Date().toISOString(), node: process.version, results: RESULTS }, null, 2)}\n`,
	"utf8",
);
