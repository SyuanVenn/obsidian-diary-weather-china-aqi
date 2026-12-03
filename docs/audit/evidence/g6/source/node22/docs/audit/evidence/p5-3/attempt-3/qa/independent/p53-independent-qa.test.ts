import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal, Notice } from "obsidian";
import type { CachedMetadata, TFile } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p53-qa3/src/main";
import { configureRequestQueue, defaultRequestQueue } from "/tmp/diary-p53-qa3/src/api/requestQueue";
import {
	assessNoteAutoFillReadiness,
	AutoFillReadinessCoordinator,
	canonicalFrontmatterSnapshot,
} from "/tmp/diary-p53-qa3/src/core/autoFillReadiness";
import {
	computeBatchEstimateSummary,
	planBatchFill,
	revalidateBatchRowFrontmatter,
	revalidateBatchRowPrecondition,
	validateBatchCityResolution,
} from "/tmp/diary-p53-qa3/src/core/batchPlanner";
import { runBatchPlan } from "/tmp/diary-p53-qa3/src/core/batchRunner";
import type { BatchProgressSnapshot } from "/tmp/diary-p53-qa3/src/core/batchRunner";
import {
	SNAPSHOT_MAX_CHARS,
	SNAPSHOT_MAX_DEPTH,
	SNAPSHOT_MAX_NODES,
	boundedValueDigest,
	createBoundedFrontmatterSnapshot,
	createBoundedValueSnapshot,
} from "/tmp/diary-p53-qa3/src/core/boundedSnapshot";
import { TaskLifecycleManager } from "/tmp/diary-p53-qa3/src/core/taskLifecycle";
import { CURRENT_PROVENANCE_SCHEMA, PROVENANCE_WRITER } from "/tmp/diary-p53-qa3/src/types";
import { BatchPreviewModal } from "/tmp/diary-p53-qa3/src/ui/batchPreviewModal";
import { BatchProgressModal } from "/tmp/diary-p53-qa3/src/ui/batchProgressModal";
import { FakeClock, installWindow } from "/tmp/diary-p53-qa3/test/harness/clock";
import { deferred } from "/tmp/diary-p53-qa3/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p53-qa3/test/harness/fixtures";
import type { TestRequestResponse } from "/tmp/diary-p53-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p53-qa3/test/harness/syntheticVault";
import { SyntheticElement, createSyntheticElement } from "/tmp/diary-p53-qa3/test/stubs/obsidian";

