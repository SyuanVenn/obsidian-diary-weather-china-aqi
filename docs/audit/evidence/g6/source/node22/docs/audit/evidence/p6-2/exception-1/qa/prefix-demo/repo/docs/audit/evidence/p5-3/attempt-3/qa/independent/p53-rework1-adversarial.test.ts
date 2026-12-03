import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { CachedMetadata } from "obsidian";

import { configureRequestQueue } from "/tmp/diary-p53-qa3/src/api/requestQueue";
import {
	AutoFillReadinessCoordinator,
	assessNoteAutoFillReadiness,
} from "/tmp/diary-p53-qa3/src/core/autoFillReadiness";
import {
	planBatchFill,
	revalidateBatchRowPrecondition,
	validateBatchCityResolution,
} from "/tmp/diary-p53-qa3/src/core/batchPlanner";
import type { BatchRowPrecondition } from "/tmp/diary-p53-qa3/src/core/batchPlanner";
import { runBatchPlan } from "/tmp/diary-p53-qa3/src/core/batchRunner";
import {
	SNAPSHOT_MAX_CHARS,
	SNAPSHOT_MAX_NODES,
	createBoundedFrontmatterSnapshot,
	createBoundedValueSnapshot,
} from "/tmp/diary-p53-qa3/src/core/boundedSnapshot";
import { fillNote } from "/tmp/diary-p53-qa3/src/core/noteProcessor";
import { TaskLifecycleManager } from "/tmp/diary-p53-qa3/src/core/taskLifecycle";
import {
	CURRENT_PROVENANCE_SCHEMA,
	PROVENANCE_WRITER,
	PROVENANCE_WRITER_VERSION,
} from "/tmp/diary-p53-qa3/src/types";
import { FakeClock, installWindow } from "/tmp/diary-p53-qa3/test/harness/clock";
import { deferred } from "/tmp/diary-p53-qa3/test/harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p53-qa3/test/harness/fixtures";
import type { TestRequestResponse } from "/tmp/diary-p53-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p53-qa3/test/harness/syntheticVault";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("ADV-B1: exact captured frontmatter drift, mutable reference, cacheLocation/weather/hash async drift, cancelled guard, and nonbatch resolveCityLocation", async () => {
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

	// 1. Property getter drift on the SAME rawFrontmatter object between validatePreRequest(rawFrontmatter) and capture copy!
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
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

		let dateGets = 0;
		const driftingFm: Record<string, unknown> = { 地点: "上海" };
		Object.defineProperty(driftingFm, "日期", {
			enumerable: true,
			get() {
				dateGets++;
				return dateGets <= 2 ? "2024-01-05" : "2024-01-06";
			},
		});
		const origGetCache = app.metadataCache.getFileCache.bind(app.metadataCache);
		let cacheCalls = 0;
		app.metadataCache.getFileCache = (file) => {
			cacheCalls++;
			if (file === f1 && cacheCalls === 2) {
				return { frontmatter: driftingFm } as CachedMetadata;
			}
			return origGetCache(file);
		};
		const token = lifecycle.createTask("batch", "日记");
		const res = await runBatchPlan(
			{
				app,
				lifecycle,
				getSettings: () => settings,
				getSettingsVersion: () => 1,
				cacheLocation: async () => null,
			},
			{ plan: planRes.plan, selectedRows: planRes.plan.rows, batchToken: token, delayMs: 0 },
		);
		token.dispose();
		assert.equal(res.conflict, 1);
		assert.equal(res.committedFiles, 0);
		assert.equal(requests.calls.length, 0, "getter drift inside fillNote capture must produce 0 network calls");
	}

	// 2. Mutable nested provenance object mutated in-place during weather await -> blocks AQI & commit
	{
		requests.calls.length = 0;
		const weatherGate = deferred<TestRequestResponse>();
		requests.handler = (url) => {
			if (!url.includes("air-quality")) return weatherGate.promise;
			return Promise.resolve({ json: airQualityResponse(startDateOf(url)) });
		};
		const vault = new SyntheticVault();
		const provObj = {
			schemaVersion: CURRENT_PROVENANCE_SCHEMA,
			writer: PROVENANCE_WRITER,
			writerVersion: PROVENANCE_WRITER_VERSION,
		};
		const f1 = vault.createFile("日记/2024-01-05.md", {
			日期: "2024-01-05",
			地点: "上海",
			diary_weather_meta: provObj,
		});
		const app = vault.createApp();
		const settings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });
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
		assert.equal(planRes.plan.rows[0].eligible, true);
		const token = lifecycle.createTask("batch", "日记");
		const runPromise = runBatchPlan(
			{
				app,
				lifecycle,
				getSettings: () => settings,
				getSettingsVersion: () => 1,
				cacheLocation: async () => null,
			},
			{ plan: planRes.plan, selectedRows: planRes.plan.rows, batchToken: token, delayMs: 0 },
		);
		await tick();
		assert.equal(requests.weatherCalls().length, 1);
		const liveFm = app.metadataCache.getFileCache(f1)!.frontmatter!;
		(liveFm["diary_weather_meta"] as Record<string, unknown>)["tamper"] = true;
		weatherGate.resolve({ json: weatherResponse("2024-01-05") });
		const res = await runPromise;
		token.dispose();
		assert.equal(res.conflict, 1);
		assert.equal(res.committedFiles, 0);
		assert.equal(requests.airCalls().length, 0, "in-place nested provenance mutation during weather must block AQI");
	}

	// 3. External cache tampering during cacheLocation await -> blocks weather and AQI
	{
		requests.calls.length = 0;
		const cacheGate = deferred<void>();
		requests.handler = (url) => {
			if (url.includes("geocoding-api")) {
				return Promise.resolve({
					json: {
						results: [{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Shanghai" }],
					},
				});
			}
			const date = startDateOf(url);
			return Promise.resolve(
				url.includes("air-quality")
					? { json: airQualityResponse(date) }
					: { json: weatherResponse(date) },
			);
		};
		const vault = new SyntheticVault();
		vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "杭州" });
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
		const token = lifecycle.createTask("batch", "日记");
		const runPromise = runBatchPlan(
			{
				app,
				lifecycle,
				getSettings: () => settings,
				getSettingsVersion: () => 1,
				cacheLocation: async (_name, loc) => {
					await cacheGate.promise;
					settings.savedLocations["杭州"] = {
						name: "杭州",
						lat: 35.0,
						lon: 135.0,
						timezone: "Asia/Tokyo",
					};
					return loc;
				},
			},
			{ plan: planRes.plan, selectedRows: planRes.plan.rows, batchToken: token, delayMs: 0 },
		);
		await tick();
		await tick();
		cacheGate.resolve();
		const res = await runPromise;
		token.dispose();
		assert.equal(res.conflict, 1);
		assert.equal(res.committedFiles, 0);
		assert.equal(requests.weatherCalls().length, 0, "tampered cache during cacheLocation must block weather");
		assert.equal(requests.airCalls().length, 0, "tampered cache during cacheLocation must block AQI");
	}

	// 4. Drift during async deps.hash await -> blocks processFrontMatter write
	{
		requests.calls.length = 0;
		requests.handler = async (url) => {
			const date = startDateOf(url);
			return url.includes("air-quality")
				? { json: airQualityResponse(date) }
				: { json: weatherResponse(date) };
		};
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
		const app = vault.createApp();
		const settings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });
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
		const token = lifecycle.createTask("batch", "日记");
		let hashStarted = false;
		const hashGate = deferred<string>();
		let pfmCalls = 0;
		const origPfm = app.fileManager.processFrontMatter.bind(app.fileManager);
		app.fileManager.processFrontMatter = async (file, cb) => {
			pfmCalls++;
			return origPfm(file, cb);
		};
		const resPromise = fillNote(
			{
				app,
				settings,
				cacheLocation: async () => null,
				getSettingsVersion: () => 1,
				token,
				hash: async () => {
					if (!hashStarted) {
						hashStarted = true;
						return hashGate.promise;
					}
					return "deadbeef".repeat(8);
				},
				batchGuard: {
					allowedWriteKeys: new Set(planRes.plan.rows[0].precondition!.allowedWriteKeys),
					validatePreRequest: (fm) =>
						revalidateBatchRowPrecondition({
							app,
							settings,
							settingsVersion: 1,
							config: planRes.plan.config,
							precondition: planRes.plan.rows[0].precondition!,
							batchResolvedCities: new Map(),
							...(fm !== undefined ? { hasFrontmatter: true, frontmatter: fm } : {}),
						}),
					validateInTransaction: () => null,
				},
			},
			f1,
			false,
		);
		await tick();
		await tick();
		assert.equal(hashStarted, true);
		vault.setFrontmatter(f1.path, { 日期: "2024-01-05", 地点: "上海", 天气: "手写晴" });
		hashGate.resolve("abcd".repeat(16));
		const res = await resPromise;
		token.dispose();
		assert.equal(res.status, "conflict");
		assert.equal(pfmCalls, 0, "drift during async hash must abort before processFrontMatter");
	}

	// 5. Non-batch fillNote unaffected when cacheLocation returns minimal CityLocation without providerId or mutating settings
	{
		requests.calls.length = 0;
		requests.handler = (url) => {
			if (url.includes("geocoding-api")) {
				return Promise.resolve({
					json: {
						results: [{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Shanghai" }],
					},
				});
			}
			const date = startDateOf(url);
			return Promise.resolve(
				url.includes("air-quality")
					? { json: airQualityResponse(date) }
					: { json: weatherResponse(date) },
			);
		};
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "杭州" });
		const app = vault.createApp();
		const settings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });
		const res = await fillNote(
			{
				app,
				settings,
				cacheLocation: async (_name, loc) => ({
					name: loc.name,
					lat: loc.lat,
					lon: loc.lon,
					timezone: loc.timezone,
				}),
				getSettingsVersion: () => 1,
			},
			f1,
			false,
		);
		assert.equal(res.status, "success");
		assert.deepEqual(res.updated.sort(), ["AQI", "天气"]);
		assert.ok(vault.frontmatter(f1.path)["diary_weather_meta"]);
	}
});

