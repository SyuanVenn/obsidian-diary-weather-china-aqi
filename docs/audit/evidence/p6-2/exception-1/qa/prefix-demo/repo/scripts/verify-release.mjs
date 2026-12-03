import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import YAML from "yaml";

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const PLUGIN_ID_RE = /^[a-z0-9-]+$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const SHA_40_RE = /^[0-9a-f]{40}$/;
const PINNED_ACTION_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?@[0-9a-f]{40}$/;
const RAW_HOST_PATH_RE = /(?:\/home\/|\/Users\/|\/tmp\/|[A-Za-z]:\\\\Users\\\\)/;
const ALLOWED_CI_TRIGGERS = new Set(["push", "pull_request", "workflow_dispatch"]);
// GitHub expression identifiers (context names and their properties) are case-insensitive.
const UNTRUSTED_RUN_EXPR_RE =
	/\b(?:inputs\s*(?:\.|\[)|github\s*(?:\.\s*event(?:\s*(?:\.|\[)|\b)|\[\s*['"]event['"]\s*\]|\.\s*head_ref\b|\[\s*['"]head_ref['"]\s*\]|\.\s*ref_name\b|\[\s*['"]ref_name['"]\s*\]))/i;
const ALLOWED_SKIPPABLE_STEPS = new Set(["npm test", "verifyWorkflowsInRepo"]);
const CANONICAL_PROVENANCE_COMMANDS = new Map([
	["npm ci", { step: "install", skippable: false }],
	["npm ci --offline", { step: "install", skippable: false }],
	["npm run typecheck", { step: "typecheck", skippable: false }],
	["npm test", { step: "tests", skippable: true }],
	["npm run build", { step: "build", skippable: false }],
	["verifyRepoRelease", { step: "verifyRepo", skippable: false }],
	["verifyWorkflowsInRepo", { step: "verifyWorkflows", skippable: true }],
	["verifyRepoRelease + verifyWorkflowsInRepo", { step: "verifyCombined", skippable: false }],
]);

export const REPO_SLUG = "SyuanVenn/obsidian-diary-weather-china-aqi";

export const EXPECTED_RELEASE_ASSETS = [
	"main.js",
	"manifest.json",
	"styles.css",
	"LICENSE",
];

export const ALLOWED_STAGED_FILES = new Set([
	"main.js",
	"manifest.json",
	"styles.css",
	"LICENSE",
	"provenance.json",
	"SHA256SUMS.txt",
]);

function isPlainObject(value) {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readJsonObject(filePath, errors, label) {
	if (!existsSync(filePath)) {
		errors.push(`Missing required file: ${label}`);
		return null;
	}
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(filePath, "utf8"));
	} catch (err) {
		errors.push(`Invalid JSON in ${label}: ${err instanceof Error ? err.message : String(err)}`);
		return null;
	}
	if (!isPlainObject(parsed)) {
		const actualType = parsed === null ? "null" : Array.isArray(parsed) ? "array" : typeof parsed;
		errors.push(`${label} must be a JSON object, found ${actualType}.`);
		return null;
	}
	return parsed;
}

function validateLicenseContent(licenseText, errors, label, expectedHolder = null) {
	if (typeof licenseText !== "string" || licenseText.trim().length === 0) {
		errors.push(`${label} is empty.`);
		return;
	}
	if (!licenseText.includes("MIT License")) {
		errors.push(`${label} must contain 'MIT License' header.`);
	}
	if (!licenseText.includes("Permission is hereby granted, free of charge")) {
		errors.push(`${label} is missing standard MIT permission clause.`);
	}
	if (!licenseText.includes('THE SOFTWARE IS PROVIDED "AS IS"')) {
		errors.push(`${label} is missing canonical MIT warranty disclaimer.`);
	}
	const copyrightMatch = licenseText.match(/Copyright \(c\)\s+(\d{4})\s+([^\r\n]+)/);
	if (!copyrightMatch) {
		errors.push(`${label} must contain a valid 'Copyright (c) <year> <holder>' notice.`);
		return;
	}
	const holder = copyrightMatch[2].trim();
	if (expectedHolder && holder !== expectedHolder) {
		errors.push(`${label} copyright holder '${holder}' does not match expected author '${expectedHolder}'.`);
	}
}

function validateManifestFields(manifest, errors, label, { requireDescription = true } = {}) {
	if (!isPlainObject(manifest)) {
		errors.push(`${label} must be a JSON object.`);
		return;
	}
	if (typeof manifest.id !== "string" || !PLUGIN_ID_RE.test(manifest.id)) {
		errors.push(`${label} id must be lowercase alphanumeric and hyphens only.`);
	} else if (manifest.id.endsWith("plugin") || manifest.id.includes("obsidian")) {
		errors.push(`${label} id must not contain 'obsidian' or end with 'plugin'.`);
	}
	if (typeof manifest.name !== "string" || manifest.name.trim().length === 0) {
		errors.push(`${label} name must be a non-empty string.`);
	} else if (/obsidian|plugin/i.test(manifest.name)) {
		errors.push(`${label} name must not contain 'Obsidian' or 'Plugin'.`);
	}
	if (typeof manifest.version !== "string" || !SEMVER_RE.test(manifest.version)) {
		errors.push(`${label} version must follow x.y.z SemVer without a 'v' prefix.`);
	}
	if (typeof manifest.minAppVersion !== "string" || !SEMVER_RE.test(manifest.minAppVersion)) {
		errors.push(`${label} minAppVersion must follow x.y.z SemVer.`);
	}
	if (typeof manifest.author !== "string" || manifest.author.trim().length === 0) {
		errors.push(`${label} author must be a non-empty string.`);
	}
	if (typeof manifest.isDesktopOnly !== "boolean") {
		errors.push(`${label} isDesktopOnly must be a boolean.`);
	}
	if (requireDescription) {
		if (typeof manifest.description !== "string" || manifest.description.trim().length === 0) {
			errors.push(`${label} description must be a non-empty string.`);
		} else {
			if (manifest.description.length > 250) {
				errors.push(`${label} description exceeds 250 characters.`);
			}
			if (!manifest.description.endsWith(".")) {
				errors.push(`${label} description must end with a period '.'.`);
			}
		}
	}
}

export function sha256Buffer(buf) {
	return createHash("sha256").update(buf).digest("hex");
}

export function sha256File(filePath) {
	return sha256Buffer(readFileSync(filePath));
}

/**
 * Validate production bundle content for Obsidian runtime purity:
 * only require("obsidian"), no Node builtins, no dynamic imports,
 * no inline sourcemaps, and no leaked workspace paths.
 * Note: regex scanning checks static patterns and cannot prove absence of
 * arbitrary obfuscated or dynamically computed expressions.
 */
export function verifyBundleContent(content) {
	const errors = [];
	if (typeof content !== "string" || content.trim().length === 0) {
		return { ok: false, errors: ["Bundle main.js is empty or unreadable."], requires: [] };
	}

	if (!content.includes("THIS IS A GENERATED/BUNDLED FILE BY ESBUILD")) {
		errors.push("Bundle main.js is missing the expected esbuild production banner.");
	}

	const requireMatches = [...content.matchAll(/\brequire\s*\(\s*([^)]*)\s*\)/g)];
	const requires = [];
	for (const match of requireMatches) {
		const rawArg = match[1].trim();
		const strMatch = rawArg.match(/^(?:"([^"]+)"|'([^']+)')$/);
		if (!strMatch) {
			errors.push(`Disallowed dynamic require() in main.js: require(${rawArg})`);
			continue;
		}
		const modName = strMatch[1] ?? strMatch[2];
		requires.push(modName);
		if (modName !== "obsidian") {
			errors.push(`Disallowed runtime require("${modName}") in main.js; only "obsidian" is permitted.`);
		}
	}

	if (/\bimport\s*\(/.test(content)) {
		errors.push("Disallowed dynamic import() call detected in main.js.");
	}
	if (/\bcreateRequire\b/.test(content)) {
		errors.push("Disallowed createRequire reference detected in main.js.");
	}
	if (/\bprocess\s*\.\s*(?:versions|env|cwd|exit|platform|arch)\b/.test(content)) {
		errors.push("Disallowed Node.js process global usage detected in main.js.");
	}
	if (/\b(?:__dirname|__filename)\b/.test(content)) {
		errors.push("Disallowed Node.js __dirname/__filename reference detected in main.js.");
	}
	if (/\/\/# sourceMappingURL=/.test(content)) {
		errors.push("Production main.js must not include sourceMappingURL.");
	}
	if (/^\/\/ (?:node_modules|test|scripts|docs)\//m.test(content)) {
		errors.push("Production main.js contains unexpected non-src bundled section headers.");
	}
	if (RAW_HOST_PATH_RE.test(content)) {
		errors.push("Production main.js contains raw local filesystem path strings.");
	}

	return {
		ok: errors.length === 0,
		errors,
		requires: [...new Set(requires)],
	};
}

/**
 * Verify LICENSE, manifest.json, package.json, package-lock.json, versions.json,
 * src/types.ts constants, styles.css, README.md, and main.js in rootDir.
 */
export function verifyRepoRelease(rootDir, options = {}) {
	const root = resolve(rootDir);
	const errors = [];
	const skipBundle = options.skipBundle === true;

	const manifest = readJsonObject(join(root, "manifest.json"), errors, "manifest.json");
	const pkg = readJsonObject(join(root, "package.json"), errors, "package.json");
	const pkgLock = readJsonObject(join(root, "package-lock.json"), errors, "package-lock.json");
	const versions = readJsonObject(join(root, "versions.json"), errors, "versions.json");

	const licensePath = join(root, "LICENSE");
	if (!existsSync(licensePath)) {
		errors.push("Missing required root LICENSE file.");
	} else {
		const expectedHolder = typeof manifest?.author === "string" ? manifest.author : null;
		validateLicenseContent(readFileSync(licensePath, "utf8"), errors, "Root LICENSE", expectedHolder);
	}

	if (manifest) {
		validateManifestFields(manifest, errors, "manifest.json", { requireDescription: true });
	}

	if (pkg) {
		if (pkg.dependencies !== undefined && (!isPlainObject(pkg.dependencies) || Object.keys(pkg.dependencies).length > 0)) {
			errors.push("package.json must not declare runtime dependencies.");
		}
		if (pkg.license !== "MIT") {
			errors.push(`package.json license must be 'MIT', found '${String(pkg.license)}'.`);
		}
		if (pkg.main !== "main.js") {
			errors.push(`package.json main must be 'main.js', found '${String(pkg.main)}'.`);
		}
		if (manifest) {
			if (pkg.name !== manifest.id) {
				errors.push(`package.json name '${pkg.name}' does not match manifest.json id '${manifest.id}'.`);
			}
			if (pkg.version !== manifest.version) {
				errors.push(`package.json version '${pkg.version}' does not match manifest.json version '${manifest.version}'.`);
			}
			if (pkg.author !== manifest.author) {
				errors.push(`package.json author '${pkg.author}' does not match manifest.json author '${manifest.author}'.`);
			}
			if (pkg.description !== manifest.description) {
				errors.push("package.json description does not match manifest.json description.");
			}
		}
	}

	if (pkgLock) {
		if (!Number.isInteger(pkgLock.lockfileVersion) || pkgLock.lockfileVersion < 2) {
			errors.push("package-lock.json must have an integer lockfileVersion >= 2.");
		}
		const rootEntry = isPlainObject(pkgLock.packages) ? pkgLock.packages[""] : null;
		if (!isPlainObject(rootEntry)) {
			errors.push("package-lock.json missing root packages[''] entry.");
		} else if (manifest) {
			if (rootEntry.version !== manifest.version) {
				errors.push(`package-lock.json root version '${rootEntry.version}' does not match manifest.json version '${manifest.version}'.`);
			}
			if (pkg && rootEntry.license !== pkg.license) {
				errors.push(`package-lock.json root license '${rootEntry.license}' does not match package.json license '${pkg.license}'.`);
			}
		}
	}

	if (versions && manifest) {
		const mappedMinApp = Object.hasOwn(versions, manifest.version) ? versions[manifest.version] : undefined;
		if (mappedMinApp !== manifest.minAppVersion) {
			errors.push(
				`versions.json mapping for '${manifest.version}' is '${String(mappedMinApp)}', expected '${manifest.minAppVersion}'.`,
			);
		}
	}

	const typesPath = join(root, "src", "types.ts");
	if (!existsSync(typesPath)) {
		errors.push("Missing src/types.ts to verify provenance writer constants.");
	} else if (manifest) {
		const typesSrc = readFileSync(typesPath, "utf8");
		const writerMatch = typesSrc.match(/export\s+const\s+PROVENANCE_WRITER\s*=\s*"([^"]+)"/);
		const writerVerMatch = typesSrc.match(/export\s+const\s+PROVENANCE_WRITER_VERSION\s*=\s*"([^"]+)"/);
		if (!writerMatch || writerMatch[1] !== manifest.id) {
			errors.push(
				`src/types.ts PROVENANCE_WRITER '${writerMatch?.[1] ?? "missing"}' does not match manifest.json id '${manifest.id}'.`,
			);
		}
		if (!writerVerMatch || writerVerMatch[1] !== manifest.version) {
			errors.push(
				`src/types.ts PROVENANCE_WRITER_VERSION '${writerVerMatch?.[1] ?? "missing"}' does not match manifest.json version '${manifest.version}'.`,
			);
		}
	}

	const stylesPath = join(root, "styles.css");
	if (!existsSync(stylesPath) || readFileSync(stylesPath, "utf8").trim().length === 0) {
		errors.push("Missing or empty required styles.css asset.");
	}

	const readmePath = join(root, "README.md");
	if (!existsSync(readmePath) || statSync(readmePath).size === 0) {
		errors.push("Missing or empty required README.md.");
	}

	let bundleInfo = null;
	if (!skipBundle) {
		const mainJsPath = join(root, "main.js");
		if (!existsSync(mainJsPath)) {
			errors.push("Missing built bundle main.js.");
		} else {
			const bundleText = readFileSync(mainJsPath, "utf8");
			const bundleCheck = verifyBundleContent(bundleText);
			if (!bundleCheck.ok) {
				errors.push(...bundleCheck.errors);
			}
			bundleInfo = {
				sha256: sha256File(mainJsPath),
				bytes: statSync(mainJsPath).size,
				requires: bundleCheck.requires,
			};
		}
	}

	return {
		ok: errors.length === 0,
		errors,
		metadata: manifest
			? {
					id: manifest.id,
					version: manifest.version,
					minAppVersion: manifest.minAppVersion,
					author: manifest.author,
					isDesktopOnly: manifest.isDesktopOnly,
				}
			: null,
		bundle: bundleInfo,
	};
}

