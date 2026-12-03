import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { CachedMetadata } from "obsidian";
import {
	computeBatchEstimateSummary,
	planBatchFill,
	revalidateBatchRowFrontmatter,
	revalidateBatchRowPrecondition,
	validateBatchCityResolution,
} from "../src/core/batchPlanner";
import type { BatchRowPrecondition } from "../src/core/batchPlanner";
import { TaskLifecycleManager } from "../src/core/taskLifecycle";
import { CURRENT_PROVENANCE_SCHEMA, PROVENANCE_WRITER, PROVENANCE_WRITER_VERSION } from "../src/types";
import { FakeClock, installWindow } from "./harness/clock";
import { SHANGHAI, TestRequests, testSettings } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

test("planBatchFill performs zero network/writes/body-reads and classifies folder/field/provenance/city states", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async () => {
		throw new Error("Network must never be called during dry-run planning");
	};

	const vault = new SyntheticVault();
	// Note bodies contain sensitive text that planner must never read.
	const eligible = vault.createFile(
		"日记/2024-01-01.md",
		{ 地点: "上海" },
		"PRIVATE BODY CONTENT",
	);
	const defaultCityRow = vault.createFile("日记/2024-01-02.md", {});
	const lookupRow = vault.createFile("日记/2024-01-03.md", { 地点: "杭州" });
	const zeroFieldRow = vault.createFile("日记/2024-01-04.md", {
		地点: "上海",
		天气: 0,
	});
	const falseAndComplexRow = vault.createFile("日记/2024-01-05.md", {
		地点: "上海",
		天气: false,
		AQI: { custom: "user-owned" },
	});
	const legacyRow = vault.createFile("日记/2024-01-06.md", {
		地点: "上海",
		天气: "手写晴",
		AQI: "60（良）",
	});
	const nonDateRow = vault.createFile("日记/周总结.md", { 地点: "上海" });
	const collisionRow = vault.createFile("日记/2024-01-07.md", {
		地点: "上海",
		diary_weather_meta: { writer: "other-plugin", schemaVersion: 1 },
	});
	const futureSchemaRow = vault.createFile("日记/2024-01-08.md", {
		地点: "上海",
		diary_weather_meta: {
			writer: PROVENANCE_WRITER,
			schemaVersion: CURRENT_PROVENANCE_SCHEMA + 5,
		},
	});
	const oldHistoryWeatherOnly = vault.createFile("日记/2000-01-01.md", {
		地点: "上海",
	});
	const unsafeBigInt = vault.createFile("日记/2024-01-09.md", {
		日期: "2024-01-09",
		地点: "上海",
		extra: BigInt(99),
	});
	const siblingPrefix = vault.createFile("日记-备份/2024-01-10.md", {
		地点: "上海",
	});
	const nonMd = vault.createFile("日记/2024-01-11.txt", { 地点: "上海" });

	const app = vault.createApp();
	let processCalls = 0;
	const origProcess = app.fileManager.processFrontMatter;
	app.fileManager.processFrontMatter = async (...args) => {
		processCalls++;
		return origProcess(...args);
	};

	const settings = testSettings({
		diaryFolder: "日记",
		defaultCity: "上海",
		provenanceEnabled: true,
	});
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();
	const token = lifecycle.createTask("batch-plan", "日记");

	const res = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
		token,
	});
	token.dispose();

	assert.equal(res.status, "ready");
	if (res.status !== "ready") return;
	assert.equal(requests.calls.length, 0);
	assert.equal(processCalls, 0);

	const byPath = new Map(res.plan.rows.map((r) => [r.path, r]));
	assert.equal(byPath.has(siblingPrefix.path), false);
	assert.equal(byPath.has(nonMd.path), false);

	assert.equal(byPath.get(eligible.path)?.eligible, true);
	assert.deepEqual(byPath.get(eligible.path)?.intendedFields, ["天气", "AQI"]);
	assert.equal(byPath.get(eligible.path)?.willWriteProvenance, true);
	assert.equal(byPath.get(eligible.path)?.cityStatus, "cached");

	assert.equal(byPath.get(defaultCityRow.path)?.eligible, true);
	assert.equal(byPath.get(defaultCityRow.path)?.willCompleteLocation, true);
	assert.deepEqual(byPath.get(defaultCityRow.path)?.intendedFields, [
		"地点",
		"天气",
		"AQI",
	]);

	assert.equal(byPath.get(lookupRow.path)?.eligible, true);
	assert.equal(byPath.get(lookupRow.path)?.cityStatus, "requires-lookup");
	assert.equal(byPath.get(lookupRow.path)?.estimatedRequests.geocoding, 1);
	assert.equal(byPath.get(lookupRow.path)?.estimatedRequests.uncertain, true);

	assert.equal(byPath.get(zeroFieldRow.path)?.eligible, true);
	assert.deepEqual(byPath.get(zeroFieldRow.path)?.intendedFields, ["AQI"]);

	assert.equal(byPath.get(falseAndComplexRow.path)?.eligible, false);
	assert.equal(byPath.get(falseAndComplexRow.path)?.reasonCode, "already-filled");

	assert.equal(byPath.get(legacyRow.path)?.eligible, false);
	assert.equal(byPath.get(legacyRow.path)?.reasonCode, "already-filled");

	assert.equal(byPath.get(nonDateRow.path)?.eligible, false);
	assert.equal(byPath.get(nonDateRow.path)?.reasonCode, "non-date-filename");

	assert.equal(byPath.get(collisionRow.path)?.eligible, false);
	assert.equal(byPath.get(collisionRow.path)?.reasonCode, "provenance-conflict");

	assert.equal(byPath.get(futureSchemaRow.path)?.eligible, false);
	assert.equal(byPath.get(futureSchemaRow.path)?.reasonCode, "provenance-conflict");

	assert.equal(byPath.get(oldHistoryWeatherOnly.path)?.eligible, true);
	assert.equal(oldHistoryWeatherOnly.path, "日记/2000-01-01.md");
	assert.equal(byPath.get(oldHistoryWeatherOnly.path)?.estimatedRequests.weather, 1);
	assert.equal(byPath.get(oldHistoryWeatherOnly.path)?.estimatedRequests.aqi, 0);

	assert.equal(byPath.get(unsafeBigInt.path)?.eligible, false);
	assert.equal(byPath.get(unsafeBigInt.path)?.reasonCode, "unsafe-frontmatter");

	const est = computeBatchEstimateSummary(res.plan.rows);
	assert.equal(est.geocoding, 1);
	assert.ok(est.disclaimer.includes("估算"));
});

