import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { CachedMetadata } from "obsidian";
import { configureRequestQueue } from "../src/api/requestQueue";
import { planBatchFill } from "../src/core/batchPlanner";
import { runBatchPlan } from "../src/core/batchRunner";
import type { BatchProgressSnapshot } from "../src/core/batchRunner";
import { fillNote } from "../src/core/noteProcessor";
import type { BatchNoteGuard } from "../src/core/noteProcessor";
import { TaskLifecycleManager } from "../src/core/taskLifecycle";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import type { TestRequestResponse } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("runBatchPlan enforces bounded worker pool, independent per-file transactions, and truthful committed counts", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (date === "2024-01-02" && url.includes("air-quality")) {
			return { status: 400, json: {} }; // partial failure on f2
		}
		if (date === "2024-01-03") {
			return { status: 400, json: {} }; // full failure on f3
		}
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const f4 = vault.createFile("日记/2024-01-04.md", { 地点: "上海" });
	const app = vault.createApp();
	const settings = testSettings({ diaryFolder: "日记" });
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();

	const planRes = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status !== "ready") return;

	// Mutate f4 after preview -> must conflict without blocking f1/f2/f3
	vault.setFrontmatter(f4.path, { 地点: "北京" });

	const snapshots: BatchProgressSnapshot[] = [];
	const batchToken = lifecycle.createTask("batch", "日记");
	const result = await runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken,
			delayMs: 0,
			onProgress: (snap) => snapshots.push(snap),
		},
	);

	assert.equal(result.status, "completed");
	assert.equal(result.total, 4);
	assert.equal(result.processed, 4);
	assert.equal(result.success, 1);
	assert.equal(result.partial, 1);
	assert.equal(result.failed, 1);
	assert.equal(result.conflict, 1);
	assert.equal(result.notStarted, 0);
	assert.equal(result.committedFiles, 2); // f1 (2 fields) + f2 (1 field)
	assert.equal(result.committedFields, 3);
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f1.path)["AQI"], "50（优）");
	assert.equal(vault.frontmatter(f2.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f2.path)["AQI"], undefined);
	assert.equal(vault.frontmatter(f3.path)["天气"], undefined);
	assert.equal(vault.frontmatter(f4.path)["天气"], undefined);
	assert.equal(snapshots[snapshots.length - 1]?.status, "completed");
	batchToken.dispose();
	assert.equal(lifecycle.activeTaskCount(), 0);
});

test("runBatchPlan cancel before start, in-flight, and post-commit reports honest stats and preserves committed writes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const app = vault.createApp();
	const settings = testSettings({ diaryFolder: "日记" });
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();

	const planRes = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status !== "ready") return;

	// 1. Cancel before start
	const preCancelled = lifecycle.createTask("batch", "日记");
	preCancelled.cancel("user-cancelled");
	const preRes = await runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken: preCancelled,
			delayMs: 0,
		},
	);
	assert.equal(preRes.status, "cancelled");
	assert.equal(preRes.total, 2);
	assert.equal(preRes.notStarted, 2);
	assert.equal(preRes.processed, 0);
	assert.equal(requests.calls.length, 0);

	// 2. Cancel after f1 processFrontMatter committed (during sleep before f2)
	const txGate = deferred<void>();
	const origProcess = vault.processFrontMatter.bind(vault);
	let f1Committed = false;
	vault.processFrontMatter = async (target, mutate) => {
		const res = await origProcess(target, mutate);
		if (target === f1) {
			f1Committed = true;
			txGate.resolve();
		}
		return res;
	};
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};
	const activeToken = lifecycle.createTask("batch", "日记");
	const runPromise = runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken: activeToken,
			delayMs: 500,
		},
	);

	await txGate.promise;
	for (let i = 0; i < 20 && clock.pendingTimers() === 0; i++) {
		await tick();
	}
	assert.equal(f1Committed, true);
	activeToken.cancel("user-cancelled");
	const postCommitRes: Awaited<ReturnType<typeof runBatchPlan>> = await runPromise;

	assert.equal(postCommitRes.status, "cancelled");
	assert.equal(postCommitRes.success, 1);
	assert.equal(postCommitRes.committedFiles, 1);
	assert.equal(postCommitRes.committedFields, 2);
	assert.equal(postCommitRes.notStarted, 1);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f2.path)["天气"], undefined);

	// Also verify deferred in-flight cancel
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const plan2 = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(plan2.status, "ready");
	if (plan2.status !== "ready") return;
	const row3 = plan2.plan.rows.find((r) => r.path === f3.path)!;
	const gate = deferred<TestRequestResponse>();
	requests.handler = () => gate.promise;
	const token3 = lifecycle.createTask("batch", "日记");
	const run3 = runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: plan2.plan,
			selectedRows: [row3],
			batchToken: token3,
			delayMs: 0,
		},
	);
	await tick();
	token3.cancel("user-cancelled");
	const res3 = await run3;
	assert.equal(res3.status, "cancelled");
	assert.equal(res3.cancelled, 1);
	assert.equal(res3.committedFiles, 0);
	gate.resolve({ json: weatherResponse("2024-01-03") });
	await tick();
	assert.equal(vault.frontmatter(f3.path)["天气"], undefined);
});