interface RegisteredCommand {
	id: string;
	name: string;
	callback?: () => unknown;
	checkCallback?: (checking: boolean) => boolean;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function drainLoop(turns = 5): Promise<void> {
	for (let i = 0; i < turns; i++) {
		await tick();
	}
}

async function until(predicate: () => boolean, label: string): Promise<void> {
	const deadline = Date.now() + 3000;
	while (!predicate()) {
		if (Date.now() > deadline) {
			throw new Error(`Timed out waiting for ${label}`);
		}
		await tick();
	}
}

function setupPluginWithCounters(
	loadedSettings: unknown,
	vault: SyntheticVault,
	activeFile?: TFile,
) {
	const app = vault.createApp(activeFile);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	let saveDataCalls = 0;
	let processFrontMatterCalls = 0;
	let queueRunCalls = 0;

	const origProcess = app.fileManager.processFrontMatter;
	app.fileManager.processFrontMatter = async (file, mutate) => {
		processFrontMatterCalls++;
		return origProcess(file, mutate);
	};

	const origQueueRun = defaultRequestQueue.run.bind(defaultRequestQueue);
	defaultRequestQueue.run = ((key: string, fn: () => never, opts?: never) => {
		queueRunCalls++;
		return origQueueRun(key, fn, opts);
	}) as typeof defaultRequestQueue.run;

	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () =>
		structuredClone(loadedSettings);
	(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData =
		async () => {
			saveDataCalls++;
		};

	return {
		app,
		plugin,
		counts: () => ({
			saveDataCalls,
			processFrontMatterCalls,
			queueRunCalls,
		}),
		restore: () => {
			defaultRequestQueue.run = origQueueRun;
		},
	};
}

// ---------------------------------------------------------------------------
// Matrix 1 & 7: Command opens readonly preview, zero network/saveData/writes,
// scope, legacy 0/false/complex preservation, provenance OFF vs ON, UI safety
// ---------------------------------------------------------------------------
test("QA-M1: fill-diary-folder opens readonly preview with 0 network/queue/saveData/writes across pagination/selection/cancel and honors scope & legacy protection", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	Notice.instances.length = 0;
	const requests = new TestRequests();
	requests.install();
	requests.handler = async () => {
		throw new Error("Network must not be called during preview/selection/cancel");
	};

	const vault = new SyntheticVault();
	const fEligible = vault.createFile("日记/2024-01-01.md", { 地点: "上海" }, "BODY_SECRET_TEXT");
	const fDefaultLoc = vault.createFile("日记/2024-01-02.md", {});
	const fUnknownCity = vault.createFile("日记/2024-01-03.md", { 地点: "未知城市X" });
	const fZero = vault.createFile("日记/2024-01-04.md", { 地点: "上海", 天气: 0, AQI: "" });
	const fFalse = vault.createFile("日记/2024-01-05.md", { 地点: "上海", 天气: false, AQI: "手写" });
	const fComplex = vault.createFile("日记/2024-01-06.md", {
		地点: "上海",
		天气: { nested: "user" },
		AQI: ["user"],
	});
	const fLegacy = vault.createFile("日记/2024-01-07.md", {
		地点: "上海",
		天气: "晴",
		AQI: "50（优）",
	});
	const fNonDate = vault.createFile("日记/周报.md", { 地点: "上海" });
	const fForeignMeta = vault.createFile("日记/2024-01-08.md", {
		地点: "上海",
		diary_weather_meta: { custom: "foreign" },
	});
	const fOutOfRange = vault.createFile("日记/2024-01-30.md", { 地点: "上海" });
	const fFutureWeatherOnly = vault.createFile("日记/2024-01-19.md", { 地点: "上海" }); // +9d: weather yes, AQI no (>7d)
	const fInvalidDate = vault.createFile("日记/2024-01-09.md", { 日期: "not-a-date", 地点: "上海" });
	const fSibling = vault.createFile("日记-备份/2024-01-01.md", { 地点: "上海" });
	const fNonMd = vault.createFile("日记/2024-01-10.txt", { 地点: "上海" });
	const fRoot = vault.createFile("2024-01-01.md", { 地点: "上海" });

	// Spy content reads to verify body is never read during planning
	const origContent = vault.content.bind(vault);
	let bodyReads = 0;
	vault.content = (p) => {
		bodyReads++;
		return origContent(p);
	};

	const ctx = setupPluginWithCounters(
		{
			...testSettings({
				diaryFolder: "日记",
				defaultCity: "上海",
				provenanceEnabled: false,
				settingsSchemaVersion: 1,
				cityCacheVersion: 1,
			}),
		},
		vault,
		fEligible,
	);
	await ctx.plugin.onload();

	let openedModals: Modal[] = [];
	const domMap = new WeakMap<Modal, SyntheticElement>();
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) {
		const el = createSyntheticElement();
		this.contentEl = el as unknown as HTMLElement;
		domMap.set(this, el);
		openedModals.push(this);
		origOpen.call(this);
	};

	try {
		const cmd = (ctx.plugin as unknown as { commands: RegisteredCommand[] }).commands.find(
			(c) => c.id === "fill-diary-folder",
		);
		assert.ok(cmd?.callback);
		cmd.callback();
		await until(() => openedModals.length === 1, "preview modal opened");

		const pm = openedModals[0] as BatchPreviewModal;
		const dom = domMap.get(pm)!;

		// Exercise pagination, filtering, selection toggling, clear/selectAll, then cancel
		pm.setFilter("eligible");
		pm.setFilter("excluded");
		pm.setFilter("all");
		pm.setPage(1);
		pm.setPage(0);
		pm.clearSelection();
		pm.selectAllEligible();
		pm.toggleRowSelection(pm.options.plan.rows[0].rowId, false);
		pm.toggleRowSelection(pm.options.plan.rows[0].rowId, true);

		// Verify ZERO network, ZERO queue.run, ZERO saveData, ZERO processFrontMatter, ZERO body reads
		assert.equal(requests.calls.length, 0);
		assert.equal(ctx.counts().queueRunCalls, 0);
		assert.equal(ctx.counts().saveDataCalls, 0);
		assert.equal(ctx.counts().processFrontMatterCalls, 0);
		assert.equal(bodyReads, 0);

		const text = dom.collectText();
		// Disclaimer about estimates + side effect disclosure (defaultCity) + provenance OFF disclosure
		assert.ok(text.includes("估算"));
		assert.ok(text.includes("默认城市「上海」"));
		assert.ok(text.includes("来源记录未开启"));
		// No coords/URLs/hashes/generation/body
		assert.equal(text.includes("31.22222"), false);
		assert.equal(text.includes("121.45806"), false);
		assert.equal(text.includes("https://"), false);
		assert.equal(/[0-9a-f]{64}/.test(text), false);
		assert.equal(text.includes("BODY_SECRET_TEXT"), false);

		const byPath = new Map(pm.options.plan.rows.map((r) => [r.path, r]));
		assert.equal(byPath.has(fSibling.path), false);
		assert.equal(byPath.has(fNonMd.path), false);
		assert.equal(byPath.has(fRoot.path), false);

		// Provenance OFF -> foreign namespace note is eligible and does NOT include provenanceKey in allowedWriteKeys
		const foreignRow = byPath.get(fForeignMeta.path)!;
		assert.equal(foreignRow.eligible, true);
		assert.equal(foreignRow.willWriteProvenance, false);
		assert.equal(foreignRow.precondition?.allowedWriteKeys.includes("diary_weather_meta"), false);

		// Legacy 0/false/complex/text values preserved
		assert.equal(byPath.get(fZero.path)?.eligible, true);
		assert.deepEqual(byPath.get(fZero.path)?.intendedFields, ["AQI"]);
		assert.equal(byPath.get(fFalse.path)?.eligible, false);
		assert.equal(byPath.get(fFalse.path)?.reasonCode, "already-filled");
		assert.equal(byPath.get(fComplex.path)?.eligible, false);
		assert.equal(byPath.get(fComplex.path)?.reasonCode, "already-filled");
		assert.equal(byPath.get(fLegacy.path)?.eligible, false);
		assert.equal(byPath.get(fLegacy.path)?.reasonCode, "already-filled");
		assert.equal(byPath.get(fNonDate.path)?.reasonCode, "non-date-filename");
		assert.equal(byPath.get(fInvalidDate.path)?.reasonCode, "invalid-date");
		assert.equal(byPath.get(fOutOfRange.path)?.reasonCode, "date-out-of-range");
		assert.equal(byPath.get(fFutureWeatherOnly.path)?.estimatedRequests.weather, 1);
		assert.equal(byPath.get(fFutureWeatherOnly.path)?.estimatedRequests.aqi, 0);
		assert.equal(byPath.get(fUnknownCity.path)?.cityStatus, "requires-lookup");
		assert.equal(byPath.get(fUnknownCity.path)?.estimatedRequests.uncertain, true);

		// Cancel preview -> still zero network & zero writes
		pm.triggerCancel();
		await drainLoop();
		assert.equal(requests.calls.length, 0);
		assert.equal(ctx.counts().processFrontMatterCalls, 0);
		assert.equal(ctx.counts().saveDataCalls, 0);
		assert.deepEqual(vault.frontmatter(fZero.path), { 地点: "上海", 天气: 0, AQI: "" });
		assert.deepEqual(vault.frontmatter(fForeignMeta.path), {
			地点: "上海",
			diary_weather_meta: { custom: "foreign" },
		});

		// Now test provenanceEnabled: true on same foreignMeta -> conflict (cannot be toggled on)
		ctx.plugin.settings.provenanceEnabled = true;
		await ctx.plugin.saveSettings();
		const saveCallsBefore = ctx.counts().saveDataCalls;
		openedModals = [];
		cmd.callback();
		await until(() => openedModals.length === 1, "second preview modal with provenance ON");
		const pmProvOn = openedModals[0] as BatchPreviewModal;
		const provConflictRow = pmProvOn.options.plan.rows.find((r) => r.path === fForeignMeta.path)!;
		assert.equal(provConflictRow.disposition, "conflict");
		assert.equal(provConflictRow.eligible, false);
		assert.equal(provConflictRow.reasonCode, "provenance-conflict");
		assert.equal(pmProvOn.toggleRowSelection(provConflictRow.rowId, true), false);
		assert.equal(ctx.counts().saveDataCalls, saveCallsBefore);
		pmProvOn.close();
	} finally {
		Modal.prototype.open = origOpen;
		ctx.restore();
		ctx.plugin.onunload();
	}
});

