import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import type { BatchResult } from "../src/main";
import { configureRequestQueue } from "../src/api/requestQueue";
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
	runBatch(): Promise<BatchResult>;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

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

test("onunload clears auto-fill timers and detaches create listener without touching notes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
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
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
			autoFillOnCreate: true,
			autoFillDelayMs: 1000,
		},
		vault,
	);
	assert.equal(vault.listenerCount("create"), 1);

	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(file);
	assert.equal(clock.pendingTimers(), 1);

	plugin.onunload();
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(vault.listenerCount("create"), 0);
	assert.equal(vault.metadataListenerCount("changed"), 0);

	clock.advance(5000);
	await tick();
	assert.equal(requests.calls.length, 0);
	assert.deepEqual(vault.frontmatter("日记/2024-01-01.md"), { 地点: "上海" });

	// New create events after onunload must never schedule tasks or requests.
	const second = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	vault.emitCreate(second);
	clock.advance(5000);
	await tick();
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(requests.calls.length, 0);
});

test("onunload during batch sleep cancels remaining files and clears sleep timer", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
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
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const plugin = await createLoadedPlugin(
		{
			...testSettings(),
			diaryFolder: "日记",
		},
		vault,
		f1,
	);

	const batchPromise = (plugin as unknown as PluginInternals).runBatch();
	// Wait until f1 is written and batch enters sleep before f2.
	for (let i = 0; i < 20 && vault.frontmatter(f1.path)["天气"] === undefined; i++) {
		await tick();
	}
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f2.path)["天气"], undefined);
	assert.equal(clock.pendingTimers(), 1);

	plugin.onunload();
	assert.equal(clock.pendingTimers(), 0);
	let batchFinished = false;
	void batchPromise.then(() => {
		batchFinished = true;
	});
	await tick();
	assert.equal(batchFinished, true);

	clock.advance(5000);
	await tick();
	assert.equal(vault.frontmatter(f2.path)["天气"], undefined);
});

test("stale old generation finally does not unlock new generation file lock on same instance reload", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", { 日期: "2024-01-01", 地点: "上海" });
	const plugin = await createLoadedPlugin(
		{ ...testSettings(), savedLocations: { 上海: { ...SHANGHAI } } },
		vault,
		file,
	);

	// Make processFrontMatter block on a deferred gate for the first call only.
	const firstTxGate = deferred<void>();
	const secondTxGate = deferred<void>();
	let txCalls = 0;
	const origProcess = vault.processFrontMatter.bind(vault);
	vault.processFrontMatter = async (target, mutate) => {
		txCalls++;
		if (txCalls === 1) {
			await firstTxGate.promise;
		} else if (txCalls === 2) {
			await secondTxGate.promise;
		}
		return origProcess(target, mutate);
	};

	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const oldRun = (plugin as unknown as PluginInternals).runFill(file, false, true);
	for (let i = 0; i < 20 && txCalls === 0; i++) {
		await tick();
	}
	assert.equal(txCalls, 1);

	// Unload and reload the same plugin instance while oldRun's processFrontMatter is unsettled.
	plugin.onunload();
	await plugin.onload();

	const newRun = (plugin as unknown as PluginInternals).runFill(file, false, true);
	for (let i = 0; i < 20 && txCalls < 2; i++) {
		await tick();
	}
	assert.equal(txCalls, 2);

	// Settle oldRun's deferred transaction: it must NOT write AND its finally must NOT release newRun's lock!
	firstTxGate.resolve();
	await oldRun;
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);

	// While newRun is still in flight, a concurrent run on the same file MUST report "busy".
	const concurrent = await (plugin as unknown as PluginInternals).runFill(file, false, true);
	assert.equal(concurrent, "busy");

	secondTxGate.resolve();
	assert.equal(await newRun, "success");
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~10℃）");
});

test("cancelled-running-tasks command is registered and cancels active tasks cleanly", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const gate = deferred<TestRequestResponse>();
	requests.handler = () => gate.promise;

	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", { 日期: "2024-01-01", 地点: "上海" });
	const plugin = await createLoadedPlugin(testSettings(), vault, file);

	const commands = (plugin as unknown as {
		commands: Array<{ id: string; checkCallback?: (c: boolean) => boolean; callback?: () => unknown }>;
	}).commands;
	const cancelCmd = commands.find((c) => c.id === "cancel-running-tasks");
	assert.ok(cancelCmd, "cancel-running-tasks command must be registered");

	const pending = (plugin as unknown as PluginInternals).runFill(file, false, true);
	await tick();
	assert.equal(cancelCmd.checkCallback?.(false), true);
	assert.equal(await pending, "cancelled");

	gate.resolve({ json: weatherResponse("2024-01-01") });
	await tick();
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
});

