import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Notice, TFile, TFolder } from "obsidian";
import type { CachedMetadata } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p53-qa3/src/main";
import { CURRENT_SETTINGS_SCHEMA, DEFAULT_SETTINGS } from "/tmp/diary-p53-qa3/src/settings";
import type { PluginSettings } from "/tmp/diary-p53-qa3/src/settings";
import {
	AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS,
	AutoFillReadinessCoordinator,
	assessNoteAutoFillReadiness,
	canonicalFrontmatterSnapshot,
	clampAutoFillQuietWindowMs,
	computeAutoFillAbsoluteDeadlineMs,
	describeAutoFillSkipReason,
} from "/tmp/diary-p53-qa3/src/core/autoFillReadiness";
import { TaskLifecycleManager } from "/tmp/diary-p53-qa3/src/core/taskLifecycle";
import { CURRENT_PROVENANCE_SCHEMA, PROVENANCE_WRITER } from "/tmp/diary-p53-qa3/src/types";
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
import { SyntheticVault } from "/tmp/diary-p53-qa3/test/harness/syntheticVault";

interface PluginInternals {
	loadData: () => Promise<unknown>;
	saveData: (data: unknown) => Promise<void>;
	runFill: (file: TFile, force: boolean, quiet?: boolean) => Promise<string>;
}

const BEIJING = {
	name: "北京",
	lat: 39.9075,
	lon: 116.39723,
	timezone: "Asia/Shanghai",
};

