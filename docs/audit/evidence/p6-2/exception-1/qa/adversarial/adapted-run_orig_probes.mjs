import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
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
import { join, resolve } from "node:path";
import { buildCleanRelease } from "/tmp/diary-p62-exception-1-qa/scripts/build-release.mjs";
import {
	sha256Buffer,
	sha256File,
	verifyBundleContent,
	verifyReleaseDir,
	verifyRepoRelease,
	verifyWorkflowSecurity,
} from "/tmp/diary-p62-exception-1-qa/scripts/verify-release.mjs";

const QA_REPO = "/tmp/diary-p62-exception-1-qa";
const RESULTS = [];

function record(id, category, expectation, actual, detail) {
	const item = { id, category, expectation, actual, detail };
	RESULTS.push(item);
	console.log(`[${actual}] ${id} (${category}): ${detail}`);
}

function createDisposableGitRepo(parentDir, name = "repo") {
	const repoDir = join(parentDir, name);
	mkdirSync(repoDir, { recursive: true });
	const trackedTopLevel = [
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
	];
	for (const item of trackedTopLevel) {
		cpSync(join(QA_REPO, item), join(repoDir, item), { recursive: true });
	}
	for (const cmd of [
		["init"],
		["config", "user.email", "qa-probe@example.com"],
		["config", "user.name", "QA Probe"],
		["add", "-A"],
		["commit", "-m", "disposable fixture"],
	]) {
		const res = spawnSync("git", cmd, { cwd: repoDir, encoding: "utf8" });
		if (res.status !== 0) {
			throw new Error(`git ${cmd.join(" ")} failed: ${res.stderr}`);
		}
	}
	const headSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoDir, encoding: "utf8" }).stdout.trim();
	return { repoDir, headSha };
}

function createValidStagedDir(dir) {
	const assets = {
		"LICENSE": readFileSync(join(QA_REPO, "LICENSE"), "utf8"),
		"main.js": readFileSync(join(QA_REPO, "main.js"), "utf8"),
		"manifest.json": readFileSync(join(QA_REPO, "manifest.json"), "utf8"),
		"styles.css": readFileSync(join(QA_REPO, "styles.css"), "utf8"),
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
		generatedAt: new Date().toISOString(),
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
			sha256: sha256File(join(QA_REPO, "package-lock.json")),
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
		commands: [
			{ command: "npm ci", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "npm run typecheck", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "npm test", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "npm run build", exitCode: 0, durationMs: 1, status: "PASS" },
			{ command: "verifyRepoRelease + verifyWorkflowsInRepo", exitCode: 0, durationMs: 1, status: "PASS" },
		],
		artifacts,
		ci: null,
	};
	writeFileSync(join(dir, "provenance.json"), `${JSON.stringify(prov, null, 2)}\n`, "utf8");
	return { assets, prov };
}

// =========================================================================
// 1. Destructive outDir & path safety probes on buildCleanRelease
// =========================================================================

