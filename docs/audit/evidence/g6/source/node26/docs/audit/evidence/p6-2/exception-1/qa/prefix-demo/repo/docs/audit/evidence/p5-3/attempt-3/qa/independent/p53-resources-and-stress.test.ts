import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal } from "obsidian";
import type { CachedMetadata, TFile } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p53-qa3/src/main";
import { configureRequestQueue } from "/tmp/diary-p53-qa3/src/api/requestQueue";
import {
	AutoFillReadinessCoordinator,
	canonicalFrontmatterSnapshot,
} from "/tmp/diary-p53-qa3/src/core/autoFillReadiness";
import {
	boundedValueDigest,
	createBoundedFrontmatterSnapshot,
} from "/tmp/diary-p53-qa3/src/core/boundedSnapshot";
import { TaskLifecycleManager } from "/tmp/diary-p53-qa3/src/core/taskLifecycle";
import { BatchPreviewModal } from "/tmp/diary-p53-qa3/src/ui/batchPreviewModal";
import { BatchProgressModal } from "/tmp/diary-p53-qa3/src/ui/batchProgressModal";
import { FakeClock, installWindow } from "/tmp/diary-p53-qa3/test/harness/clock";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p53-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p53-qa3/test/harness/syntheticVault";
import { SyntheticElement, createSyntheticElement } from "/tmp/diary-p53-qa3/test/stubs/obsidian";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function makeSyntheticDate(index: number): string {
	return new Date(Date.UTC(2021, 0, 1) + index * 86_400_000).toISOString().slice(0, 10);
}

