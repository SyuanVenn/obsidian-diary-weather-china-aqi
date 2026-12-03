import { build } from "/tmp/diary-p43-qa/node_modules/esbuild/lib/main.js";
import { resolve } from "node:path";

const root = "/tmp/diary-p43-qa";
const here = "/tmp/diary-p43-qa-agy-retry-evidence/independent";
const entries = process.argv.slice(2);
if (entries.length === 0) {
	throw new Error("usage: node build.mjs <entry.test.ts> ...");
}
for (const entry of entries) {
	const name = entry.split("/").pop().replace(/\.test\.ts$/, "");
	await build({
		absWorkingDir: root,
		nodePaths: [resolve(root, "node_modules")],
		entryPoints: [resolve(here, entry)],
		outfile: resolve(here, `.build/${name}.cjs`),
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node20",
		sourcemap: "inline",
		alias: {
			obsidian: resolve(root, "test/stubs/obsidian.ts"),
		},
		logLevel: "info",
	});
}