function extractTriggerNames(onConfig, errors, kind) {
	if (typeof onConfig === "string") {
		const trimmed = onConfig.trim();
		if (trimmed.length === 0) {
			errors.push(`Workflow ${kind} has empty 'on' trigger string.`);
			return [];
		}
		return [trimmed];
	}
	if (Array.isArray(onConfig)) {
		if (onConfig.length === 0) {
			errors.push(`Workflow ${kind} has empty 'on' trigger list.`);
			return [];
		}
		const names = [];
		for (const item of onConfig) {
			if (typeof item !== "string" || item.trim().length === 0) {
				errors.push(`Workflow ${kind} 'on' array entries must be non-empty strings.`);
			} else {
				names.push(item.trim());
			}
		}
		return names;
	}
	if (isPlainObject(onConfig)) {
		const keys = Object.keys(onConfig);
		if (keys.length === 0) {
			errors.push(`Workflow ${kind} has empty 'on' trigger mapping.`);
			return [];
		}
		return keys;
	}
	errors.push(`Workflow ${kind} is missing or has invalid 'on' triggers.`);
	return [];
}

function extractWorkflowExpressions(text) {
	const expressions = [];
	let i = 0;
	while (i < text.length) {
		const start = text.indexOf("${{", i);
		if (start === -1) {
			break;
		}
		let j = start + 3;
		let inSingleQuote = false;
		let closed = false;
		while (j < text.length) {
			const ch = text[j];
			if (inSingleQuote) {
				if (ch === "'" && text[j + 1] === "'") {
					j += 2;
					continue;
				}
				if (ch === "'") {
					inSingleQuote = false;
				}
				j += 1;
				continue;
			}
			if (ch === "'") {
				inSingleQuote = true;
				j += 1;
				continue;
			}
			if (ch === "}" && text[j + 1] === "}") {
				expressions.push(text.slice(start + 3, j));
				i = j + 2;
				closed = true;
				break;
			}
			j += 1;
		}
		if (!closed) {
			expressions.push(text.slice(start + 3));
			break;
		}
	}
	return expressions;
}

