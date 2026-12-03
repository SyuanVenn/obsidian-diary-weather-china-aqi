import { copyFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { build } from "/tmp/diary-g5-qa/node_modules/esbuild/lib/main.js";

const root = "/tmp/diary-g5-qa";
const outDir = "/tmp/diary-g5-evidence/prior-suites";

const sources = [
	["/tmp/diary-p53-qa3-evidence/prior-suites/g4-e2e-corrected.test.ts", "g4-e2e-corrected.test.ts"],
	["/tmp/diary-p53-qa3-evidence/prior-suites/p51-independent-qa.test.ts", "p51-independent-qa.test.ts"],
	["/tmp/diary-p53-qa3-evidence/prior-suites/p52-independent-qa-p53-adapted.test.ts", "p52-independent-qa-p53-adapted.test.ts"],
	["/tmp/diary-p53-qa3-evidence/prior-suites/p52-edge-probes-p53-adapted.test.ts", "p52-edge-probes-p53-adapted.test.ts"],
	["/tmp/diary-p53-qa3-evidence/independent/p53-independent-qa.test.ts", "p53-independent-qa.test.ts"],
	["/tmp/diary-p53-qa3-evidence/independent/p53-guard-probes.test.ts", "p53-guard-probes.test.ts"],
	["/tmp/diary-p53-qa3-evidence/independent/p53-resources-and-stress.test.ts", "p53-resources-and-stress.test.ts"],
	["/tmp/diary-p53-qa3-evidence/independent/p53-rework1-adversarial.test.ts", "p53-rework1-adversarial.test.ts"],
	["/tmp/diary-p53-qa3-evidence/independent/p53-rework2-adversarial.test.ts", "p53-rework2-adversarial.test.ts"],
	["/tmp/diary-g5-qa/docs/audit/evidence/p5-1/qa/prior-suites/acceptance.test.ts", "acceptance.test.ts"],
	["/tmp/diary-g5-qa/docs/audit/evidence/p5-1/qa/prior-suites/adversarial.test.ts", "adversarial.test.ts"],
	["/tmp/diary-g5-qa/docs/audit/evidence/p5-1/qa/prior-suites/p43-qa3-adversarial-p51-adapted.test.ts", "p43-qa3-adversarial-p51-adapted.test.ts"],
	["/tmp/diary-g5-qa/docs/audit/evidence/g4/prior-independent/p43-independent-corrected.test.ts", "p43-independent-corrected.test.ts"],
	["/tmp/diary-g5-qa/docs/audit/evidence/g4/prior-independent/p43-qa2-adversarial-caseb-explicit.test.ts", "p43-qa2-adversarial-caseb-explicit.test.ts"],
	["/tmp/diary-g5-qa/docs/audit/evidence/g4/prior-independent/rework-verification-nb1-fixed.test.ts", "rework-verification-nb1-fixed.test.ts"],
	["/tmp/diary-g5-qa/docs/audit/evidence/g4/prior-independent/semantic-coherence-probe.test.ts", "semantic-coherence-probe.test.ts"],
];

for (const [src, name] of sources) {
	if (!existsSync(src)) {
		throw new Error(`Missing source: ${src}`);
	}
	const raw = readFileSync(src, "utf8");
	const adapted = raw
		.replaceAll("/tmp/diary-p53-qa3/", "/tmp/diary-g5-qa/")
		.replaceAll("/tmp/diary-p51-qa/", "/tmp/diary-g5-qa/")
		.replaceAll("/tmp/diary-g4-qa/", "/tmp/diary-g5-qa/")
		.replaceAll('"/tmp/diary-p53-qa3"', '"/tmp/diary-g5-qa"')
		.replaceAll('"/tmp/diary-p51-qa"', '"/tmp/diary-g5-qa"')
		.replaceAll('"/tmp/diary-g4-qa"', '"/tmp/diary-g5-qa"');
	const dst = resolve(outDir, name);
	writeFileSync(dst, adapted, "utf8");

	let diffText = "";
	try {
		execFileSync("diff", ["-u", src, dst], { encoding: "utf8" });
	} catch (err) {
		diffText = err.stdout ?? "";
	}
	writeFileSync(resolve(outDir, `${name}.diff`), diffText, "utf8");

	const stem = name.replace(/\.test\.ts$/, "");
	await build({
		absWorkingDir: root,
		nodePaths: [resolve(root, "node_modules")],
		entryPoints: [dst],
		outfile: resolve(outDir, `.build/${stem}.cjs`),
		bundle: true,
		platform: "node",
		format: "cjs",
		target: "node20",
		sourcemap: "inline",
		alias: {
			obsidian: resolve(root, "test/stubs/obsidian.ts"),
		},
		logLevel: "warning",
	});
	console.log(`Built ${stem}.cjs`);
}