test("onunload during metadata wait and in-flight network clears all timers and prevents writes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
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
	// Simulate metadataCache not ready yet when create event fires
	const origGetCache = vault.getFileCache.bind(vault);
	let metadataReady = false;
	vault.getFileCache = (target) => (metadataReady ? origGetCache(target) : null);

	vault.emitCreate(file);
	clock.advance(500);
	await tick();
	// Now inside waitForMetadataCache polling loop (METADATA_POLL_MS = 200)
	assert.equal(clock.pendingTimers(), 1);
	assert.equal(requests.calls.length, 0);

	plugin.onunload();
	// Idempotent second call + unload()
	plugin.onunload();
	(plugin as unknown as { unload(): void }).unload();
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(vault.listenerCount("create"), 0);

	metadataReady = true;
	clock.advance(5000);
	await tick();
	assert.equal(requests.calls.length, 0);
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);

	// Reload and test onunload during in-flight network (withTimeout timer cleared, zero writes)
	await plugin.onload();
	const netGate = deferred<TestRequestResponse>();
	requests.handler = () => netGate.promise;
	const pendingFill = (plugin as unknown as PluginInternals).runFill(file, false, true);
	await tick();
	assert.equal(requests.calls.length, 1);
	assert.equal(clock.pendingTimers(), 1); // 15s request timeout timer

	plugin.onunload();
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(await pendingFill, "cancelled");

	netGate.resolve({ json: weatherResponse("2024-01-01") });
	await tick();
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
});

test("fresh instance reload respects unsettled physical queue slot and isolates request cache", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	configureRequestQueue({ maxConcurrency: 1, maxAttempts: 1, cacheTtlMs: 60_000, circuitFailureThreshold: 0 });

	const vault = new SyntheticVault();
	const f1 = vault.createFile("2024-01-01.md", { 日期: "2024-01-01", 地点: "上海" });
	const f2 = vault.createFile("2024-01-02.md", { 日期: "2024-01-02", 地点: "上海" });

	const p1Gate = deferred<TestRequestResponse>();
	let weather2Value = 18;
	requests.handler = (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return Promise.resolve({ json: airQualityResponse(date) });
		}
		if (date === "2024-01-01") {
			return p1Gate.promise;
		}
		return Promise.resolve({ json: weatherResponse(date, { tmax: weather2Value }) });
	};

	const plugin1 = await createLoadedPlugin(testSettings(), vault, f1);
	const run1 = (plugin1 as unknown as PluginInternals).runFill(f1, false, true);
	await tick();
	assert.equal(requests.weatherCalls().length, 1);

	// Unload plugin1 while its physical request is still unsettled, then start a fresh plugin2 instance.
	plugin1.onunload();
	assert.equal(await run1, "cancelled");

	const plugin2 = await createLoadedPlugin(testSettings(), vault, f2);
	const run2 = (plugin2 as unknown as PluginInternals).runFill(f2, false, true);
	await tick();
	// plugin1's physical request still occupies the maxConcurrency=1 slot, so plugin2 has not dispatched yet.
	assert.equal(requests.weatherCalls().length, 1);

	// Now settle plugin1's physical request: it must NOT cancel plugin2, must NOT write f1,
	// must NOT populate cache with stale data, and must free the slot so plugin2 completes!
	p1Gate.resolve({ json: weatherResponse("2024-01-01", { tmax: 99 }) });
	assert.equal(await run2, "success");
	assert.equal(vault.frontmatter(f1.path)["天气"], undefined);
	assert.equal(vault.frontmatter(f2.path)["天气"], "晴（1~18℃）");

	// Reload plugin2 again and verify request cache does not leak stale cached response across generations
	weather2Value = 25;
	plugin2.onunload();
	const plugin3 = await createLoadedPlugin(testSettings(), vault, f2);
	const callsBefore = requests.weatherCalls().length;
	assert.equal(await (plugin3 as unknown as PluginInternals).runFill(f2, true, true), "success");
	assert.equal(requests.weatherCalls().length, callsBefore + 1);
	assert.equal(vault.frontmatter(f2.path)["天气"], "晴（1~25℃）");
	plugin3.onunload();
});

test("unloaded automatic cacheLocation never leaks while explicit settings intents stay intact", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", { 日期: "2024-01-01", 地点: "南京" });

	const app = vault.createApp(file);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	const saveGates: Array<ReturnType<typeof deferred<void>>> = [];
	const savedPayloads: Array<Record<string, unknown>> = [];
	let gateSaves = false;
	(plugin as unknown as PluginInternals).loadData = async () => testSettings({ savedLocations: {} });
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		if (gateSaves) {
			const gate = deferred<void>();
			saveGates.push(gate);
			await gate.promise;
		}
		savedPayloads.push(structuredClone(data) as Record<string, unknown>);
	};
	await plugin.onload();
	savedPayloads.length = 0;
	gateSaves = true;

	requests.handler = async () => ({
		json: {
			results: [{ id: 1799962, name: "南京", latitude: 32.06, longitude: 118.78, timezone: "Asia/Shanghai" }],
		},
	});

	// Queue an explicit settings save (blocks on saveGates[0]), then start an auto-geocoding fill
	plugin.settings.defaultCity = "北京";
	const explicitSave = plugin.saveSettings();
	const fillPromise = (plugin as unknown as PluginInternals).runFill(file, false, true);
	await tick();
	assert.equal(requests.geoCalls().length, 1);

	// Cancel active tasks (or unload): queued auto cacheLocation MUST NOT persist "南京",
	// while explicitSave MUST still complete cleanly!
	plugin.cancelActiveTasks();
	assert.equal(await fillPromise, "cancelled");

	saveGates[0].resolve();
	assert.equal(await explicitSave, true);
	await tick();
	assert.equal(saveGates.length, 1);
	assert.equal(savedPayloads.length, 1);
	assert.equal(savedPayloads[0].defaultCity, "北京");
	assert.equal((savedPayloads[0].savedLocations as Record<string, unknown>)["南京"], undefined);
});

