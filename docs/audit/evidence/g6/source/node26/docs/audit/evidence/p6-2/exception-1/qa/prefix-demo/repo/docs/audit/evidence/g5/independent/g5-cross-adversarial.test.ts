/**
 * G5 Independent Cross-Component Synthetic Adversarial Test Suite
 *
 * Imports ONLY production modules under review at /tmp/diary-g5-qa/src/*
 * and test harness/stubs (zero imports from worker test/*.test.ts).
 * All Vault, clock, modals, and Open-Meteo network calls are offline & synthetic.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { Modal, Notice, SyntheticElement, createSyntheticElement } from "obsidian";
import type { CachedMetadata, TFile } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-g5-qa/src/main";
import {
	configureRequestQueue,
	defaultRequestQueue,
	resetRequestQueue,
} from "/tmp/diary-g5-qa/src/api/requestQueue";
import {
	AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS,
	AutoFillReadinessCoordinator,
	assessNoteAutoFillReadiness,
} from "/tmp/diary-g5-qa/src/core/autoFillReadiness";
import {
	BATCH_PLAN_YIELD_CHUNK_SIZE,
	planBatchFill,
} from "/tmp/diary-g5-qa/src/core/batchPlanner";
import {
	DEFAULT_BATCH_CONCURRENCY,
	MAX_BATCH_CONCURRENCY,
} from "/tmp/diary-g5-qa/src/core/batchRunner";
import {
	SNAPSHOT_MAX_CHARS,
	SNAPSHOT_MAX_DEPTH,
	SNAPSHOT_MAX_NODES,
	captureBoundedValue,
	createBoundedFrontmatterSnapshotWithFields,
	createBoundedValueSnapshot,
	readVerifiedFrontmatterField,
} from "/tmp/diary-g5-qa/src/core/boundedSnapshot";
import { canonicalProvenanceJson } from "/tmp/diary-g5-qa/src/core/provenance";
import { CURRENT_SETTINGS_SCHEMA } from "/tmp/diary-g5-qa/src/settings";
import type { PluginSettings } from "/tmp/diary-g5-qa/src/settings";
import { BatchPreviewModal } from "/tmp/diary-g5-qa/src/ui/batchPreviewModal";
import { BatchProgressModal } from "/tmp/diary-g5-qa/src/ui/batchProgressModal";
import { ProvenancePreviewModal } from "/tmp/diary-g5-qa/src/ui/provenancePreviewModal";
import { FakeClock, installWindow } from "/tmp/diary-g5-qa/test/harness/clock";
import { deferred } from "/tmp/diary-g5-qa/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "/tmp/diary-g5-qa/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-g5-qa/test/harness/syntheticVault";

type RegisteredCommand = {
	id: string;
	name: string;
	callback?: () => unknown;
	checkCallback?: (checking: boolean) => boolean;
};

async function flushAsync(turns = 12): Promise<void> {
	for (let i = 0; i < turns; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
}

function getCommand(plugin: DiaryWeatherPlugin, id: string): RegisteredCommand {
	const commands = (plugin as unknown as { commands: RegisteredCommand[] }).commands;
	const found = commands.find((cmd) => cmd.id === id);
	assert.ok(found, `Expected registered command ${id}`);
	return found;
}

function geocodeSingleResponse(name: string, id = 1796236, lat = 31.22222, lon = 121.45806) {
	return {
		results: [
			{
				id,
				name,
				latitude: lat,
				longitude: lon,
				timezone: "Asia/Shanghai",
				admin1: "Shanghai",
				country: "China",
			},
		],
	};
}

function geocodeAmbiguousResponse(name: string) {
	return {
		results: [
			{
				id: 1001,
				name,
				latitude: 30.0,
				longitude: 120.0,
				timezone: "Asia/Shanghai",
				admin1: "A",
				country: "China",
			},
			{
				id: 1002,
				name,
				latitude: 31.0,
				longitude: 121.0,
				timezone: "Asia/Shanghai",
				admin1: "B",
				country: "China",
			},
		],
	};
}

async function createPluginHarness(options: {
	clock?: FakeClock;
	storedData?: unknown;
	settings?: Partial<PluginSettings>;
	activePath?: string;
	saveDataHook?: (data: unknown) => Promise<void>;
	vault?: SyntheticVault;
} = {}) {
	const clock = options.clock ?? new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	const vault = options.vault ?? new SyntheticVault();
	const requests = new TestRequests();
	requests.install();
	Notice.instances = [];

	let diskData: unknown =
		options.storedData !== undefined
			? structuredClone(options.storedData)
			: testSettings({
					settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
					cityCacheVersion: 1,
					diaryFolder: "日记",
					defaultCity: "上海",
					...options.settings,
			  });

	let activeFile: TFile | null = options.activePath
		? vault.getAbstractFileByPath(options.activePath)
		: null;

	const baseApp = vault.createApp();
	(baseApp.workspace as unknown as { getActiveFile: () => TFile | null }).getActiveFile = () =>
		activeFile;

	const plugin = new DiaryWeatherPlugin(baseApp, { id: "diary-weather-china-aqi", version: "0.1.0" } as never);
	const saveLog: unknown[] = [];
	plugin.loadData = async () => structuredClone(diskData);
	plugin.saveData = async (data: unknown) => {
		if (options.saveDataHook) {
			await options.saveDataHook(data);
		}
		saveLog.push(structuredClone(data));
		diskData = structuredClone(data);
	};

	await plugin.onload();

	return {
		clock,
		vault,
		requests,
		plugin,
		saveLog,
		getDiskData: () => diskData,
		setActiveFile: (file: TFile | null) => {
			activeFile = file;
		},
	};
}

test("G5-1: every entry shares generation/cancel, unload/reload isolation, physical slot honesty & post-commit retention", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	const h = await createPluginHarness({
		clock,
		settings: {
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
			autoFillOnCreate: true,
		},
	});

	// 1a. Verify all 8 expected commands are registered
	const expectedCmds = [
		"fill-current-note",
		"force-refresh-current-note",
		"fill-diary-folder",
		"cancel-running-tasks",
		"update-current-note-archived-weather",
		"adopt-legacy-provenance-current-note",
		"rollback-provenance-current-note",
		"remove-provenance-current-note",
	];
	for (const id of expectedCmds) {
		getCommand(h.plugin, id);
	}
	assert.equal(getCommand(h.plugin, "cancel-running-tasks").checkCallback?.(true), false);

	// 1b. Physical slot accounting: cancel while requestUrl is pending does NOT bypass maxConcurrency=1
	const f1 = h.vault.createFile("日记/2026-03-08.md", { 日期: "2026-03-08", 地点: "上海" });
	const f2 = h.vault.createFile("日记/2026-03-09.md", { 日期: "2026-03-09", 地点: "上海" });
	configureRequestQueue({ maxConcurrency: 1, minIntervalMs: 0, maxAttempts: 1, cacheTtlMs: 60_000 });
	const inflightWeather = deferred<{ json: unknown }>();
	let weather2Dispatched = false;
	h.requests.handler = async (url) => {
		if (url.includes("start_date=2026-03-08") && !url.includes("air-quality")) {
			return inflightWeather.promise;
		}
		if (url.includes("start_date=2026-03-09") && !url.includes("air-quality")) {
			weather2Dispatched = true;
			return { json: weatherResponse("2026-03-09") };
		}
		if (url.includes("air-quality")) {
			return { json: airQualityResponse("2026-03-09") };
		}
		return { json: weatherResponse("2026-03-08") };
	};

	h.setActiveFile(f1);
	getCommand(h.plugin, "fill-current-note").checkCallback?.(false);
	await flushAsync();
	assert.equal(h.requests.active, 1, "1 physical request active");
	assert.equal(getCommand(h.plugin, "cancel-running-tasks").checkCallback?.(true), true);

	// Cancel via registered command while physical request 1 is still unsettled
	assert.equal(getCommand(h.plugin, "cancel-running-tasks").checkCallback?.(false), true);
	await flushAsync();
	assert.equal(h.plugin.getActiveTaskCount(), 0);
	assert.equal(h.vault.frontmatter("日记/2026-03-08.md").天气, undefined);

	// Start task 2 immediately while physical request 1 is STILL hanging -> slot must NOT be bypassed
	h.setActiveFile(f2);
	getCommand(h.plugin, "fill-current-note").checkCallback?.(false);
	await flushAsync();
	assert.equal(weather2Dispatched, false, "physical slot from cancelled req1 still occupied");
	assert.equal(h.requests.maxActive, 1);

	// Now settle underlying request 1 -> late response must NOT write f1 or leak into cache for f1; req 2 now proceeds
	inflightWeather.resolve({ json: weatherResponse("2026-03-08", { tmax: 99 }) });
	await flushAsync(80);
	assert.equal(weather2Dispatched, true, "req2 dispatched only after physical req1 settled");
	assert.equal(h.vault.frontmatter("日记/2026-03-08.md").天气, undefined, "no late write on cancelled f1");
	assert.ok(String(h.vault.frontmatter("日记/2026-03-09.md").天气).includes("1~10℃"));

	// 1c. Cache-hit path cancelled at entry must reject/cancel rather than return cached data
	const cachedToken = h.plugin.createTaskToken("fill", "cache-cancel");
	cachedToken.cancel("user-cancelled");
	await assert.rejects(
		() =>
			defaultRequestQueue.run(
				"weather|2026-03-09|31.22222,121.45806",
				() => ({ result: Promise.resolve("should-not-run") }),
				{ signal: cachedToken },
			),
		(err: unknown) => (err as { kind?: string }).kind === "cancelled",
	);

	// 1d. Unload during geocode / cacheLocation / provenance modal / between weather & AQI / after commit
	const fGeo = h.vault.createFile("日记/2026-03-07.md", { 日期: "2026-03-07", 地点: "杭州" });
	const geoDef = deferred<{ json: unknown }>();
	h.requests.handler = async (url) => {
		if (url.includes("geocoding")) return geoDef.promise;
		return { json: weatherResponse("2026-03-07") };
	};
	h.setActiveFile(fGeo);
	getCommand(h.plugin, "fill-current-note").checkCallback?.(false);
	await flushAsync();
	const genBeforeUnload = h.plugin.getGeneration();
	h.plugin.unload();
	assert.equal(h.plugin.getGeneration(), 0);
	assert.equal(h.plugin.getActiveTaskCount(), 0);
	geoDef.resolve({ json: geocodeSingleResponse("杭州", 9991, 30.29, 120.16) });
	await flushAsync();
	assert.equal(h.vault.frontmatter("日记/2026-03-07.md").天气, undefined);
	assert.equal((h.getDiskData() as PluginSettings).savedLocations["杭州"], undefined, "cancelled geocode must not cacheLocation");

	// Reload on same plugin instance -> fresh generation > previous
	await h.plugin.onload();
	assert.ok(h.plugin.getGeneration() > genBeforeUnload);

	// 1e. Provenance modal opened in gen2 -> unload & reload -> stale modal confirm blocked & cannot release gen3 lock
	const fAdopt = h.vault.createFile("日记/2026-03-06.md", {
		日期: "2026-03-06",
		地点: "上海",
		天气: "晴（1~10℃）",
		AQI: "50（优）",
	});
	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-06") };
		return { json: weatherResponse("2026-03-06") };
	};
	const openedModals: Modal[] = [];
	const origModalOpen = Modal.prototype.open;
	Modal.prototype.open = function () {
		openedModals.push(this);
		origModalOpen.call(this);
	};
	try {
		h.setActiveFile(fAdopt);
		getCommand(h.plugin, "adopt-legacy-provenance-current-note").checkCallback?.(false);
		await flushAsync(80);
	} finally {
		Modal.prototype.open = origModalOpen;
	}
	assert.equal(openedModals.length, 1);
	const staleModal = openedModals[0] as ProvenancePreviewModal;
	h.plugin.unload();
	await h.plugin.onload();

	// Acquire lock on fAdopt in new generation; calling stale modal onConfirm must NOT write or release new lock
	const gateNew = deferred<{ json: unknown }>();
	h.requests.handler = async () => gateNew.promise;
	h.setActiveFile(fAdopt);
	getCommand(h.plugin, "force-refresh-current-note").checkCallback?.(false);
	await flushAsync();
	await (staleModal as unknown as { options: { onConfirm: (s: string[]) => Promise<void> } }).options.onConfirm(["weather"]);
	await flushAsync();
	assert.equal(h.vault.frontmatter("日记/2026-03-06.md").diary_weather_meta, undefined);
	// Verify lock is STILL held in new generation by attempting another force refresh -> returns busy notice
	Notice.instances = [];
	getCommand(h.plugin, "force-refresh-current-note").checkCallback?.(false);
	await flushAsync();
	assert.ok(Notice.instances.some((n) => String(n.message).includes("正在处理中")));
	gateNew.reject(new Error("abort"));
	await flushAsync();

	// 1f. Archive update late error path must NOT write pending after cancellation
	const fArch = h.vault.createFile("日记/2026-03-10.md", { 日期: "2026-03-10", 地点: "上海" });
	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
		return { json: weatherResponse("2026-03-10") };
	};
	h.setActiveFile(fArch);
	getCommand(h.plugin, "fill-current-note").checkCallback?.(false);
	await flushAsync(80);
	h.clock.advance(8 * 86_400_000);
	const archGate = deferred<{ json: unknown }>();
	h.requests.handler = async () => archGate.promise;
	const archP = h.plugin.runArchiveUpdate(fArch, true);
	await flushAsync(40);
	h.plugin.cancelActiveTasks("user-cancelled");
	archGate.reject(new Error("network failed after cancel"));
	const archRes = await archP;
	assert.equal(archRes, "cancelled");
	const archMeta = (h.vault.frontmatter("日记/2026-03-10.md").diary_weather_meta as Record<string, { pending?: unknown }>).weather;
	assert.equal(archMeta.pending, undefined, "cancelled late error must not write pending");

	// 1g. Cancel AFTER processFrontMatter commits retains committed writes
	const fCommit = h.vault.createFile("日记/2026-03-05.md", { 日期: "2026-03-05", 地点: "上海" });
	const origPfm = h.vault.processFrontMatter.bind(h.vault);
	h.vault.processFrontMatter = async (file, mutate) => {
		await origPfm(file, mutate);
		if (file === fCommit) {
			h.plugin.cancelActiveTasks("post-commit-cancel");
		}
	};
	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-05") };
		return { json: weatherResponse("2026-03-05") };
	};
	h.setActiveFile(fCommit);
	getCommand(h.plugin, "fill-current-note").checkCallback?.(false);
	await flushAsync(80);
	assert.ok(String(h.vault.frontmatter("日记/2026-03-05.md").天气).includes("1~10℃"));
	assert.ok(String(h.vault.frontmatter("日记/2026-03-05.md").AQI).includes("50（优）"));
	h.plugin.unload();
});

test("G5-2: metadataCache readiness, slow templates, storms, folder/rename/replace bounds, config invalidation & no resurrection", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	const vault = new SyntheticVault();
	vault.emitChangedOnProcessFrontMatter = true;
	const h = await createPluginHarness({
		clock,
		vault,
		settings: {
			autoFillOnCreate: true,
			autoFillDelayMs: 1500,
			diaryFolder: "日记",
			defaultCity: "上海",
			provenanceEnabled: true,
		},
	});
	h.requests.handler = async (url) => {
		const d = new URL(url).searchParams.get("start_date") ?? "2026-03-10";
		if (url.includes("air-quality")) return { json: airQualityResponse(d) };
		return { json: weatherResponse(d) };
	};

	// 2a. Slow multi-step template past old 1500ms fixed delay -> waits for quiet window after last valid change
	const slow = h.vault.createFile("日记/2026-03-10.md", undefined);
	h.vault.emitCreate(slow);
	clock.advance(2000); // > old 1500ms delay, but no metadata changed event yet
	await flushAsync();
	assert.equal(h.requests.calls.length, 0);

	h.vault.emitMetadataChanged(slow, { frontmatter: { 日期: "2026-03-10", 地点: "{{city}}" } });
	clock.advance(1600);
	await flushAsync();
	assert.equal(h.requests.calls.length, 0, "unresolved template marker must not dispatch");

	h.vault.emitMetadataChanged(slow, { frontmatter: { 日期: "2026-03-10", 地点: "上海", 天气: null } });
	clock.advance(1499);
	await flushAsync();
	assert.equal(h.requests.calls.length, 0, "quiet window 1500ms not elapsed yet");
	clock.advance(1);
	await flushAsync(80);
	assert.equal(h.requests.calls.length, 2, "dispatched cleanly once quiet window elapsed");
	assert.ok(String(h.vault.frontmatter("日记/2026-03-10.md").天气).includes("1~10℃"));

	// Duplicate create + own write's metadataChanged must NOT re-trigger
	h.vault.emitCreate(slow);
	h.vault.emitMetadataChanged(slow);
	clock.advance(10_000);
	await flushAsync();
	assert.equal(h.requests.calls.length, 2);

	// 2b. Non-null cache without ANY metadataCache 'changed' event -> times out at absolute deadline with 0 requests
	const noEvt = h.vault.createFile("日记/2026-03-11.md", { 日期: "2026-03-11", 地点: "上海" });
	h.vault.emitCreate(noEvt);
	clock.advance(AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS);
	await flushAsync();
	assert.equal(h.requests.calls.length, 2, "missing changed event must skip");
	assert.equal(h.vault.frontmatter("日记/2026-03-11.md").天气, undefined);

	// 2c. Continuous change storm hits bounded deadline without extending indefinitely
	const storm = h.vault.createFile("日记/2026-03-12.md", {});
	h.vault.emitCreate(storm);
	for (let step = 0; step < 12; step++) {
		clock.advance(800);
		h.vault.emitMetadataChanged(storm, { frontmatter: { 日期: "2026-03-12", 地点: "上海", draft: step } });
	}
	await flushAsync();
	assert.equal(h.requests.calls.length, 2, "bounded deadline exceeded under storm -> skipped");
	assert.equal(clock.pendingTimers(), 0);

	// 2d. Sibling prefix, non-md, metadata-only existing note, rename outside, same-path TFile replacement
	const sibling = h.vault.createFile("日记-备份/2026-03-13.md", { 日期: "2026-03-13", 地点: "上海" });
	const nonMd = h.vault.createFile("日记/2026-03-13.canvas", { 日期: "2026-03-13", 地点: "上海" });
	const existing = h.vault.createFile("日记/2026-03-14.md", { 日期: "2026-03-14", 地点: "上海" });
	h.vault.emitCreate(sibling);
	h.vault.emitMetadataChanged(sibling);
	h.vault.emitCreate(nonMd);
	h.vault.emitMetadataChanged(nonMd);
	h.vault.emitMetadataChanged(existing); // no create event!
	clock.advance(10_000);
	await flushAsync();
	assert.equal(h.requests.calls.length, 2, "sibling/non-md/existing metadata-only produce zero requests");

	// Rename outside folder while pending
	const moving = h.vault.createFile("日记/2026-03-15.md", { 日期: "2026-03-15", 地点: "上海" });
	h.vault.emitCreate(moving);
	h.vault.emitMetadataChanged(moving);
	h.vault.renameFile("日记/2026-03-15.md", "归档/2026-03-15.md", true);
	clock.advance(5000);
	await flushAsync();
	assert.equal(h.requests.calls.length, 2);

	// Same-path replacement while pending
	const oldRep = h.vault.createFile("日记/2026-03-16.md", { 日期: "2026-03-16", 地点: "上海" });
	h.vault.emitCreate(oldRep);
	h.vault.emitMetadataChanged(oldRep);
	h.vault.deleteFile("日记/2026-03-16.md", false);
	h.vault.createFile("日记/2026-03-16.md", { 日期: "2026-03-16", 地点: "上海" });
	clock.advance(5000);
	await flushAsync();
	assert.equal(h.requests.calls.length, 2, "old replaced TFile must not write new path");

	// 2e. Settings change / disable autoFillOnCreate cancels pending with no resurrection on re-enable
	const toggled = h.vault.createFile("日记/2026-03-17.md", { 日期: "2026-03-17", 地点: "上海" });
	h.vault.emitCreate(toggled);
	h.vault.emitMetadataChanged(toggled);
	h.plugin.settings.autoFillOnCreate = false;
	await h.plugin.saveSettings();
	h.plugin.settings.autoFillOnCreate = true;
	await h.plugin.saveSettings();
	clock.advance(5000);
	await flushAsync();
	assert.equal(h.requests.calls.length, 2, "cancelled pending entry must not resurrect on re-enable");

	// 2f. Unquoted YAML complex weather object + first-event body-only boundary
	const bodyOnly = h.vault.createFile("日记/2026-03-04.md", { 日期: "2026-03-04", 地点: "上海", 天气: { "{{weather}}": null } });
	h.vault.emitCreate(bodyOnly);
	h.vault.emitMetadataChanged(bodyOnly, { content: "body edit 1" });
	// Subsequent body-only event with identical FM does NOT reset quiet window; complex 天气 object is protected (only AQI runs)
	clock.advance(1000);
	h.vault.emitMetadataChanged(bodyOnly, { content: "body edit 2" });
	clock.advance(500);
	await flushAsync(80);
	assert.equal(h.requests.weatherCalls().length, 1, "complex weather value protected; no weather request");
	assert.equal(h.requests.airCalls().length, 2, "first changed event started quiet window and filled only AQI");
	assert.deepEqual(h.vault.frontmatter("日记/2026-03-04.md").天气, { "{{weather}}": null });
	h.plugin.unload();
});

test("G5-3: batch readonly preview zero-network/writes, frozen immutability, multi-stage revalidation & replay block", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	// Legacy unmigrated city cache in diskData to verify dry-run preview triggers ZERO migration/saveData!
	const legacyStored = testSettings({
		diaryFolder: "日记",
		defaultCity: "上海",
		provenanceEnabled: false,
		settingsSchemaVersion: 1,
		cityCacheVersion: 0,
		savedLocations: { 上海: { ...SHANGHAI } },
		cityRecords: {},
		cityAliases: {},
	});
	// Make loadData have a valid settings schema but suppress migration by passing invalid shape? No, loadSettings migrates valid on load.
	// Instead spy on saveData AFTER onload, and also put existing provenance metadata on a note with provenanceEnabled=false.
	const h = await createPluginHarness({
		clock,
		storedData: legacyStored,
	});
	const saveCountAfterLoad = h.saveLog.length;

	const fOk1 = h.vault.createFile("日记/2026-03-08.md", { 日期: "2026-03-08", 地点: "上海" });
	const fOk2 = h.vault.createFile("日记/2026-03-09.md", { 日期: "2026-03-09", 地点: "上海" });
	const fZero = h.vault.createFile("日记/2026-03-07.md", { 日期: "2026-03-07", 地点: "上海", 天气: 0, AQI: false });
	const fLegacy = h.vault.createFile("日记/2026-03-06.md", {
		日期: "2026-03-06",
		地点: "上海",
		天气: "手工晴",
		AQI: "手工优",
		diary_weather_meta: { foreign: true },
	});
	const fLookup = h.vault.createFile("日记/2026-03-05.md", { 日期: "2026-03-05", 地点: "未知多候选城" });
	const fSibling = h.vault.createFile("日记-其他/2026-03-08.md", { 日期: "2026-03-08", 地点: "上海" });

	const openedPreviews: BatchPreviewModal[] = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function () {
		if (this instanceof BatchPreviewModal) {
			openedPreviews.push(this);
		}
		origOpen.call(this);
	};
	try {
		const res = await h.plugin.openBatchPreview({ delayMs: 0 });
		assert.equal(res, "previewed");
	} finally {
		Modal.prototype.open = origOpen;
	}
	assert.equal(openedPreviews.length, 1);
	assert.equal(h.requests.calls.length, 0, "preview caused ZERO network requests");
	assert.equal(h.saveLog.length, saveCountAfterLoad, "preview caused ZERO saveData writes");

	const modal = openedPreviews[0];
	const plan = modal.options.plan;
	assert.equal(plan.rows.some((r) => r.file === fSibling), false, "sibling prefix excluded");
	assert.equal(plan.rows.find((r) => r.file === fZero)?.disposition, "skip");
	assert.equal(plan.rows.find((r) => r.file === fLegacy)?.disposition, "skip");
	assert.equal(plan.rows.find((r) => r.file === fLookup)?.cityStatus, "requires-lookup");

	// Mutate fOk2 whitespace during file 1 execution, and make fLookup return ambiguous 2 candidates
	const f1WeatherGate = deferred<{ json: unknown }>();
	h.requests.handler = async (url) => {
		if (url.includes("start_date=2026-03-08") && !url.includes("air-quality")) {
			// Mutate fOk2 location whitespace while fOk1 is in-flight!
			h.vault.setFrontmatter("日记/2026-03-09.md", { 日期: "2026-03-09", 地点: " 上海 " });
			return f1WeatherGate.promise;
		}
		if (url.includes("geocoding")) {
			return { json: geocodeAmbiguousResponse("未知多候选城") };
		}
		const d = new URL(url).searchParams.get("start_date") ?? "2026-03-08";
		if (url.includes("air-quality")) return { json: airQualityResponse(d) };
		return { json: weatherResponse(d) };
	};

	const openedProgress: BatchProgressModal[] = [];
	Modal.prototype.open = function () {
		if (this instanceof BatchProgressModal) {
			openedProgress.push(this);
		}
		origOpen.call(this);
	};
	let confirmDone: Promise<void>;
	try {
		confirmDone = Promise.resolve(modal.options.onConfirm(modal.getSelectedRowIds()));
		await flushAsync();
		// Double confirm while running / already consumed must be blocked!
		modal.triggerConfirm();
		const replay = await h.plugin.executeBatchPlan(plan, modal.getSelectedRowIds());
		assert.equal(replay.status, "aborted");
		f1WeatherGate.resolve({ json: weatherResponse("2026-03-08") });
		await confirmDone;
		await flushAsync(80);
	} finally {
		Modal.prototype.open = origOpen;
	}

	// fOk1 succeeded, fOk2 conflicted due to whitespace edit (0 weather/aqi calls for 2026-03-09), fLookup skipped due to ambiguity!
	assert.ok(String(h.vault.frontmatter("日记/2026-03-08.md").天气).includes("1~10℃"));
	assert.equal(h.vault.frontmatter("日记/2026-03-09.md").天气, undefined);
	assert.equal(h.requests.weatherCalls().some((u) => u.includes("2026-03-09")), false);
	assert.equal(h.vault.frontmatter("日记/2026-03-05.md").天气, undefined);
	assert.equal(h.vault.frontmatter("日记/2026-03-07.md").天气, 0);
	assert.deepEqual(h.vault.frontmatter("日记/2026-03-06.md").diary_weather_meta, { foreign: true });

	// Cancelled preview session cannot execute later
	const cancelledPreviews: BatchPreviewModal[] = [];
	Modal.prototype.open = function () {
		if (this instanceof BatchPreviewModal) cancelledPreviews.push(this);
		origOpen.call(this);
	};
	try {
		await h.plugin.openBatchPreview({ delayMs: 0 });
	} finally {
		Modal.prototype.open = origOpen;
	}
	const pm2 = cancelledPreviews[0];
	pm2.triggerCancel();
	const afterCancel = await h.plugin.executeBatchPlan(pm2.options.plan, pm2.getSelectedRowIds(), {
		previewToken: pm2.options.token,
		previewGeneration: pm2.options.token.generation,
	});
	assert.equal(afterCancel.status, "cancelled");
	h.plugin.unload();
});

test("G5-4: cross-component races (manual/auto vs open batch preview, pending auto + batch write, Phase 4 settings intent + cancel)", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	const vault = new SyntheticVault();
	vault.emitChangedOnProcessFrontMatter = true;
	const h = await createPluginHarness({
		clock,
		vault,
		settings: {
			diaryFolder: "日记",
			defaultCity: "上海",
			autoFillOnCreate: true,
			autoFillDelayMs: 1500,
			provenanceEnabled: true,
		},
	});

	// Cross-scenario A: manual fill fills file A while BatchPreviewModal is open -> old batch plan hits conflict on A, never overwrites
	const fBatchA = h.vault.createFile("日记/2026-03-08.md", { 日期: "2026-03-08", 地点: "上海" });
	const fBatchB = h.vault.createFile("日记/2026-03-09.md", { 日期: "2026-03-09", 地点: "上海" });

	const previews: BatchPreviewModal[] = [];
	const progresses: BatchProgressModal[] = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function () {
		if (this instanceof BatchPreviewModal) previews.push(this);
		if (this instanceof BatchProgressModal) progresses.push(this);
		origOpen.call(this);
	};
	try {
		assert.equal(await h.plugin.openBatchPreview({ delayMs: 0 }), "previewed");
	} finally {
		Modal.prototype.open = origOpen;
	}

	// While preview is open, user manually fills fBatchA with different temperature!
	h.requests.handler = async (url) => {
		const d = new URL(url).searchParams.get("start_date") ?? "2026-03-08";
		if (url.includes("air-quality")) return { json: airQualityResponse(d, 35) };
		return { json: weatherResponse(d, { tmax: 22.2 }) };
	};
	h.setActiveFile(fBatchA);
	getCommand(h.plugin, "fill-current-note").checkCallback?.(false);
	await flushAsync(80);
	assert.ok(String(h.vault.frontmatter("日记/2026-03-08.md").天气).includes("1~22℃"));

	// Now confirm the stale preview with a different weather mock (tmax=10.4) -> fBatchA must conflict and retain 22, fBatchB succeeds!
	h.requests.handler = async (url) => {
		const d = new URL(url).searchParams.get("start_date") ?? "2026-03-09";
		if (url.includes("air-quality")) return { json: airQualityResponse(d, 35) };
		return { json: weatherResponse(d, { tmax: 10.4 }) };
	};
	let batchRes!: Awaited<ReturnType<DiaryWeatherPlugin["executeBatchPlan"]>>;
	Modal.prototype.open = function () {
		if (this instanceof BatchProgressModal) progresses.push(this);
		origOpen.call(this);
	};
	try {
		batchRes = await h.plugin.executeBatchPlan(previews[0].options.plan, previews[0].getSelectedRowIds(), { delayMs: 0 });
	} finally {
		Modal.prototype.open = origOpen;
	}
	assert.equal(batchRes.conflict, 1);
	assert.equal(batchRes.success, 1);
	assert.equal(batchRes.committedFiles, 1);
	assert.equal(batchRes.committedFields, 2);
	assert.ok(String(h.vault.frontmatter("日记/2026-03-08.md").天气).includes("1~22℃"), "manual fill preserved");
	assert.ok(String(h.vault.frontmatter("日记/2026-03-09.md").天气).includes("1~10℃"));

	// Cross-scenario B1: Pending auto-fill controller on new note + batch fills it first -> batch emits changed -> auto-fill skips with 0 extra requests
	const callsBeforeB1 = h.requests.calls.length;
	const fAutoNew = h.vault.createFile("日记/2026-03-06.md", undefined);
	h.vault.emitCreate(fAutoNew);
	h.vault.emitMetadataChanged(fAutoNew, { frontmatter: { 日期: "2026-03-06", 地点: "上海" } });
	// Before 1500ms quiet window fires, run batch -> batch fills fAutoNew and emits metadataChanged
	const b1Res = await h.plugin.runBatch(undefined, { delayMs: 0 });
	assert.equal(b1Res.success, 1);
	const callsAfterBatchB1 = h.requests.calls.length;
	assert.equal(callsAfterBatchB1 - callsBeforeB1, 2);
	clock.advance(5000);
	await flushAsync(80);
	assert.equal(h.requests.calls.length, callsAfterBatchB1, "auto-fill must NOT duplicate after batch filled it");

	// Cross-scenario B2: Pending auto-fill cancelled by cancelActiveTasks -> batch metadata write CANNOT revive it
	const fAutoCancelled = h.vault.createFile("日记/2026-03-05.md", undefined);
	h.vault.emitCreate(fAutoCancelled);
	h.vault.emitMetadataChanged(fAutoCancelled, { frontmatter: { 日期: "2026-03-05", 地点: "上海" } });
	h.plugin.cancelActiveTasks("user-cancelled");
	const callsBeforeB2 = h.requests.calls.length;
	await h.plugin.runBatch(undefined, { delayMs: 0 });
	const callsAfterB2 = h.requests.calls.length;
	assert.equal(callsAfterB2 - callsBeforeB2, 2);
	clock.advance(5000);
	await flushAsync();
	assert.equal(h.requests.calls.length, callsAfterB2, "cancelled pending auto controller must never revive");

	// Cross-scenario C: Batch cancel isolates unrelated manual task
	const fManual = h.vault.createFile("日记/2026-03-07.md", { 日期: "2026-03-07", 地点: "上海" });
	const fBatchOnly = h.vault.createFile("日记/2026-03-04.md", { 日期: "2026-03-04", 地点: "上海" });
	const manualGate = deferred<{ json: unknown }>();
	const batchGate = deferred<{ json: unknown }>();
	h.requests.handler = async (url) => {
		if (url.includes("start_date=2026-03-07") && !url.includes("air-quality")) return manualGate.promise;
		if (url.includes("start_date=2026-03-04") && !url.includes("air-quality")) return batchGate.promise;
		const d = new URL(url).searchParams.get("start_date") ?? "2026-03-07";
		if (url.includes("air-quality")) return { json: airQualityResponse(d) };
		return { json: weatherResponse(d) };
	};
	h.setActiveFile(fManual);
	getCommand(h.plugin, "fill-current-note").checkCallback?.(false);
	await flushAsync();

	const previews2: BatchPreviewModal[] = [];
	const progresses2: BatchProgressModal[] = [];
	Modal.prototype.open = function () {
		if (this instanceof BatchPreviewModal) previews2.push(this);
		if (this instanceof BatchProgressModal) progresses2.push(this);
		origOpen.call(this);
	};
	let execP!: Promise<BatchResultLike>;
	try {
		await h.plugin.openBatchPreview({ delayMs: 0 });
		execP = h.plugin.executeBatchPlan(previews2[0].options.plan, previews2[0].getSelectedRowIds(), { delayMs: 0 });
		await flushAsync();
		assert.equal(progresses2.length, 1);
		progresses2[0].triggerCancel();
		await flushAsync();
	} finally {
		Modal.prototype.open = origOpen;
	}
	const cRes = await execP;
	assert.equal(cRes.status, "cancelled");
	assert.equal(cRes.cancelled, 1);
	// Now settle manual task -> must succeed untouched by batch cancel!
	manualGate.resolve({ json: weatherResponse("2026-03-07") });
	await flushAsync(80);
	assert.ok(String(h.vault.frontmatter("日记/2026-03-07.md").天气).includes("1~10℃"));

	// Cross-scenario D: Phase 4 explicit settings-save/retry/rollback interleaved with batch/auto cancel preserves user intents
	let failNextSave = true;
	const origSave = h.plugin.saveData.bind(h.plugin);
	h.plugin.saveData = async (data: unknown) => {
		if (failNextSave) {
			failNextSave = false;
			throw new Error("disk write failed");
		}
		await origSave(data);
	};
	h.plugin.settings.weatherTemplate = "NEW:{{condition}}";
	await assert.rejects(() => h.plugin.saveSettings(), /disk write failed/);
	// Task cancellation while retry patch is pending must NOT wipe pendingRetryPatch
	h.plugin.cancelActiveTasks("user-cancelled");
	assert.equal(await h.plugin.saveSettings(), true, "explicit retry succeeds after task cancel");
	assert.equal((h.getDiskData() as PluginSettings).weatherTemplate, "NEW:{{condition}}");
	h.plugin.unload();
});

type BatchResultLike = Awaited<ReturnType<DiaryWeatherPlugin["executeBatchPlan"]>>;

test("G5-5: 1000 writable synthetic notes end-to-end (pool=1 & pool=2, mid-cancel, bounded DOM/timers/graph) + boundedSnapshot stress", async () => {
	const measurements: Record<string, unknown> = {};

	async function run1000(concurrency: number) {
		const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
		const h = await createPluginHarness({
			clock,
			settings: { diaryFolder: "日记", defaultCity: "上海", provenanceEnabled: true },
		});
		const startDay = Date.UTC(2023, 0, 1);
		for (let i = 0; i < 1000; i++) {
			const dateISO = new Date(startDay + i * 86_400_000).toISOString().slice(0, 10);
			h.vault.createFile(`日记/${dateISO}.md`, { 日期: dateISO, 地点: "上海" });
		}
		h.requests.handler = async (url) => {
			const u = new URL(url);
			const d = u.searchParams.get("start_date") ?? "2024-01-01";
			if (url.includes("air-quality")) return { json: airQualityResponse(d, 35) };
			return { json: weatherResponse(d, { tmax: 15 }) };
		};

		const previews: BatchPreviewModal[] = [];
		const progresses: BatchProgressModal[] = [];
		const origOpen = Modal.prototype.open;
		Modal.prototype.open = function () {
			this.contentEl = createSyntheticElement("div") as unknown as HTMLElement;
			if (this instanceof BatchPreviewModal) previews.push(this);
			if (this instanceof BatchProgressModal) progresses.push(this);
			origOpen.call(this);
		};
		const t0 = performance.now();
		try {
			const res = await h.plugin.openBatchPreview({ concurrency, delayMs: 0 });
			assert.equal(res, "previewed");
		} finally {
			Modal.prototype.open = origOpen;
		}
		const planDurationMs = Math.round(performance.now() - t0);
		assert.equal(previews.length, 1);
		const pm = previews[0];
		const previewDomNodes = (pm.contentEl as unknown as SyntheticElement).countNodes();
		assert.ok(previewDomNodes < 250, `Expected paginated DOM (<250), got ${previewDomNodes}`);

		// Measure plan rows memory/shape
		const compactRowsJson = JSON.stringify(pm.options.plan.rows);
		const planRowsUtf8Bytes = Buffer.byteLength(compactRowsJson, "utf8");
		const planRowsJsChars = compactRowsJson.length;

		let peakActiveTasks = 0;
		let peakPendingTimers = 0;
		let peakProgressDomNodes = 0;
		const sampleInterval = setInterval(() => {
			peakActiveTasks = Math.max(peakActiveTasks, h.plugin.getActiveTaskCount());
			peakPendingTimers = Math.max(peakPendingTimers, clock.pendingTimers());
			if (progresses[0]?.contentEl) {
				peakProgressDomNodes = Math.max(
					peakProgressDomNodes,
					(progresses[0].contentEl as unknown as SyntheticElement).countNodes(),
				);
			}
		}, 1);

		const tExec0 = performance.now();
		let batchResult!: BatchResultLike;
		Modal.prototype.open = function () {
			this.contentEl = createSyntheticElement("div") as unknown as HTMLElement;
			if (this instanceof BatchProgressModal) progresses.push(this);
			origOpen.call(this);
		};
		try {
			batchResult = await h.plugin.executeBatchPlan(pm.options.plan, pm.getSelectedRowIds(), {
				concurrency,
				delayMs: 0,
			});
		} finally {
			clearInterval(sampleInterval);
			Modal.prototype.open = origOpen;
		}
		const execDurationMs = Math.round(performance.now() - tExec0);
		if (progresses[0]?.contentEl) {
			peakProgressDomNodes = Math.max(
				peakProgressDomNodes,
				(progresses[0].contentEl as unknown as SyntheticElement).countNodes(),
			);
		}

		assert.equal(batchResult.status, "completed");
		assert.equal(batchResult.total, 1000);
		assert.equal(batchResult.processed, 1000);
		assert.equal(batchResult.success, 1000);
		assert.equal(batchResult.committedFiles, 1000);
		assert.equal(batchResult.committedFields, 2000);
		assert.equal(h.requests.calls.length, 2000);
		assert.ok(h.requests.maxActive <= 2, `RequestQueue concurrency bounded, got ${h.requests.maxActive}`);
		assert.ok(peakActiveTasks <= concurrency + 1, `Nested task graph active bounded, got ${peakActiveTasks}`);
		assert.ok(peakProgressDomNodes <= 20, `Progress modal DOM bounded, got ${peakProgressDomNodes}`);

		// Verify listener & lifecycle cleanup on unload
		h.plugin.unload();
		assert.equal(h.plugin.getActiveTaskCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(h.vault.listenerCount("create"), 0);
		assert.equal(h.vault.metadataListenerCount("changed"), 0);

		return {
			concurrency,
			committedFiles: batchResult.committedFiles,
			committedFields: batchResult.committedFields,
			httpRequestsExecuted: h.requests.calls.length,
			planDurationMs,
			execDurationMs,
			planRowsUtf8Bytes,
			planRowsJsChars,
			avgRowUtf8Bytes: Math.round(planRowsUtf8Bytes / 1000),
			previewDomNodes,
			peakProgressDomNodes,
			peakActiveTasks,
			peakPendingTimers,
			peakHttpActive: h.requests.maxActive,
		};
	}

	measurements.defaultPool = await run1000(DEFAULT_BATCH_CONCURRENCY);
	measurements.maxPool = await run1000(MAX_BATCH_CONCURRENCY);

	// Mid-planning cancellation across 1000 notes
	{
		const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
		const h = await createPluginHarness({ clock, settings: { diaryFolder: "日记", defaultCity: "上海" } });
		const startDay = Date.UTC(2023, 0, 1);
		for (let i = 0; i < 1000; i++) {
			const dateISO = new Date(startDay + i * 86_400_000).toISOString().slice(0, 10);
			h.vault.createFile(`日记/${dateISO}.md`, { 日期: dateISO, 地点: "上海" });
		}
		const planToken = h.plugin.createTaskToken("batch-plan", "日记");
		let chunks = 0;
		const planRes = await planBatchFill({
			app: h.plugin.app,
			settings: h.plugin.settings,
			getSettingsVersion: () => h.plugin.getSettingsVersion(),
			generation: planToken.generation,
			token: planToken,
			chunkSize: BATCH_PLAN_YIELD_CHUNK_SIZE,
			yieldChunk: async () => {
				chunks += 1;
				if (chunks === 3) {
					planToken.cancel("user-cancelled");
				}
			},
		});
		assert.equal(planRes.status, "cancelled");
		assert.equal(chunks, 3);
		planToken.dispose();
		measurements.midPlanningCancel = { status: planRes.status, chunksBeforeCancel: chunks };
		h.plugin.unload();
	}

	// Mid-execution cancellation across 1000 notes
	{
		const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
		const h = await createPluginHarness({ clock, settings: { diaryFolder: "日记", defaultCity: "上海" } });
		const startDay = Date.UTC(2023, 0, 1);
		for (let i = 0; i < 1000; i++) {
			const dateISO = new Date(startDay + i * 86_400_000).toISOString().slice(0, 10);
			h.vault.createFile(`日记/${dateISO}.md`, { 日期: dateISO, 地点: "上海" });
		}
		h.requests.handler = async (url) => {
			const d = new URL(url).searchParams.get("start_date") ?? "2024-01-01";
			if (url.includes("air-quality")) return { json: airQualityResponse(d, 35) };
			return { json: weatherResponse(d, { tmax: 15 }) };
		};
		const previews: BatchPreviewModal[] = [];
		const progresses: BatchProgressModal[] = [];
		const origOpen = Modal.prototype.open;
		Modal.prototype.open = function () {
			if (this instanceof BatchPreviewModal) previews.push(this);
			if (this instanceof BatchProgressModal) progresses.push(this);
			origOpen.call(this);
		};
		try {
			await h.plugin.openBatchPreview({ delayMs: 0 });
		} finally {
			Modal.prototype.open = origOpen;
		}
		let committedAtCancel = 0;
		const origPfm = h.vault.processFrontMatter.bind(h.vault);
		h.vault.processFrontMatter = async (file, mutate) => {
			await origPfm(file, mutate);
			committedAtCancel += 1;
			if (committedAtCancel === 15) {
				progresses[0]?.triggerCancel();
			}
		};
		let res!: BatchResultLike;
		Modal.prototype.open = function () {
			if (this instanceof BatchProgressModal) progresses.push(this);
			origOpen.call(this);
		};
		try {
			res = await h.plugin.executeBatchPlan(previews[0].options.plan, previews[0].getSelectedRowIds(), {
				concurrency: 1,
				delayMs: 0,
			});
		} finally {
			Modal.prototype.open = origOpen;
		}
		assert.equal(res.status, "cancelled");
		assert.equal(res.committedFiles, 15);
		assert.equal(res.processed, 15);
		assert.equal(res.notStarted, 985);
		measurements.midExecCancel = {
			status: res.status,
			committedFiles: res.committedFiles,
			processed: res.processed,
			notStarted: res.notStarted,
		};
		h.plugin.unload();
	}

	// Bounded snapshot stress & canonical parity
	let deep15000: Record<string, unknown> = { leaf: "ok" };
	for (let i = 0; i < 15_000; i++) {
		deep15000 = { next: deep15000 };
	}
	const cyclic: Record<string, unknown> = { a: 1 };
	cyclic.self = cyclic;
	const sparse10M = new Array(10_000_000);
	const long20M = "x".repeat(20_000_000);
	const wideObj: Record<string, number> = {};
	for (let i = 0; i < SNAPSHOT_MAX_NODES + 50; i++) wideObj[`k${i}`] = i;
	const proxyTrap = new Proxy({}, {
		getPrototypeOf() {
			throw new Error("boom proto");
		},
	});
	let reads = 0;
	const driftingFm = {
		get 日期() {
			reads += 1;
			return reads === 1 ? "2026-03-10" : "2026-03-11";
		},
	};

	const deepRes = createBoundedValueSnapshot(deep15000);
	const cycRes = createBoundedValueSnapshot(cyclic);
	const bigRes = createBoundedValueSnapshot({ n: 1n });
	const nanRes = createBoundedValueSnapshot({ x: Number.NaN });
	const infRes = createBoundedValueSnapshot({ x: Number.POSITIVE_INFINITY });
	const badDateRes = createBoundedValueSnapshot({ d: new Date("invalid") });
	const sparseRes = createBoundedValueSnapshot(sparse10M);
	const longRes = createBoundedValueSnapshot(long20M);
	const wideRes = createBoundedValueSnapshot(wideObj);
	const proxyRes = createBoundedFrontmatterSnapshotWithFields(proxyTrap);
	const driftSnap = createBoundedFrontmatterSnapshotWithFields(driftingFm);
	const driftRead = driftSnap.topLevelCanonicals
		? readVerifiedFrontmatterField(driftingFm, "日期", driftSnap.topLevelCanonicals)
		: null;

	assert.equal(deepRes.ok, false);
	assert.equal(deepRes.status, "depth-limit");
	assert.equal(cycRes.ok, false);
	assert.equal(cycRes.status, "cycle");
	assert.equal(bigRes.ok, false);
	assert.equal(bigRes.status, "unsupported-value");
	assert.equal(nanRes.ok, false);
	assert.equal(infRes.ok, false);
	assert.equal(badDateRes.ok, false);
	assert.equal(sparseRes.ok, false);
	assert.equal(sparseRes.status, "node-limit");
	assert.equal(longRes.ok, false);
	assert.equal(longRes.status, "size-limit");
	assert.equal(wideRes.ok, false);
	assert.equal(wideRes.status, "node-limit");
	assert.equal(proxyRes.ok, false);
	assert.equal(driftRead?.ok, false);

	// Normal canonical parity unchanged
	const normalData = {
		b: [1, "x", { z: true, a: null }],
		a: new Date("2026-03-10T00:00:00.000Z"),
		c: -0,
	};
	const normalSnap = createBoundedValueSnapshot(normalData);
	assert.equal(normalSnap.ok, true);
	assert.equal(normalSnap.canonical, canonicalProvenanceJson(normalData));

	// Capture isolated clone check
	const srcObj = { arr: [1, { k: "v" }], dt: new Date("2026-03-10T00:00:00.000Z") };
	const cap = captureBoundedValue(srcObj);
	assert.equal(cap.ok, true);
	srcObj.arr[0] = 999;
	(srcObj.dt as Date).setUTCFullYear(2000);
	assert.equal((cap.value as typeof srcObj).arr[0], 1);
	assert.equal((cap.value as typeof srcObj).dt.getUTCFullYear(), 2026);

	measurements.boundedSnapshotConstants = {
		SNAPSHOT_MAX_DEPTH,
		SNAPSHOT_MAX_NODES,
		SNAPSHOT_MAX_CHARS,
	};
	writeFileSync(
		"/tmp/diary-g5-evidence/resource-measurements.json",
		JSON.stringify(measurements, null, 2),
		"utf8",
	);
});

test("G5-6: source privacy & UI honesty across preview, progress, skip logs and requests", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	const h = await createPluginHarness({
		clock,
		settings: {
			diaryFolder: "日记",
			defaultCity: "SECRET_ALIAS_CITY",
			provenanceEnabled: true,
		},
	});
	const secretBody = "PRIVATE_DIARY_BODY_CONTENT_DO_NOT_UPLOAD_OR_LOG";
	const f = h.vault.createFile("日记/2026-03-10.md", { 日期: "2026-03-10" }, secretBody);
	h.requests.handler = async (url) => {
		if (url.includes("geocoding")) return { json: geocodeSingleResponse("SECRET_ALIAS_CITY", 8888, 31.23456, 121.65432) };
		if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
		return { json: weatherResponse("2026-03-10") };
	};

	const warnLogs: string[] = [];
	const origWarn = console.warn;
	console.warn = (...args: unknown[]) => {
		warnLogs.push(args.map(String).join(" "));
	};
	const previews: BatchPreviewModal[] = [];
	const progresses: BatchProgressModal[] = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function () {
		this.contentEl = createSyntheticElement("div") as unknown as HTMLElement;
		if (this instanceof BatchPreviewModal) previews.push(this);
		if (this instanceof BatchProgressModal) progresses.push(this);
		origOpen.call(this);
	};

	// Advance generation to a distinct value (47) not incidentally present in date/page text
	for (let g = 0; g < 46; g++) {
		h.plugin.unload();
		await h.plugin.onload();
	}
	assert.equal(h.plugin.getGeneration(), 47);
	try {
		await h.plugin.openBatchPreview({ delayMs: 0 });
		const previewText = (previews[0].contentEl as unknown as SyntheticElement).collectText();
		assert.equal(previewText.includes(secretBody), false);
		assert.equal(previewText.includes("31.23456"), false);
		assert.equal(previewText.includes("https://"), false);
		assert.equal(previewText.includes("47"), false);
		assert.equal(previewText.includes("generation"), false);

		await h.plugin.executeBatchPlan(previews[0].options.plan, previews[0].getSelectedRowIds(), { delayMs: 0 });
		const progressText = (progresses[0]?.contentEl as unknown as SyntheticElement | undefined)?.collectText() ?? "";
		assert.equal(progressText.includes(secretBody), false);
		assert.equal(progressText.includes("31.23456"), false);
		assert.equal(progressText.includes("https://"), false);

		for (const url of h.requests.calls) {
			assert.equal(url.includes(secretBody), false);
		}
		for (const notice of Notice.instances) {
			assert.equal(String(notice.message).includes("31.23456"), false);
			assert.equal(String(notice.message).includes("121.65432"), false);
			assert.equal(String(notice.message).includes(secretBody), false);
		}
		for (const log of warnLogs) {
			assert.equal(log.includes("31.23456"), false);
			assert.equal(log.includes(secretBody), false);
		}

		// Provenance stored on note must not contain plaintext lat/lon
		const metaJson = JSON.stringify(h.vault.frontmatter(f.path).diary_weather_meta);
		assert.equal(metaJson.includes("31.23456"), false);
		assert.equal(metaJson.includes("121.65432"), false);
	} finally {
		Modal.prototype.open = origOpen;
		console.warn = origWarn;
	}
	h.plugin.unload();
});
