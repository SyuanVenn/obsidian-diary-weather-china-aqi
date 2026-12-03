import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { build } from "/tmp/diary-g5-qa/node_modules/esbuild/lib/main.js";

const src = "/tmp/diary-g5-evidence/prior-suites/p43-independent-corrected.test.ts";
const dst = "/tmp/diary-g5-evidence/prior-suites/p43-independent-corrected-p5-adapted.test.ts";
let text = readFileSync(src, "utf8");

const old3b = `	modal.onCancel?.();
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), before, "cancel writes nothing");

	// 2) Confirm via modal callback -> writes only weather adopted-match
	await modal.onConfirm(["weather"]);`;

const new3b = `	modal.onCancel?.();
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), before, "cancel writes nothing");
	// P5.1 contract: cancelled modal session blocks subsequent onConfirm on same session
	await modal.onConfirm(["weather"]);
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), before, "cancelled modal blocks confirm");

	// 2) Reopen fresh modal and confirm -> writes only weather adopted-match
	const reopened: ProvenancePreviewOptions[] = [];
	const origOpen2 = Modal.prototype.open;
	Modal.prototype.open = function (this: { options?: ProvenancePreviewOptions }) {
		if (this.options) reopened.push(this.options);
	};
	try {
		adoptCmd.checkCallback?.(false);
		await flushMicrotasks();
	} finally {
		Modal.prototype.open = origOpen2;
	}
	assert.equal(reopened.length, 1);
	await reopened[0].onConfirm(["weather"]);`;

if (!text.includes(old3b)) throw new Error("old3b not found");
text = text.replace(old3b, new3b);

const old4a = `	rbModals[0].onCancel?.();
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), beforeRollback);

	// Concurrency lock test: while runFill is holding this.processing, confirmRollback cannot race
	const fillGate = deferred<{ json: unknown }>();
	const origHandler = h.requests.handler;
	h.requests.handler = async () => fillGate.promise;
	// Force fill on another field / note? Same file lock!
	const fillRunning = h.internals.runFill(h.activeFile!, true);
	await flushMicrotasks();
	await rbModals[0].onConfirm(["weather"]);`;

const new4a = `	rbModals[0].onCancel?.();
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), beforeRollback);
	// P5.1 contract: cancelled modal blocks confirm; reopen fresh modal for lock-contention test
	await rbModals[0].onConfirm(["weather"]);
	await flushMicrotasks();
	assert.deepEqual(h.vault.frontmatter("2024-01-01.md"), beforeRollback);
	const rbModalsFresh = captureOpenedModals(() => {
		rollbackCmd.checkCallback?.(false);
	});
	assert.equal(rbModalsFresh.length, 1);

	// Concurrency lock test: while runFill is holding this.processing, confirmRollback cannot race
	const fillGate = deferred<{ json: unknown }>();
	const origHandler = h.requests.handler;
	h.requests.handler = async () => fillGate.promise;
	// Force fill on another field / note? Same file lock!
	const fillRunning = h.internals.runFill(h.activeFile!, true);
	await flushMicrotasks();
	await rbModalsFresh[0].onConfirm(["weather"]);`;

if (!text.includes(old4a)) throw new Error("old4a not found");
text = text.replace(old4a, new4a);

// Also fix repeat confirmation in 3b to use reopened[0]
const oldRepeat = `	// 3) Repeat confirmation (stale/single-use) -> conflict, zero writes
	const snapshotAfterConfirm = structuredClone(after);
	await modal.onConfirm(["weather"]);`;
const newRepeat = `	// 3) Repeat confirmation (stale/single-use) -> conflict, zero writes
	const snapshotAfterConfirm = structuredClone(after);
	await reopened[0].onConfirm(["weather"]);`;
if (!text.includes(oldRepeat)) throw new Error("oldRepeat not found");
text = text.replace(oldRepeat, newRepeat);

writeFileSync(dst, text, "utf8");
let diffText = "";
try {
	execFileSync("diff", ["-u", src, dst], { encoding: "utf8" });
} catch (err) {
	diffText = err.stdout ?? "";
}
writeFileSync("/tmp/diary-g5-evidence/prior-suites/p43-independent-corrected-p5-adapted.test.ts.diff", diffText, "utf8");

await build({
	absWorkingDir: "/tmp/diary-g5-qa",
	nodePaths: ["/tmp/diary-g5-qa/node_modules"],
	entryPoints: [dst],
	outfile: "/tmp/diary-g5-evidence/prior-suites/.build/p43-independent-corrected-p5-adapted.cjs",
	bundle: true,
	platform: "node",
	format: "cjs",
	target: "node20",
	sourcemap: "inline",
	alias: { obsidian: "/tmp/diary-g5-qa/test/stubs/obsidian.ts" },
	logLevel: "warning",
});