function exprReferencesSecrets(expr) {
	const withoutSingleQuoted = expr.replace(/'(?:[^']|'')*'/g, "''");
	for (const match of withoutSingleQuoted.matchAll(/\bsecrets\b/gi)) {
		const before = withoutSingleQuoted.slice(0, match.index);
		if (!/\.\s*$/.test(before)) {
			return true;
		}
	}
	return false;
}

function inspectYamlScalarsAndMergeKeys(node, errors, kind, seen = new Set()) {
	if (node === null || node === undefined) {
		return;
	}
	if (typeof node === "string") {
		if (extractWorkflowExpressions(node).some(exprReferencesSecrets)) {
			errors.push(`${kind} must not reference repository secrets.`);
		}
		if (/\b(?:gh\s+release|git\s+tag|git\s+push|npm\s+publish)\b/.test(node)) {
			errors.push(`${kind} must not execute release, tag, push, or publish commands.`);
		}
		return;
	}
	if (typeof node !== "object") {
		return;
	}
	if (seen.has(node)) {
		return;
	}
	seen.add(node);
	if (Array.isArray(node)) {
		for (const item of node) {
			inspectYamlScalarsAndMergeKeys(item, errors, kind, seen);
		}
		return;
	}
	for (const [key, val] of Object.entries(node)) {
		if (key === "<<") {
			errors.push(`${kind} must not use YAML merge keys ('<<').`);
		}
		if (extractWorkflowExpressions(key).some(exprReferencesSecrets)) {
			errors.push(`${kind} must not reference repository secrets.`);
		}
		inspectYamlScalarsAndMergeKeys(val, errors, kind, seen);
	}
}

