import { build } from "esbuild";
import { readdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const testDir = join(root, "test");
const outDir = join(root, ".test-dist");

async function collectTestFiles(dir) {
	const entries = await readdir(dir, { withFileTypes: true });
	const files = [];
	for (const entry of entries) {
		const fullPath = join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...(await collectTestFiles(fullPath)));
		} else if (entry.name.endsWith(".test.ts")) {
			files.push(fullPath);
		}
	}
	return files;
}

const entryPoints = await collectTestFiles(testDir);
if (entryPoints.length === 0) {
	throw new Error("No *.test.ts files found under test/");
}

await rm(outDir, { recursive: true, force: true });

await build({
	absWorkingDir: root,
	entryPoints,
	outbase: testDir,
	outdir: outDir,
	outExtension: { ".js": ".cjs" },
	bundle: true,
	platform: "node",
	format: "cjs",
	target: "node20",
	sourcemap: "inline",
	alias: {
		obsidian: join(testDir, "stubs", "obsidian.ts"),
	},
	logLevel: "info",
});
