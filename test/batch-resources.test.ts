import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal } from "obsidian";
import type { TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import { configureRequestQueue } from "../src/api/requestQueue";
import { BatchPreviewModal } from "../src/ui/batchPreviewModal";
import { BatchProgressModal } from "../src/ui/batchProgressModal";
import { FakeClock, installWindow } from "./harness/clock";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";
import { SyntheticElement, createSyntheticElement } from "./stubs/obsidian";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function makeSyntheticDate(index: number): string {
	const base = Date.UTC(2021, 0, 1) + index * 86_400_000;
	return new Date(base).toISOString().slice(0, 10);
}

test("1000 synthetic eligible writable notes plan and execute with bounded tasks, timers, queue slots, and paginated DOM", async () => {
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
	for (let i = 0; i < 1000; i++) {
		const date = makeSyntheticDate(i);
		const file = vault.createFile(`日记/${date}.md`, {
			日期: date,
			地点: "上海",
		});
		files.push(file);
	}

	const app = vault.createApp(files[0]);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () => ({
		...testSettings({ diaryFolder: "日记", provenanceEnabled: true }),
	});
	(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData =
		async () => {};
	await plugin.onload();

	let previewModal: BatchPreviewModal | null = null;
	let progressModal: BatchProgressModal | null = null;
	let previewDom: SyntheticElement | null = null;
	let progressDom: SyntheticElement | null = null;
	let peakPreviewDomNodes = 0;
	let peakProgressDomNodes = 0;

	const getPreviewDom = (): SyntheticElement => {
		assert.ok(previewDom);
		return previewDom;
	};
	const getProgressDom = (): SyntheticElement | null => progressDom;
	const closeProgressModal = (): void => {
		progressModal?.close();
	};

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
		if (previewDom) {
			peakPreviewDomNodes = Math.max(peakPreviewDomNodes, previewDom.countNodes());
		}
		if (progressDom) {
			peakProgressDomNodes = Math.max(peakProgressDomNodes, progressDom.countNodes());
		}
	};

	let peakActiveTasks = 0;
	let peakPendingTimers = 0;
	let planSummaryUtf8Bytes = 0;
	let planRowsUtf8Bytes = 0;
	let avgRowUtf8Bytes = 0;

	try {
		const planStart = Date.now();
		const previewStatus = await plugin.openBatchPreview();
		const planDurationMs = Date.now() - planStart;
		assert.equal(previewStatus, "previewed");
		assert.ok(previewModal);
		const pm = previewModal as BatchPreviewModal;
		assert.equal(pm.options.plan.rows.length, 1000);
		assert.equal(pm.options.plan.summary.eligibleCount, 1000);

		// Verify paginated DOM stays bounded across page navigation
		pm.setPage(1);
		peakPreviewDomNodes = Math.max(peakPreviewDomNodes, getPreviewDom().countNodes());
		pm.setPage(39);
		peakPreviewDomNodes = Math.max(peakPreviewDomNodes, getPreviewDom().countNodes());
		assert.ok(
			peakPreviewDomNodes <= 200,
			`Expected bounded paginated preview DOM <= 200 nodes, got ${peakPreviewDomNodes}`,
		);

		// Verify plan row metadata does not store whole frontmatter/body clones (actual UTF-8 bytes)
		planSummaryUtf8Bytes = Buffer.byteLength(
			JSON.stringify(pm.options.plan.summary),
			"utf8",
		);
		assert.ok(planSummaryUtf8Bytes < 4096);
		const rowPayload = pm.options.plan.rows.map((r) => ({
			...r,
			file: r.file.path,
			precondition: r.precondition
				? { ...r.precondition, file: r.precondition.file.path }
				: null,
		}));
		planRowsUtf8Bytes = Buffer.byteLength(JSON.stringify(rowPayload), "utf8");
		avgRowUtf8Bytes = Math.round(planRowsUtf8Bytes / pm.options.plan.rows.length);
		assert.ok(
			avgRowUtf8Bytes < 2048,
			`Expected compact O(1) per-row snapshot <2048 UTF-8 B, got ${avgRowUtf8Bytes}B`,
		);

		const execStart = Date.now();
		const execPromise = plugin.executeBatchPlan(
			pm.options.plan,
			pm.getSelectedRowIds(),
			{ previewToken: pm.options.token, previewGeneration: pm.options.token.generation },
		);
		pm.close();

		let executionDone = false;
		let result: Awaited<typeof execPromise> | undefined;
		void execPromise.then((res) => {
			executionDone = true;
			result = res;
		});

		// Drive FakeClock deterministically without real 500ms wall waits
		while (!executionDone) {
			peakActiveTasks = Math.max(peakActiveTasks, plugin.getActiveTaskCount());
			peakPendingTimers = Math.max(peakPendingTimers, clock.pendingTimers());
			const pDom = getProgressDom();
			if (pDom) {
				peakProgressDomNodes = Math.max(
					peakProgressDomNodes,
					pDom.countNodes(),
				);
			}
			if (clock.pendingTimers() > 0) {
				clock.advance(500);
			}
			await tick();
		}
		const executionDurationMs = Date.now() - execStart;

		assert.ok(result);
		assert.equal(result.status, "completed");
		assert.equal(result.total, 1000);
		assert.equal(result.success, 1000);
		assert.equal(result.committedFiles, 1000);
		assert.equal(result.committedFields, 2000);

		// Verify all 1000 notes actually received weather + AQI + provenance
		for (const file of files) {
			const fm = vault.frontmatter(file.path);
			assert.equal(fm["天气"], "晴（1~10℃）");
			assert.equal(fm["AQI"], "50（优）");
			assert.ok(fm["diary_weather_meta"]);
		}

		// Verify bounded peaks
		assert.ok(
			peakActiveTasks <= 3,
			`Expected bounded active tasks <= 3, got ${peakActiveTasks}`,
		);
		assert.ok(
			peakPendingTimers <= 2,
			`Expected bounded pending timers <= 2, got ${peakPendingTimers}`,
		);
		assert.ok(
			requests.maxActive <= 2,
			`Expected queue concurrency <= 2, got ${requests.maxActive}`,
		);
		assert.ok(
			peakProgressDomNodes <= 30,
			`Expected O(1) progress modal DOM <= 30 nodes, got ${peakProgressDomNodes}`,
		);
		assert.equal(plugin.getActiveTaskCount(), 0);
		assert.equal(clock.pendingTimers(), 0);

		if (process.env.DIARY_PRINT_RESOURCE_EVIDENCE === "1") {
			console.log(
				JSON.stringify({
					RESOURCE_EVIDENCE: {
						syntheticNotes: 1000,
						committedFiles: result.committedFiles,
						committedFields: result.committedFields,
						planDurationMs,
						executionDurationMs,
						peakActiveTasks,
						peakPendingTimers,
						peakQueueConcurrency: requests.maxActive,
						peakPreviewDomNodes,
						peakProgressDomNodes,
						planSummaryUtf8Bytes,
						planRowsUtf8Bytes,
						avgRowUtf8Bytes,
						httpRequestsExecuted: requests.calls.length,
						finalActiveTasks: plugin.getActiveTaskCount(),
						finalPendingTimers: clock.pendingTimers(),
					},
				}),
			);
		}
	} finally {
		Modal.prototype.open = origOpen;
		closeProgressModal();
		plugin.onunload();
	}
});

test("cooperative yield allows cancel and unload mid-planning across 1000 notes without opening modal", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	for (let i = 0; i < 1000; i++) {
		vault.createFile(`日记/${makeSyntheticDate(i)}.md`, { 地点: "上海" });
	}
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () =>
		testSettings({ diaryFolder: "日记" });
	(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData =
		async () => {};
	await plugin.onload();

	let modalOpened = false;
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function () {
		modalOpened = true;
	};

	try {
		let chunksYielded = 0;
		const planPromise = plugin.openBatchPreview({
			chunkSize: 50,
			yieldChunk: async () => {
				chunksYielded++;
				if (chunksYielded === 2) {
					plugin.cancelActiveTasks("user-cancelled");
				}
			},
		});
		const status = await planPromise;
		assert.equal(status, "cancelled");
		assert.equal(chunksYielded, 2);
		assert.equal(modalOpened, false);
		assert.equal(requests.calls.length, 0);
		assert.equal(plugin.getActiveTaskCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
	} finally {
		Modal.prototype.open = origOpen;
		plugin.onunload();
	}
});
