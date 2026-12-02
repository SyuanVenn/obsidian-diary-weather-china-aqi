import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire("/tmp/diary-repair004-qa/package.json");
const esbuild = require("esbuild");

const EV = "/tmp/diary-repair004-qa-evidence";
const repo = "/tmp/diary-repair004-qa";
const testRel = "test/settings-rollback-race.test.ts";

for (const variant of ["baseline", "candidate"]) {
	const root = join(EV, `${variant}-root`);
	await esbuild.build({
		absWorkingDir: repo,
		entryPoints: [join(root, testRel)],
		outfile: join(EV, "probe-dist", `race-${variant}.cjs`),
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node20",
		sourcemap: "inline",
		nodePaths: [join(repo, "node_modules")],
		alias: { obsidian: join(root, "test", "stubs", "obsidian.ts") },
		logLevel: "warning",
	});
	console.log(`built race-${variant}`);
}