async function run1000NotesBatch(concurrency: 1 | 2) {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	configureRequestQueue({
		maxConcurrency: 2,
		maxAttempts: 1,
		cacheTtlMs: 300_000,
		cacheMaxEntries: 64,
		circuitFailureThreshold: 0,
	});
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const files: TFile[] = [];
	const bigExtraBody = "PRIVATE_BODY_".repeat(100);
	const bigFrontmatterNote = { unrelatedLarge: "Z".repeat(4000) };
	for (let i = 0; i < 1000; i++) {
		const date = makeSyntheticDate(i);
		const file = vault.createFile(
			`日记/${date}.md`,
			{ 日期: date, 地点: "上海", ...bigFrontmatterNote },
			bigExtraBody,
		);
		files.push(file);
	}

	const app = vault.createApp(files[0]);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () => ({
		...testSettings({
			diaryFolder: "日记",
			provenanceEnabled: true,
			settingsSchemaVersion: 1,
			cityCacheVersion: 1,
		}),
	});
	(plugin as unknown as { saveData(): Promise<void> }).saveData = async () => {};
	await plugin.onload();

	let previewModal: BatchPreviewModal | null = null;
	let progressModal: BatchProgressModal | null = null;
	let previewDom: SyntheticElement | null = null;
	let progressDom: SyntheticElement | null = null;
	let peakPreviewDomNodes = 0;
	let peakProgressDomNodes = 0;
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) {
		const el = createSyntheticElement();
		this.contentEl = el as unknown as HTMLElement;
		if (this instanceof BatchPreviewModal) {
			previewModal = this;
			previewDom = el;
		} else if (this instanceof BatchProgressModal) {
			progressModal = this;
			progressDom = el;
		}
		origOpen.call(this);
		if (previewDom) peakPreviewDomNodes = Math.max(peakPreviewDomNodes, previewDom.countNodes());
		if (progressDom) peakProgressDomNodes = Math.max(peakProgressDomNodes, progressDom.countNodes());
	};

	try {
		const planStart = Date.now();
		const status = await plugin.openBatchPreview({ concurrency });
		const planDurationMs = Date.now() - planStart;
		assert.equal(status, "previewed");
		assert.ok(previewModal);
		const pm = previewModal as BatchPreviewModal;

		// Pagination & filter DOM bounds check across 1000 rows
		pm.setFilter("eligible");
		pm.setPage(1);
		peakPreviewDomNodes = Math.max(peakPreviewDomNodes, previewDom!.countNodes());
		pm.setPage(39);
		peakPreviewDomNodes = Math.max(peakPreviewDomNodes, previewDom!.countNodes());
		assert.ok(peakPreviewDomNodes <= 200, `Expected <=200 preview DOM nodes, got ${peakPreviewDomNodes}`);

		// Measure ACTUAL serialized plan.rows metadata size (not just plan.summary!)
		const rowPayload = pm.options.plan.rows.map((r) => ({
			...r,
			file: r.file.path,
			precondition: r.precondition
				? { ...r.precondition, file: r.precondition.file.path }
				: null,
		}));
		const planRowsBytes = Buffer.byteLength(JSON.stringify(rowPayload), "utf8");
		const avgRowBytes = Math.round(planRowsBytes / pm.options.plan.rows.length);
		// Must NOT clone the 4000-byte unrelatedLarge frontmatter or 1200-byte body into each row!
		assert.ok(avgRowBytes < 2048, `Expected compact O(1) per-row snapshot <2048B (unrelated fm=4000B, body=1200B), got ${avgRowBytes}B`);

		let peakActiveTasks = 0;
		let peakPendingTimers = 0;
		let peakOpenModals = 0;
		const lifecycle = (plugin as unknown as { lifecycle: TaskLifecycleManager }).lifecycle;
		const openModals = (plugin as unknown as { openModals: Set<Modal> }).openModals;

		const execStart = Date.now();
		let done = false;
		let result: Awaited<ReturnType<typeof plugin.executeBatchPlan>> | undefined;
		const execPromise = plugin
			.executeBatchPlan(pm.options.plan, pm.getSelectedRowIds(), {
				previewToken: pm.options.token,
				previewGeneration: pm.options.token.generation,
				concurrency,
			})
			.then((res) => {
				done = true;
				result = res;
				return res;
			});
		pm.close();

		while (!done) {
			peakActiveTasks = Math.max(peakActiveTasks, lifecycle.activeTaskCount());
			peakPendingTimers = Math.max(peakPendingTimers, clock.pendingTimers());
			peakOpenModals = Math.max(peakOpenModals, openModals.size);
			if (progressDom) {
				peakProgressDomNodes = Math.max(peakProgressDomNodes, progressDom.countNodes());
			}
			if (clock.pendingTimers() > 0) {
				clock.advance(500);
			}
			await tick();
		}
		await execPromise;
		const executionDurationMs = Date.now() - execStart;

		assert.ok(result);
		assert.equal(result.status, "completed");
		assert.equal(result.total, 1000);
		assert.equal(result.success, 1000);
		assert.equal(result.committedFiles, 1000);
		assert.equal(result.committedFields, 2000);

		for (const f of files) {
			const fm = vault.frontmatter(f.path);
			assert.equal(fm["天气"], "晴（1~10℃）");
			assert.equal(fm["AQI"], "50（优）");
			assert.ok(fm["diary_weather_meta"]);
		}

		assert.ok(requests.maxActive <= 2);
		assert.ok(peakActiveTasks <= 3);
		assert.ok(peakPendingTimers <= 3);
		assert.ok(peakProgressDomNodes <= 30);

		(progressModal as BatchProgressModal | null)?.close();
		assert.equal(lifecycle.activeTaskCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(openModals.size, 0);

		return {
			concurrency,
			syntheticNotes: 1000,
			committedFiles: result.committedFiles,
			committedFields: result.committedFields,
			planDurationMs,
			executionDurationMs,
			planRowsBytes,
			avgRowBytes,
			peakActiveTasks,
			peakPendingTimers,
			peakQueueConcurrency: requests.maxActive,
			peakPreviewDomNodes,
			peakProgressDomNodes,
			peakOpenModals,
			httpRequestsExecuted: requests.calls.length,
			finalActiveTasks: lifecycle.activeTaskCount(),
			finalPendingTimers: clock.pendingTimers(),
			finalOpenModals: openModals.size,
		};
	} finally {
		Modal.prototype.open = origOpen;
		plugin.onunload();
	}
}