test("runBatchPlan + fillNote emit zero unplanned requests on getter drift, mid-geocode edit, mid-weather edit, or cancelled guard", async () => {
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

	// 1. Metadata getter drift before fillNote reads frontmatter -> 0 requests, 0 commits
	const vaultGap = new SyntheticVault();
	const fGap = vaultGap.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
	const gapApp = vaultGap.createApp();
	let cacheReads = 0;
	const origGetCache = gapApp.metadataCache.getFileCache.bind(gapApp.metadataCache);
	gapApp.metadataCache.getFileCache = (file) => {
		cacheReads++;
		if (file === fGap && cacheReads === 4) {
			return { frontmatter: { 日期: "2024-01-06", 地点: "上海" } } as CachedMetadata;
		}
		return origGetCache(file);
	};
	const gapSettings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });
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
	assert.equal(gapRes.conflict, 1);
	assert.equal(gapRes.committedFiles, 0);
	assert.equal(requests.calls.length, 0);

	// 2. Note edited during geocodeCity await -> 0 weather/AQI requests and 0 cacheLocation calls
	requests.calls.length = 0;
	const geoGate = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		if (url.includes("geocoding-api")) {
			return geoGate.promise;
		}
		const date = startDateOf(url);
		return Promise.resolve(
			url.includes("air-quality")
				? { json: airQualityResponse(date) }
				: { json: weatherResponse(date) },
		);
	};
	const vaultGeo = new SyntheticVault();
	const fGeo = vaultGeo.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "杭州" });
	const geoApp = vaultGeo.createApp();
	const geoSettings = testSettings({ diaryFolder: "日记" });
	const geoLifecycle = new TaskLifecycleManager();
	const geoGen = geoLifecycle.startGeneration();
	const geoPlan = await planBatchFill({
		app: geoApp,
		settings: geoSettings,
		getSettingsVersion: () => 1,
		generation: geoGen,
	});
	assert.equal(geoPlan.status, "ready");
	if (geoPlan.status !== "ready") return;
	let cacheWrites = 0;
	const geoToken = geoLifecycle.createTask("batch", "日记");
	const geoRun = runBatchPlan(
		{
			app: geoApp,
			lifecycle: geoLifecycle,
			getSettings: () => geoSettings,
			getSettingsVersion: () => 1,
			cacheLocation: async (_name, loc) => {
				cacheWrites++;
				return loc;
			},
		},
		{
			plan: geoPlan.plan,
			selectedRows: geoPlan.plan.rows,
			batchToken: geoToken,
			delayMs: 0,
		},
	);
	await tick();
	assert.equal(requests.geoCalls().length, 1);
	vaultGeo.setFrontmatter(fGeo.path, { 日期: "2024-01-05", 地点: "杭州", 天气: "手写晴" });
	geoGate.resolve({
		json: {
			results: [{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Shanghai" }],
		},
	});
	const geoRes = await geoRun;
	geoToken.dispose();
	assert.equal(geoRes.conflict, 1);
	assert.equal(geoRes.committedFiles, 0);
	assert.equal(cacheWrites, 0);
	assert.equal(requests.weatherCalls().length, 0);
	assert.equal(requests.airCalls().length, 0);

	// 3. Note edited during fetchWeather await -> reject before fetchAirQuality (0 AQI requests, 0 writes)
	requests.calls.length = 0;
	const weatherGate = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		if (!url.includes("air-quality")) {
			return weatherGate.promise;
		}
		return Promise.resolve({ json: airQualityResponse(startDateOf(url)) });
	};
	const vaultWeather = new SyntheticVault();
	const fWeather = vaultWeather.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
	const weatherApp = vaultWeather.createApp();
	const weatherSettings = testSettings({ diaryFolder: "日记" });
	const weatherLifecycle = new TaskLifecycleManager();
	const weatherGen = weatherLifecycle.startGeneration();
	const weatherPlan = await planBatchFill({
		app: weatherApp,
		settings: weatherSettings,
		getSettingsVersion: () => 1,
		generation: weatherGen,
	});
	assert.equal(weatherPlan.status, "ready");
	if (weatherPlan.status !== "ready") return;
	const weatherToken = weatherLifecycle.createTask("batch", "日记");
	const weatherRun = runBatchPlan(
		{
			app: weatherApp,
			lifecycle: weatherLifecycle,
			getSettings: () => weatherSettings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: weatherPlan.plan,
			selectedRows: weatherPlan.plan.rows,
			batchToken: weatherToken,
			delayMs: 0,
		},
	);
	await tick();
	assert.equal(requests.weatherCalls().length, 1);
	vaultWeather.setFrontmatter(fWeather.path, { 日期: "2024-01-05", 地点: "上海", AQI: "手写50" });
	weatherGate.resolve({ json: weatherResponse("2024-01-05") });
	const weatherRes = await weatherRun;
	weatherToken.dispose();
	assert.equal(weatherRes.conflict, 1);
	assert.equal(weatherRes.committedFiles, 0);
	assert.equal(requests.airCalls().length, 0);
	assert.equal(vaultWeather.frontmatter(fWeather.path)["天气"], undefined);

	// 4. Cancelled BatchNoteGuard must not treat cancelled token as null (valid)
	let capturedGuard: BatchNoteGuard | undefined;
	const vaultCancel = new SyntheticVault();
	const fCancel = vaultCancel.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
	const cancelApp = vaultCancel.createApp();
	const cancelLifecycle = new TaskLifecycleManager();
	cancelLifecycle.startGeneration();
	const cancelToken = cancelLifecycle.createTask("fill", fCancel.path);
	cancelToken.cancel("user-cancelled");
	const cancelFillRes = await fillNote(
		{
			app: cancelApp,
			settings: testSettings({ diaryFolder: "日记" }),
			cacheLocation: async () => null,
			getSettingsVersion: () => 1,
			token: cancelToken,
			batchGuard: (() => {
				capturedGuard = {
					allowedWriteKeys: new Set(["天气", "AQI"]),
					validatePreRequest: () => null,
					validateInTransaction: () => null,
				};
				return capturedGuard;
			})(),
		},
		fCancel,
		false,
	);
	assert.equal(cancelFillRes.status, "cancelled");

	// 5. requires-lookup conflict across two notes sharing same uncached alias: 2nd resolution with different identity fails closed without overwriting or firing weather/AQI
	configureRequestQueue({ maxConcurrency: 2, maxAttempts: 1, cacheTtlMs: 0, circuitFailureThreshold: 0 });
	requests.calls.length = 0;
	let geoSeq = 0;
	const geo1Gate = deferred<TestRequestResponse>();
	const geo2Gate = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		if (url.includes("geocoding-api")) {
			geoSeq++;
			return geoSeq === 1 ? geo1Gate.promise : geo2Gate.promise;
		}
		const date = startDateOf(url);
		return Promise.resolve(
			url.includes("air-quality")
				? { json: airQualityResponse(date) }
				: { json: weatherResponse(date) },
		);
	};
	const vaultMulti = new SyntheticVault();
	const fm1 = vaultMulti.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "杭州" });
	const fm2 = vaultMulti.createFile("日记/2024-01-06.md", { 日期: "2024-01-06", 地点: "杭州" });
	const multiApp = vaultMulti.createApp();
	const multiSettings = testSettings({ diaryFolder: "日记" });
	const multiLifecycle = new TaskLifecycleManager();
	const multiGen = multiLifecycle.startGeneration();
	const multiPlan = await planBatchFill({
		app: multiApp,
		settings: multiSettings,
		getSettingsVersion: () => 1,
		generation: multiGen,
	});
	assert.equal(multiPlan.status, "ready");
	if (multiPlan.status !== "ready") return;
	const multiToken = multiLifecycle.createTask("batch", "日记");
	const multiRun = runBatchPlan(
		{
			app: multiApp,
			lifecycle: multiLifecycle,
			getSettings: () => multiSettings,
			getSettingsVersion: () => 1,
			cacheLocation: async (_name, loc) => loc,
		},
		{
			plan: multiPlan.plan,
			selectedRows: multiPlan.plan.rows,
			batchToken: multiToken,
			concurrency: 1,
			delayMs: 0,
		},
	);
	await tick();
	assert.equal(requests.geoCalls().length, 1);
	geo1Gate.resolve({
		json: {
			results: [{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Shanghai" }],
		},
	});
	for (let i = 0; i < 30 && geoSeq < 2; i++) {
		await tick();
	}
	assert.equal(requests.geoCalls().length, 2);
	geo2Gate.resolve({
		json: {
			results: [{ id: 9999999, name: "杭州", latitude: 31.0, longitude: 121.0, timezone: "Asia/Shanghai" }],
		},
	});
	const multiRes = await multiRun;
	multiToken.dispose();
	assert.equal(multiRes.success, 1);
	assert.equal(multiRes.conflict, 1);
	assert.equal(multiRes.committedFiles, 1);
	assert.ok(vaultMulti.frontmatter(fm1.path)["天气"]);
	assert.equal(vaultMulti.frontmatter(fm2.path)["天气"], undefined);
	assert.equal(requests.weatherCalls().filter((u) => u.includes("2024-01-06")).length, 0);
	assert.equal(requests.airCalls().filter((u) => u.includes("2024-01-06")).length, 0);
});