async function drainEventLoop(rounds = 3): Promise<void> {
	for (let i = 0; i < rounds; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
}

async function waitUntilTasksIdle(
	plugin: DiaryWeatherPlugin,
	maxTurns = 100,
): Promise<void> {
	for (let i = 0; i < maxTurns; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
		if (plugin.getActiveTaskCount() === 0) {
			return;
		}
	}
	throw new Error(`Timed out waiting for tasks idle (remaining=${plugin.getActiveTaskCount()})`);
}

async function setupPlugin(options: {
	clockMs?: number;
	settings?: Partial<PluginSettings>;
	vault?: SyntheticVault;
	activeFile?: TFile;
}) {
	const clock = new FakeClock(options.clockMs ?? Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	Notice.instances.length = 0;
	const requests = new TestRequests();
	requests.install();

	const vault = options.vault ?? new SyntheticVault();
	const app = vault.createApp(options.activeFile);
	const plugin = new DiaryWeatherPlugin(app, {} as never);

	let persisted: unknown = {
		settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
		cityCacheVersion: 1,
		diaryFolder: "日记",
		defaultCity: "上海",
		autoFillOnCreate: true,
		autoFillDelayMs: 1500,
		savedLocations: {
			上海: { ...SHANGHAI },
			北京: { ...BEIJING },
		},
		...(options.settings ?? {}),
	};

	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(persisted);
	internals.saveData = async (data: unknown) => {
		persisted = structuredClone(data);
	};

	await plugin.onload();
	return { clock, requests, vault, app, plugin, internals, getPersisted: () => persisted };
}

function defaultResponses(requests: TestRequests): void {
	requests.handler = async (url: string) => {
		if (url.includes("geocoding")) {
			return {
				json: {
					results: [
						{
							id: 1816670,
							name: "北京",
							latitude: BEIJING.lat,
							longitude: BEIJING.lon,
							timezone: "Asia/Shanghai",
							country: "China",
							admin1: "Beijing",
						},
					],
				},
			};
		}
		const date = startDateOf(url) || "2026-03-10";
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		return { json: weatherResponse(date) };
	};
}

// ---------------------------------------------------------------------------
// Matrix 1: Real post-create metadataCache changed required; pre-create vs post-create;
//           lag; wrong TFile / other file / body-only / identical facts isolation
// ---------------------------------------------------------------------------
test("QA-M1: post-create metadataCache.changed required; pre-create event, wrong TFile, other file, body-only, and cache lag cannot falsely trigger", async () => {
	const { clock, requests, vault, plugin } = await setupPlugin({
		settings: { autoFillDelayMs: 1500 },
	});
	defaultResponses(requests);

	// 1) Cache object present at create, NO changed event -> skips at 8000ms deadline with ZERO network/writes
	const noEventFile = vault.createFile("日记/2026-03-01.md", {
		日期: "2026-03-01",
		地点: "上海",
	});
	assert.ok(vault.getFileCache(noEventFile)?.frontmatter);
	vault.emitCreate(noEventFile);
	clock.advance(2000);
	await drainEventLoop();
	assert.equal(requests.calls.length, 0);
	clock.advance(6000); // reaches 8000ms deadline
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(noEventFile.path)["天气"], undefined);
	assert.equal(clock.pendingTimers(), 0);

	// 2) Pre-create changed event does NOT count as post-create changed event
	const preCreateFile = vault.createFile("日记/2026-03-02.md", {
		日期: "2026-03-02",
		地点: "上海",
	});
	vault.emitMetadataChanged(preCreateFile); // BEFORE create
	vault.emitCreate(preCreateFile);
	clock.advance(AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS + 100);
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(preCreateFile.path)["天气"], undefined);

	// 3) Wrong TFile instance at same path / other file / body-only on unready file
	const f3 = vault.createFile("日记/2026-03-03.md", {
		日期: "{{date}}",
		地点: "上海",
	});
	const otherFile = vault.createFile("日记/2026-03-04.md", {
		日期: "2026-03-04",
		地点: "上海",
	});
	vault.emitCreate(f3);
	const impostorSamePath = new TFile("日记/2026-03-03.md");
	vault.emitMetadataChanged(impostorSamePath, {
		cache: { frontmatter: { 日期: "2026-03-03", 地点: "上海" } } as CachedMetadata,
		updateRecord: false,
	});
	vault.emitMetadataChanged(otherFile);
	clock.advance(2000);
	await drainEventLoop();
	assert.equal(requests.calls.length, 0, "impostor TFile and otherFile events must not dispatch f3");

	// Unready changed + 5 body-only identical frontmatter events must not make f3 ready
	vault.emitMetadataChanged(f3);
	for (let i = 0; i < 5; i++) {
		clock.advance(400);
		vault.emitMetadataChanged(f3, { content: `body line ${i}` });
	}
	clock.advance(6000);
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.calls.length, 0);

	// 4) Metadata-cache lag: event carries ready cache, but getFileCache(file) still returns null
	const lagFile = vault.createFile("日记/2026-03-05.md", undefined);
	vault.setFileCacheOverride(lagFile.path, null);
	vault.emitCreate(lagFile);
	vault.emitMetadataChanged(lagFile, {
		cache: { frontmatter: { 日期: "2026-03-05", 地点: "上海" } } as CachedMetadata,
		updateRecord: false,
	});
	clock.advance(1500); // quiet wake checks getFileCache -> null (mismatch!)
	await drainEventLoop();
	assert.equal(requests.calls.length, 0, "cache lag mismatch at wake must not write from stale event cache");

	// Now cache catches up and emits changed -> stabilizes and writes
	vault.setFileCacheOverride(lagFile.path, undefined);
	vault.setFrontmatter(lagFile.path, { 日期: "2026-03-05", 地点: "上海" });
	vault.emitMetadataChanged(lagFile);
	clock.advance(1499);
	await drainEventLoop();
	assert.equal(requests.calls.length, 0);
	clock.advance(1);
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(vault.frontmatter(lagFile.path)["天气"], "晴（1~10℃）");

	// 5) First valid changed starts quiet window; later body-only identical frontmatter does NOT reset it
	requests.calls.length = 0;
	const bodyTestFile = vault.createFile("日记/2026-03-06.md", {
		日期: "2026-03-06",
		地点: "上海",
	});
	vault.emitCreate(bodyTestFile);
	clock.advance(100);
	vault.emitMetadataChanged(bodyTestFile); // t=100, quiet until t=1600
	clock.advance(1000); // t=1100
	vault.emitMetadataChanged(bodyTestFile, { content: "only body changed" }); // identical fm -> no reset
	clock.advance(499); // t=1599
	await drainEventLoop();
	assert.equal(requests.calls.length, 0);
	clock.advance(1); // t=1600
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(vault.frontmatter(bodyTestFile.path)["天气"], "晴（1~10℃）");
	assert.equal(plugin.getActiveTaskCount(), 0);
});

