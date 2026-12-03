import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import { dirname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
	EXPECTED_RELEASE_ASSETS,
	REPO_SLUG,
	sha256File,
	verifyReleaseDir,
	verifyRepoRelease,
	verifyWorkflowsInRepo,
} from "./verify-release.mjs";

const SHA_40_RE = /^[0-9a-f]{40}$/;

function runChecked(command, args, cwd, label) {
	const started = Date.now();
	const res = spawnSync(command, args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	});
	const durationMs = Date.now() - started;
	if (res.error) {
		throw new Error(`${label} failed to launch: ${res.error.message}`);
	}
	if (res.status !== 0) {
		const stderr = (res.stderr || "").trim();
		const stdout = (res.stdout || "").trim();
		throw new Error(
			`${label} exited with code ${String(res.status)}${stderr ? `\n${stderr}` : stdout ? `\n${stdout}` : ""}`,
		);
	}
	return {
		command: label,
		exitCode: res.status,
		durationMs,
		status: "PASS",
		stdout: (res.stdout || "").trim(),
	};
}

function runGit(args, cwd) {
	const res = spawnSync("git", args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	});
	if (res.error) {
		throw new Error(`git ${args.join(" ")} failed to launch: ${res.error.message}`);
	}
	if (res.status !== 0) {
		throw new Error(`git ${args.join(" ")} failed (${String(res.status)}): ${(res.stderr || "").trim()}`);
	}
	return (res.stdout || "").trim();
}

function runGitNullSeparated(args, cwd) {
	const res = spawnSync("git", args, {
		cwd,
		encoding: "utf8",
		maxBuffer: 16 * 1024 * 1024,
		stdio: ["ignore", "pipe", "pipe"],
	});
	if (res.error || res.status !== 0) {
		const msg = res.error ? res.error.message : (res.stderr || "").trim();
		throw new Error(`git ${args.join(" ")} failed: ${msg}`);
	}
	return (res.stdout || "").split("\0").filter(Boolean);
}