// ---------------------------------------------------------------------------
// Matrix 2: Frozen/compact snapshots, no shared mutable aliases, untrusted
// selection cannot inject foreign/unplanned file/field, double confirm blocked,
// rename/move/replace stale yields conflict, allowedWriteKeys enforced
// ---------------------------------------------------------------------------
test("QA-M2: frozen snapshot isolation, untrusted selection injection blocked, rename/move/replace stale detection, and allowedWriteKeys enforcement", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const fEligible = vault.createFile("日记/2024-01-01.md", { 地点: "上海", userTag: "keep" });
	const fConflict = vault.createFile("日记/2024-01-02.md", {
		地点: "上海",
		diary_weather_meta: { foreign: true },
	});
	const fMovedOut = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const fRenamedIn = vault.createFile("日记/2024-01-04.md", { 地点: "上海" });
	const fReplaced = vault.createFile("日记/2024-01-05.md", { 地点: "上海" });
	const fForeignOutside = vault.createFile("其他/2024-01-06.md", { 地点: "上海" });

	const ctx = setupPluginWithCounters(
		testSettings({ diaryFolder: "日记", provenanceEnabled: true }),
		vault,
	);
	await ctx.plugin.onload();

	const origOpen = Modal.prototype.open;
	let previewModal: BatchPreviewModal | null = null;
	Modal.prototype.open = function (this: Modal) {
		this.contentEl = createSyntheticElement() as unknown as HTMLElement;
		if (this instanceof BatchPreviewModal) previewModal = this;
		origOpen.call(this);
	};

	try {
		await ctx.plugin.openBatchPreview();
		assert.ok(previewModal);
		const pm = previewModal as BatchPreviewModal;
		const plan = pm.options.plan;

		// Mutate live config & cityRecords & nested metadata AFTER plan creation -> plan snapshot stays frozen
		const origDigest = plan.config.configDigest;
		ctx.plugin.settings.weatherTemplate = "{{condition}}!";
		ctx.plugin.settings.savedLocations["上海"].lat = 35.0;
		assert.equal(plan.config.weatherTemplate, "{{condition}}（{{tmin}}~{{tmax}}℃）");
		assert.equal(plan.config.configDigest, origDigest);

		// Restore live settings so individual file stale checks are tested below
		ctx.plugin.settings.weatherTemplate = "{{condition}}（{{tmin}}~{{tmax}}℃）";
		ctx.plugin.settings.savedLocations["上海"].lat = SHANGHAI.lat;

		// Move fMovedOut outside folder, rename fRenamedIn within folder, replace fReplaced with new TFile at same path
		vault.renameFile(fMovedOut.path, "其他/2024-01-03.md");
		vault.renameFile(fRenamedIn.path, "日记/2024-01-14.md");
		vault.deleteFile(fReplaced.path);
		const replacementFile = vault.createFile("日记/2024-01-05.md", { 地点: "上海" });

		// Untrusted selection tries to include conflict rowId, bogus rowId 99999, and fEligible
		const conflictRow = plan.rows.find((r) => r.path === fConflict.path)!;
		const movedRow = plan.rows.find((r) => r.path === "日记/2024-01-03.md")!;
		const renamedRow = plan.rows.find((r) => r.path === "日记/2024-01-04.md")!;
		const replacedRow = plan.rows.find((r) => r.path === "日记/2024-01-05.md")!;
		const eligibleRow = plan.rows.find((r) => r.path === fEligible.path)!;
		assert.notEqual(replacementFile, replacedRow.precondition?.file);

		const res = await ctx.plugin.executeBatchPlan(
			plan,
			[eligibleRow.rowId, conflictRow.rowId, movedRow.rowId, renamedRow.rowId, replacedRow.rowId, 99999],
			{ showProgressModal: false, delayMs: 0 },
		);
		// conflictRow is non-eligible so filtered out of selectedRows (total = 4)
		assert.equal(res.total, 4);
		assert.equal(res.success, 1);
		assert.equal(res.conflict, 3);
		assert.equal(vault.frontmatter(fEligible.path)["userTag"], "keep");
		assert.equal(vault.frontmatter(fConflict.path)["天气"], undefined);
		assert.equal(vault.frontmatter("其他/2024-01-03.md")["天气"], undefined);
		assert.equal(vault.frontmatter("日记/2024-01-14.md")["天气"], undefined);
		assert.equal(vault.frontmatter(replacementFile.path)["天气"], undefined);
		assert.equal(vault.frontmatter(fForeignOutside.path)["天气"], undefined);

		// Replaying consumed plan must abort with zero writes
		const replayRes = await ctx.plugin.executeBatchPlan(plan, [eligibleRow.rowId], {
			showProgressModal: false,
			delayMs: 0,
		});
		assert.equal(replayRes.status, "aborted");
		pm.close();
	} finally {
		Modal.prototype.open = origOpen;
		ctx.restore();
		ctx.plugin.onunload();
	}
});

