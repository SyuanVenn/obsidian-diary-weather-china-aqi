import { readFile, writeFile, mkdir, copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire("/tmp/diary-repair004-qa3/package.json");
const esbuild = require("esbuild");

const EV = "/tmp/diary-repair004-qa3-evidence";
const repo = "/tmp/diary-repair004-qa3";
const testSource = "/tmp/diary-repair004-qa3/test/settings-version-race.test.ts";

const variants = ["orig9260790", "baseline4025c84", "candidate85f7faf"];
await mkdir(join(EV, "probe-dist"), { recursive: true });

for (const name of variants) {
	const root = join(EV, "roots", name);
	const entry = join(root, "test", "settings-version-race.test.ts");
	await copyFile(testSource, entry);
	await esbuild.build({
		absWorkingDir: root,
		entryPoints: [entry],
		outfile: join(EV, "probe-dist", `race-${name}.cjs`),
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node20",
		sourcemap: "inline",
		nodePaths: [join(repo, "node_modules")],
		alias: { obsidian: join(root, "test", "stubs", "obsidian.ts") },
		logLevel: "warning",
	});
	console.log(`built race-${name}`);
}
