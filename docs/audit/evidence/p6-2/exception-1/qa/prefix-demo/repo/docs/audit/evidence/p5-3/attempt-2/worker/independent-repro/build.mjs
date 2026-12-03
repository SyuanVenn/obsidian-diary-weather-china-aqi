import { build } from "/tmp/diary-p53-r1/node_modules/esbuild/lib/main.js";
import { resolve } from "node:path";

const root = "/tmp/diary-p53-r1";
const here = "/tmp/diary-p53-r1-evidence/independent-repro";
const entries = process.argv.slice(2);
for (const entry of entries) {
	const name = (entry.split("/").pop() || entry).replace(/\.test\.ts$/, "");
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
