import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import type { TestRequestResponse } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	runFill(file: TFile, force: boolean, quiet?: boolean): Promise<string>;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function drainAsync(turns = 15): Promise<void> {
	for (let i = 0; i < turns; i++) {
		await tick();
	}
}

async function createLoadedPlugin(
	loadedSettings: unknown,
	vault: SyntheticVault,
	activeFile?: TFile,
) {
	const app = vault.createApp(activeFile);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as PluginInternals).loadData = async () => loadedSettings;
	(plugin as unknown as PluginInternals).saveData = async () => {};
	await plugin.onload();
	return plugin;
}

function installStandardWeatherHandler(requests: TestRequests): void {
	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("geocoding-api")) {
			return {
				json: {
					results: [
						{
							id: 1796236,
							name: "上海",
							latitude: SHANGHAI.lat,
							longitude: SHANGHAI.lon,
							timezone: SHANGHAI.timezone,
						},
					],
				},
			};
		}
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};
}

test("no metadataCache changed event with non-null cache skips without network or writes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	// Cache already exists and is non-null, but no metadataCache 'changed' event ever arrives.
	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	assert.notEqual(vault.getFileCache(file), null);

	vault.emitCreate(file);
	clock.advance(20_000);
	await drainAsync();

	assert.equal(requests.calls.length, 0);
	assert.deepEqual(vault.frontmatter(file.path), { 地点: "上海" });
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(plugin.getActiveTaskCount(), 0);
	plugin.onunload();
});

test("slow multi-event template write (date first, unresolved placeholder, city later) completes after quiet window", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 3, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date, { tmax: 15 }) };
	};

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings({
				savedLocations: {
					上海: { ...SHANGHAI },
					北京: { ...SHANGHAI, name: "北京" },
				},
			}),
			diaryFolder: "日记",
			defaultCity: "上海",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	// File created with no frontmatter yet; slow template writes past old 500+3000ms limit.
	const file = vault.createFile("日记/2024-01-01.md", undefined);
	vault.emitCreate(file);

	// t = 1200ms: template writes date + unresolved location placeholder (must NOT fall back to defaultCity).
	clock.advance(1200);
	vault.emitMetadataChanged(file, {
		frontmatter: { 日期: "2024-01-02", 地点: "{{city}}" },
	});
	clock.advance(1000);
	await drainAsync();
	assert.equal(requests.calls.length, 0);

	// t = 4000ms (later than old 3500ms combined wait): template resolves city to 北京.
	clock.advance(1800);
	vault.emitMetadataChanged(file, {
		frontmatter: { 日期: "2024-01-02", 地点: "北京" },
	});

	// Still inside 500ms quiet window at +499ms -> no dispatch yet.
	clock.advance(499);
	await drainAsync();
	assert.equal(requests.calls.length, 0);

	// Quiet window expires at +500ms -> dispatches with 北京 & 2024-01-02.
	clock.advance(1);
	await drainAsync();
	assert.equal(requests.weatherCalls().length, 1);
	assert.ok(requests.weatherCalls()[0].includes("2024-01-02"));
	assert.equal(vault.frontmatter(file.path)["地点"], "北京");
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~15℃）");
	assert.equal(clock.pendingTimers(), 0);
	plugin.onunload();
});

test("unresolved template date does not silently fall back to filename date", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	// Filename is a valid date, but frontmatter date holds an unresolved Templater marker.
	const file = vault.createFile("日记/2024-01-01.md", {
		日期: "<% tp.date.now('YYYY-MM-DD') %>",
		地点: "上海",
	});
	vault.emitCreate(file);
	vault.emitMetadataChanged(file);

	clock.advance(20_000);
	await drainAsync();

	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
	assert.equal(clock.pendingTimers(), 0);
	plugin.onunload();
});