// ---------------------------------------------------------------------------
// Matrix 2: Slow template > old fixed delay, date first / city later, placeholders,
//           non-text invalid types, blank vs absent, YAML Date / custom format,
//           provenance corruption, no network for readiness, geocode ambiguity,
//           silent mutation at deadline / readiness-to-dispatch gap
// ---------------------------------------------------------------------------
test("QA-M2: slow multi-step template past 3s, exact readiness facts, provenance checks, geocode ambiguity skip, and wake-time mutation guard", async () => {
	const { clock, requests, vault, plugin } = await setupPlugin({
		settings: {
			autoFillDelayMs: 1500,
			provenanceEnabled: true,
			dateFormat: "YYYY年MM月DD日",
		},
	});

	// Pure readiness matrix checks (zero network)
	const customSettings = testSettings({
		defaultCity: "上海",
		dateFormat: "YYYY年MM月DD日",
		provenanceEnabled: true,
	});
	const customFile = { path: "日记/2026年03月09日.md", basename: "2026年03月09日", extension: "md" };
	const blankDateReady = assessNoteAutoFillReadiness(
		customFile,
		{ frontmatter: { 日期: "   ", 地点: null } } as CachedMetadata,
		customSettings,
	);
	assert.equal(blankDateReady.status, "ready");
	assert.equal(blankDateReady.dateISO, "2026-03-09");
	assert.equal(blankDateReady.dateSource, "filename");
	assert.equal(blankDateReady.locationSource, "default");

	// Valid YAML Date instance
	const yamlDateReady = assessNoteAutoFillReadiness(
		{ path: "日记/note.md", basename: "note", extension: "md" },
		{ frontmatter: { 日期: new Date(Date.UTC(2026, 2, 9, 12, 0, 0)), 地点: "北京" } } as CachedMetadata,
		customSettings,
	);
	assert.equal(yamlDateReady.status, "ready");
	assert.equal(yamlDateReady.dateISO, "2026-03-09");
	assert.equal(yamlDateReady.dateSource, "frontmatter");

	// Invalid non-blank date/location NEVER fall back to filename / defaultCity
	for (const badDate of [20260309, true, ["2026-03-09"], { d: 1 }, "not-a-date", new Date("invalid"), "{{date}}", "<% tp.date %>", "${d}"]) {
		const res = assessNoteAutoFillReadiness(
			customFile,
			{ frontmatter: { 日期: badDate, 地点: "上海" } } as CachedMetadata,
			customSettings,
		);
		assert.equal(res.status, "not-ready", `badDate ${String(badDate)} must be not-ready`);
	}
	for (const badLoc of [123, false, ["上海"], { name: "上海" }, "{{city}}", "<% city %>", "${city}", "__proto__", "constructor", "prototype"]) {
		const res = assessNoteAutoFillReadiness(
			customFile,
			{ frontmatter: { 日期: "2026-03-09", 地点: badLoc } } as CachedMetadata,
			customSettings,
		);
		assert.equal(res.status, "not-ready", `badLoc ${String(badLoc)} must be not-ready`);
	}
	// Weather/AQI placeholders & corrupt/foreign/newer provenance
	for (const badProv of [
		"{{prov}}",
		"plain-string",
		42,
		[],
		{ writer: "foreign", schemaVersion: 1 },
		{ writer: PROVENANCE_WRITER, schemaVersion: CURRENT_PROVENANCE_SCHEMA + 1 },
		{ writer: PROVENANCE_WRITER, schemaVersion: CURRENT_PROVENANCE_SCHEMA, weather: {} },
	]) {
		const res = assessNoteAutoFillReadiness(
			customFile,
			{ frontmatter: { 日期: "2026-03-09", 地点: "上海", diary_weather_meta: badProv } } as CachedMetadata,
			customSettings,
		);
		assert.equal(res.status, "not-ready", `badProv must be not-ready`);
	}
	assert.equal(requests.calls.length, 0, "pure readiness must make zero network requests");

	// E2E slow template (>3500ms, date first, placeholders, then city at 4500ms)
	defaultResponses(requests);
	const slowFile = vault.createFile("日记/2026年03月10日.md", undefined);
	vault.emitCreate(slowFile);
	clock.advance(1000);
	vault.emitMetadataChanged(slowFile, { frontmatter: { 日期: "2026-03-10", 地点: "{{city}}" } });
	clock.advance(2500); // t=3500 (past old 3000ms waitForMetadataCache timeout)
	vault.emitMetadataChanged(slowFile, { frontmatter: { 日期: "2026-03-10", 地点: "<% tp.city %>" } });
	await drainEventLoop();
	assert.equal(requests.calls.length, 0);

	clock.advance(1000); // t=4500
	vault.emitMetadataChanged(slowFile, { frontmatter: { 日期: "2026-03-10", 地点: "北京" } });
	clock.advance(1499); // t=5999
	await drainEventLoop();
	assert.equal(requests.calls.length, 0);
	clock.advance(1); // t=6000 (4500 + 1500 <= 8000)
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(vault.frontmatter(slowFile.path)["天气"], "晴（1~10℃）");
	assert.ok(vault.frontmatter(slowFile.path)["diary_weather_meta"]);

	// Ambiguous geocoding after valid readiness dispatch still skips (no first-candidate pick)
	requests.calls.length = 0;
	requests.handler = async (url: string) => {
		if (url.includes("geocoding")) {
			return {
				json: {
					results: [
						{ id: 1, name: "朝阳", latitude: 41.5, longitude: 120.4, timezone: "Asia/Shanghai", admin1: "Liaoning", country: "China" },
						{ id: 2, name: "朝阳", latitude: 39.9, longitude: 116.5, timezone: "Asia/Shanghai", admin1: "Beijing", country: "China" },
					],
				},
			};
		}
		throw new Error("Weather/AQI must not be called when city is ambiguous");
	};
	const ambigFile = vault.createFile("日记/2026年03月11日.md", undefined);
	vault.emitCreate(ambigFile);
	vault.emitMetadataChanged(ambigFile, { frontmatter: { 日期: "2026-03-11", 地点: "朝阳" } });
	clock.advance(1500);
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.geoCalls().length, 1);
	assert.equal(requests.weatherCalls().length, 0);
	assert.equal(requests.airCalls().length, 0);
	assert.equal(vault.frontmatter(ambigFile.path)["天气"], undefined);

	// Silent mutation right before quiet wake & right before deadline
	requests.calls.length = 0;
	defaultResponses(requests);
	const mutFile = vault.createFile("日记/2026年03月12日.md", undefined);
	const mutFm: Record<string, unknown> = { 日期: "2026-03-12", 地点: "上海" };
	vault.setFileCacheOverride(mutFile.path, { frontmatter: mutFm } as CachedMetadata);
	vault.emitCreate(mutFile);
	vault.emitMetadataChanged(mutFile, { cache: { frontmatter: mutFm } as CachedMetadata, updateRecord: false });
	clock.advance(1400);
	mutFm["地点"] = "{{unresolved}}"; // silent mutation without event
	clock.advance(100); // wake at 1500ms sees mismatch -> waits for valid update until 8000ms
	await drainEventLoop();
	assert.equal(requests.calls.length, 0);
	clock.advance(6500); // hits 8000ms deadline
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.calls.length, 0);
	assert.equal(plugin.getActiveTaskCount(), 0);
});