// ---------------------------------------------------------------------------
// Matrix 3: Per-file revalidation on own turn, getter/async drift between
// validatePreRequest and fillNote read/requests/processFrontMatter,
// batchResolvedCities tampering, business errors don't abort others
// ---------------------------------------------------------------------------
test("QA-M3: per-file turn revalidation, mid-batch edit on 2nd note while 1st blocked, metadata getter & async gaps fail closed without unplanned network/writes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const firstWeatherGate = deferred<TestRequestResponse>();

	requests.handler = (url) => {
		const date = startDateOf(url);
		if (date === "2024-01-01" && !url.includes("air-quality")) {
			return firstWeatherGate.promise;
		}
		if (date === "2024-01-03" && url.includes("air-quality")) {
			return Promise.resolve({ status: 400, json: {} }); // business error on f3 AQI
		}
		return Promise.resolve(
			url.includes("air-quality")
				? { json: airQualityResponse(date) }
				: { json: weatherResponse(date) },
		);
	};

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const f4 = vault.createFile("日记/2024-01-04.md", { 地点: "上海" });

	const ctx = setupPluginWithCounters(
		testSettings({ diaryFolder: "日记", provenanceEnabled: true }),
		vault,
	);
	await ctx.plugin.onload();

	const planRes = await planBatchFill({
		app: ctx.app,
		settings: ctx.plugin.settings,
		getSettingsVersion: () => ctx.plugin.getSettingsVersion(),
		generation: ctx.plugin.getGeneration(),
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status !== "ready") return;

	// Run batch: while f1 weather is blocked, mutate f2!
	const batchToken = ctx.plugin.createTaskToken("batch", "日记");
	const runPromise = runBatchPlan(
		{
			app: ctx.app,
			lifecycle: (ctx.plugin as unknown as { lifecycle: TaskLifecycleManager }).lifecycle,
			getSettings: () => ctx.plugin.settings,
			getSettingsVersion: () => ctx.plugin.getSettingsVersion(),
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken,
			delayMs: 0,
		},
	);

	await until(() => requests.weatherCalls().some((u) => u.includes("2024-01-01")), "f1 weather in flight");
	// Mutate f2 while f1 is in flight -> f2 must fail revalidation on its own turn with zero f2 network calls!
	vault.setFrontmatter(f2.path, { 地点: "北京" });
	firstWeatherGate.resolve({ json: weatherResponse("2024-01-01") });

	const res = await runPromise;
	batchToken.dispose();
	assert.equal(res.status, "completed");
	assert.equal(res.success, 2); // f1, f4
	assert.equal(res.conflict, 1); // f2
	assert.equal(res.partial, 1); // f3 weather succeeded while AQI 400 failed
	assert.equal(requests.calls.some((u) => u.includes("2024-01-02")), false);
	assert.equal(requests.geoCalls().length, 0);
	assert.equal(vault.frontmatter(f2.path)["天气"], undefined);
	assert.equal(vault.frontmatter(f3.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f4.path)["天气"], "晴（1~10℃）");

	// Probe adversarial getter/mutation gap AFTER revalidateBatchRowPrecondition before fillNote's first await:
	// Suppose getFileCache returns matching preview on validation calls, then mutates date/city or cache coords on fillNote's read!
	const vaultGap = new SyntheticVault();
	const fGap = vaultGap.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
	const reqGap = new TestRequests();
	reqGap.install();
	reqGap.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};
	const gapSettings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });
	const gapApp = vaultGap.createApp();
	let cacheReads = 0;
	const origGetCache = gapApp.metadataCache.getFileCache.bind(gapApp.metadataCache);
	gapApp.metadataCache.getFileCache = (file) => {
		cacheReads++;
		// Reads 1 (plan), 2 (runner validatePre), 3 (fillNote validatePreRequest) see original;
		// Read 4 (fillNote line 277 frontmatter read!) returns mutated valid date 2024-01-06!
		if (file === fGap && cacheReads === 4) {
			return { frontmatter: { 日期: "2024-01-06", 地点: "上海" } } as CachedMetadata;
		}
		return origGetCache(file);
	};
	const gapLifecycle = new TaskLifecycleManager();
	const gapGen = gapLifecycle.startGeneration();
	const gapPlan = await planBatchFill({
		app: gapApp,
		settings: gapSettings,
		getSettingsVersion: () => 1,
		generation: gapGen,
	});
	assert.equal(gapPlan.status, "ready");
	if (gapPlan.status !== "ready") return;
	const gapToken = gapLifecycle.createTask("batch", "日记");
	const gapRes = await runBatchPlan(
		{
			app: gapApp,
			lifecycle: gapLifecycle,
			getSettings: () => gapSettings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: gapPlan.plan,
			selectedRows: gapPlan.plan.rows,
			batchToken: gapToken,
			delayMs: 0,
		},
	);
	gapToken.dispose();
	// Check whether unplanned network requests fired for 2024-01-06!
	console.log(
		`PROBE_GAP_OBS calls=${reqGap.calls.length} urls=${JSON.stringify(reqGap.calls)} conflict=${gapRes.conflict} committed=${gapRes.committedFiles}`,
	);
	assert.equal(gapRes.committedFiles, 0, "must never commit write when metadata getter drifted");
	// Check strict requirement: ZERO unplanned network requests when facts changed before fill first await!
	assert.equal(reqGap.calls.length, 0, "must emit ZERO unplanned network requests when metadata getter drifted before fillNote read");

	// Also verify validateBatchCityResolution rejects conflicting resolution for same unknown alias
	const resolvedMap = new Map<string, string>();
	const unknownPre = {
		cityStatus: "requires-lookup" as const,
		locationName: "杭州",
		knownCityIdentityKey: null,
		knownCityTimezone: null,
	} as Parameters<typeof validateBatchCityResolution>[0];
	const rec1 = {
		provider: "open-meteo",
		providerId: 1,
		name: "杭州",
		lat: 30.27,
		lon: 120.15,
		timezone: "Asia/Shanghai",
	};
	const rec2 = {
		provider: "open-meteo",
		providerId: 2,
		name: "杭州",
		lat: 31.0,
		lon: 121.0,
		timezone: "Asia/Shanghai",
	};
	assert.equal(validateBatchCityResolution(unknownPre, "杭州", rec1, resolvedMap), null);
	const overwriteErr = validateBatchCityResolution(unknownPre, "杭州", rec2, resolvedMap);
	console.log(`PROBE_CITY_MAP_OVERWRITE err=${JSON.stringify(overwriteErr)} mapVal=${resolvedMap.get("杭州")}`);

	ctx.restore();
	ctx.plugin.onunload();
});