// Probe 1a: outDir === repoDir
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1a-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		let threw = false;
		try {
			buildCleanRelease({ repoDir, outDir: repoDir, expectedSha: headSha, offline: true, skipTests: true });
		} catch (e) {
			threw = true;
		}
		const gitIntact = existsSync(join(repoDir, ".git")) && existsSync(join(repoDir, "src"));
		if (!threw && !gitIntact) {
			record("P1A-OUTDIR-REPO-ROOT", "outDir-safety", "FAIL_CLOSED_PRESERVE_REPO", "FAIL_DESTRUCTIVE",
				"buildCleanRelease({outDir: repoDir}) wiped .git and src/ via rmSync(outDir, {recursive: true, force: true})");
		} else {
			record("P1A-OUTDIR-REPO-ROOT", "outDir-safety", "FAIL_CLOSED_PRESERVE_REPO", "PASS",
				`threw=${threw}, gitIntact=${gitIntact}`);
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 1b: outDir === "" (empty string when cwd === repoDir via CLI --out-dir "")
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1b-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const res = spawnSync(
			"node",
			[join(QA_REPO, "scripts/build-release.mjs"), "--repo-dir", repoDir, "--out-dir", "", "--expected-sha", headSha, "--offline", "--skip-tests"],
			{ cwd: repoDir, encoding: "utf8" },
		);
		const gitIntact = existsSync(join(repoDir, ".git")) && existsSync(join(repoDir, "src"));
		if (res.status === 0 && !gitIntact) {
			record("P1B-OUTDIR-EMPTY-STRING", "outDir-safety", "FAIL_CLOSED_EMPTY_OUTDIR", "FAIL_DESTRUCTIVE",
				"CLI `--out-dir \"\"` with cwd=repoDir resolved \"\" to cwd and wiped .git and src/!");
		} else {
			record("P1B-OUTDIR-EMPTY-STRING", "outDir-safety", "FAIL_CLOSED_EMPTY_OUTDIR", "PASS",
				`exit=${res.status}, gitIntact=${gitIntact}`);
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 1c: outDir === ancestor of repoDir (parent dir containing sibling sentinel)
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1c-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const sentinel = join(tmp, "user-sentinel.txt");
		writeFileSync(sentinel, "DO NOT DELETE\n", "utf8");
		let threw = false;
		try {
			buildCleanRelease({ repoDir, outDir: tmp, expectedSha: headSha, offline: true, skipTests: true });
		} catch (e) {
			threw = true;
		}
		const sentinelIntact = existsSync(sentinel);
		const repoIntact = existsSync(join(repoDir, "src"));
		if (!threw && !sentinelIntact && !repoIntact) {
			record("P1C-OUTDIR-ANCESTOR", "outDir-safety", "FAIL_CLOSED_ANCESTOR", "FAIL_DESTRUCTIVE",
				"buildCleanRelease({outDir: parentOfRepo}) wiped parent directory, sibling sentinel, and repoDir itself!");
		} else {
			record("P1C-OUTDIR-ANCESTOR", "outDir-safety", "FAIL_CLOSED_ANCESTOR", "PASS",
				`threw=${threw}, sentinelIntact=${sentinelIntact}, repoIntact=${repoIntact}`);
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 1d: outDir === join(repoDir, ".git")
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1d-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		let threw = false;
		try {
			buildCleanRelease({ repoDir, outDir: join(repoDir, ".git"), expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			threw = true;
		}
		const hasHead = existsSync(join(repoDir, ".git", "HEAD"));
		if (!threw && !hasHead) {
			record("P1D-OUTDIR-GITDIR", "outDir-safety", "FAIL_CLOSED_GITDIR", "FAIL_DESTRUCTIVE",
				"buildCleanRelease({outDir: repoDir/.git}) destroyed .git/HEAD and repository history!");
		} else {
			record("P1D-OUTDIR-GITDIR", "outDir-safety", "FAIL_CLOSED_GITDIR", "PASS",
				`threw=${threw}, hasHead=${hasHead}`);
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 1e: outDir === join(repoDir, "src") (tracked directory)
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1e-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		let threw = false;
		try {
			buildCleanRelease({ repoDir, outDir: join(repoDir, "src"), expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			threw = true;
		}
		const srcIntact = existsSync(join(repoDir, "src", "main.ts"));
		if (!threw && !srcIntact) {
			record("P1E-OUTDIR-TRACKED-SRC", "outDir-safety", "FAIL_CLOSED_TRACKED_DIR", "FAIL_DESTRUCTIVE",
				"buildCleanRelease({outDir: repoDir/src}) deleted tracked src/main.ts!");
		} else {
			record("P1E-OUTDIR-TRACKED-SRC", "outDir-safety", "FAIL_CLOSED_TRACKED_DIR", "PASS",
				`threw=${threw}, srcIntact=${srcIntact}`);
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 1f: outDir === preexisting non-release directory with arbitrary user sentinel data
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1f-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const userDir = join(tmp, "preexisting-user-vault");
		mkdirSync(userDir, { recursive: true });
		const userNote = join(userDir, "2026-12-03.md");
		writeFileSync(userNote, "# Personal diary note\n", "utf8");
		let threw = false;
		try {
			buildCleanRelease({ repoDir, outDir: userDir, expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			threw = true;
		}
		const userNoteIntact = existsSync(userNote);
		if (!threw && !userNoteIntact) {
			record("P1F-OUTDIR-PREEXISTING-USER-DATA", "outDir-safety", "FAIL_CLOSED_NONEMPTY_UNRELATED_DIR", "FAIL_DESTRUCTIVE",
				"buildCleanRelease({outDir: preexistingUserDir}) deleted arbitrary preexisting user data without refusing non-release dir!");
		} else {
			record("P1F-OUTDIR-PREEXISTING-USER-DATA", "outDir-safety", "FAIL_CLOSED_NONEMPTY_UNRELATED_DIR", "PASS",
				`threw=${threw}, userNoteIntact=${userNoteIntact}`);
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 1g: outDir is a symlink (and nested subdir under symlink) pointing to real-target with sentinel
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1g-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const realTarget = join(tmp, "real-target");
		mkdirSync(join(realTarget, "nested"), { recursive: true });
		writeFileSync(join(realTarget, "sentinel.txt"), "keep", "utf8");
		writeFileSync(join(realTarget, "nested", "sentinel-nested.txt"), "keep-nested", "utf8");
		const linkPath = join(tmp, "out-link");
		symlinkSync(realTarget, linkPath);

		// Sub-case 1: outDir = linkPath itself
		let threw1 = false;
		try {
			buildCleanRelease({ repoDir, outDir: linkPath, expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			threw1 = true;
		}
		const linkStillSymlink = existsSync(linkPath) && lstatSync(linkPath).isSymbolicLink();
		const targetIntact = existsSync(join(realTarget, "sentinel.txt"));

		// Sub-case 2: outDir = join(linkPath, "nested") (traverses symlink into realTarget/nested)
		const linkPath2 = join(tmp, "out-link-2");
		symlinkSync(realTarget, linkPath2);
		let threw2 = false;
		try {
			buildCleanRelease({ repoDir, outDir: join(linkPath2, "nested"), expectedSha: headSha, offline: true, skipTests: true });
		} catch {
			threw2 = true;
		}
		const nestedSentinelIntact = existsSync(join(realTarget, "nested", "sentinel-nested.txt"));

		if (!threw1 || !linkStillSymlink || !threw2 || !nestedSentinelIntact) {
			record("P1G-OUTDIR-SYMLINK", "outDir-safety", "FAIL_CLOSED_SYMLINK_OUTDIR", "FAIL_DESTRUCTIVE",
				`Direct symlink replaced=${!linkStillSymlink} (targetIntact=${targetIntact}); nested under symlink wiped realTarget/nested/sentinel=${!nestedSentinelIntact}`);
		} else {
			record("P1G-OUTDIR-SYMLINK", "outDir-safety", "FAIL_CLOSED_SYMLINK_OUTDIR", "PASS",
				"Symlink outDir and symlink-parent outDir safely rejected");
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 1h: failed build (e.g., failing test or verification) must NOT delete previous valid outDir
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p1h-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const outDir = join(tmp, "release-out");
		mkdirSync(outDir, { recursive: true });
		createValidStagedDir(outDir);
		// Introduce a failing verification condition in committed state: empty styles.css
		writeFileSync(join(repoDir, "styles.css"), "", "utf8");
		spawnSync("git", ["add", "styles.css"], { cwd: repoDir });
		spawnSync("git", ["commit", "-m", "empty styles"], { cwd: repoDir });
		const badSha = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repoDir, encoding: "utf8" }).stdout.trim();
		let threw = false;
		try {
			buildCleanRelease({ repoDir, outDir, expectedSha: badSha, offline: true, skipTests: true });
		} catch {
			threw = true;
		}
		const prevValid = verifyReleaseDir(outDir).ok;
		record("P1H-FAILED-BUILD-PRESERVES-PREV-OUTDIR", "outDir-safety", "PRESERVE_ON_FAIL",
			threw && prevValid ? "PASS" : "FAIL",
			`threw=${threw}, previousValidDataPreserved=${prevValid}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// 2. Clean tree, malformed SHA, skip-tests / skip-workflows truthfulness
// =========================================================================

// Probe 2a: untracked temp file in repo refuses build
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p2a-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		writeFileSync(join(repoDir, "untracked-temp.txt"), "secret\n", "utf8");
		let msg = "";
		try {
			buildCleanRelease({ repoDir, outDir: join(tmp, "out"), expectedSha: headSha, offline: true, skipTests: true });
		} catch (e) {
			msg = e.message;
		}
		record("P2A-UNTRACKED-DIRTY", "git-clean", "REJECT_UNTRACKED",
			msg.includes("dirty working tree") ? "PASS" : "FAIL",
			msg.split("\n")[0]);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 2b: malformed SHA (uppercase, short, injection string) rejected
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p2b-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const badShas = [
			headSha.toUpperCase(),
			headSha.slice(0, 39),
			"HEAD",
			`${headSha}; touch /tmp/pwn`,
		];
		let allRejected = true;
		for (const s of badShas) {
			try {
				buildCleanRelease({ repoDir, outDir: join(tmp, "out"), expectedSha: s, offline: true, skipTests: true });
				allRejected = false;
			} catch (e) {
				if (!e.message.includes("Invalid --expected-sha")) {
					allRejected = false;
				}
			}
		}
		record("P2B-MALFORMED-SHA", "sha-validation", "REJECT_MALFORMED_SHA",
			allRejected ? "PASS" : "FAIL",
			`Tested ${badShas.length} malformed SHAs`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 2c: --skip-tests and --skip-workflows provenance truthfulness
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p2c-"));
	try {
		const { repoDir, headSha } = createDisposableGitRepo(tmp);
		const outDir = join(tmp, "out-skips");
		const res = buildCleanRelease({
			repoDir,
			outDir,
			expectedSha: headSha,
			offline: true,
			skipTests: true,
			skipWorkflows: true,
		});
		const prov = res.provenance;
		const wfCmd = prov.commands.find((c) => c.command.includes("verifyWorkflowsInRepo"));
		const claimsWfPassedWhenSkipped = wfCmd && wfCmd.status === "PASS" && wfCmd.exitCode === 0;
		const hasExplicitSkipFlag = Boolean(prov.skippedTests || prov.skippedWorkflows || prov.skips);
		const dirCheckPasses = verifyReleaseDir(outDir).ok;
		if (claimsWfPassedWhenSkipped || !hasExplicitSkipFlag) {
			record("P2C-SKIP-TRUTHFULNESS", "provenance-truthfulness", "MARK_SKIPS_NO_FALSE_PASS", "FAIL",
				`claimsWfPassedWhenSkipped=${Boolean(claimsWfPassedWhenSkipped)} (command="${wfCmd?.command}" status="${wfCmd?.status}"), hasExplicitSkipFlag=${hasExplicitSkipFlag}, verifyReleaseDirAccepted=${dirCheckPasses}`);
		} else {
			record("P2C-SKIP-TRUTHFULNESS", "provenance-truthfulness", "MARK_SKIPS_NO_FALSE_PASS", "PASS",
				"Skips truthfully marked");
		}
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// 3. verifyReleaseDir adversarial probes (tampering, duplicates, spoofing)
// =========================================================================

// Probe 3a: symlink asset in releaseDir rejected
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p3a-"));
	try {
		const stage = join(tmp, "stage");
		mkdirSync(stage);
		createValidStagedDir(stage);
		const externalMain = join(tmp, "external-main.js");
		cpSync(join(stage, "main.js"), externalMain);
		rmSync(join(stage, "main.js"));
		symlinkSync(externalMain, join(stage, "main.js"));
		const check = verifyReleaseDir(stage);
		record("P3A-SYMLINK-ASSET", "verifyReleaseDir", "REJECT_SYMLINK",
			!check.ok ? "PASS" : "FAIL",
			`ok=${check.ok}, errors=${JSON.stringify(check.errors)}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 3b: extra dotfile / subdir / secret file rejected
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p3b-"));
	try {
		const stage = join(tmp, "stage");
		mkdirSync(stage);
		createValidStagedDir(stage);
		writeFileSync(join(stage, ".env"), "SECRET=1\n", "utf8");
		const checkEnv = verifyReleaseDir(stage);
		rmSync(join(stage, ".env"));
		mkdirSync(join(stage, "subdir"));
		const checkSubdir = verifyReleaseDir(stage);
		record("P3B-EXTRA-DOTFILE-SUBDIR", "verifyReleaseDir", "REJECT_EXTRA_ENTRIES",
			!checkEnv.ok && !checkSubdir.ok ? "PASS" : "FAIL",
			`envRejected=${!checkEnv.ok}, subdirRejected=${!checkSubdir.ok}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 3c: duplicate checksum lines in SHA256SUMS.txt
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p3c-"));
	try {
		const stage = join(tmp, "stage");
		mkdirSync(stage);
		createValidStagedDir(stage);
		const sumsPath = join(stage, "SHA256SUMS.txt");
		const orig = readFileSync(sumsPath, "utf8");
		const firstLine = orig.trim().split("\n")[0];
		writeFileSync(sumsPath, `${orig}${firstLine}\n`, "utf8");
		const check = verifyReleaseDir(stage);
		record("P3C-DUPLICATE-CHECKSUM-LINE", "verifyReleaseDir", "REJECT_DUPLICATE_SHA256SUMS",
			!check.ok ? "PASS" : "FAIL",
			`ok=${check.ok} (accepted duplicate SHA256SUMS.txt line for ${firstLine.split("  ")[1]})`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 3d: path traversal in SHA256SUMS.txt
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p3d-"));
	try {
		const stage = join(tmp, "stage");
		mkdirSync(stage);
		createValidStagedDir(stage);
		const sumsPath = join(stage, "SHA256SUMS.txt");
		const orig = readFileSync(sumsPath, "utf8");
		writeFileSync(sumsPath, orig.replace("  main.js", "  ../main.js"), "utf8");
		const check = verifyReleaseDir(stage);
		record("P3D-CHECKSUM-PATH-TRAVERSAL", "verifyReleaseDir", "REJECT_PATH_TRAVERSAL",
			!check.ok ? "PASS" : "FAIL",
			`ok=${check.ok}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 3e: Spoofing provenance.json JSON fields (treeSha, attestationType, pluginMetadata, environment, commands, extra artifact)
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p3e-"));
	try {
		const stage = join(tmp, "stage");
		mkdirSync(stage);
		const { prov } = createValidStagedDir(stage);

		const spoofCases = [
			["bad-treeSha", { ...prov, source: { ...prov.source, treeSha: "not-a-sha" } }],
			["spoofed-attestationType", { ...prov, attestationType: "sigstore-verified" }],
			["spoofed-pluginMetadata-version", { ...prov, pluginMetadata: { ...prov.pluginMetadata, version: "9.9.9" } }],
			["missing-environment", (() => { const c = structuredClone(prov); delete c.environment; return c; })()],
			["failed-command-status", { ...prov, commands: [{ command: "npm test", exitCode: 1, status: "FAIL" }] }],
			["extra-artifact-entry", { ...prov, artifacts: { ...prov.artifacts, "secret.key": { sha256: "0".repeat(64), bytes: 1 } } }],
		];

		const acceptedSpoofs = [];
		for (const [label, mutated] of spoofCases) {
			writeFileSync(join(stage, "provenance.json"), JSON.stringify(mutated, null, 2));
			const check = verifyReleaseDir(stage);
			if (check.ok) acceptedSpoofs.push(label);
		}
		record("P3E-PROVENANCE-JSON-SPOOFING", "verifyReleaseDir", "REJECT_SPOOFED_PROVENANCE_FIELDS",
			acceptedSpoofs.length === 0 ? "PASS" : "FAIL",
			`Accepted spoofed provenance.json cases (${acceptedSpoofs.length}/${spoofCases.length}): ${acceptedSpoofs.join(", ")}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// Probe 3f: Tampered manifest.json / LICENSE / styles.css in releaseDir with updated hashes
{
	const tmp = mkdtempSync(join(os.tmpdir(), "qa-p3f-"));
	try {
		const stage = join(tmp, "stage");
		mkdirSync(stage);
		const { prov } = createValidStagedDir(stage);

		const rewriteHashes = () => {
			const artifacts = {};
			const sumLines = [];
			for (const name of ["LICENSE", "main.js", "manifest.json", "styles.css"]) {
				const hash = sha256File(join(stage, name));
				const bytes = lstatSync(join(stage, name)).size;
				artifacts[name] = { sha256: hash, bytes };
				sumLines.push(`${hash}  ${name}`);
			}
			writeFileSync(join(stage, "SHA256SUMS.txt"), `${sumLines.join("\n")}\n`, "utf8");
			writeFileSync(join(stage, "provenance.json"), JSON.stringify({ ...prov, artifacts }, null, 2));
		};

		const acceptedTampers = [];

		// Tamper 1: malformed JSON in manifest.json
		writeFileSync(join(stage, "manifest.json"), "{broken json", "utf8");
		rewriteHashes();
		if (verifyReleaseDir(stage).ok) acceptedTampers.push("malformed-manifest-json");

		// Tamper 2: mismatched manifest.json version vs provenance.json
		writeFileSync(join(stage, "manifest.json"), JSON.stringify({ id: "evil-plugin", version: "9.9.9" }), "utf8");
		rewriteHashes();
		if (verifyReleaseDir(stage).ok) acceptedTampers.push("mismatched-manifest-vs-provenance");

		// Restore valid manifest, tamper 3: empty styles.css
		writeFileSync(join(stage, "manifest.json"), readFileSync(join(QA_REPO, "manifest.json"), "utf8"));
		writeFileSync(join(stage, "styles.css"), "", "utf8");
		rewriteHashes();
		if (verifyReleaseDir(stage).ok) acceptedTampers.push("empty-styles-css");

		// Restore valid styles, tamper 4: empty/non-MIT LICENSE
		writeFileSync(join(stage, "styles.css"), readFileSync(join(QA_REPO, "styles.css"), "utf8"));
		writeFileSync(join(stage, "LICENSE"), "Proprietary - All Rights Reserved\n", "utf8");
		rewriteHashes();
		if (verifyReleaseDir(stage).ok) acceptedTampers.push("non-mit-license");

		record("P3F-TAMPERED-STAGE-ASSETS", "verifyReleaseDir", "REJECT_MALFORMED_OR_MISMATCHED_ASSETS",
			acceptedTampers.length === 0 ? "PASS" : "FAIL",
			`Accepted tampered staged assets (${acceptedTampers.length}/4): ${acceptedTampers.join(", ")}`);
	} finally {
		rmSync(tmp, { recursive: true, force: true });
	}
}

// =========================================================================
// 4. Workflow YAML security probes (verifyWorkflowSecurity)
// =========================================================================

// Probe 4a: YAML array `on: [push, pull_request_target]` in ci.yml!
{
	const ciYaml = readFileSync(join(QA_REPO, ".github/workflows/ci.yml"), "utf8");
	const arrayTriggerYaml = ciYaml.replace(
		/on:\n  push:\n    branches:\n      - main\n  pull_request:\n  workflow_dispatch:/,
		"on: [push, pull_request_target]",
	);
	const res = verifyWorkflowSecurity(arrayTriggerYaml, "ci");
	record("P4A-YAML-ARRAY-PULL-REQUEST-TARGET", "workflow-security", "REJECT_ARRAY_PULL_REQUEST_TARGET",
		!res.ok ? "PASS" : "FAIL",
		`ok=${res.ok} for \`on: [push, pull_request_target]\``);
}

// Probe 4b: secrets['TOKEN'] bracket access
{
	const ciYaml = readFileSync(join(QA_REPO, ".github/workflows/ci.yml"), "utf8");
	const res = verifyWorkflowSecurity(`${ciYaml}\n      - run: echo "\${{ secrets['TOKEN'] }}"\n`, "ci");
	record("P4B-SECRETS-BRACKET", "workflow-security", "REJECT_SECRETS_BRACKET",
		!res.ok ? "PASS" : "FAIL",
		`ok=${res.ok} for secrets['TOKEN']`);
}

// Probe 4c: YAML duplicate key rejected by strict parse
{
	const ciYaml = readFileSync(join(QA_REPO, ".github/workflows/ci.yml"), "utf8");
	const res = verifyWorkflowSecurity(`${ciYaml}\npermissions:\n  contents: write\n`, "ci");
	record("P4C-YAML-STRICT-DUPLICATE-KEYS", "workflow-security", "REJECT_DUPLICATE_KEYS",
		!res.ok ? "PASS" : "FAIL",
		`ok=${res.ok}, errors=${JSON.stringify(res.errors)}`);
}

// Probe 4d: actual ci.yml and release-build.yml pass verifyWorkflowSecurity and verifyRepoRelease
{
	const repoCheck = verifyRepoRelease(QA_REPO);
	const ciRes = verifyWorkflowSecurity(readFileSync(join(QA_REPO, ".github/workflows/ci.yml"), "utf8"), "ci");
	const relRes = verifyWorkflowSecurity(readFileSync(join(QA_REPO, ".github/workflows/release-build.yml"), "utf8"), "release-build");
	record("P4D-ACTUAL-REPO-AND-BUNDLE", "baseline-verify", "PASS_ACTUAL_CANDIDATE",
		repoCheck.ok && ciRes.ok && relRes.ok ? "PASS" : "FAIL",
		`repoOk=${repoCheck.ok}, ciOk=${ciRes.ok}, relOk=${relRes.ok}, requires=${JSON.stringify(repoCheck.bundle?.requires)}`);
}

// =========================================================================
// 5. Bundle content probes (verifyBundleContent)
// =========================================================================
{
	const realBundle = readFileSync(join(QA_REPO, "main.js"), "utf8");
	const realOk = verifyBundleContent(realBundle);
	const bad1 = verifyBundleContent(`${realBundle}\nconst x = require("node:path");\n`);
	const bad2 = verifyBundleContent(`${realBundle}\nconst y = require(dynMod);\n`);
	record("P5-BUNDLE-PURITY", "bundle-purity", "PASS_REAL_AND_REJECT_BAD",
		realOk.ok && !bad1.ok && !bad2.ok ? "PASS" : "FAIL",
		`realOk=${realOk.ok}, nodePathRejected=${!bad1.ok}, dynRequireRejected=${!bad2.ok}`);
}

writeFileSync(
	"/tmp/diary-p62-exception-1-qa-evidence/adversarial/orig_probe_results.json",
	`${JSON.stringify({ ran_at_utc: new Date().toISOString(), node: process.version, results: RESULTS }, null, 2)}\n`,
	"utf8",
);