test("duplicate create and change storms collapse to one controller, one timer, and one fill", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	vault.emitChangedOnProcessFrontMatter = true;
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 1000,
		},
		vault,
	);

	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(file);
	vault.emitCreate(file);
	vault.emitCreate(file);
	assert.equal(clock.pendingTimers(), 1);
	assert.equal(plugin.getActiveTaskCount(), 1);

	clock.advance(200);
	vault.emitMetadataChanged(file);
	vault.emitCreate(file);
	assert.equal(clock.pendingTimers(), 1);

	clock.advance(1000);
	await drainAsync();

	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(requests.airCalls().length, 1);
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(file.path)["AQI"], "50（优）");

	// Own processFrontMatter emitted metadataChanged; must not reschedule another fill.
	clock.advance(5000);
	await drainAsync();
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(requests.airCalls().length, 1);
	assert.equal(clock.pendingTimers(), 0);
	plugin.onunload();
});

test("nested/in-place frontmatter mutation resets quiet window while identical body-only events do not dispatch early", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 1500,
		},
		vault,
	);

	const nested = { step: 1 };
	const sharedFm: Record<string, unknown> = {
		日期: "2024-01-01",
		地点: "上海",
		extra: nested,
	};
	const file = vault.createFile("日记/2024-01-01.md", sharedFm, "initial");
	vault.emitCreate(file);
	vault.emitMetadataChanged(file, {
		cache: { frontmatter: sharedFm } as never,
		updateRecord: false,
	});

	// Body-only identical frontmatter change at +500ms must not dispatch early.
	clock.advance(500);
	vault.emitMetadataChanged(file, {
		content: "user typing in body",
		cache: { frontmatter: sharedFm } as never,
		updateRecord: false,
	});
	await drainAsync();
	assert.equal(requests.calls.length, 0);

	// At +1000ms (before 1500ms expires), mutate nested object IN PLACE on the same reference.
	clock.advance(500);
	nested.step = 2;
	sharedFm["地点"] = "上海";
	vault.emitMetadataChanged(file, {
		cache: { frontmatter: sharedFm } as never,
		updateRecord: false,
	});

	// At +1500ms (500ms after the nested mutation), must NOT have dispatched yet because quiet reset to +2500ms!
	clock.advance(500);
	await drainAsync();
	assert.equal(requests.calls.length, 0);

	// At +2500ms (1500ms quiet after nested mutation), now dispatches.
	clock.advance(1000);
	await drainAsync();
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~10℃）");
	plugin.onunload();
});

test("continuous frontmatter changes hit bounded absolute deadline and clean up timers", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 1500,
		},
		vault,
	);

	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海", seq: 0 });
	vault.emitCreate(file);

	// Emit a new frontmatter mutation every 500ms for 20s; quiet window never settles before deadline.
	for (let step = 1; step <= 40; step++) {
		vault.emitMetadataChanged(file, {
			frontmatter: { 地点: "上海", seq: step },
		});
		clock.advance(500);
		await drainAsync(5);
	}

	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(plugin.getActiveTaskCount(), 0);
	plugin.onunload();
});

test("disabling autoFillOnCreate or changing config invalidates pending readiness with no resurrection on re-enable", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 1500,
		},
		vault,
	);

	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(file);
	vault.emitMetadataChanged(file);
	assert.equal(clock.pendingTimers(), 1);

	// User disables auto-fill, saves, and later re-enables before old window would have elapsed.
	plugin.settings.autoFillOnCreate = false;
	await plugin.saveSettings();
	assert.equal(clock.pendingTimers(), 0);

	plugin.settings.autoFillOnCreate = true;
	await plugin.saveSettings();

	// Late changed event and time advance must NOT resurrect the invalidated create controller.
	vault.emitMetadataChanged(file);
	clock.advance(10_000);
	await drainAsync();

	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
	assert.equal(clock.pendingTimers(), 0);
	plugin.onunload();
});