function isSameOrAncestor(candidateAncestor, targetPath) {
	const rel = relative(candidateAncestor, targetPath);
	return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function lstatOrNull(targetPath) {
	try {
		return lstatSync(targetPath);
	} catch (err) {
		if (err && typeof err === "object" && err.code === "ENOENT") {
			return null;
		}
		throw err;
	}
}

function assertNoSymlinkInPath(targetPath) {
	const rootPath = parse(targetPath).root;
	let cursor = targetPath;
	while (true) {
		const st = lstatOrNull(cursor);
		if (st) {
			if (st.isSymbolicLink()) {
				throw new Error(`Refusing outDir with symlink component: ${cursor}`);
			}
			if (cursor !== targetPath && !st.isDirectory()) {
				throw new Error(`Refusing outDir because ancestor is not a directory: ${cursor}`);
			}
		}
		if (cursor === rootPath) {
			break;
		}
		const parent = dirname(cursor);
		if (parent === cursor) {
			break;
		}
		cursor = parent;
	}
}

function validateRepoDir(rawRepoDir) {
	if (rawRepoDir !== undefined && (typeof rawRepoDir !== "string" || rawRepoDir.trim().length === 0)) {
		throw new Error("Invalid repoDir: path must be a non-empty string.");
	}
	const resolvedRepo = resolve(rawRepoDir ?? process.cwd());
	const repoStat = lstatOrNull(resolvedRepo);
	if (!repoStat) {
		throw new Error(`repoDir does not exist: ${resolvedRepo}`);
	}
	if (repoStat.isSymbolicLink() || !repoStat.isDirectory()) {
		throw new Error(`repoDir must be a real directory (not a symlink or file): ${resolvedRepo}`);
	}
	const canonicalRepo = realpathSync(resolvedRepo);
	if (canonicalRepo !== resolvedRepo) {
		throw new Error(`repoDir must be canonical without symlink ancestors: ${resolvedRepo}`);
	}
	const topLevelRaw = runGit(["rev-parse", "--show-toplevel"], canonicalRepo);
	const canonicalTopLevel = realpathSync(resolve(topLevelRaw));
	if (canonicalTopLevel !== canonicalRepo) {
		throw new Error(`repoDir (${resolvedRepo}) must be the canonical git repository top-level (${canonicalTopLevel}).`);
	}
	return canonicalRepo;
}

function resolveOutDirOption(rawOutDir, canonicalRepoDir) {
	if (rawOutDir !== undefined && rawOutDir !== null) {
		if (typeof rawOutDir !== "string" || rawOutDir.trim().length === 0) {
			throw new Error("Invalid outDir: path must be a non-empty string.");
		}
	}
	return rawOutDir === undefined || rawOutDir === null ? join(canonicalRepoDir, "release") : resolve(rawOutDir);
}

function snapshotValidatedOutDir(outDir, existingStat) {
	if (!existingStat) {
		return { existed: false, isEmpty: true, fileHashes: new Map() };
	}
	const entries = readdirSync(outDir);
	const fileHashes = new Map();
	for (const name of entries) {
		const fullPath = join(outDir, name);
		const st = lstatOrNull(fullPath);
		if (!st || st.isSymbolicLink() || !st.isFile()) {
			throw new Error(`Refusing outDir with non-regular entry '${name}': ${outDir}`);
		}
		fileHashes.set(name, sha256File(fullPath));
	}
	return { existed: true, isEmpty: entries.length === 0, fileHashes };
}

function validateOutDirPath(outDir, canonicalRepoDir) {
	assertNoSymlinkInPath(outDir);

	if (outDir === parse(outDir).root) {
		throw new Error(`Refusing unsafe outDir at filesystem root: ${outDir}`);
	}

	const homeDir = resolve(os.homedir());
	if (isSameOrAncestor(outDir, homeDir)) {
		throw new Error(`Refusing unsafe outDir targeting or containing home directory: ${outDir}`);
	}

	const repoStat = lstatOrNull(canonicalRepoDir);
	if (!repoStat || repoStat.isSymbolicLink() || !repoStat.isDirectory() || realpathSync(canonicalRepoDir) !== canonicalRepoDir) {
		throw new Error(`Canonical repoDir changed or is no longer valid: ${canonicalRepoDir}`);
	}

	if (isSameOrAncestor(outDir, canonicalRepoDir)) {
		throw new Error(`Refusing unsafe outDir targeting repoDir or its ancestor: ${outDir}`);
	}

	const dotGitPath = join(canonicalRepoDir, ".git");
	if (isSameOrAncestor(dotGitPath, outDir)) {
		throw new Error(`Refusing unsafe outDir inside .git directory: ${outDir}`);
	}

	const rawGitDir = runGit(["rev-parse", "--git-dir"], canonicalRepoDir);
	const resolvedGitDir = resolve(canonicalRepoDir, rawGitDir);
	if (isSameOrAncestor(resolvedGitDir, outDir) || isSameOrAncestor(outDir, resolvedGitDir)) {
		throw new Error(`Refusing unsafe outDir overlapping git metadata directory: ${outDir}`);
	}

	if (isSameOrAncestor(canonicalRepoDir, outDir)) {
		for (const protectedSub of [".obsidian", "node_modules"]) {
			if (isSameOrAncestor(join(canonicalRepoDir, protectedSub), outDir)) {
				throw new Error(`Refusing unsafe outDir inside ${protectedSub}: ${outDir}`);
			}
		}
		const trackedFiles = runGitNullSeparated(["ls-files", "-z"], canonicalRepoDir);
		const trackedDirs = new Set();
		for (const relFile of trackedFiles) {
			const absFile = join(canonicalRepoDir, relFile);
			if (isSameOrAncestor(outDir, absFile) || isSameOrAncestor(absFile, outDir)) {
				throw new Error(`Refusing unsafe outDir overlapping tracked repository file '${relFile}': ${outDir}`);
			}
			let dirCursor = dirname(relFile);
			while (dirCursor && dirCursor !== ".") {
				trackedDirs.add(join(canonicalRepoDir, dirCursor));
				dirCursor = dirname(dirCursor);
			}
		}
		for (const trackedDir of trackedDirs) {
			if (isSameOrAncestor(trackedDir, outDir)) {
				throw new Error(`Refusing unsafe outDir inside tracked repository directory: ${outDir}`);
			}
		}
	}

	const existingStat = lstatOrNull(outDir);
	if (existingStat) {
		if (existingStat.isSymbolicLink() || !existingStat.isDirectory()) {
			throw new Error(`Refusing non-directory outDir target: ${outDir}`);
		}
		const entries = readdirSync(outDir);
		if (entries.length > 0) {
			const priorCheck = verifyReleaseDir(outDir, { allowIncomplete: true });
			if (!priorCheck.ok) {
				throw new Error(
					`Refusing non-empty outDir containing non-release or unvalidated files (${outDir}): ${priorCheck.errors[0]}`,
				);
			}
		}
	}

	return snapshotValidatedOutDir(outDir, existingStat);
}

function assertBackupUnchangedAndValidRelease(backupDir, priorSnapshot) {
	assertNoSymlinkInPath(backupDir);
	const backupStat = lstatOrNull(backupDir);
	if (!backupStat || backupStat.isSymbolicLink() || !backupStat.isDirectory()) {
		throw new Error(`Backup directory failed validation before cleanup; preserved at ${backupDir}`);
	}
	const entries = readdirSync(backupDir);
	if (priorSnapshot.isEmpty) {
		if (entries.length !== 0) {
			throw new Error(`Backup directory unexpectedly non-empty before cleanup; preserved at ${backupDir}`);
		}
		return;
	}
	const backupCheck = verifyReleaseDir(backupDir, { allowIncomplete: true });
	if (!backupCheck.ok) {
		throw new Error(
			`Backup directory failed release revalidation before cleanup (${backupCheck.errors[0]}); preserved at ${backupDir}`,
		);
	}
	if (entries.length !== priorSnapshot.fileHashes.size) {
		throw new Error(`Backup directory file set changed before cleanup; preserved at ${backupDir}`);
	}
	for (const name of entries) {
		const expectedHash = priorSnapshot.fileHashes.get(name);
		const fullPath = join(backupDir, name);
		const st = lstatOrNull(fullPath);
		if (!expectedHash || !st || st.isSymbolicLink() || !st.isFile() || sha256File(fullPath) !== expectedHash) {
			throw new Error(`Backup directory content changed for '${name}' before cleanup; preserved at ${backupDir}`);
		}
	}
}

function stageAndVerifyReleaseDir(outDir, canonicalRepoDir, tmpBuildDir, provenanceInput, allowIncomplete) {
	validateOutDirPath(outDir, canonicalRepoDir);
	const parentDir = dirname(outDir);
	mkdirSync(parentDir, { recursive: true });
	if (realpathSync(parentDir) !== parentDir) {
		throw new Error(`Refusing outDir parent resolving through symlink: ${parentDir}`);
	}
	const siblingStageDir = mkdtempSync(join(parentDir, ".diary-release-stage-"));
	try {
		const artifacts = {};
		const sortedAssets = [...EXPECTED_RELEASE_ASSETS].sort();
		const sumLines = [];
		for (const asset of sortedAssets) {
			const srcPath = join(tmpBuildDir, asset);
			const dstPath = join(siblingStageDir, asset);
			copyFileSync(srcPath, dstPath);
			const hash = sha256File(dstPath);
			const bytes = statSync(dstPath).size;
			artifacts[asset] = { sha256: hash, bytes };
			sumLines.push(`${hash}  ${asset}`);
		}

		writeFileSync(join(siblingStageDir, "SHA256SUMS.txt"), `${sumLines.join("\n")}\n`, "utf8");
		const provenance = { ...provenanceInput, artifacts };
		writeFileSync(join(siblingStageDir, "provenance.json"), `${JSON.stringify(provenance, null, 2)}\n`, "utf8");

		const stagedCheck = verifyReleaseDir(siblingStageDir, {
			allowIncomplete,
			expectedCommitSha: provenance.source.commitSha,
			expectedTreeSha: provenance.source.treeSha,
		});
		if (!stagedCheck.ok) {
			throw new Error(`Staged release directory verification failed:\n${stagedCheck.errors.join("\n")}`);
		}

		// Re-validate outDir immediately before backup/swap so concurrent files or symlinks are never deleted.
		const priorSnapshot = validateOutDirPath(outDir, canonicalRepoDir);
		if (!priorSnapshot.existed) {
			renameSync(siblingStageDir, outDir);
		} else {
			const backupContainer = mkdtempSync(join(parentDir, ".diary-release-backup-"));
			const backupDir = join(backupContainer, "previous");
			try {
				renameSync(outDir, backupDir);
			} catch (backupErr) {
				try {
					rmdirSync(backupContainer);
				} catch {
					// Keep non-empty backupContainer if anything exists
				}
				throw backupErr;
			}
			try {
				renameSync(siblingStageDir, outDir);
			} catch (swapErr) {
				try {
					if (!lstatOrNull(outDir) && lstatOrNull(backupDir)) {
						renameSync(backupDir, outDir);
						rmdirSync(backupContainer);
					}
				} catch {
					// Best-effort rollback before rethrowing original swap error
				}
				throw swapErr;
			}
			assertBackupUnchangedAndValidRelease(backupDir, priorSnapshot);
			rmSync(backupContainer, { recursive: true, force: true });
		}

		return provenance;
	} finally {
		if (lstatOrNull(siblingStageDir)) {
			rmSync(siblingStageDir, { recursive: true, force: true });
		}
	}
}

function extractArchiveToDir(repoDir, commitRef, targetDir) {
	const archive = spawnSync("git", ["archive", "--format=tar", commitRef], {
		cwd: repoDir,
		encoding: null,
		maxBuffer: 64 * 1024 * 1024,
		stdio: ["ignore", "pipe", "pipe"],
	});
	if (archive.error || archive.status !== 0) {
		const msg = archive.error ? archive.error.message : archive.stderr?.toString("utf8").trim();
		throw new Error(`git archive ${commitRef} failed: ${msg}`);
	}
	const untar = spawnSync("tar", ["-xf", "-", "-C", targetDir], {
		input: archive.stdout,
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
	});
	if (untar.error || untar.status !== 0) {
		const msg = untar.error ? untar.error.message : (untar.stderr || "").trim();
		throw new Error(`tar extract failed: ${msg}`);
	}
}

/**
 * Build release artifacts from a clean git archive of HEAD in an isolated temp directory,
 * verify metadata/bundle/workflows, and atomically stage assets + SHA256SUMS.txt + provenance.json.
 */
export function buildCleanRelease(options = {}) {
	const repoDir = validateRepoDir(options.repoDir);
	const outDir = resolveOutDirOption(options.outDir, repoDir);
	validateOutDirPath(outDir, repoDir);
	const expectedSha = options.expectedSha ? String(options.expectedSha).trim() : "";
	const offline = options.offline === true;
	const skipTests = options.skipTests === true;
	const skipWorkflows = options.skipWorkflows === true;

	const commitSha = runGit(["rev-parse", "HEAD"], repoDir);
	if (!SHA_40_RE.test(commitSha)) {
		throw new Error(`Unexpected HEAD commit SHA: ${commitSha}`);
	}
	const treeSha = runGit(["rev-parse", "HEAD^{tree}"], repoDir);

	if (expectedSha) {
		if (!SHA_40_RE.test(expectedSha)) {
			throw new Error(`Invalid --expected-sha (must be 40 lowercase hex chars): ${expectedSha}`);
		}
		if (commitSha !== expectedSha) {
			throw new Error(`HEAD commit SHA mismatch: expected ${expectedSha}, got ${commitSha}`);
		}
	}

	const statusOutput = runGit(["status", "--porcelain", "--untracked-files=all"], repoDir);
	if (statusOutput.length > 0) {
		throw new Error(`Refusing clean release build from dirty working tree:\n${statusOutput}`);
	}

	const diffUnstaged = spawnSync("git", ["diff", "--quiet"], { cwd: repoDir });
	const diffStaged = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: repoDir });
	if (diffUnstaged.status !== 0 || diffStaged.status !== 0) {
		throw new Error("Refusing clean release build: tracked git diff is not empty.");
	}

	const tmpBuildDir = mkdtempSync(join(os.tmpdir(), "diary-clean-release-"));
	try {
		extractArchiveToDir(repoDir, commitSha, tmpBuildDir);

		const nodeVersion = process.version;
		const npmVersionRes = runChecked("npm", ["--version"], tmpBuildDir, "npm --version");
		const npmVersion = npmVersionRes.stdout;
		const lockfileSha256 = sha256File(join(tmpBuildDir, "package-lock.json"));

		const commands = [];
		const skippedSteps = [];
		const npmCiArgs = offline ? ["ci", "--offline"] : ["ci"];
		const npmCiLabel = offline ? "npm ci --offline" : "npm ci";
		const ciRes = runChecked("npm", npmCiArgs, tmpBuildDir, npmCiLabel);
		commands.push({
			command: ciRes.command,
			exitCode: ciRes.exitCode,
			durationMs: ciRes.durationMs,
			status: ciRes.status,
		});

		const tcRes = runChecked("npm", ["run", "typecheck"], tmpBuildDir, "npm run typecheck");
		commands.push({
			command: tcRes.command,
			exitCode: tcRes.exitCode,
			durationMs: tcRes.durationMs,
			status: tcRes.status,
		});

		if (skipTests) {
			skippedSteps.push("npm test");
			commands.push({
				command: "npm test",
				exitCode: null,
				durationMs: 0,
				status: "SKIPPED",
			});
		} else {
			const testRes = runChecked("npm", ["test"], tmpBuildDir, "npm test");
			commands.push({
				command: testRes.command,
				exitCode: testRes.exitCode,
				durationMs: testRes.durationMs,
				status: testRes.status,
			});
		}

		const buildRes = runChecked("npm", ["run", "build"], tmpBuildDir, "npm run build");
		commands.push({
			command: buildRes.command,
			exitCode: buildRes.exitCode,
			durationMs: buildRes.durationMs,
			status: buildRes.status,
		});

		const repoVerifyStarted = Date.now();
		const repoCheck = verifyRepoRelease(tmpBuildDir);
		const repoVerifyDuration = Date.now() - repoVerifyStarted;
		if (!repoCheck.ok) {
			throw new Error(`Release verification failed:\n${repoCheck.errors.join("\n")}`);
		}
		commands.push({
			command: "verifyRepoRelease",
			exitCode: 0,
			durationMs: repoVerifyDuration,
			status: "PASS",
		});

		if (skipWorkflows) {
			skippedSteps.push("verifyWorkflowsInRepo");
			commands.push({
				command: "verifyWorkflowsInRepo",
				exitCode: null,
				durationMs: 0,
				status: "SKIPPED",
			});
		} else {
			const wfStarted = Date.now();
			const wfCheck = verifyWorkflowsInRepo(tmpBuildDir);
			const wfDuration = Date.now() - wfStarted;
			if (!wfCheck.ok) {
				throw new Error(`Workflow verification failed:\n${wfCheck.errors.join("\n")}`);
			}
			commands.push({
				command: "verifyWorkflowsInRepo",
				exitCode: 0,
				durationMs: wfDuration,
				status: "PASS",
			});
		}

		const manifest = JSON.parse(readFileSync(join(tmpBuildDir, "manifest.json"), "utf8"));
		const pkg = JSON.parse(readFileSync(join(tmpBuildDir, "package.json"), "utf8"));
		const pkgLock = JSON.parse(readFileSync(join(tmpBuildDir, "package-lock.json"), "utf8"));
		const typesSrc = readFileSync(join(tmpBuildDir, "src", "types.ts"), "utf8");
		const writerMatch = typesSrc.match(/export\s+const\s+PROVENANCE_WRITER\s*=\s*"([^"]+)"/);
		const writerVerMatch = typesSrc.match(/export\s+const\s+PROVENANCE_WRITER_VERSION\s*=\s*"([^"]+)"/);
		const verificationComplete = skippedSteps.length === 0;

		const provenanceInput = {
			schemaVersion: 1,
			attestationType: "local-build-metadata-only",
			cryptographicAttestation: false,
			note: "Build metadata generated from a clean git archive checkout. Not a cryptographic or Sigstore build provenance attestation.",
			generatedAt: new Date().toISOString(),
			repository: REPO_SLUG,
			source: {
				commitSha,
				treeSha,
				workingTreeClean: true,
				expectedShaVerified: Boolean(expectedSha),
			},
			environment: {
				nodeVersion,
				npmVersion,
				platform: process.platform,
				arch: process.arch,
			},
			lockfile: {
				path: "package-lock.json",
				lockfileVersion: pkgLock.lockfileVersion,
				sha256: lockfileSha256,
			},
			pluginMetadata: {
				id: manifest.id,
				name: manifest.name,
				version: manifest.version,
				minAppVersion: manifest.minAppVersion,
				author: manifest.author,
				license: pkg.license,
				isDesktopOnly: manifest.isDesktopOnly,
				provenanceWriter: writerMatch?.[1] ?? null,
				provenanceWriterVersion: writerVerMatch?.[1] ?? null,
			},
			verificationComplete,
			skippedSteps,
			skips: {
				tests: skipTests,
				workflows: skipWorkflows,
			},
			commands,
			ci:
				process.env.GITHUB_ACTIONS === "true"
					? {
							provider: "github-actions",
							workflow: process.env.GITHUB_WORKFLOW ?? null,
							runId: process.env.GITHUB_RUN_ID ?? null,
							runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
							ref: process.env.GITHUB_REF ?? null,
						}
					: null,
		};

		const provenance = stageAndVerifyReleaseDir(outDir, repoDir, tmpBuildDir, provenanceInput, !verificationComplete);

		return {
			ok: true,
			outDir,
			provenance,
		};
	} finally {
		rmSync(tmpBuildDir, { recursive: true, force: true });
	}
}