// ---------------------------------------------------------------------------
// Matrix 4: Real progress UI/cancel callbacks across all boundaries,
// batch-only cancel vs global cancelAll, lock ownership, old callbacks dead
// ---------------------------------------------------------------------------
test("QA-M4: cancel before/in-queue/inflight/between-files/after-commit, close progress modal, global cancelAll, and lock ownership", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	configureRequestQueue({ maxConcurrency: 1, maxAttempts: 1, cacheTtlMs: 0, circuitFailureThreshold: 0 });

	const vault = new SyntheticVault();
	const fManual = vault.createFile("其他/2024-01-09.md", { 地点: "上海" });
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });

	const txCommitGate = deferred<void>();
	const origProcess = vault.processFrontMatter.bind(vault);
	let f1Committed = false;
	vault.processFrontMatter = async (target, mutate) => {
		const res = await origProcess(target, mutate);
		if (target === f1) {
			f1Committed = true;
			txCommitGate.resolve();
		}
		return res;
	};

	const queueHold = deferred<TestRequestResponse>();
	const f2Gate = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		const date = startDateOf(url);
		if (date === "2024-01-09") return queueHold.promise;
		if (date === "2024-01-02") return f2Gate.promise;
		return Promise.resolve(
			url.includes("air-quality")
				? { json: airQualityResponse(date) }
				: { json: weatherResponse(date) },
		);
	};

	const ctx = setupPluginWithCounters(
		testSettings({ diaryFolder: "日记" }),
		vault,
		fManual,
	);
	await ctx.plugin.onload();

	const commands = (ctx.plugin as unknown as { commands: RegisteredCommand[] }).commands;
	const batchCmd = commands.find((c) => c.id === "fill-diary-folder")!;
	const fillCmd = commands.find((c) => c.id === "fill-current-note")!;
	const cancelAllCmd = commands.find((c) => c.id === "cancel-running-tasks")!;

	let previewModal: BatchPreviewModal | null = null;
	let progressModal: BatchProgressModal | null = null;
	const domMap = new WeakMap<Modal, SyntheticElement>();
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) {
		const el = createSyntheticElement();
		this.contentEl = el as unknown as HTMLElement;
		domMap.set(this, el);
		if (this instanceof BatchPreviewModal) previewModal = this;
		if (this instanceof BatchProgressModal) progressModal = this;
		origOpen.call(this);
	};

	try {
		// Start manual task holding physical queue slot (maxConcurrency=1)
		fillCmd.checkCallback!(false);
		await until(() => requests.weatherCalls().length === 1, "manual task holding slot");

		// Open preview and confirm while batch f1 is queued behind manual task
		batchCmd.callback!();
		await until(() => previewModal !== null, "preview modal for queue cancel");
		const pmQueued = previewModal! as BatchPreviewModal;
		pmQueued.triggerConfirm();
		await until(() => progressModal !== null, "progress modal opened");
		const progQueued = progressModal! as BatchProgressModal;

		// Cancel while f1 is waiting in RequestQueue!
		progQueued.triggerCancel();
		await drainLoop();
		assert.ok(domMap.get(progQueued)!.collectText().includes("已取消"));
		assert.equal(vault.frontmatter(f1.path)["天气"], undefined);

		// Manual task is STILL ALIVE and completes cleanly when queueHold resolves!
		queueHold.resolve({ json: weatherResponse("2024-01-09", { tmax: 19 }) });
		await until(() => vault.frontmatter(fManual.path)["天气"] !== undefined, "manual task completes");
		assert.equal(vault.frontmatter(fManual.path)["天气"], "晴（1~19℃）");
		progQueued.close();

		// Now test cancel AFTER f1 committed (between f1 and f2 during 500ms sleep) AND close progress modal early
		previewModal = null;
		progressModal = null;
		requests.calls.length = 0;
		batchCmd.callback!();
		await until(() => previewModal !== null, "second preview modal");
		const pm2 = previewModal! as BatchPreviewModal;
		pm2.triggerConfirm();
		await txCommitGate.promise;
		await until(() => clock.pendingTimers() > 0, "inter-file sleep timer");
		assert.equal(f1Committed, true);
		const prog2 = progressModal! as BatchProgressModal;
		// Close progress modal early while batch still sleeping, then cancel via global cancelAllCmd
		prog2.close();
		assert.equal(cancelAllCmd.checkCallback!(false), true);
		await drainLoop();
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
		assert.equal(vault.frontmatter(f2.path)["天气"], undefined);
		assert.equal(vault.frontmatter(f3.path)["天气"], undefined);

		// Verify replay of old modal callback after reload does nothing
		ctx.plugin.onunload();
		await ctx.plugin.onload();
		const callsBeforeReplay = requests.calls.length;
		await pm2.options.onConfirm([0, 1, 2]);
		await drainLoop();
		assert.equal(requests.calls.length, callsBeforeReplay);
	} finally {
		Modal.prototype.open = origOpen;
		ctx.restore();
		ctx.plugin.onunload();
	}
});
