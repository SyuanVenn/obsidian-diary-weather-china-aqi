import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire("/tmp/diary-repair004-qa2/package.json");
const esbuild = require("esbuild");
const EV = resolve("/tmp/diary-repair004-qa2-evidence");
const repo = "/tmp/diary-repair004-qa2";

for (const variant of ["orig9260790", "baseline0deeb2b", "candidate4025c84"]) {
	const root = join(EV, "roots", variant);
	await esbuild.build({
		absWorkingDir: repo,
		entryPoints: [join(root, "test", "settings-rollback-race.test.ts")],
		outfile: join(EV, "probe-dist", `race2-${variant}.cjs`),
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node20",
		sourcemap: "inline",
		nodePaths: [join(repo, "node_modules")],
		alias: { obsidian: join(root, "test", "stubs", "obsidian.ts") },
		logLevel: "warning",
	});
	console.log(`built race2-${variant}`);
}