function readCliOptionValue(argv, index, flag) {
	if (index + 1 >= argv.length) {
		throw new Error(`Missing value for ${flag}`);
	}
	const val = argv[index + 1];
	if (typeof val !== "string" || val.trim().length === 0 || val.startsWith("-")) {
		throw new Error(`Invalid or flag-like value for ${flag}: ${String(val)}`);
	}
	return val;
}

function parseCliArgs(argv) {
	const args = {
		repoDir: process.cwd(),
		outDir: null,
		expectedSha: process.env.EXPECTED_SHA || "",
		offline: false,
		skipTests: false,
		skipWorkflows: false,
	};
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--repo-dir") {
			args.repoDir = readCliOptionValue(argv, i++, a);
		} else if (a === "--out-dir") {
			args.outDir = readCliOptionValue(argv, i++, a);
		} else if (a === "--expected-sha") {
			args.expectedSha = readCliOptionValue(argv, i++, a);
		} else if (a === "--offline") {
			args.offline = true;
		} else if (a === "--skip-tests") {
			args.skipTests = true;
		} else if (a === "--skip-workflows") {
			args.skipWorkflows = true;
		} else {
			throw new Error(`Unknown or incomplete argument: ${a}`);
		}
	}
	return args;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		const opts = parseCliArgs(process.argv.slice(2));
		const result = buildCleanRelease(opts);
		const mainArt = result.provenance.artifacts["main.js"];
		if (!result.provenance.verificationComplete) {
			console.warn(
				`WARN: incomplete verification (skipped: ${result.provenance.skippedSteps.join(", ")}); verifyReleaseDir will reject this staging directory.`,
			);
		}
		console.log(
			`PASS: clean release built from ${result.provenance.source.commitSha} -> main.js sha256=${mainArt.sha256} (${mainArt.bytes} bytes)`,
		);
	} catch (err) {
		console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
		process.exit(1);
	}
}
