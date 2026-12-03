import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire("/tmp/diary-repair004-qa3/package.json");
const esbuild = require("esbuild");

const EV = "/tmp/diary-repair004-qa3-evidence";
const repo = "/tmp/diary-repair004-qa3";

const variants = [
	{ name: "orig9260790", root: join(EV, "roots", "orig9260790") },
	{ name: "baseline4025c84", root: join(EV, "roots", "baseline4025c84") },
	{ name: "candidate85f7faf", root: join(EV, "roots", "candidate85f7faf") },
];

const suites = [
	{ template: join(EV, "probe-src", "probe-template.ts"), prefix: "" },
	{ template: join(EV, "probe-src", "probe2-template.ts"), prefix: "probe2-" },
];

await mkdir(join(EV, "probe-src"), { recursive: true });
await mkdir(join(EV, "probe-dist"), { recursive: true });

for (const suite of suites) {
	const template = await readFile(suite.template, "utf8");
	for (const variant of variants) {
		const source = template
			.replaceAll("__ROOT__", variant.root)
			.replaceAll("__VARIANT__", variant.name);
		const entry = join(EV, "probe-src", `${suite.prefix}entry-${variant.name}.ts`);
		await writeFile(entry, source);
		await esbuild.build({
			absWorkingDir: repo,
			entryPoints: [entry],
			outfile: join(EV, "probe-dist", `${suite.prefix}${variant.name}.cjs`),
			bundle: true,
			platform: "node",
			format: "cjs",
			target: "node20",
			sourcemap: "inline",
			nodePaths: [join(repo, "node_modules")],
			alias: {
				obsidian: join(variant.root, "test", "stubs", "obsidian.ts"),
			},
			logLevel: "warning",
		});
		console.log(`built ${suite.prefix}${variant.name}`);
	}
}