// ---------------------------------------------------------------------------
// Matrix 3: Clamping/deadline bounds, continuous storms, duplicate create,
//           late event at/before deadline, own writes don't retrigger, stale snapshot
// ---------------------------------------------------------------------------
test("QA-M3: bounded deadline despite storms/duplicate creates, late events rejected, own processFrontMatter writes do not retrigger", async () => {
	assert.equal(DEFAULT_SETTINGS.autoFillDelayMs, 1500);
	assert.equal(clampAutoFillQuietWindowMs(499), 500);
	assert.equal(clampAutoFillQuietWindowMs(5001), 5000);
	assert.equal(computeAutoFillAbsoluteDeadlineMs(500), 8000);
	assert.equal(computeAutoFillAbsoluteDeadlineMs(1500), 8000);
	assert.equal(computeAutoFillAbsoluteDeadlineMs(4000), 12000);
	assert.equal(computeAutoFillAbsoluteDeadlineMs(5000), 15000);

	const { clock, requests, vault, plugin } = await setupPlugin({
		settings: { autoFillDelayMs: 1500 }, // deadline = 8000ms
	});
	vault.emitChangedOnProcessFrontMatter = true;
	defaultResponses(requests);

	// 1) Duplicate create + continuous valid/invalid storm cannot extend deadline past 8000ms
	const stormFile = vault.createFile("日记/2026-03-10.md", { 日期: "2026-03-10", 地点: "上海" });
	vault.emitCreate(stormFile);
	for (let t = 500; t <= 7500; t += 500) {
		clock.advance(500);
		vault.emitCreate(stormFile); // duplicate creates
		vault.emitMetadataChanged(stormFile, {
			frontmatter: { 日期: "2026-03-10", 地点: t % 1000 === 0 ? "上海" : "北京" },
		});
		assert.equal(clock.pendingTimers(), 1);
		assert.equal(plugin.getActiveTaskCount(), 1);
		assert.equal(requests.calls.length, 0);
	}
	// At t=7500, quietAt = 7500 + 1500 = 9000 > deadline 8000; must expire at 8000 without executing!
	clock.advance(500); // t=8000
	await waitUntilTasksIdle(plugin);
	assert.equal(requests.calls.length, 0);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(plugin.getActiveTaskCount(), 0);
	// Late event after deadline does nothing
	vault.emitMetadataChanged(stormFile, { frontmatter: { 日期: "2026-03-10", 地点: "上海" } });
	clock.advance(3000);
	await drainEventLoop();
	assert.equal(requests.calls.length, 0);

	// 2) Stale cached snapshot cannot override new event facts, and own processFrontMatter writes + repeated create do not retrigger
	const cleanFile = vault.createFile("日记/2026-03-11.md", undefined);
	vault.emitCreate(cleanFile);
	vault.emitMetadataChanged(cleanFile, { frontmatter: { 日期: "2026-03-01", 地点: "上海" } });
	clock.advance(500);
	vault.emitMetadataChanged(cleanFile, { frontmatter: { 日期: "2026-03-11", 地点: "北京" } });
	clock.advance(1500);
	await waitUntilTasksIdle(plugin);

	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(startDateOf(requests.weatherCalls()[0]), "2026-03-11");
	assert.equal(vault.frontmatter(cleanFile.path)["天气"], "晴（1~10℃）");

	// Repeated create after completion + own processFrontMatter changed event -> 0 extra calls
	vault.emitCreate(cleanFile);
	clock.advance(10_000);
	await drainEventLoop();
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(clock.pendingTimers(), 0);
});