test("QA-R1: 1000 eligible writable notes planning & execution (concurrency=1 and concurrency=2) + mid-execution cancel", async () => {
	const statsC1 = await run1000NotesBatch(1);
	const statsC2 = await run1000NotesBatch(2);

	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	configureRequestQueue({ maxConcurrency: 2, maxAttempts: 1, cacheTtlMs: 0, circuitFailureThreshold: 0 });
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};
	const vault = new SyntheticVault();
	for (let i = 0; i < 1000; i++) {
		const date = makeSyntheticDate(i);
		vault.createFile(`日记/${date}.md`, { 日期: date, 地点: "上海" });
	}
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () =>
		testSettings({ diaryFolder: "日记", settingsSchemaVersion: 1, cityCacheVersion: 1 });
	(plugin as unknown as { saveData(): Promise<void> }).saveData = async () => {};
	await plugin.onload();

	let pm: BatchPreviewModal | null = null;
	let prog: BatchProgressModal | null = null;
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) {
		this.contentEl = createSyntheticElement() as unknown as HTMLElement;
		if (this instanceof BatchPreviewModal) pm = this;
		if (this instanceof BatchProgressModal) prog = this;
		origOpen.call(this);
	};
	try {
		await plugin.openBatchPreview();
		assert.ok(pm);
		const pmLocal = pm as BatchPreviewModal;
		let cancelledDone = false;
		let cancelRes: Awaited<ReturnType<typeof plugin.executeBatchPlan>> | undefined;
		const execPromise = plugin
			.executeBatchPlan(pmLocal.options.plan, pmLocal.getSelectedRowIds(), {
				previewToken: pmLocal.options.token,
				previewGeneration: pmLocal.options.token.generation,
			})
			.then((r) => {
				cancelledDone = true;
				cancelRes = r;
				return r;
			});
		pmLocal.close();

		let steps = 0;
		while (!cancelledDone) {
			if (steps === 10 && prog) {
				(prog as BatchProgressModal).triggerCancel();
			}
			if (clock.pendingTimers() > 0) {
				clock.advance(500);
			}
			await tick();
			steps++;
		}
		await execPromise;
		assert.ok(cancelRes);
		assert.equal(cancelRes.status, "cancelled");
		assert.ok(cancelRes.committedFiles >= 1 && cancelRes.committedFiles < 1000);
		assert.equal(cancelRes.processed + cancelRes.notStarted, 1000);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(plugin.getActiveTaskCount(), 0);

		console.log(
			JSON.stringify({
				QA_RESOURCE_SUMMARY: {
					concurrency1: statsC1,
					concurrency2: statsC2,
					midBatchCancel1000: {
						committedFiles: cancelRes.committedFiles,
						processed: cancelRes.processed,
						notStarted: cancelRes.notStarted,
					},
				},
			}),
		);
	} finally {
		Modal.prototype.open = origOpen;
		plugin.onunload();
	}
});

