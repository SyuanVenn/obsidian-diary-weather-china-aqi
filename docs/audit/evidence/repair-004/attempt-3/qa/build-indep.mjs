import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire("/tmp/diary-repair004-qa3/package.json");
const esbuild = require("esbuild");

const EV = "/tmp/diary-repair004-qa3-evidence";
const repo = "/tmp/diary-repair004-qa3";
const template = await readFile(join(EV, "probe-src", "indep-template.ts"), "utf8");

const variants = ["orig9260790", "baseline4025c84", "candidate85f7faf"];
await mkdir(join(EV, "probe-dist"), { recursive: true });

for (const name of variants) {
	const root = join(EV, "roots", name);
	const source = template
		.replaceAll("__ROOT__", root)
		.replaceAll("__VARIANT__", name);
	const entry = join(EV, "probe-src", `indep-entry-${name}.ts`);
	await writeFile(entry, source);
	await esbuild.build({
		absWorkingDir: repo,
		entryPoints: [entry],
		outfile: join(EV, "probe-dist", `indep-${name}.cjs`),
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node20",
		sourcemap: "inline",
		nodePaths: [join(repo, "node_modules")],
		alias: { obsidian: join(root, "test", "stubs", "obsidian.ts") },
		logLevel: "warning",
	});
	console.log(`built indep-${name}`);
}