test("rename, delete, path replacement, and move outside folder while waiting prevent stale writes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	// 1. Renamed inside folder while waiting -> no stale write.
	const renamed = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(renamed);
	vault.emitMetadataChanged(renamed);
	vault.renameFile("日记/2024-01-01.md", "日记/2024-01-02.md", true);

	// 2. Deleted and path reused by a brand new TFile -> new TFile fills, old context does not collide.
	const oldDeleted = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	vault.emitCreate(oldDeleted);
	vault.emitMetadataChanged(oldDeleted);
	vault.deleteFile("日记/2024-01-03.md", true);
	const replacement = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	vault.emitCreate(replacement);
	vault.emitMetadataChanged(replacement);

	// 3. Moved outside folder without rename event -> revalidated at dispatch, no write.
	const movedOut = vault.createFile("日记/2024-01-04.md", { 地点: "上海" });
	vault.emitCreate(movedOut);
	vault.emitMetadataChanged(movedOut);
	vault.renameFile("日记/2024-01-04.md", "日记-备份/2024-01-04.md", false);

	clock.advance(2000);
	await drainAsync();

	assert.equal(vault.frontmatter("日记/2024-01-02.md")["天气"], undefined);
	assert.equal(vault.frontmatter("日记-备份/2024-01-04.md")["天气"], undefined);
	assert.equal(vault.frontmatter("日记/2024-01-03.md")["天气"], "晴（1~10℃）");
	assert.equal(requests.weatherCalls().length, 1);
	plugin.onunload();
});

test("metadata changed events on existing notes without create never trigger auto-fill", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const existing = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	vault.emitMetadataChanged(existing);
	clock.advance(10_000);
	await drainAsync();

	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(existing.path)["天气"], undefined);
	assert.equal(clock.pendingTimers(), 0);
	plugin.onunload();
});

test("fresh metadata arriving while in-flight network/busy is guarded and does not reschedule", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const gate = deferred<TestRequestResponse>();
	requests.handler = () => gate.promise;

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	const file = vault.createFile("日记/2024-01-01.md", { 日期: "2024-01-01", 地点: "上海" });
	vault.emitCreate(file);
	vault.emitMetadataChanged(file);
	clock.advance(500);
	await drainAsync();

	// Weather request is now in flight; mutate date in fresh metadataChanged event.
	assert.equal(requests.weatherCalls().length, 1);
	vault.emitMetadataChanged(file, {
		frontmatter: { 日期: "2024-01-02", 地点: "上海" },
	});

	gate.resolve({ json: weatherResponse("2024-01-01") });
	clock.advance(2000);
	await drainAsync();

	// Conflict guard blocks stale write and changed event during flight does not reschedule auto-fill.
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
	assert.equal(requests.weatherCalls().length, 1);
	plugin.onunload();
});

test("directory boundaries: excludes sibling prefix, non-md, empty folder, and preserves root folder", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	const sibling = vault.createFile("日记-草稿/2024-01-01.md", { 地点: "上海" });
	const nonMd = vault.createFile("日记/2024-01-01.txt", { 地点: "上海" });
	const nestedOk = vault.createFile("日记/2024/2024-01-01.md", { 地点: "上海" });

	vault.emitCreate(sibling);
	vault.emitMetadataChanged(sibling);
	vault.emitCreate(nonMd);
	vault.emitMetadataChanged(nonMd);
	vault.emitCreate(nestedOk);
	vault.emitMetadataChanged(nestedOk);

	clock.advance(600);
	await drainAsync();
	assert.equal(vault.frontmatter(sibling.path)["天气"], undefined);
	assert.equal(vault.frontmatter(nonMd.path)["天气"], undefined);
	assert.equal(vault.frontmatter(nestedOk.path)["天气"], "晴（1~10℃）");
	plugin.onunload();

	// Empty diaryFolder remains manual-only.
	const pluginEmpty = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);
	const inRoot = vault.createFile("2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(inRoot);
	vault.emitMetadataChanged(inRoot);
	clock.advance(1000);
	await drainAsync();
	assert.equal(vault.frontmatter(inRoot.path)["天气"], undefined);
	pluginEmpty.onunload();

	// Root "/" folder keeps existing semantics.
	const pluginRoot = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "/",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);
	vault.emitCreate(inRoot);
	vault.emitMetadataChanged(inRoot);
	clock.advance(600);
	await drainAsync();
	assert.equal(vault.frontmatter(inRoot.path)["天气"], "晴（1~10℃）");
	pluginRoot.onunload();
});