test("QA-R2: P52-NB1 boundedSnapshot stress (wide sparse array, wide object, very long string, throwing accessor/Proxy) + AutoFillReadiness recovery", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);

	// 1. Wide sparse array (10M length)
	const sparse = new Array(10_000_000);
	sparse[0] = "x";
	const sparseObj = { arr: sparse };
	const sparseStart = performance.now();
	const sparseRes = createBoundedFrontmatterSnapshot(sparseObj);
	const sparseMs = performance.now() - sparseStart;
	assert.equal(sparseRes.ok, false);
	assert.equal(sparseRes.status, "node-limit");
	assert.equal(sparseRes.canonical, null);

	// 2. Wide plain object (200,000 keys) - measure snapshot call alone
	const wideObj: Record<string, number> = {};
	for (let i = 0; i < 200_000; i++) {
		wideObj[`k_${199_999 - i}`] = i;
	}
	const wideStart = performance.now();
	const wideRes = createBoundedFrontmatterSnapshot(wideObj);
	const wideMs = performance.now() - wideStart;
	assert.equal(wideRes.ok, false);
	assert.equal(wideRes.status, "node-limit");
	assert.equal(wideRes.canonical, null);

	// 3. Very long string (20,000,000 chars) - measure snapshot call alone
	const longStr = "a".repeat(20_000_000);
	const longObj = { text: longStr };
	const longStart = performance.now();
	const longRes = createBoundedFrontmatterSnapshot(longObj);
	const longMs = performance.now() - longStart;
	assert.equal(longRes.ok, false);
	assert.equal(longRes.status, "size-limit");
	assert.equal(longRes.canonical, null);

	// 4. Throwing accessor & throwing Proxy
	const throwingGetter: Record<string, unknown> = { 日期: "2024-01-01" };
	Object.defineProperty(throwingGetter, "evil", {
		enumerable: true,
		get() {
			throw new Error("boom getter");
		},
	});
	const getterRes = createBoundedFrontmatterSnapshot(throwingGetter);
	assert.equal(getterRes.ok, false);
	assert.equal(getterRes.canonical, null);

	let proxyError: unknown = null;
	try {
		const throwingProxy = new Proxy(
			{},
			{
				getPrototypeOf() {
					throw new Error("proxy proto boom");
				},
			},
		);
		const proxyRes = createBoundedFrontmatterSnapshot(throwingProxy);
		assert.equal(proxyRes.ok, false);
	} catch (err) {
		proxyError = err;
	}

	console.log(
		`PROBE_BOUNDED_STRESS sparse10MMs=${sparseMs.toFixed(2)} wide200kMs=${wideMs.toFixed(2)} long20MMs=${longMs.toFixed(2)} proxyUncaught=${proxyError ? String(proxyError) : "none"}`,
	);

	// 5. Integration: AutoFillReadinessCoordinator fails closed on malformed/oversized snapshot,
	//    then recovers cleanly when valid metadata arrives before deadline!
	const vault = new SyntheticVault();
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();
	const settings = testSettings({
		diaryFolder: "日记",
		autoFillOnCreate: true,
		autoFillDelayMs: 500,
	});
	const dispatched: string[] = [];
	const skipped: Array<{ path: string; reason: string }> = [];
	const coordinator = new AutoFillReadinessCoordinator({
		app: vault.createApp(),
		lifecycle,
		getSettings: () => settings,
		getSettingsVersion: () => 1,
		hasSettingsIssues: () => false,
		getDiaryFolderPath: () => "日记",
		onDispatch: async (f) => {
			dispatched.push(f.path);
		},
		onSkip: (f, reason) => {
			skipped.push({ path: f.path, reason });
		},
	});

	const badNote = vault.createFile("日记/2024-01-01.md", {});
	const badFm = { 日期: "2024-01-01", 地点: "上海", bad: BigInt(7) };
	vault.setFileCacheOverride(badNote.path, { frontmatter: badFm } as CachedMetadata);
	coordinator.handleCreate(badNote);
	coordinator.handleMetadataChanged(badNote, "", { frontmatter: badFm } as CachedMetadata);
	clock.advance(8500);
	await tick();
	assert.deepEqual(dispatched, []);
	assert.deepEqual(skipped, [{ path: badNote.path, reason: "unsafe-frontmatter" }]);

	const recoverNote = vault.createFile("日记/2024-01-02.md", {});
	vault.setFileCacheOverride(recoverNote.path, { frontmatter: badFm } as CachedMetadata);
	coordinator.handleCreate(recoverNote);
	coordinator.handleMetadataChanged(recoverNote, "", { frontmatter: badFm } as CachedMetadata);
	clock.advance(1000);
	assert.deepEqual(dispatched, []);
	const goodFm = { 日期: "2024-01-02", 地点: "上海" };
	vault.setFileCacheOverride(recoverNote.path, { frontmatter: goodFm } as CachedMetadata);
	coordinator.handleMetadataChanged(recoverNote, "", { frontmatter: goodFm } as CachedMetadata);
	clock.advance(500);
	await tick();
	assert.deepEqual(dispatched, [recoverNote.path]);

	coordinator.reset();
	assert.equal(boundedValueDigest({ a: 1 }).ok, true);
	assert.equal(canonicalFrontmatterSnapshot({ a: 1, b: [true, null, undefined] }), '{"a":1,"b":[true,null,__undefined__]}');
});
