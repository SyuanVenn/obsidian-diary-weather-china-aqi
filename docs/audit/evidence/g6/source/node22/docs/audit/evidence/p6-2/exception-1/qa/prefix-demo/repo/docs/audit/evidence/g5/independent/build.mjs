import { build } from "/tmp/diary-g5-qa/node_modules/esbuild/lib/main.js";
import { resolve } from "node:path";

const root = "/tmp/diary-g5-qa";
const here = "/tmp/diary-g5-evidence/independent";
await build({
	absWorkingDir: root,
	nodePaths: [resolve(root, "node_modules")],
	entryPoints: [resolve(here, "g5-cross-adversarial.test.ts")],
	outfile: resolve(here, ".build/g5-cross-adversarial.cjs"),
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