test("planBatchFill supports root '/', rejects empty folder, preserves metadata when provenance OFF, and yields cooperatively", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const rootNote = vault.createFile("2024-01-01.md", {
		地点: "上海",
		diary_weather_meta: { foreign: "untouched" },
	});
	vault.createFile("sub/2024-01-02.md", { 地点: "上海" });
	vault.createFile("2024-01-03.md", { 地点: "上海" });
	const app = vault.createApp();
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();

	// Empty folder -> aborted (manual-only)
	const emptyRes = await planBatchFill({
		app,
		settings: testSettings({ diaryFolder: "" }),
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(emptyRes.status, "aborted");

	// Root "/" + provenanceEnabled: false -> keeps foreign metadata untouched
	const rootRes = await planBatchFill({
		app,
		settings: testSettings({ diaryFolder: "/", provenanceEnabled: false }),
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(rootRes.status, "ready");
	if (rootRes.status !== "ready") return;
	assert.equal(rootRes.plan.rows.length, 3);
	const row0 = rootRes.plan.rows.find((r) => r.path === rootNote.path);
	assert.equal(row0?.eligible, true);
	assert.equal(row0?.willWriteProvenance, false);
	assert.equal(row0?.precondition?.allowedWriteKeys.includes("diary_weather_meta"), false);

	// Cooperative cancellation mid-plan
	const cancelToken = lifecycle.createTask("batch-plan", "/");
	let yields = 0;
	const cancelledRes = await planBatchFill({
		app,
		settings: testSettings({ diaryFolder: "/" }),
		getSettingsVersion: () => 1,
		generation: gen,
		token: cancelToken,
		chunkSize: 1,
		yieldChunk: async () => {
			yields++;
			cancelToken.cancel("user-cancelled");
		},
	});
	assert.equal(yields, 1);
	assert.equal(cancelledRes.status, "cancelled");
});

test("revalidateBatchRowPrecondition detects stale file, whitespace, settings, provenance, and city identity changes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", {
		日期: "2024-01-01",
		地点: "上海",
		天气: "",
	});
	const app = vault.createApp();
	const settings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();

	const res = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(res.status, "ready");
	if (res.status !== "ready") return;
	const row = res.plan.rows[0];
	assert.ok(row.precondition);
	const pre = row.precondition;
	const resolved = new Map<string, string>();

	// Baseline matches
	assert.equal(
		revalidateBatchRowPrecondition({
			app,
			settings,
			settingsVersion: 1,
			config: res.plan.config,
			precondition: pre,
			batchResolvedCities: resolved,
		}),
		null,
	);

	// Whitespace change in location ("上海" -> " 上海 ")
	vault.setFrontmatter(f1.path, { 日期: "2024-01-01", 地点: " 上海 ", 天气: "" });
	assert.ok(
		revalidateBatchRowPrecondition({
			app,
			settings,
			settingsVersion: 1,
			config: res.plan.config,
			precondition: pre,
			batchResolvedCities: resolved,
		}),
	);

	// Whitespace change in blank weather ("" -> "   ")
	vault.setFrontmatter(f1.path, { 日期: "2024-01-01", 地点: "上海", 天气: "   " });
	assert.ok(
		revalidateBatchRowPrecondition({
			app,
			settings,
			settingsVersion: 1,
			config: res.plan.config,
			precondition: pre,
			batchResolvedCities: resolved,
		}),
	);

	// Restore, then mutate city cache identity for 上海
	vault.setFrontmatter(f1.path, { 日期: "2024-01-01", 地点: "上海", 天气: "" });
	const changedCitySettings = testSettings({
		diaryFolder: "日记",
		provenanceEnabled: true,
		savedLocations: {
			上海: { ...SHANGHAI, lat: 39.9, lon: 116.4, timezone: "Asia/Shanghai" },
		},
	});
	assert.ok(
		revalidateBatchRowPrecondition({
			app,
			settings: changedCitySettings,
			settingsVersion: 1,
			config: res.plan.config,
			precondition: pre,
			batchResolvedCities: resolved,
		}),
	);

	// Settings version bump
	assert.ok(
		revalidateBatchRowPrecondition({
			app,
			settings,
			settingsVersion: 2,
			config: res.plan.config,
			precondition: pre,
			batchResolvedCities: resolved,
		}),
	);

	// File replacement with new TFile at same path
	vault.deleteFile(f1.path);
	vault.createFile(f1.path, { 日期: "2024-01-01", 地点: "上海", 天气: "" });
	assert.ok(
		revalidateBatchRowPrecondition({
			app,
			settings,
			settingsVersion: 1,
			config: res.plan.config,
			precondition: pre,
			batchResolvedCities: resolved,
		}),
	);
});

test("validateBatchCityResolution enforces alias match, full identity+timezone immutability, and alias independence", async () => {
	const recHangzhou = {
		provider: "open-meteo",
		providerId: 1796236,
		name: "杭州",
		lat: 30.2741,
		lon: 120.1551,
		timezone: "Asia/Shanghai",
	};
	const recHangzhouDifferentId = {
		...recHangzhou,
		providerId: 9999999,
		lat: 30.5,
		lon: 120.5,
	};
	const recHangzhouDifferentTz = {
		...recHangzhou,
		timezone: "Asia/Tokyo",
	};
	const recNanjing = {
		provider: "open-meteo",
		providerId: 1799962,
		name: "南京",
		lat: 32.0617,
		lon: 118.7778,
		timezone: "Asia/Shanghai",
	};

	const resolved = new Map<string, string>();
	const unknownPre = {
		cityStatus: "requires-lookup",
		locationName: "杭州",
		knownCityIdentityKey: null,
		knownCityTimezone: null,
	} as unknown as BatchRowPrecondition;

	// Alias mismatch must be rejected for both requires-lookup and cached without mutating map
	const aliasErrUnknown = validateBatchCityResolution(
		unknownPre,
		"杭州别名",
		recHangzhou,
		resolved,
	);
	assert.notEqual(aliasErrUnknown, null);
	assert.equal(resolved.size, 0);

	const cachedPre = {
		cityStatus: "cached",
		locationName: "上海",
		knownCityIdentityKey: "open-meteo|1796228|||31.222220|121.458060",
		knownCityTimezone: "Asia/Shanghai",
	} as unknown as BatchRowPrecondition;
	assert.notEqual(
		validateBatchCityResolution(cachedPre, "上海别名", recHangzhou, resolved),
		null,
	);

	// First requires-lookup resolution records stable identity; identical repeat is idempotent
	assert.equal(validateBatchCityResolution(unknownPre, "杭州", recHangzhou, resolved), null);
	const established = resolved.get("杭州");
	assert.ok(established);
	assert.equal(validateBatchCityResolution(unknownPre, "杭州", { ...recHangzhou }, resolved), null);
	assert.equal(resolved.get("杭州"), established);

	// Different providerId/coords OR different timezone must conflict without overwriting established entry
	assert.notEqual(
		validateBatchCityResolution(unknownPre, "杭州", recHangzhouDifferentId, resolved),
		null,
	);
	assert.equal(resolved.get("杭州"), established);

	assert.notEqual(
		validateBatchCityResolution(unknownPre, "杭州", recHangzhouDifferentTz, resolved),
		null,
	);
	assert.equal(resolved.get("杭州"), established);

	// Distinct alias remains independent
	const nanjingPre = {
		...unknownPre,
		locationName: "南京",
	} as BatchRowPrecondition;
	assert.equal(validateBatchCityResolution(nanjingPre, "南京", recNanjing, resolved), null);
	assert.equal(resolved.get("杭州"), established);
	assert.ok(resolved.get("南京"));
	assert.notEqual(resolved.get("南京"), established);

	// Revalidate catches external timezone-only mutation for requires-lookup city already established in batch
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	vault.createFile("日记/2024-01-01.md", { 日期: "2024-01-01", 地点: "杭州" });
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
	const rowPre = planRes.plan.rows[0].precondition!;
	const batchMap = new Map<string, string>();
	assert.equal(validateBatchCityResolution(rowPre, "杭州", recHangzhou, batchMap), null);
	const driftedSettings = testSettings({
		diaryFolder: "日记",
		savedLocations: {
			...settings.savedLocations,
			杭州: {
				name: "杭州",
				lat: recHangzhou.lat,
				lon: recHangzhou.lon,
				timezone: "Asia/Tokyo",
			},
		},
	});
	assert.notEqual(
		revalidateBatchRowPrecondition({
			app,
			settings: driftedSettings,
			settingsVersion: 1,
			config: planRes.plan.config,
			precondition: rowPre,
			batchResolvedCities: batchMap,
		}),
		null,
	);
});

test("planBatchFill and revalidator fail closed on Proxy traps, throwing cache/field getters, and 2nd-read drift while continuing valid rows", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async () => {
		throw new Error("Network must never be called during planning");
	};

	const vault = new SyntheticVault();
	const good1 = vault.createFile("日记/2024-01-01.md", { 日期: "2024-01-01", 地点: "上海" });
	const badGetCache = vault.createFile("日记/2024-01-02.md", {});
	const badCacheGetter = vault.createFile("日记/2024-01-03.md", {});
	const badRootProxy = vault.createFile("日记/2024-01-04.md", {});
	const badSecondRead = vault.createFile("日记/2024-01-05.md", {});
	const badNestedProv = vault.createFile("日记/2024-01-06.md", {});
	const badValueDrift = vault.createFile("日记/2024-01-07.md", {});
	const good2 = vault.createFile("日记/2024-01-08.md", { 日期: "2024-01-08", 地点: "上海" });

	const app = vault.createApp();
	let processCalls = 0;
	const origProcess = app.fileManager.processFrontMatter;
	app.fileManager.processFrontMatter = async (...args) => {
		processCalls++;
		return origProcess(...args);
	};

	const throwingCacheGetter = {} as CachedMetadata;
	Object.defineProperty(throwingCacheGetter, "frontmatter", {
		enumerable: true,
		get() {
			throw new Error("cache.frontmatter getter boom");
		},
	});
	const rootProtoProxy = new Proxy({}, { getPrototypeOf() { throw new Error("root proto boom"); } });

	let secondGets = 0;
	const secondBoomFm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(secondBoomFm, "日期", {
		enumerable: true,
		get() {
			secondGets++;
			if (secondGets > 1) {
				throw new Error("planner second date getter boom");
			}
			return "2024-01-05";
		},
	});

	const nestedProvProxy = new Proxy(
		{
			schemaVersion: CURRENT_PROVENANCE_SCHEMA,
			writer: PROVENANCE_WRITER,
			writerVersion: PROVENANCE_WRITER_VERSION,
		},
		{
			ownKeys() {
				throw new Error("nested provenance ownKeys boom");
			},
		},
	);

	let driftGets = 0;
	const driftFm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(driftFm, "日期", {
		enumerable: true,
		get() {
			driftGets++;
			return driftGets === 1 ? "2024-01-07" : "2024-01-09";
		},
	});

	const origGetFileCache = app.metadataCache.getFileCache.bind(app.metadataCache);
	app.metadataCache.getFileCache = (file) => {
		if (file === badGetCache) {
			throw new Error("getFileCache boom");
		}
		if (file === badCacheGetter) {
			return throwingCacheGetter;
		}
		if (file === badRootProxy) {
			return { frontmatter: rootProtoProxy } as CachedMetadata;
		}
		if (file === badSecondRead) {
			return { frontmatter: secondBoomFm } as CachedMetadata;
		}
		if (file === badNestedProv) {
			return {
				frontmatter: { 日期: "2024-01-06", 地点: "上海", diary_weather_meta: nestedProvProxy },
			} as CachedMetadata;
		}
		if (file === badValueDrift) {
			return { frontmatter: driftFm } as CachedMetadata;
		}
		return origGetFileCache(file);
	};

	const settings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();
	const res = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});

	assert.equal(res.status, "ready");
	if (res.status !== "ready") return;
	assert.equal(requests.calls.length, 0);
	assert.equal(processCalls, 0);
	assert.equal(res.plan.rows.length, 8);

	const byPath = new Map(res.plan.rows.map((r) => [r.path, r]));
	assert.equal(byPath.get(good1.path)?.disposition, "eligible");
	assert.equal(byPath.get(good2.path)?.disposition, "eligible");
	for (const badFile of [badGetCache, badCacheGetter, badRootProxy, badSecondRead, badNestedProv, badValueDrift]) {
		const row = byPath.get(badFile.path);
		assert.equal(row?.disposition, "conflict");
		assert.equal(row?.eligible, false);
		assert.equal(row?.reasonCode, "unsafe-frontmatter");
	}

	// Revalidator fail-closed checks on dynamic Proxy / throwing getter frontmatter
	const goodPre = byPath.get(good1.path)!.precondition!;
	assert.notEqual(
		revalidateBatchRowFrontmatter(rootProtoProxy as Record<string, unknown>, res.plan.config, goodPre),
		null,
	);
	let revalSecondGets = 0;
	const revalSecondBoomFm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(revalSecondBoomFm, "日期", {
		enumerable: true,
		get() {
			revalSecondGets++;
			if (revalSecondGets > 1) {
				throw new Error("revalidator second getter boom");
			}
			return "2024-01-01";
		},
	});
	assert.notEqual(
		revalidateBatchRowFrontmatter(revalSecondBoomFm, res.plan.config, goodPre),
		null,
	);
	assert.notEqual(
		revalidateBatchRowFrontmatter(
			{ 日期: "2024-01-01", 地点: "上海", diary_weather_meta: nestedProvProxy },
			res.plan.config,
			goodPre,
		),
		null,
	);
	assert.notEqual(
		revalidateBatchRowPrecondition({
			app,
			settings,
			settingsVersion: 1,
			config: res.plan.config,
			precondition: { ...goodPre, file: badGetCache, path: badGetCache.path, basename: badGetCache.basename },
			batchResolvedCities: new Map(),
		}),
		null,
	);
});