/**
 * Parse and security-audit a workflow YAML string for ci.yml or release-build.yml.
 */
export function verifyWorkflowSecurity(yamlText, kind) {
	const errors = [];
	let doc;
	try {
		doc = YAML.parse(yamlText, { strict: true, merge: false });
	} catch (err) {
		return {
			ok: false,
			errors: [`YAML parse error in ${kind}: ${err instanceof Error ? err.message : String(err)}`],
		};
	}

	if (!isPlainObject(doc)) {
		return { ok: false, errors: [`Workflow ${kind} did not parse to a YAML mapping.`] };
	}

	const triggers = extractTriggerNames(doc.on, errors, kind);

	if (kind === "ci") {
		if (triggers.includes("pull_request_target")) {
			errors.push("ci.yml must not use pull_request_target.");
		}
		for (const trigger of triggers) {
			if (!ALLOWED_CI_TRIGGERS.has(trigger)) {
				errors.push(`ci.yml trigger '${trigger}' is outside the allowed CI contract [push, pull_request, workflow_dispatch].`);
			}
		}
		if (!isPlainObject(doc.permissions) || doc.permissions.contents !== "read" || Object.keys(doc.permissions).length !== 1) {
			errors.push("ci.yml top-level permissions must be strictly { contents: read }.");
		}
	} else if (kind === "release-build") {
		if (triggers.length !== 1 || triggers[0] !== "workflow_dispatch") {
			errors.push(`release-build.yml must only trigger on workflow_dispatch, found [${triggers.join(", ")}].`);
		}
		if (!isPlainObject(doc.permissions) || doc.permissions.contents !== "read" || Object.keys(doc.permissions).length !== 1) {
			errors.push("release-build.yml top-level permissions must be strictly { contents: read }.");
		}
	} else {
		errors.push(`Unknown workflow kind: ${kind}`);
	}

	inspectYamlScalarsAndMergeKeys(doc, errors, kind);

	if (/continue-on-error\s*:\s*true/i.test(yamlText)) {
		errors.push(`${kind} must not hide failures with continue-on-error: true.`);
	}

	const jobs = doc.jobs;
	if (!isPlainObject(jobs) || Object.keys(jobs).length === 0) {
		errors.push(`${kind} must define at least one job.`);
	} else {
		let foundAttest = false;
		for (const [jobName, job] of Object.entries(jobs)) {
			if (!isPlainObject(job)) {
				errors.push(`Job '${jobName}' in ${kind} must be a mapping.`);
				continue;
			}
			if (job["continue-on-error"] === true) {
				errors.push(`Job '${jobName}' in ${kind} must not set continue-on-error: true.`);
			}
			if (typeof job.if === "string" && !job.if.includes("${{") && exprReferencesSecrets(job.if)) {
				errors.push(`${kind} job '${jobName}' if condition must not reference repository secrets.`);
			}
			const perms = job.permissions;
			if (!isPlainObject(perms)) {
				errors.push(`Job '${jobName}' in ${kind} must declare explicit permissions.`);
			} else if (kind === "ci") {
				if (perms.contents !== "read" || Object.keys(perms).length !== 1) {
					errors.push(`CI job '${jobName}' permissions must be strictly { contents: read }.`);
				}
			} else if (kind === "release-build") {
				for (const [permKey, permVal] of Object.entries(perms)) {
					if (permKey === "contents" && permVal !== "read") {
						errors.push(`release-build job '${jobName}' must not request contents: ${String(permVal)}.`);
					}
					if (!["contents", "id-token", "attestations"].includes(permKey)) {
						errors.push(`release-build job '${jobName}' declares unexpected permission '${permKey}'.`);
					}
				}
				if (perms.contents !== "read") {
					errors.push(`release-build job '${jobName}' must specify contents: read.`);
				}
			}

			const steps = Array.isArray(job.steps) ? job.steps : [];
			if (steps.length === 0) {
				errors.push(`Job '${jobName}' in ${kind} has no steps.`);
			}
			for (const step of steps) {
				if (isPlainObject(step) && step["continue-on-error"] === true) {
					errors.push(`Step in ${kind}/${jobName} must not set continue-on-error: true.`);
				}
				if (isPlainObject(step) && typeof step.if === "string" && !step.if.includes("${{") && exprReferencesSecrets(step.if)) {
					errors.push(`Step in ${kind}/${jobName} if condition must not reference repository secrets.`);
				}
				if (step && typeof step.uses === "string") {
					if (!PINNED_ACTION_RE.test(step.uses)) {
						errors.push(`Action '${step.uses}' in ${kind}/${jobName} must be pinned to a full 40-hex commit SHA.`);
					}
					if (step.uses.startsWith("actions/attest@")) {
						foundAttest = true;
						if (kind === "ci") {
							errors.push("ci.yml must not run actions/attest.");
						}
					}
				}
				if (step && typeof step.run === "string") {
					for (const expr of extractWorkflowExpressions(step.run)) {
						if (UNTRUSTED_RUN_EXPR_RE.test(expr) || exprReferencesSecrets(expr)) {
							errors.push(
								`Unsafe direct expression interpolation in ${kind}/${jobName} run step; pass untrusted inputs/context via env.`,
							);
						}
					}
				}
			}
		}
		if (kind === "release-build" && !foundAttest) {
			errors.push("release-build.yml must invoke pinned actions/attest for release artifacts.");
		}
	}

	return { ok: errors.length === 0, errors };
}

