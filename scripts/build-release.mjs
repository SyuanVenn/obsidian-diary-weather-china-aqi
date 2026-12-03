import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import os from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
	EXPECTED_RELEASE_ASSETS,
	sha256File,
	verifyReleaseDir,
	verifyRepoRelease,
	verifyWorkflowsInRepo,
} from "./verify-release.mjs";

const REPO_SLUG = "SyuanVenn/obsidian-diary-weather-china-aqi";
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
 * verify metadata/bundle/workflows, and emit staged assets + SHA256SUMS.txt + provenance.json.
 */
export function buildCleanRelease(options = {}) {
	const repoDir = resolve(options.repoDir ?? process.cwd());
	const outDir = resolve(options.outDir ?? join(repoDir, "release"));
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

		if (!skipTests) {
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

		const verifyStarted = Date.now();
		const repoCheck = verifyRepoRelease(tmpBuildDir);
		const wfCheck = skipWorkflows ? { ok: true, errors: [] } : verifyWorkflowsInRepo(tmpBuildDir);
		const verifyErrors = [...repoCheck.errors, ...wfCheck.errors];
		if (verifyErrors.length > 0) {
			throw new Error(`Release verification failed:\n${verifyErrors.join("\n")}`);
		}
		commands.push({
			command: "verifyRepoRelease + verifyWorkflowsInRepo",
			exitCode: 0,
			durationMs: Date.now() - verifyStarted,
			status: "PASS",
		});

		rmSync(outDir, { recursive: true, force: true });
		mkdirSync(outDir, { recursive: true });

		const artifacts = {};
		const sortedAssets = [...EXPECTED_RELEASE_ASSETS].sort();
		const sumLines = [];
		for (const asset of sortedAssets) {
			const srcPath = join(tmpBuildDir, asset);
			const dstPath = join(outDir, asset);
			copyFileSync(srcPath, dstPath);
			const hash = sha256File(dstPath);
			const bytes = statSync(dstPath).size;
			artifacts[asset] = { sha256: hash, bytes };
			sumLines.push(`${hash}  ${asset}`);
		}

		writeFileSync(join(outDir, "SHA256SUMS.txt"), `${sumLines.join("\n")}\n`, "utf8");

		const manifest = JSON.parse(readFileSync(join(tmpBuildDir, "manifest.json"), "utf8"));
		const pkg = JSON.parse(readFileSync(join(tmpBuildDir, "package.json"), "utf8"));
		const pkgLock = JSON.parse(readFileSync(join(tmpBuildDir, "package-lock.json"), "utf8"));
		const typesSrc = readFileSync(join(tmpBuildDir, "src", "types.ts"), "utf8");
		const writerMatch = typesSrc.match(/export\s+const\s+PROVENANCE_WRITER\s*=\s*"([^"]+)"/);
		const writerVerMatch = typesSrc.match(/export\s+const\s+PROVENANCE_WRITER_VERSION\s*=\s*"([^"]+)"/);

		const provenance = {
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
			commands,
			artifacts,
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

		writeFileSync(join(outDir, "provenance.json"), `${JSON.stringify(provenance, null, 2)}\n`, "utf8");

		const stagedCheck = verifyReleaseDir(outDir);
		if (!stagedCheck.ok) {
			throw new Error(`Staged release directory verification failed:\n${stagedCheck.errors.join("\n")}`);
		}

		return {
			ok: true,
			outDir,
			provenance,
		};
	} finally {
		rmSync(tmpBuildDir, { recursive: true, force: true });
	}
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
		if (a === "--repo-dir" && i + 1 < argv.length) {
			args.repoDir = argv[++i];
		} else if (a === "--out-dir" && i + 1 < argv.length) {
			args.outDir = argv[++i];
		} else if (a === "--expected-sha" && i + 1 < argv.length) {
			args.expectedSha = argv[++i];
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
		console.log(
			`PASS: clean release built from ${result.provenance.source.commitSha} -> main.js sha256=${mainArt.sha256} (${mainArt.bytes} bytes)`,
		);
	} catch (err) {
		console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
		process.exit(1);
	}
}