// ---------------------------------------------------------------------------
// Matrix 4: Directory normalization, move/rename/delete/replace, TFile === identity,
//           metadata-only on existing note, per-file lock
// ---------------------------------------------------------------------------
test("QA-M4: strict folder boundaries, same-path replacement identity ===, move/delete/rename, existing-note isolation, and file lock", async () => {
	// Empty folder = manual-only
	const emptyCtx = await setupPlugin({ settings: { diaryFolder: "   " } });
	defaultResponses(emptyCtx.requests);
	const emptyFile = emptyCtx.vault.createFile("日记/2026-03-10.md", { 日期: "2026-03-10", 地点: "上海" });
	emptyCtx.vault.emitCreate(emptyFile);
	emptyCtx.vault.emitMetadataChanged(emptyFile);
	emptyCtx.clock.advance(10_000);
	await drainEventLoop();
	assert.equal(emptyCtx.requests.calls.length, 0);
	emptyCtx.plugin.onunload();

	// Trailing-slash diaryFolder is rejected by settingsValidation and safely disables auto-fill
	const trailingCtx = await setupPlugin({ settings: { diaryFolder: "日记/" } });
	assert.ok(trailingCtx.plugin.getSettingsIssues().some((issue) => issue.field === "diaryFolder"));
	defaultResponses(trailingCtx.requests);
	const trailingFile = trailingCtx.vault.createFile("日记/2026-03-10.md", { 日期: "2026-03-10", 地点: "上海" });
	trailingCtx.vault.emitCreate(trailingFile);
	trailingCtx.vault.emitMetadataChanged(trailingFile);
	trailingCtx.clock.advance(10_000);
	await drainEventLoop();
	assert.equal(trailingCtx.requests.calls.length, 0);
	trailingCtx.plugin.onunload();

	// Root "/" folder preserves existing semantics (all .md, no .txt)
	const rootCtx = await setupPlugin({ settings: { diaryFolder: "/" } });
	defaultResponses(rootCtx.requests);
	const rootMd = rootCtx.vault.createFile("sub/2026-03-10.md", { 日期: "2026-03-10", 地点: "上海" });
	const rootTxt = rootCtx.vault.createFile("sub/2026-03-10.txt", { 日期: "2026-03-10", 地点: "上海" });
	rootCtx.vault.emitCreate(rootMd);
	rootCtx.vault.emitCreate(rootTxt);
	rootCtx.vault.emitCreate(new TFolder("sub") as unknown as TFile);
	rootCtx.vault.emitMetadataChanged(rootMd);
	rootCtx.vault.emitMetadataChanged(rootTxt);
	rootCtx.clock.advance(1500);
	await waitUntilTasksIdle(rootCtx.plugin);
	assert.equal(rootCtx.requests.weatherCalls().length, 1);
	assert.equal(rootCtx.vault.frontmatter(rootMd.path)["天气"], "晴（1~10℃）");
	assert.equal(rootCtx.vault.frontmatter(rootTxt.path)["天气"], undefined);
	rootCtx.plugin.onunload();

	// Named folder, sibling prefix, move/rename/delete/replace, existing note
	const ctx = await setupPlugin({ settings: { diaryFolder: "日记" } });
	defaultResponses(ctx.requests);

	// Existing note never created via vault.on("create") -> 0 auto-fills
	const existing = ctx.vault.createFile("日记/2026-03-01.md", { 日期: "2026-03-01", 地点: "上海" });
	ctx.vault.emitMetadataChanged(existing);
	ctx.clock.advance(5000);
	await drainEventLoop();
	assert.equal(ctx.requests.calls.length, 0);

	// Sibling prefix & subdir elsewhere excluded
	const sibling = ctx.vault.createFile("日记-备份/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
	const nestedElsewhere = ctx.vault.createFile("other/日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
	ctx.vault.emitCreate(sibling);
	ctx.vault.emitCreate(nestedElsewhere);
	ctx.vault.emitMetadataChanged(sibling);
	ctx.vault.emitMetadataChanged(nestedElsewhere);
	ctx.clock.advance(5000);
	await drainEventLoop();
	assert.equal(ctx.requests.calls.length, 0);

	// Rename / move outside / delete during quiet window
	const moveOutside = ctx.vault.createFile("日记/2026-03-03.md", { 日期: "2026-03-03", 地点: "上海" });
	const deleteMe = ctx.vault.createFile("日记/2026-03-04.md", { 日期: "2026-03-04", 地点: "上海" });
	ctx.vault.emitCreate(moveOutside);
	ctx.vault.emitCreate(deleteMe);
	ctx.vault.emitMetadataChanged(moveOutside);
	ctx.vault.emitMetadataChanged(deleteMe);
	ctx.clock.advance(500);
	ctx.vault.renameFile("日记/2026-03-03.md", "Archive/2026-03-03.md", true);
	ctx.vault.deleteFile("日记/2026-03-04.md", true);
	ctx.clock.advance(2000);
	await waitUntilTasksIdle(ctx.plugin);
	assert.equal(ctx.requests.calls.length, 0);

	// Same-path replacement without delete event: old TFile A aborted, new TFile B fills cleanly
	const fileA = ctx.vault.createFile("日记/2026-03-05.md", { 日期: "2026-03-05", 地点: "上海" });
	ctx.vault.emitCreate(fileA);
	ctx.vault.emitMetadataChanged(fileA);
	ctx.clock.advance(500);
	const fileB = ctx.vault.createFile("日记/2026-03-05.md", { 日期: "2026-03-05", 地点: "北京" });
	ctx.vault.emitCreate(fileB);
	ctx.vault.emitMetadataChanged(fileB);
	ctx.clock.advance(1500);
	await waitUntilTasksIdle(ctx.plugin);
	assert.equal(ctx.requests.weatherCalls().length, 1);
	assert.equal(ctx.vault.frontmatter("日记/2026-03-05.md")["天气"], "晴（1~10℃）");
	assert.equal(ctx.vault.frontmatter("日记/2026-03-05.md")["地点"], "北京");
	ctx.plugin.onunload();
});

// ---------------------------------------------------------------------------
// Matrix 5: P5.1 integration (cancel/unload at all stages, config invalidation & no resurrection,
//           cancelled scheduler doesn't cancel manual task, own fill doesn't break batch counts,
//           onload/onunload race & offref on correct emitter)
// ---------------------------------------------------------------------------
test("QA-M5: P5.1 integration: config invalidation without resurrection, manual task isolation, batch counts with own-write events, onload/onunload race", async () => {
	// 1) onload/onunload race while loadData pending -> 0 listeners, 0 tasks
	{
		const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
		installWindow(clock);
		const vault = new SyntheticVault();
		const app = vault.createApp();
		const plugin = new DiaryWeatherPlugin(app, {} as never);
		const loadGate = deferred<unknown>();
		(plugin as unknown as PluginInternals).loadData = () => loadGate.promise;
		const loading = plugin.onload();
		plugin.onunload();
		loadGate.resolve({ settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA, autoFillOnCreate: true, diaryFolder: "日记" });
		await loading;
		assert.equal(vault.listenerCount("create"), 0);
		assert.equal(vault.listenerCount("delete"), 0);
		assert.equal(vault.listenerCount("rename"), 0);
		assert.equal(vault.metadataListenerCount("changed"), 0);
		assert.equal(vault.metadataListenerCount("deleted"), 0);
	}

	// 2a) Scheduler-only invalidation (AutoFillReadinessCoordinator.invalidatePending) does NOT cancel unrelated manual TaskToken
	{
		const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
		installWindow(clock);
		const vault = new SyntheticVault();
		const lifecycle = new TaskLifecycleManager();
		lifecycle.startGeneration();
		const settings = testSettings({ diaryFolder: "日记", autoFillOnCreate: true, autoFillDelayMs: 500 });
		const coordinator = new AutoFillReadinessCoordinator({
			app: vault.createApp(),
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			hasSettingsIssues: () => false,
			getDiaryFolderPath: () => "日记",
			onDispatch: async () => {},
		});
		const manualToken = lifecycle.createTask("fill", "日记/manual.md");
		const autoNote = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
		coordinator.handleCreate(autoNote);
		coordinator.handleMetadataChanged(autoNote, "", vault.getFileCache(autoNote));
		assert.equal(lifecycle.activeTaskCount(), 2);
		coordinator.invalidatePending("scheduler-cancelled");
		assert.equal(manualToken.isCancelled(), false, "unrelated manual task must stay active when only scheduler invalidates");
		assert.equal(lifecycle.activeTaskCount(), 1);
		assert.equal(clock.pendingTimers(), 0);
		manualToken.dispose();
		coordinator.reset();
	}

	// 2b) Disabling autoFillOnCreate + saveSettings invalidates autoFile with no resurrection on re-enable,
	//     and bumps settingsVersion so any in-flight manual fill detects conflict safely (never cancelled)
	const ctx = await setupPlugin({ settings: { autoFillDelayMs: 1500 } });
	const manualGate = deferred<{ json: unknown }>();
	ctx.requests.handler = async (url: string) => {
		if (url.includes("start_date=2026-03-10")) {
			return manualGate.promise;
		}
		const date = startDateOf(url) || "2026-03-10";
		return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
	};

	const manualFile = ctx.vault.createFile("日记/2026-03-10.md", { 日期: "2026-03-10", 地点: "上海" });
	const autoFile = ctx.vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
	const manualPromise = ctx.internals.runFill(manualFile, false, false);
	await drainEventLoop(2);
	const manualTimerCount = ctx.clock.pendingTimers();
	assert.equal(manualTimerCount, 1, "manual request has its own RequestQueue timeout timer");

	ctx.vault.emitCreate(autoFile);
	ctx.vault.emitMetadataChanged(autoFile);
	assert.equal(ctx.clock.pendingTimers(), manualTimerCount + 1);

	// Disable autoFillOnCreate & saveSettings -> invalidates autoFile ONLY (does not cancel manual token)
	ctx.plugin.settings.autoFillOnCreate = false;
	await ctx.plugin.saveSettings();
	assert.equal(ctx.clock.pendingTimers(), manualTimerCount);

	// Re-enable autoFillOnCreate -> old autoFile must NOT resurrect
	ctx.plugin.settings.autoFillOnCreate = true;
	await ctx.plugin.saveSettings();
	ctx.vault.emitMetadataChanged(autoFile);
	ctx.clock.advance(10_000);
	await drainEventLoop();
	assert.equal(ctx.vault.frontmatter(autoFile.path)["天气"], undefined);

	// Manual task finishes with conflict (due to saveSettings version bump) and writes nothing stale
	manualGate.resolve({ json: weatherResponse("2026-03-10") });
	const manualStatus = await manualPromise;
	assert.equal(manualStatus, "conflict");
	assert.equal(ctx.vault.frontmatter(manualFile.path)["天气"], undefined);

	// Fresh manual task while another auto-fill is aborted via delete completes "success"
	const autoAbortFile = ctx.vault.createFile("日记/2026-03-06.md", { 日期: "2026-03-06", 地点: "上海" });
	ctx.vault.emitCreate(autoAbortFile);
	ctx.vault.emitMetadataChanged(autoAbortFile);
	ctx.requests.handler = async (url: string) => {
		const date = startDateOf(url) || "2026-03-10";
		return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
	};
	const manualStatus2 = await ctx.internals.runFill(manualFile, false, false);
	assert.equal(manualStatus2, "success");
	assert.equal(ctx.vault.frontmatter(manualFile.path)["天气"], "晴（1~10℃）");
	ctx.vault.deleteFile(autoAbortFile.path, true);
	assert.equal(ctx.clock.pendingTimers(), 0);

	// 3) saveCityChoice invalidates pending readiness without resurrection
	const autoFile2 = ctx.vault.createFile("日记/2026-03-03.md", { 日期: "2026-03-03", 地点: "上海" });
	ctx.vault.emitCreate(autoFile2);
	ctx.vault.emitMetadataChanged(autoFile2);
	assert.equal(ctx.clock.pendingTimers(), 1);
	await ctx.plugin.saveCityChoice(
		{
			name: "杭州",
			lat: 30.29,
			lon: 120.16,
			timezone: "Asia/Shanghai",
			provider: "open-meteo",
			providerId: 1808926,
		},
		false,
	);
	assert.equal(ctx.clock.pendingTimers(), 0);
	ctx.clock.advance(5000);
	await drainEventLoop();
	assert.equal(ctx.vault.frontmatter(autoFile2.path)["天气"], undefined);

	// 4) Batch fill with emitChangedOnProcessFrontMatter=true preserves accurate committed counts
	ctx.vault.emitChangedOnProcessFrontMatter = true;
	const b1 = ctx.vault.createFile("日记/2026-03-09.md", { 日期: "2026-03-09", 地点: "上海" });
	const b2 = ctx.vault.createFile("日记/2026-03-11.md", { 日期: "2026-03-11", 地点: "上海" });
	let batchDone = false;
	const batchPromise = ctx.plugin.runBatch().then((res) => {
		batchDone = true;
		return res;
	});
	for (let step = 0; step < 20 && !batchDone; step++) {
		await drainEventLoop(4);
		if (!batchDone) {
			ctx.clock.advance(500);
		}
	}
	const batchRes = await batchPromise;
	assert.equal(batchRes.status, "completed");
	assert.equal(batchRes.success >= 2, true);
	assert.ok(ctx.vault.frontmatter(b1.path)["天气"]);
	assert.ok(ctx.vault.frontmatter(b2.path)["天气"]);

	// 5) Unload detaches all 5 refs via correct emitters
	ctx.plugin.unload();
	assert.equal(ctx.vault.listenerCount("create"), 0);
	assert.equal(ctx.vault.listenerCount("delete"), 0);
	assert.equal(ctx.vault.listenerCount("rename"), 0);
	assert.equal(ctx.vault.metadataListenerCount("changed"), 0);
	assert.equal(ctx.vault.metadataListenerCount("deleted"), 0);
});

// ---------------------------------------------------------------------------
// Matrix 6: Deep/in-place frontmatter & namespace mutation, cycles/prototype pollution/
//           wrong types, and zero raw content/coords/secrets in logs
// ---------------------------------------------------------------------------
test("QA-M6: in-place namespace mutation, cycle/prototype-pollution safety, and zero sensitive data in skip logs", async () => {
	// 1) Cycles & prototype pollution safety
	const circular: Record<string, unknown> = { 日期: "2026-03-10", 地点: "上海" };
	circular.self = circular;
	const arr: unknown[] = [];
	arr.push(arr);
	circular.arr = arr;

	// P5.3 (P52-NB1 closure): cycles must fail closed (null), never emit a matching "__circular__" sentinel string.
	const snap = canonicalFrontmatterSnapshot(circular);
	assert.equal(snap, null);

	const pollutedFm = JSON.parse('{"__proto__":{"polluted":true},"日期":"2026-03-10","地点":"上海"}') as Record<string, unknown>;
	assert.equal(typeof canonicalFrontmatterSnapshot(pollutedFm), "string");
	assert.equal(({} as { polluted?: boolean }).polluted, undefined);

	const readinessWithCircular = assessNoteAutoFillReadiness(
		{ path: "日记/2026-03-10.md", basename: "2026-03-10", extension: "md" },
		{ frontmatter: circular } as CachedMetadata,
		testSettings({ defaultCity: "上海", provenanceEnabled: true }),
	);
	assert.equal(readinessWithCircular.status, "not-ready");
	assert.equal(readinessWithCircular.reason, "unsafe-frontmatter");

	// 2) In-place provenance namespace mutation detected between events/wake
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();
	const settings = testSettings({
		diaryFolder: "日记",
		autoFillOnCreate: true,
		autoFillDelayMs: 500,
		provenanceEnabled: true,
	});
	const dispatched: string[] = [];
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
	});
	const nsFm: Record<string, unknown> = {
		日期: "2026-03-10",
		地点: "上海",
		diary_weather_meta: {
			schemaVersion: CURRENT_PROVENANCE_SCHEMA,
			writer: PROVENANCE_WRITER,
		},
	};
	const nsFile = vault.createFile("日记/2026-03-10.md", nsFm);
	vault.setFileCacheOverride(nsFile.path, { frontmatter: nsFm } as CachedMetadata);
	coordinator.handleCreate(nsFile);
	coordinator.handleMetadataChanged(nsFile, "", { frontmatter: nsFm } as CachedMetadata);
	clock.advance(300);
	// Mutate provenance namespace in place without firing changed event
	(nsFm.diary_weather_meta as Record<string, unknown>).writer = "foreign-tool";
	clock.advance(200); // wake at 500ms detects mutation and updates status to not-ready
	await drainEventLoop();
	assert.deepEqual(dispatched, []);
	clock.advance(8000);
	await drainEventLoop();
	assert.deepEqual(dispatched, []);
	coordinator.reset();

	// 3) Readiness skip logs never leak raw note content, coordinates, or unresolved secrets
	const warns: string[] = [];
	const origWarn = console.warn;
	console.warn = (...args: unknown[]) => {
		warns.push(args.map(String).join(" "));
	};
	try {
		const ctx = await setupPlugin({ settings: { autoFillDelayMs: 500 } });
		const secretFile = ctx.vault.createFile(
			"日记/2026-03-11.md",
			{ 日期: "2026-03-11", 地点: "{{SECRET_CITY_TOKEN}}", lat: 31.22222, lon: 121.45806 },
			"PRIVATE_BODY_SECRET_TEXT",
		);
		ctx.vault.emitCreate(secretFile);
		ctx.vault.emitMetadataChanged(secretFile);
		ctx.clock.advance(8500);
		await waitUntilTasksIdle(ctx.plugin);
		assert.ok(warns.length > 0);
		for (const msg of warns) {
			assert.equal(msg.includes("PRIVATE_BODY_SECRET_TEXT"), false);
			assert.equal(msg.includes("SECRET_CITY_TOKEN"), false);
			assert.equal(msg.includes("31.22222"), false);
			assert.equal(msg.includes("121.45806"), false);
		}
		assert.equal(
			describeAutoFillSkipReason("unresolved-template-location").includes("SECRET"),
			false,
		);
		ctx.plugin.onunload();
	} finally {
		console.warn = origWarn;
	}
});