export function verifyWorkflowsInRepo(rootDir) {
	const root = resolve(rootDir);
	const errors = [];
	const workflowsDir = join(root, ".github", "workflows");
	if (!existsSync(workflowsDir)) {
		return { ok: false, errors: ["Missing .github/workflows directory."] };
	}

	const targets = [
		{ file: "ci.yml", kind: "ci" },
		{ file: "release-build.yml", kind: "release-build" },
	];
	for (const { file, kind } of targets) {
		const fullPath = join(workflowsDir, file);
		if (!existsSync(fullPath)) {
			errors.push(`Missing workflow file .github/workflows/${file}`);
			continue;
		}
		const res = verifyWorkflowSecurity(readFileSync(fullPath, "utf8"), kind);
		if (!res.ok) {
			errors.push(...res.errors);
		}
	}

	return { ok: errors.length === 0, errors };
}

function validateProvenanceSchemaAndCommands(prov, dir, options, errors) {
	const allowIncomplete = options.allowIncomplete === true;
	if (!isPlainObject(prov)) {
		errors.push("provenance.json must be a JSON object.");
		return;
	}
	if (prov.schemaVersion !== 1) {
		errors.push(`provenance.json schemaVersion must be 1, found ${String(prov.schemaVersion)}.`);
	}
	if (prov.attestationType !== "local-build-metadata-only") {
		errors.push(
			`provenance.json attestationType must be 'local-build-metadata-only', found '${String(prov.attestationType)}'.`,
		);
	}
	if (prov.cryptographicAttestation !== false) {
		errors.push("Local provenance.json must explicitly set cryptographicAttestation: false.");
	}
	if (typeof prov.generatedAt !== "string" || prov.generatedAt.trim().length === 0 || Number.isNaN(Date.parse(prov.generatedAt))) {
		errors.push("provenance.json generatedAt must be a valid ISO-8601 timestamp.");
	}
	if (prov.repository !== REPO_SLUG) {
		errors.push(`provenance.json repository must be '${REPO_SLUG}', found '${String(prov.repository)}'.`);
	}

	if (!isPlainObject(prov.source)) {
		errors.push("provenance.json missing source object.");
	} else {
		if (typeof prov.source.commitSha !== "string" || !SHA_40_RE.test(prov.source.commitSha)) {
			errors.push("provenance.json source.commitSha must be a 40-hex SHA.");
		}
		if (typeof prov.source.treeSha !== "string" || !SHA_40_RE.test(prov.source.treeSha)) {
			errors.push("provenance.json source.treeSha must be a 40-hex SHA.");
		}
		if (prov.source.workingTreeClean !== true) {
			errors.push("provenance.json source.workingTreeClean must be true.");
		}
		if (typeof prov.source.expectedShaVerified !== "boolean") {
			errors.push("provenance.json source.expectedShaVerified must be a boolean.");
		}
		if (options.expectedCommitSha && prov.source.commitSha !== options.expectedCommitSha) {
			errors.push(`provenance.json source.commitSha mismatch: expected ${options.expectedCommitSha}, got ${prov.source.commitSha}.`);
		}
		if (options.expectedTreeSha && prov.source.treeSha !== options.expectedTreeSha) {
			errors.push(`provenance.json source.treeSha mismatch: expected ${options.expectedTreeSha}, got ${prov.source.treeSha}.`);
		}
	}

	if (!isPlainObject(prov.environment)) {
		errors.push("provenance.json missing environment object.");
	} else {
		if (typeof prov.environment.nodeVersion !== "string" || !/^v\d+\.\d+\.\d+/.test(prov.environment.nodeVersion)) {
			errors.push("provenance.json environment.nodeVersion must be a valid Node version string.");
		}
		if (typeof prov.environment.npmVersion !== "string" || !/^\d+\.\d+\.\d+/.test(prov.environment.npmVersion)) {
			errors.push("provenance.json environment.npmVersion must be a valid npm version string.");
		}
		if (typeof prov.environment.platform !== "string" || prov.environment.platform.trim().length === 0) {
			errors.push("provenance.json environment.platform must be a non-empty string.");
		}
		if (typeof prov.environment.arch !== "string" || prov.environment.arch.trim().length === 0) {
			errors.push("provenance.json environment.arch must be a non-empty string.");
		}
	}

	if (!isPlainObject(prov.lockfile)) {
		errors.push("provenance.json missing lockfile object.");
	} else {
		if (prov.lockfile.path !== "package-lock.json") {
			errors.push("provenance.json lockfile.path must be 'package-lock.json'.");
		}
		if (!Number.isInteger(prov.lockfile.lockfileVersion) || prov.lockfile.lockfileVersion < 2) {
			errors.push("provenance.json lockfile.lockfileVersion must be an integer >= 2.");
		}
		if (typeof prov.lockfile.sha256 !== "string" || !SHA256_HEX_RE.test(prov.lockfile.sha256)) {
			errors.push("provenance.json lockfile.sha256 must be a valid 64-hex SHA-256.");
		}
	}

	if (!isPlainObject(prov.pluginMetadata)) {
		errors.push("provenance.json missing pluginMetadata object.");
	} else {
		validateManifestFields(prov.pluginMetadata, errors, "provenance.json pluginMetadata", { requireDescription: false });
		if (prov.pluginMetadata.license !== "MIT") {
			errors.push(`provenance.json pluginMetadata.license must be 'MIT', found '${String(prov.pluginMetadata.license)}'.`);
		}
		if (prov.pluginMetadata.provenanceWriter !== prov.pluginMetadata.id) {
			errors.push("provenance.json pluginMetadata.provenanceWriter must match pluginMetadata.id.");
		}
		if (prov.pluginMetadata.provenanceWriterVersion !== prov.pluginMetadata.version) {
			errors.push("provenance.json pluginMetadata.provenanceWriterVersion must match pluginMetadata.version.");
		}
	}

	if (prov.verificationComplete !== undefined && typeof prov.verificationComplete !== "boolean") {
		errors.push("provenance.json verificationComplete must be a boolean when present.");
	}
	const skippedStepsSet = new Set();
	if (prov.skippedSteps !== undefined) {
		if (!Array.isArray(prov.skippedSteps)) {
			errors.push("provenance.json skippedSteps must be an array when present.");
		} else {
			for (const s of prov.skippedSteps) {
				if (typeof s !== "string" || !ALLOWED_SKIPPABLE_STEPS.has(s)) {
					errors.push(`provenance.json skippedSteps contains invalid or non-skippable step '${String(s)}'.`);
				} else if (skippedStepsSet.has(s)) {
					errors.push(`provenance.json skippedSteps contains duplicate step '${s}'.`);
				} else {
					skippedStepsSet.add(s);
				}
			}
		}
	}
	if (prov.skips !== undefined) {
		if (!isPlainObject(prov.skips)) {
			errors.push("provenance.json skips must be an object when present.");
		} else {
			for (const k of Object.keys(prov.skips)) {
				if (k !== "tests" && k !== "workflows") {
					errors.push(`provenance.json skips contains unexpected key '${k}'.`);
				}
			}
			if (typeof prov.skips.tests !== "boolean" || typeof prov.skips.workflows !== "boolean") {
				errors.push("provenance.json skips.tests and skips.workflows must be booleans.");
			}
		}
	}
	if (prov.skippedTests !== undefined && typeof prov.skippedTests !== "boolean") {
		errors.push("provenance.json skippedTests must be a boolean when present.");
	}
	if (prov.skippedWorkflows !== undefined && typeof prov.skippedWorkflows !== "boolean") {
		errors.push("provenance.json skippedWorkflows must be a boolean when present.");
	}

	if (!Array.isArray(prov.commands) || prov.commands.length === 0) {
		errors.push("provenance.json commands must be a non-empty array.");
	} else {
		const stepMap = new Map();
		const actualSkippedCommands = new Set();
		let seenCombinedVerify = false;

		for (const entry of prov.commands) {
			if (!isPlainObject(entry) || typeof entry.command !== "string" || entry.command.trim().length === 0) {
				errors.push("provenance.json contains malformed command entry.");
				continue;
			}
			const spec = CANONICAL_PROVENANCE_COMMANDS.get(entry.command);
			if (!spec) {
				errors.push(`provenance.json contains unrecognized command '${entry.command}'.`);
				continue;
			}
			if (spec.step === "verifyCombined") {
				if (seenCombinedVerify || stepMap.has("verifyRepo") || stepMap.has("verifyWorkflows")) {
					errors.push(`provenance.json contains conflicting or duplicate verification command '${entry.command}'.`);
					continue;
				}
				seenCombinedVerify = true;
				stepMap.set("verifyRepo", entry);
				stepMap.set("verifyWorkflows", entry);
			} else if (spec.step === "verifyRepo" || spec.step === "verifyWorkflows") {
				if (seenCombinedVerify || stepMap.has(spec.step)) {
					errors.push(`provenance.json contains conflicting or duplicate verification command '${entry.command}'.`);
					continue;
				}
				stepMap.set(spec.step, entry);
			} else {
				if (stepMap.has(spec.step)) {
					errors.push(`provenance.json contains duplicate or conflicting '${spec.step}' command '${entry.command}'.`);
					continue;
				}
				stepMap.set(spec.step, entry);
			}

			if (!["PASS", "FAIL", "SKIPPED"].includes(entry.status)) {
				errors.push(`provenance.json command '${entry.command}' has invalid status '${String(entry.status)}'.`);
			}
			if (typeof entry.durationMs !== "number" || !Number.isFinite(entry.durationMs) || entry.durationMs < 0) {
				errors.push(`provenance.json command '${entry.command}' has invalid durationMs.`);
			}
			if (entry.status === "PASS" && entry.exitCode !== 0) {
				errors.push(`provenance.json command '${entry.command}' marked PASS must have exitCode 0.`);
			}
			if (entry.status === "SKIPPED") {
				if (!spec.skippable) {
					errors.push(`provenance.json command '${entry.command}' cannot be skipped.`);
				}
				if (entry.exitCode !== null) {
					errors.push(`provenance.json skipped command '${entry.command}' must have exitCode null.`);
				}
				actualSkippedCommands.add(entry.command);
			}
			if (entry.status === "FAIL" || (entry.exitCode !== 0 && entry.exitCode !== null)) {
				errors.push(`provenance.json records non-passing command '${entry.command}' (status=${String(entry.status)}, exitCode=${String(entry.exitCode)}).`);
			}
		}

		for (const [label, item] of [
			["npm ci", stepMap.get("install")],
			["npm run typecheck", stepMap.get("typecheck")],
			["npm run build", stepMap.get("build")],
			["verifyRepoRelease", stepMap.get("verifyRepo")],
		]) {
			if (!item || item.status !== "PASS" || item.exitCode !== 0) {
				errors.push(`provenance.json missing passing required command '${label}'.`);
			}
		}

		const testEntry = stepMap.get("tests");
		const wfEntry = stepMap.get("verifyWorkflows");
		if (!testEntry) {
			errors.push("provenance.json missing 'npm test' command record.");
		}
		if (!wfEntry) {
			errors.push("provenance.json missing 'verifyWorkflowsInRepo' command record.");
		}

		const actualTestsSkipped = testEntry?.status === "SKIPPED";
		const actualWorkflowsSkipped = wfEntry?.status === "SKIPPED";
		const anyActualSkipped = actualSkippedCommands.size > 0;

		if (anyActualSkipped && !Array.isArray(prov.skippedSteps)) {
			errors.push("provenance.json must include skippedSteps when commands are skipped.");
		}
		if (Array.isArray(prov.skippedSteps)) {
			for (const s of skippedStepsSet) {
				if (!actualSkippedCommands.has(s)) {
					errors.push(`provenance.json skippedSteps lists '${s}' but command status is not SKIPPED.`);
				}
			}
			for (const s of actualSkippedCommands) {
				if (!skippedStepsSet.has(s)) {
					errors.push(`provenance.json command '${s}' is SKIPPED but missing from skippedSteps.`);
				}
			}
		}
		if (isPlainObject(prov.skips)) {
			if (prov.skips.tests !== actualTestsSkipped) {
				errors.push(`provenance.json skips.tests (${String(prov.skips.tests)}) contradicts npm test status (${String(testEntry?.status)}).`);
			}
			if (prov.skips.workflows !== actualWorkflowsSkipped) {
				errors.push(`provenance.json skips.workflows (${String(prov.skips.workflows)}) contradicts verifyWorkflowsInRepo status (${String(wfEntry?.status)}).`);
			}
		}
		if (prov.skippedTests !== undefined && prov.skippedTests !== actualTestsSkipped) {
			errors.push("provenance.json skippedTests contradicts npm test command status.");
		}
		if (prov.skippedWorkflows !== undefined && prov.skippedWorkflows !== actualWorkflowsSkipped) {
			errors.push("provenance.json skippedWorkflows contradicts verifyWorkflowsInRepo command status.");
		}

		if (anyActualSkipped && prov.verificationComplete !== false) {
			errors.push("provenance.json must set verificationComplete: false when any command is SKIPPED.");
		}
		if (!anyActualSkipped && prov.verificationComplete === false) {
			errors.push("provenance.json verificationComplete cannot be false when no commands are SKIPPED.");
		}
		if (prov.verificationComplete === true && (anyActualSkipped || skippedStepsSet.size > 0 || prov.skips?.tests === true || prov.skips?.workflows === true)) {
			errors.push("provenance.json verificationComplete cannot be true when skipped steps or skip flags are present.");
		}

		const hasAnySkipMarker =
			anyActualSkipped ||
			prov.verificationComplete === false ||
			skippedStepsSet.size > 0 ||
			prov.skippedTests === true ||
			prov.skippedWorkflows === true ||
			prov.skips?.tests === true ||
			prov.skips?.workflows === true;

		if (!allowIncomplete) {
			if (hasAnySkipMarker) {
				errors.push("provenance.json indicates incomplete or skipped verification (rejected by release verification).");
			}
			if (!testEntry || testEntry.status !== "PASS" || testEntry.exitCode !== 0) {
				errors.push("provenance.json missing passing required command 'npm test'.");
			}
			if (!wfEntry || wfEntry.status !== "PASS" || wfEntry.exitCode !== 0) {
				errors.push("provenance.json missing passing verification command 'verifyWorkflowsInRepo'.");
			}
		}
	}

	if (!isPlainObject(prov.artifacts)) {
		errors.push("provenance.json missing artifacts object.");
	} else {
		const artKeys = Object.keys(prov.artifacts).sort();
		const expectedSorted = [...EXPECTED_RELEASE_ASSETS].sort();
		if (artKeys.length !== expectedSorted.length || artKeys.some((k, i) => k !== expectedSorted[i])) {
			errors.push(
				`provenance.json artifacts keys [${artKeys.join(", ")}] must match exact expected release assets [${expectedSorted.join(", ")}].`,
			);
		}
		for (const asset of EXPECTED_RELEASE_ASSETS) {
			const meta = prov.artifacts[asset];
			const filePath = join(dir, asset);
			if (!isPlainObject(meta)) {
				errors.push(`provenance.json missing artifact metadata for ${asset}.`);
				continue;
			}
			if (typeof meta.sha256 !== "string" || !SHA256_HEX_RE.test(meta.sha256)) {
				errors.push(`provenance.json artifacts.${asset}.sha256 must be a 64-hex SHA-256.`);
			}
			if (!Number.isInteger(meta.bytes) || meta.bytes <= 0) {
				errors.push(`provenance.json artifacts.${asset}.bytes must be a positive integer.`);
			}
			if (existsSync(filePath) && !lstatSync(filePath).isSymbolicLink()) {
				const actualHash = sha256File(filePath);
				const actualBytes = statSync(filePath).size;
				if (meta.sha256 !== actualHash) {
					errors.push(`provenance.json sha256 mismatch for ${asset}.`);
				}
				if (meta.bytes !== actualBytes) {
					errors.push(`provenance.json bytes mismatch for ${asset}.`);
				}
			}
		}
	}

	if (prov.ci !== null && !isPlainObject(prov.ci)) {
		errors.push("provenance.json ci field must be null or an object.");
	}

	const serializedProv = JSON.stringify(prov);
	if (RAW_HOST_PATH_RE.test(serializedProv)) {
		errors.push("provenance.json must not contain raw host filesystem paths.");
	}
}