test("batch cancellation distinguishes completed writes, failures, cancelled, and notStarted", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const f4 = vault.createFile("日记/2024-01-04.md", { 地点: "上海" });

	const f3Gate = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		const date = startDateOf(url);
		if (date === "2024-01-02") {
			return Promise.resolve({ status: 400, json: {} });
		}
		if (date === "2024-01-03" && !url.includes("air-quality")) {
			return f3Gate.promise;
		}
		if (url.includes("air-quality")) {
			return Promise.resolve({ json: airQualityResponse(date) });
		}
		return Promise.resolve({ json: weatherResponse(date) });
	};

	const plugin = await createLoadedPlugin(
		{ ...testSettings(), diaryFolder: "日记" },
		vault,
		f1,
	);
	const batchPromise = plugin.runBatch();

	// f1 completes -> wait for batch sleep timer -> advance 500ms -> f2 fails -> wait for sleep -> advance 500ms -> f3 stalls on f3Gate
	for (let i = 0; i < 40 && clock.pendingTimers() === 0; i++) {
		await tick();
	}
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	clock.advance(500);

	for (let i = 0; i < 40 && !requests.weatherCalls().some((u) => u.includes("2024-01-02")); i++) {
		await tick();
	}
	for (let i = 0; i < 40 && clock.pendingTimers() === 0; i++) {
		await tick();
	}
	clock.advance(500);
	for (let i = 0; i < 40 && !requests.weatherCalls().some((u) => u.includes("2024-01-03")); i++) {
		await tick();
	}

	assert.equal(plugin.cancelActiveTasks(), 1);
	const result = await batchPromise;
	assert.equal(result.status, "cancelled");
	assert.equal(result.total, 4);
	assert.equal(result.success, 1);
	assert.equal(result.failed, 1);
	assert.equal(result.cancelled, 1);
	assert.equal(result.notStarted, 1);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f3.path)["天气"], undefined);
	assert.equal(vault.frontmatter(f4.path)["天气"], undefined);

	f3Gate.resolve({ json: weatherResponse("2024-01-03") });
	await tick();
});

test("cancelling batch during inter-file sleep preserves completed writes and reports notStarted", async () => {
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
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const plugin = await createLoadedPlugin({ ...testSettings(), diaryFolder: "日记" }, vault, f1);

	const batchPromise = plugin.runBatch();
	for (let i = 0; i < 40 && clock.pendingTimers() === 0; i++) {
		await tick();
	}
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	assert.equal(plugin.cancelActiveTasks(), 1);
	const result = await batchPromise;
	assert.equal(result.status, "cancelled");
	assert.equal(result.total, 3);
	assert.equal(result.success, 1);
	assert.equal(result.cancelled, 0);
	assert.equal(result.notStarted, 2);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(vault.frontmatter(f2.path)["天气"], undefined);
	assert.equal(vault.frontmatter(f3.path)["天气"], undefined);
});

test("duplicate create events keep file lock intact and cancelActiveTasks clears all timers", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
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
	const file = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	vault.emitCreate(file);
	vault.emitCreate(file);
	// P5.2 deduplicates duplicate create events into a single bounded readiness controller/timer.
	assert.equal(clock.pendingTimers(), 1);
	assert.equal(plugin.getActiveTaskCount(), 1);

	// Advancing 500ms without an actual metadataCache 'changed' event must NOT dispatch.
	clock.advance(500);
	await tick();
	assert.equal(requests.weatherCalls().length, 0);

	// Drive metadataCache 'changed' + quiet window (500ms) -> single auto-fill acquires TFile lock.
	vault.emitMetadataChanged(file);
	clock.advance(500);
	await tick();
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(plugin.getActiveTaskCount(), 1);
	assert.equal(await (plugin as unknown as PluginInternals).runFill(file, false, true), "busy");

	assert.equal(plugin.cancelActiveTasks(), 1);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(plugin.getActiveTaskCount(), 0);

	gate.resolve({ json: weatherResponse("2024-01-01") });
	await tick();
	assert.equal(vault.frontmatter(file.path)["天气"], undefined);
});

test("onunload during onload aborts command and create listener registration", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	const loadGate = deferred<unknown>();
	(plugin as unknown as PluginInternals).loadData = () => loadGate.promise;

	const loading = plugin.onload();
	plugin.onunload();
	loadGate.resolve(testSettings());
	await loading;

	assert.equal(plugin.getGeneration(), 0);
	assert.equal(vault.listenerCount("create"), 0);
	assert.equal((plugin as unknown as { commands: unknown[] }).commands.length, 0);
});
