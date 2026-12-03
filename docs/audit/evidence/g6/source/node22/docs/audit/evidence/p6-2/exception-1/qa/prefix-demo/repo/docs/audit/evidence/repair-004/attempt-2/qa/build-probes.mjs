import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire("/tmp/diary-repair004-qa2/package.json");
const esbuild = require("esbuild");

const EV = resolve("/tmp/diary-repair004-qa2-evidence");
const repo = "/tmp/diary-repair004-qa2";
const template = await readFile(
	"/tmp/diary-repair004-qa-evidence/probe-src/probe-template.ts",
	"utf8",
);

const variants = [
	{ name: "orig9260790", root: join(EV, "roots", "orig9260790") },
	{ name: "baseline0deeb2b", root: join(EV, "roots", "baseline0deeb2b") },
	{ name: "candidate4025c84", root: join(EV, "roots", "candidate4025c84") },
];

await mkdir(join(EV, "probe-dist"), { recursive: true });
await mkdir(join(EV, "probe-src"), { recursive: true });

for (const variant of variants) {
	const source = template
		.replaceAll("__ROOT__", variant.root)
		.replaceAll("__VARIANT__", variant.name);
	const entry = join(EV, "probe-src", `entry-${variant.name}.ts`);
	await writeFile(entry, source);
	await esbuild.build({
		absWorkingDir: repo,
		entryPoints: [entry],
		outfile: join(EV, "probe-dist", `${variant.name}.cjs`),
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
	console.log(`built ${variant.name}`);
}