/**
 * Verify a staged release directory contains ONLY the allowed regular files,
 * valid SHA256SUMS.txt without duplicates, valid complete provenance.json schema,
 * and valid staged assets matching provenance metadata.
 * Note: local provenance.json is unsigned metadata and cannot prove authenticity against
 * an attacker who rewrites an entire unsigned directory.
 */
export function verifyReleaseDir(releaseDir, options = {}) {
	const dir = resolve(releaseDir);
	const errors = [];
	if (!existsSync(dir)) {
		return { ok: false, errors: [`Release directory does not exist: ${releaseDir}`] };
	}
	const dirStat = lstatSync(dir);
	if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
		return { ok: false, errors: [`Release directory must be a real directory (not a symlink or file): ${releaseDir}`] };
	}

	const entries = readdirSync(dir, { withFileTypes: true });
	for (const entry of entries) {
		const entryPath = join(dir, entry.name);
		const entryStat = lstatSync(entryPath);
		if (!entry.isFile() || entryStat.isSymbolicLink() || !entryStat.isFile()) {
			errors.push(`Unexpected non-file entry in release directory: ${entry.name}`);
			continue;
		}
		if (!ALLOWED_STAGED_FILES.has(entry.name)) {
			errors.push(`Disallowed extra file in release directory: ${entry.name}`);
		}
	}

	for (const required of [...EXPECTED_RELEASE_ASSETS, "provenance.json", "SHA256SUMS.txt"]) {
		const reqPath = join(dir, required);
		if (!existsSync(reqPath) || lstatSync(reqPath).isSymbolicLink() || !lstatSync(reqPath).isFile()) {
			errors.push(`Missing or non-regular staged release file: ${required}`);
		}
	}

	const sumsPath = join(dir, "SHA256SUMS.txt");
	if (existsSync(sumsPath) && !lstatSync(sumsPath).isSymbolicLink()) {
		const rawSums = readFileSync(sumsPath, "utf8");
		const trimmedTrailing = rawSums.replace(/\r?\n$/, "");
		if (trimmedTrailing.length === 0) {
			errors.push("SHA256SUMS.txt is empty.");
		} else {
			const lines = trimmedTrailing.split(/\r?\n/);
			const seen = new Set();
			for (const line of lines) {
				const m = line.match(/^([0-9a-f]{64})  ([^\s/\\]+)$/);
				if (!m) {
					errors.push(`Malformed SHA256SUMS.txt line: ${line}`);
					continue;
				}
				const [, expectedHash, fileName] = m;
				if (!EXPECTED_RELEASE_ASSETS.includes(fileName)) {
					errors.push(`Unexpected entry '${fileName}' in SHA256SUMS.txt.`);
					continue;
				}
				if (seen.has(fileName)) {
					errors.push(`Duplicate entry '${fileName}' in SHA256SUMS.txt.`);
					continue;
				}
				seen.add(fileName);
				const filePath = join(dir, fileName);
				if (existsSync(filePath) && !lstatSync(filePath).isSymbolicLink()) {
					const actualHash = sha256File(filePath);
					if (actualHash !== expectedHash) {
						errors.push(`SHA-256 mismatch for ${fileName}: expected ${expectedHash}, got ${actualHash}`);
					}
				}
			}
			for (const asset of EXPECTED_RELEASE_ASSETS) {
				if (!seen.has(asset)) {
					errors.push(`SHA256SUMS.txt missing checksum for ${asset}.`);
				}
			}
		}
	}

	const prov = readJsonObject(join(dir, "provenance.json"), errors, "provenance.json");
	if (prov) {
		validateProvenanceSchemaAndCommands(prov, dir, options, errors);
	}

	const stagedManifestPath = join(dir, "manifest.json");
	if (existsSync(stagedManifestPath) && !lstatSync(stagedManifestPath).isSymbolicLink()) {
		const stagedManifest = readJsonObject(stagedManifestPath, errors, "staged manifest.json");
		if (stagedManifest) {
			validateManifestFields(stagedManifest, errors, "staged manifest.json", { requireDescription: true });
			if (isPlainObject(prov?.pluginMetadata)) {
				for (const field of ["id", "name", "version", "minAppVersion", "author", "isDesktopOnly"]) {
					if (stagedManifest[field] !== prov.pluginMetadata[field]) {
						errors.push(
							`staged manifest.json ${field} ('${String(stagedManifest[field])}') does not match provenance.json pluginMetadata.${field} ('${String(prov.pluginMetadata[field])}').`,
						);
					}
				}
			}
		}
	}

	const stagedLicensePath = join(dir, "LICENSE");
	if (existsSync(stagedLicensePath) && !lstatSync(stagedLicensePath).isSymbolicLink()) {
		const expectedHolder = typeof prov?.pluginMetadata?.author === "string" ? prov.pluginMetadata.author : null;
		validateLicenseContent(readFileSync(stagedLicensePath, "utf8"), errors, "staged LICENSE", expectedHolder);
	}

	const stagedStylesPath = join(dir, "styles.css");
	if (existsSync(stagedStylesPath) && !lstatSync(stagedStylesPath).isSymbolicLink()) {
		if (readFileSync(stagedStylesPath, "utf8").trim().length === 0) {
			errors.push("staged styles.css must not be empty.");
		}
	}

	const mainJsPath = join(dir, "main.js");
	if (existsSync(mainJsPath) && !lstatSync(mainJsPath).isSymbolicLink()) {
		const bundleCheck = verifyBundleContent(readFileSync(mainJsPath, "utf8"));
		if (!bundleCheck.ok) {
			errors.push(...bundleCheck.errors);
		}
	}

	return { ok: errors.length === 0, errors };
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
	const args = { root: process.cwd(), releaseDir: null, json: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === "--root") {
			args.root = readCliOptionValue(argv, i++, a);
		} else if (a === "--release-dir") {
			args.releaseDir = readCliOptionValue(argv, i++, a);
		} else if (a === "--json") {
			args.json = true;
		} else {
			throw new Error(`Unknown or disallowed argument: ${a}`);
		}
	}
	return args;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		const opts = parseCliArgs(process.argv.slice(2));
		const repoRes = verifyRepoRelease(opts.root);
		const workflowRes = verifyWorkflowsInRepo(opts.root);
		const releaseDirRes = opts.releaseDir ? verifyReleaseDir(opts.releaseDir) : { ok: true, errors: [] };
		const allErrors = [...repoRes.errors, ...workflowRes.errors, ...releaseDirRes.errors];
		const summary = {
			ok: allErrors.length === 0,
			metadata: repoRes.metadata,
			bundle: repoRes.bundle,
			errors: allErrors,
		};
		if (opts.json) {
			console.log(JSON.stringify(summary, null, 2));
		} else if (summary.ok) {
			console.log(
				`PASS: verified ${summary.metadata?.id}@${summary.metadata?.version}, main.js sha256=${summary.bundle?.sha256} (${summary.bundle?.bytes} bytes), requires=${JSON.stringify(summary.bundle?.requires ?? [])}`,
			);
		} else {
			for (const err of allErrors) {
				console.error(`FAIL: ${err}`);
			}
		}
		process.exit(summary.ok ? 0 : 1);
	} catch (err) {
		console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
		process.exit(1);
	}
}