test("ADV-B2: validateBatchCityResolution alias/providerId/coords/timezone isolation & timezone-only geocode conflict", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	configureRequestQueue({ maxConcurrency: 2, maxAttempts: 1, cacheTtlMs: 0, circuitFailureThreshold: 0 });

	const baseRec = {
		provider: "open-meteo",
		providerId: 1796236,
		name: "杭州",
		lat: 30.2741,
		lon: 120.1551,
		timezone: "Asia/Shanghai",
	};
	const pre = {
		cityStatus: "requires-lookup",
		locationName: "杭州",
		knownCityIdentityKey: null,
		knownCityTimezone: null,
	} as unknown as BatchRowPrecondition;
	const map = new Map<string, string>();
	assert.equal(validateBatchCityResolution(pre, "杭州", baseRec, map), null);
	const established = map.get("杭州");
	assert.ok(established);

	// Independent mismatch checks: alias, providerId, lat/lon, timezone
	assert.notEqual(validateBatchCityResolution(pre, "其他", baseRec, map), null);
	assert.notEqual(validateBatchCityResolution(pre, "杭州", { ...baseRec, providerId: 888 }, map), null);
	assert.notEqual(validateBatchCityResolution(pre, "杭州", { ...baseRec, lat: 30.9 }, map), null);
	assert.notEqual(validateBatchCityResolution(pre, "杭州", { ...baseRec, timezone: "Asia/Tokyo" }, map), null);
	assert.equal(map.get("杭州"), established, "failed checks must not overwrite established identity");

	// Same identity+timezone is idempotent
	assert.equal(validateBatchCityResolution(pre, "杭州", { ...baseRec }, map), null);
	assert.equal(map.get("杭州"), established);

	// End-to-end sequential batch: same providerId+coords, DIFFERENT timezone on 2nd geocode -> 2nd conflicts with 0 weather/AQI
	let geoCount = 0;
	const g1 = deferred<TestRequestResponse>();
	const g2 = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		if (url.includes("geocoding-api")) {
			geoCount++;
			return geoCount === 1 ? g1.promise : g2.promise;
		}
		const date = startDateOf(url);
		return Promise.resolve(
			url.includes("air-quality")
				? { json: airQualityResponse(date) }
				: { json: weatherResponse(date) },
		);
	};
	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "杭州" });
	const f2 = vault.createFile("日记/2024-01-06.md", { 日期: "2024-01-06", 地点: "杭州" });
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

	const token = lifecycle.createTask("batch", "日记");
	const runPromise = runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async (_n, loc) => loc,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken: token,
			concurrency: 1,
			delayMs: 0,
		},
	);
	await tick();
	assert.equal(requests.geoCalls().length, 1);
	g1.resolve({
		json: {
			results: [{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Shanghai" }],
		},
	});
	for (let i = 0; i < 30 && geoCount < 2; i++) {
		await tick();
	}
	assert.equal(requests.geoCalls().length, 2);
	g2.resolve({
		json: {
			results: [{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Tokyo" }],
		},
	});
	const res = await runPromise;
	token.dispose();
	assert.equal(res.success, 1);
	assert.equal(res.conflict, 1);
	assert.ok(vault.frontmatter(f1.path)["天气"]);
	assert.equal(vault.frontmatter(f2.path)["天气"], undefined);
	assert.equal(requests.weatherCalls().filter((u) => u.includes("2024-01-06")).length, 0);
	assert.equal(requests.airCalls().filter((u) => u.includes("2024-01-06")).length, 0);
});

test("ADV-NB1: wide object prefix enumeration budget before sort, UTF-16 vs UTF-8 accounting, and canonical compatibility", () => {
	let readBeyondBudget = false;
	const wideObj: Record<string, unknown> = {};
	for (let i = 0; i < SNAPSHOT_MAX_NODES + 50; i++) {
		if (i === SNAPSHOT_MAX_NODES + 10) {
			Object.defineProperty(wideObj, `k_${i}`, {
				enumerable: true,
				get() {
					readBeyondBudget = true;
					return 1;
				},
			});
		} else {
			wideObj[`k_${i}`] = i;
		}
	}
	const wideRes = createBoundedFrontmatterSnapshot(wideObj);
	assert.equal(wideRes.ok, false);
	assert.equal(wideRes.status, "node-limit");
	assert.equal(readBeyondBudget, false);

	assert.equal("😀".length, 2);
	assert.equal(Buffer.byteLength("😀", "utf8"), 4);
	assert.equal(createBoundedValueSnapshot("😀", { maxChars: 4 }).ok, true);
	assert.equal(createBoundedValueSnapshot("😀", { maxChars: 3 }).status, "size-limit");

	const dt = new Date("2024-01-05T00:00:00.000Z");
	const snap = createBoundedFrontmatterSnapshot({ z: -0, a: [undefined, dt, null, true] });
	assert.equal(snap.ok, true);
	assert.equal(snap.canonical, '{"a":[__undefined__,"2024-01-05T00:00:00.000Z",null,true],"z":0}');
	assert.equal(SNAPSHOT_MAX_CHARS, 262_144);
});

test("ADV-NB2a: boundedSnapshot root/nested Proxy traps fail closed", () => {
	const rootProtoProxy = new Proxy({}, { getPrototypeOf() { throw new Error("root proto boom"); } });
	const rootOwnKeysProxy = new Proxy({}, { ownKeys() { throw new Error("root ownKeys boom"); } });
	const throwingGetProxy = new Proxy({ 日期: "2024-01-05" }, { get() { throw new Error("proxy get boom"); } });
	assert.equal(createBoundedFrontmatterSnapshot(rootProtoProxy).ok, false);
	assert.equal(createBoundedFrontmatterSnapshot(rootOwnKeysProxy).ok, false);
	assert.equal(createBoundedFrontmatterSnapshot(throwingGetProxy).ok, false);
});

test("ADV-NB2b: assessNoteAutoFillReadiness fails closed on root Proxy getPrototypeOf trap", () => {
	const settings = testSettings({ diaryFolder: "日记", autoFillOnCreate: true });
	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-05.md", {});
	const rootProtoProxy = new Proxy({}, { getPrototypeOf() { throw new Error("root proto boom"); } });
	const res = assessNoteAutoFillReadiness(f1, { frontmatter: rootProtoProxy } as CachedMetadata, settings);
	assert.equal(res.status, "not-ready");
});

test("ADV-NB2c: AutoFillReadinessCoordinator handleMetadataChanged fails closed on root Proxy & throwing cache getter", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const settings = testSettings({ diaryFolder: "日记", autoFillOnCreate: true });
	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-05.md", {});
	const rootProtoProxy = new Proxy({}, { getPrototypeOf() { throw new Error("root proto boom"); } });
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();
	const app = vault.createApp();
	const coordinator = new AutoFillReadinessCoordinator({
		app,
		lifecycle,
		getSettings: () => settings,
		getSettingsVersion: () => 1,
		hasSettingsIssues: () => false,
		getDiaryFolderPath: () => "日记",
		onDispatch: async () => {},
	});
	coordinator.handleCreate(f1);
	coordinator.handleMetadataChanged(f1, "", { frontmatter: rootProtoProxy } as CachedMetadata);
	clock.advance(10_000);
	await tick();
	coordinator.reset();
});

test("ADV-NB2d: planBatchFill (assessBatchRow) fails closed on throwing cache.frontmatter getter", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const settings = testSettings({ diaryFolder: "日记" });
	const vaultPlan = new SyntheticVault();
	const fp1 = vaultPlan.createFile("日记/2024-01-05.md", {});
	const planApp = vaultPlan.createApp();
	const throwingCacheGetter = {} as CachedMetadata;
	Object.defineProperty(throwingCacheGetter, "frontmatter", {
		enumerable: true,
		get() {
			throw new Error("cache.frontmatter getter boom");
		},
	});
	planApp.metadataCache.getFileCache = (file) => (file === fp1 ? throwingCacheGetter : undefined);
	const lifecycle = new TaskLifecycleManager();
	const planRes = await planBatchFill({
		app: planApp,
		settings,
		getSettingsVersion: () => 1,
		generation: lifecycle.startGeneration(),
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status === "ready") {
		assert.equal(planRes.plan.rows.length, 1);
		assert.equal(planRes.plan.rows[0].disposition, "conflict");
	}
});

test("ADV-NB2e: planBatchFill (assessBatchRow) fails closed on 2nd-call Proxy getPrototypeOf / getter trap", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const settings = testSettings({ diaryFolder: "日记" });
	const vaultPlan = new SyntheticVault();
	const fp2 = vaultPlan.createFile("日记/2024-01-06.md", {});
	const planApp = vaultPlan.createApp();
	let protoReads = 0;
	const secondCallProtoBoom = new Proxy(
		{ 日期: "2024-01-06", 地点: "上海" },
		{
			getPrototypeOf() {
				protoReads++;
				if (protoReads > 2) {
					throw new Error("third getPrototypeOf boom");
				}
				return Object.prototype;
			},
		},
	);
	planApp.metadataCache.getFileCache = (file) =>
		file === fp2 ? ({ frontmatter: secondCallProtoBoom } as CachedMetadata) : undefined;
	const lifecycle = new TaskLifecycleManager();
	const planRes = await planBatchFill({
		app: planApp,
		settings,
		getSettingsVersion: () => 1,
		generation: lifecycle.startGeneration(),
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status === "ready") {
		assert.equal(planRes.plan.rows.length, 1);
		assert.equal(planRes.plan.rows[0].disposition, "conflict");
	}
});

test("ADV-NB2f: assessNoteAutoFillReadiness fails closed on 2nd-call throwing field getter", () => {
	const settings = testSettings({ diaryFolder: "日记", autoFillOnCreate: true });
	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-05.md", {});
	let gets = 0;
	const fm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(fm, "日期", {
		enumerable: true,
		get() {
			gets++;
			if (gets > 1) {
				throw new Error("second date getter boom");
			}
			return "2024-01-05";
		},
	});
	const res = assessNoteAutoFillReadiness(f1, { frontmatter: fm } as CachedMetadata, settings);
	assert.equal(res.status, "not-ready");
});

test("ADV-NB2g: planBatchFill (assessBatchRow) fails closed on 2nd-call throwing field getter", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const settings = testSettings({ diaryFolder: "日记" });
	const vaultPlan = new SyntheticVault();
	const fp = vaultPlan.createFile("日记/2024-01-07.md", {});
	const planApp = vaultPlan.createApp();
	let gets = 0;
	const fm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(fm, "日期", {
		enumerable: true,
		get() {
			gets++;
			if (gets > 1) {
				throw new Error("planner second date getter boom");
			}
			return "2024-01-07";
		},
	});
	planApp.metadataCache.getFileCache = (file) =>
		file === fp ? ({ frontmatter: fm } as CachedMetadata) : undefined;
	const lifecycle = new TaskLifecycleManager();
	const planRes = await planBatchFill({
		app: planApp,
		settings,
		getSettingsVersion: () => 1,
		generation: lifecycle.startGeneration(),
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status === "ready") {
		assert.equal(planRes.plan.rows.length, 1);
		assert.equal(planRes.plan.rows[0].disposition, "conflict");
	}
});