test("onunload detaches metadataCache changed/deleted and vault listeners cleanly", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	assert.equal(vault.listenerCount("create"), 1);
	assert.equal(vault.metadataListenerCount("changed"), 1);

	plugin.onunload();
	assert.equal(vault.listenerCount("create"), 0);
	assert.equal(vault.listenerCount("delete"), 0);
	assert.equal(vault.listenerCount("rename"), 0);
	assert.equal(vault.metadataListenerCount("changed"), 0);
	assert.equal(vault.metadataListenerCount("deleted"), 0);
	assert.equal(clock.pendingTimers(), 0);
});


test("metadataCache changed for another file never dispatches pending file", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	const pendingFile = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const otherFile = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	vault.emitCreate(pendingFile);
	vault.emitMetadataChanged(otherFile);

	clock.advance(1000);
	await drainAsync();
	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(pendingFile.path)["天气"], undefined);

	clock.advance(8000);
	await drainAsync();
	assert.equal(requests.calls.length, 0);
	assert.equal(clock.pendingTimers(), 0);
	plugin.onunload();
});

test("max autoFillDelayMs (5000ms) respects bounded 15s deadline despite continuous changes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 5000,
		},
		vault,
	);

	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海", tick: 0 });
	vault.emitCreate(file);

	// Change every 1000ms up to 16s; 5000ms quiet never settles before 15s deadline.
	for (let i = 1; i <= 16; i++) {
		vault.emitMetadataChanged(file, {
			frontmatter: { 地点: "上海", tick: i },
		});
		clock.advance(1000);
		await drainAsync(5);
	}

	assert.equal(requests.calls.length, 0);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(plugin.getActiveTaskCount(), 0);
	plugin.onunload();
});

test("auto-fill respects per-file busy lock and guards metadata mutation during provenance hashing", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const weatherGate = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return Promise.resolve({ json: airQualityResponse(date) });
		}
		return weatherGate.promise;
	};

	const vault = new SyntheticVault();
	const file = vault.createFile("日记/2024-01-01.md", {
		日期: "2024-01-01",
		地点: "上海",
	});
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
			provenanceEnabled: true,
		},
		vault,
		file,
	);

	// 1. Start manual fill holding TFile lock while auto-fill becomes ready -> auto-fill hits "busy".
	const manualRun = (plugin as unknown as PluginInternals).runFill(file, false, true);
	await drainAsync();
	assert.equal(requests.weatherCalls().length, 1);

	vault.emitCreate(file);
	vault.emitMetadataChanged(file);
	clock.advance(500);
	await drainAsync();
	assert.equal(requests.weatherCalls().length, 1);

	weatherGate.resolve({ json: weatherResponse("2024-01-01") });
	assert.equal(await manualRun, "success");
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~10℃）");

	// 2. Fresh note with provenanceEnabled: intercept processFrontMatter after WebCrypto hashing finishes
	//    to mutate metadata right before commit -> callback conflict guard aborts stale write.
	const file2 = vault.createFile("日记/2024-01-02.md", {
		日期: "2024-01-02",
		地点: "上海",
	});
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};
	const txGate = deferred<void>();
	const origProcess = vault.processFrontMatter.bind(vault);
	vault.processFrontMatter = async (target, mutate) => {
		if (target === file2) {
			await txGate.promise;
		}
		return origProcess(target, mutate);
	};

	vault.emitCreate(file2);
	vault.emitMetadataChanged(file2);
	clock.advance(500);
	await drainAsync(20);

	// Fresh metadata update arrives before processFrontMatter callback executes.
	vault.emitMetadataChanged(file2, {
		frontmatter: { 日期: "2024-01-03", 地点: "上海" },
	});
	txGate.resolve();
	await drainAsync(20);

	assert.equal(vault.frontmatter(file2.path)["天气"], undefined);
	assert.equal(vault.frontmatter(file2.path)["diary_weather_meta"], undefined);
	plugin.onunload();
});

test("ambiguous city after readiness skips without silent first-candidate selection", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		if (url.includes("geocoding-api")) {
			return {
				json: {
					results: [
						{ id: 1, name: "朝阳", latitude: 39.92, longitude: 116.44, timezone: "Asia/Shanghai", admin1: "北京", country: "中国" },
						{ id: 2, name: "朝阳", latitude: 41.57, longitude: 120.45, timezone: "Asia/Shanghai", admin1: "辽宁", country: "中国" },
					],
				},
			};
		}
		throw new Error("Should not fetch weather or AQI when city is ambiguous");
	};

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings({ savedLocations: {} }),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	const file = vault.createFile("日记/2024-01-01.md", { 地点: "朝阳" });
	vault.emitCreate(file);
	vault.emitMetadataChanged(file);
	clock.advance(500);
	await drainAsync();

	assert.equal(requests.geoCalls().length, 1);
	assert.equal(requests.weatherCalls().length, 0);
	assert.equal(requests.airCalls().length, 0);
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
	assert.equal(plugin.settings.savedLocations["朝阳"], undefined);
	plugin.onunload();
});

test("same-instance reload and manual retry after readiness timeout skip behave cleanly", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(file);
	vault.emitMetadataChanged(file);

	// Reload same instance before quiet expires: old controller must not write after reload.
	plugin.onunload();
	await plugin.onload();
	vault.emitMetadataChanged(file);
	clock.advance(2000);
	await drainAsync();
	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);

	// New file that times out without metadataChanged can still be manually retried.
	const missed = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	vault.emitCreate(missed);
	clock.advance(10_000);
	await drainAsync();
	assert.equal(requests.calls.length, 0);

	assert.equal(await (plugin as unknown as PluginInternals).runFill(missed, false, true), "success");
	assert.equal(vault.frontmatter(missed.path)["天气"], "晴（1~10℃）");
	plugin.onunload();
});

test("already-filled note skips with zero requests while partially filled note fills only blank target", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	const filled = vault.createFile("日记/2024-01-01.md", {
		地点: "上海",
		天气: "手写晴",
		AQI: "手写优",
	});
	vault.emitCreate(filled);
	vault.emitMetadataChanged(filled);
	clock.advance(600);
	await drainAsync();
	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(filled.path)["天气"], "手写晴");
	assert.equal(vault.frontmatter(filled.path)["AQI"], "手写优");

	const partial = vault.createFile("日记/2024-01-02.md", {
		地点: "上海",
		天气: "手写晴",
	});
	vault.emitCreate(partial);
	vault.emitMetadataChanged(partial);
	clock.advance(600);
	await drainAsync();
	assert.equal(requests.weatherCalls().length, 0);
	assert.equal(requests.airCalls().length, 1);
	assert.equal(vault.frontmatter(partial.path)["天气"], "手写晴");
	assert.equal(vault.frontmatter(partial.path)["AQI"], "50（优）");
	plugin.onunload();
});


test("fresh-instance reload isolates pending auto-fill controllers and late changed events", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	installStandardWeatherHandler(requests);

	const vault = new SyntheticVault();
	const plugin1 = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);

	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(f1);
	vault.emitMetadataChanged(f1);
	assert.equal(clock.pendingTimers(), 1);

	plugin1.onunload();
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(vault.listenerCount("create"), 0);
	assert.equal(vault.metadataListenerCount("changed"), 0);

	const plugin2 = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 500,
		},
		vault,
	);
	// Late changed event for f1 must not trigger plugin2 because f1 was created in plugin1.
	vault.emitMetadataChanged(f1);
	clock.advance(2000);
	await drainAsync();
	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(f1.path)["天气"], undefined);

	// New file created under plugin2 works normally.
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	vault.emitCreate(f2);
	vault.emitMetadataChanged(f2);
	clock.advance(500);
	await drainAsync();
	assert.equal(vault.frontmatter(f2.path)["天气"], "晴（1~10℃）");
	plugin2.onunload();
});
