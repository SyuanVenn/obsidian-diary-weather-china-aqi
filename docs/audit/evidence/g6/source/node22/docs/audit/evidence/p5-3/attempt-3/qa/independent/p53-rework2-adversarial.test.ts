import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { CachedMetadata } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p53-qa3/src/main";
import { configureRequestQueue } from "/tmp/diary-p53-qa3/src/api/requestQueue";
import {
	AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS,
	AutoFillReadinessCoordinator,
	assessNoteAutoFillReadiness,
} from "/tmp/diary-p53-qa3/src/core/autoFillReadiness";
import {
	planBatchFill,
	revalidateBatchRowFrontmatter,
	revalidateBatchRowPrecondition,
} from "/tmp/diary-p53-qa3/src/core/batchPlanner";
import { runBatchPlan } from "/tmp/diary-p53-qa3/src/core/batchRunner";
import {
	SNAPSHOT_MAX_CHARS,
	SNAPSHOT_MAX_DEPTH,
	SNAPSHOT_MAX_NODES,
	captureBoundedValue,
	createBoundedFrontmatterSnapshotWithFields,
	createBoundedValueSnapshot,
	readVerifiedFrontmatterField,
} from "/tmp/diary-p53-qa3/src/core/boundedSnapshot";
import { fillNote } from "/tmp/diary-p53-qa3/src/core/noteProcessor";
import { TaskLifecycleManager } from "/tmp/diary-p53-qa3/src/core/taskLifecycle";
import {
	CURRENT_PROVENANCE_SCHEMA,
	PROVENANCE_WRITER,
	PROVENANCE_WRITER_VERSION,
} from "/tmp/diary-p53-qa3/src/types";
import { FakeClock, installWindow } from "/tmp/diary-p53-qa3/test/harness/clock";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p53-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p53-qa3/test/harness/syntheticVault";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("ADV-R2-1: assessNoteAutoFillReadiness exhaustive missing vs unsafe-frontmatter, Proxy traps, and 2nd-read drift", () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-05.md", {});
	const settings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });

	// 1. Actual missing stays missing-frontmatter
	assert.deepEqual(assessNoteAutoFillReadiness(f1, null, settings), {
		status: "not-ready",
		reason: "missing-frontmatter",
	});
	assert.deepEqual(assessNoteAutoFillReadiness(f1, undefined, settings), {
		status: "not-ready",
		reason: "missing-frontmatter",
	});
	assert.deepEqual(
		assessNoteAutoFillReadiness(f1, { frontmatter: undefined } as CachedMetadata, settings),
		{ status: "not-ready", reason: "missing-frontmatter" },
	);
	assert.deepEqual(
		assessNoteAutoFillReadiness(f1, { frontmatter: null } as unknown as CachedMetadata, settings),
		{ status: "not-ready", reason: "missing-frontmatter" },
	);

	// 2. Non-plain frontmatter values return unsafe-frontmatter
	for (const badVal of [[], new Date("2024-01-05T00:00:00Z"), "str", 42, new Map()]) {
		const res = assessNoteAutoFillReadiness(
			f1,
			{ frontmatter: badVal } as unknown as CachedMetadata,
			settings,
		);
		assert.equal(res.status, "not-ready");
		assert.equal(res.reason, "unsafe-frontmatter");
	}

	// 3. Throwing cache.frontmatter getter
	const throwingCache = {} as CachedMetadata;
	Object.defineProperty(throwingCache, "frontmatter", {
		enumerable: true,
		get() {
			throw new Error("cache.frontmatter getter boom");
		},
	});
	assert.deepEqual(assessNoteAutoFillReadiness(f1, throwingCache, settings), {
		status: "not-ready",
		reason: "unsafe-frontmatter",
	});

	// 4. Root Proxy traps: getPrototypeOf, ownKeys, get, getOwnPropertyDescriptor (hasOwn), disappearing descriptor
	let descCalls = 0;
	let descThrowCalls = 0;
	const rootProxies = [
		new Proxy({}, { getPrototypeOf() { throw new Error("root proto boom"); } }),
		new Proxy({}, { ownKeys() { throw new Error("root ownKeys boom"); } }),
		new Proxy({ 日期: "2024-01-05", 地点: "上海" }, { get() { throw new Error("root get boom"); } }),
		new Proxy(
			{ 日期: "2024-01-05", 地点: "上海" },
			{
				getOwnPropertyDescriptor() {
					throw new Error("root hasOwn/descriptor boom");
				},
			},
		),
		new Proxy(
			{ 日期: "2024-01-05", 地点: "上海" },
			{
				getOwnPropertyDescriptor(target, prop) {
					if (prop === "日期") {
						descThrowCalls++;
						if (descThrowCalls > 2) {
							throw new Error("3rd hasOwn/descriptor boom in readVerifiedFrontmatterField");
						}
					}
					return Object.getOwnPropertyDescriptor(target, prop);
				},
			},
		),
		new Proxy(
			{ 日期: "2024-01-05", 地点: "上海" },
			{
				getOwnPropertyDescriptor(target, prop) {
					if (prop === "日期") {
						descCalls++;
						if (descCalls > 2) return undefined;
					}
					return Object.getOwnPropertyDescriptor(target, prop);
				},
			},
		),
	];
	for (const proxyFm of rootProxies) {
		const res = assessNoteAutoFillReadiness(f1, { frontmatter: proxyFm } as CachedMetadata, settings);
		assert.equal(res.status, "not-ready");
		assert.equal(res.reason, "unsafe-frontmatter");
	}

	// 5. Non-enumerable own property on dateKey fails closed as unsafe-frontmatter
	const nonEnumFm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(nonEnumFm, "日期", {
		value: "2024-01-05",
		enumerable: false,
	});
	assert.deepEqual(
		assessNoteAutoFillReadiness(f1, { frontmatter: nonEnumFm } as CachedMetadata, settings),
		{ status: "not-ready", reason: "unsafe-frontmatter" },
	);

	// 6. Nested Proxy traps inside provenanceKey and nested array
	const nestedProxies = [
		new Proxy(
			{
				schemaVersion: CURRENT_PROVENANCE_SCHEMA,
				writer: PROVENANCE_WRITER,
				writerVersion: PROVENANCE_WRITER_VERSION,
			},
			{ getPrototypeOf() { throw new Error("nested proto boom"); } },
		),
		new Proxy(
			{
				schemaVersion: CURRENT_PROVENANCE_SCHEMA,
				writer: PROVENANCE_WRITER,
				writerVersion: PROVENANCE_WRITER_VERSION,
			},
			{ ownKeys() { throw new Error("nested ownKeys boom"); } },
		),
		new Proxy(
			{
				schemaVersion: CURRENT_PROVENANCE_SCHEMA,
				writer: PROVENANCE_WRITER,
				writerVersion: PROVENANCE_WRITER_VERSION,
			},
			{ get() { throw new Error("nested get boom"); } },
		),
		new Proxy(
			{
				schemaVersion: CURRENT_PROVENANCE_SCHEMA,
				writer: PROVENANCE_WRITER,
				writerVersion: PROVENANCE_WRITER_VERSION,
			},
			{ getOwnPropertyDescriptor() { throw new Error("nested hasOwn boom"); } },
		),
	];
	for (const np of nestedProxies) {
		const res = assessNoteAutoFillReadiness(
			f1,
			{ frontmatter: { 日期: "2024-01-05", 地点: "上海", diary_weather_meta: np } } as CachedMetadata,
			settings,
		);
		assert.equal(res.status, "not-ready");
		assert.equal(res.reason, "unsafe-frontmatter");
	}

	// 7. Later-read (2nd read) throwing or drifting across ALL relevant keys
	for (const key of ["日期", "地点", "天气", "AQI", "diary_weather_meta"]) {
		let getsBoom = 0;
		const boomFm: Record<string, unknown> = {
			日期: "2024-01-05",
			地点: "上海",
			天气: "",
			AQI: "",
		};
		Object.defineProperty(boomFm, key, {
			enumerable: true,
			get() {
				getsBoom++;
				if (getsBoom > 1) {
					throw new Error(`2nd read boom for ${key}`);
				}
				return key === "日期" ? "2024-01-05" : key === "地点" ? "上海" : undefined;
			},
		});
		const boomRes = assessNoteAutoFillReadiness(f1, { frontmatter: boomFm } as CachedMetadata, settings);
		assert.equal(boomRes.status, "not-ready", `expected not-ready for throwing ${key}`);
		assert.equal(boomRes.reason, "unsafe-frontmatter", `expected unsafe-frontmatter for throwing ${key}`);

		let getsDrift = 0;
		const driftFm: Record<string, unknown> = {
			日期: "2024-01-05",
			地点: "上海",
			天气: "",
			AQI: "",
		};
		Object.defineProperty(driftFm, key, {
			enumerable: true,
			get() {
				getsDrift++;
				if (key === "日期") return getsDrift === 1 ? "2024-01-05" : "2024-01-06";
				if (key === "地点") return getsDrift === 1 ? "上海" : "北京";
				return getsDrift === 1 ? "" : "手写";
			},
		});
		const driftRes = assessNoteAutoFillReadiness(f1, { frontmatter: driftFm } as CachedMetadata, settings);
		assert.equal(driftRes.status, "not-ready", `expected not-ready for drifting ${key}`);
		assert.equal(driftRes.reason, "unsafe-frontmatter", `expected unsafe-frontmatter for drifting ${key}`);
	}

	// 8. Normal null-prototype frontmatter + Date + -0 + 0/false remain intact
	const nullProtoFm = Object.create(null) as Record<string, unknown>;
	nullProtoFm["日期"] = new Date("2024-01-05T12:00:00.000Z");
	nullProtoFm["地点"] = "上海";
	nullProtoFm["天气"] = 0;
	nullProtoFm["extra"] = -0;
	const okRes = assessNoteAutoFillReadiness(f1, { frontmatter: nullProtoFm } as CachedMetadata, settings);
	assert.equal(okRes.status, "ready");
	assert.equal(okRes.dateISO, "2024-01-05");
	assert.equal(okRes.needsWeather, false);
	assert.equal(okRes.needsAqi, true);
});

test("ADV-R2-2: AutoFillReadinessCoordinator event/timer unsafe transitions, recovery, missing-vs-unsafe, zero network/write, and cancel/unload cleanup", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	let networkCalls = 0;
	requests.handler = async () => {
		networkCalls++;
		throw new Error("must not call network");
	};
	const settings = testSettings({
		diaryFolder: "日记",
		autoFillOnCreate: true,
		autoFillDelayMs: 1000,
	});

	// A. Valid event -> timer wake encounters Proxy/getFileCache throw until deadline -> skips unsafe-frontmatter with 0 network/write/leaks
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
		const app = vault.createApp();
		let pfmCalls = 0;
		const origPfm = app.fileManager.processFrontMatter;
		app.fileManager.processFrontMatter = async (...args) => {
			pfmCalls++;
			return origPfm(...args);
		};
		const lifecycle = new TaskLifecycleManager();
		lifecycle.startGeneration();
		const dispatched: string[] = [];
		const skipped: Array<{ path: string; reason: string }> = [];
		const coordinator = new AutoFillReadinessCoordinator({
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			hasSettingsIssues: () => false,
			getDiaryFolderPath: () => "日记",
			onDispatch: async (file) => {
				dispatched.push(file.path);
			},
			onSkip: (file, reason) => {
				skipped.push({ path: file.path, reason });
			},
		});

		coordinator.handleCreate(f1);
		coordinator.handleMetadataChanged(f1, "", vault.getFileCache(f1));

		const ownKeysProxy = new Proxy(
			{ 日期: "2024-01-05", 地点: "上海" },
			{ ownKeys() { throw new Error("wake ownKeys boom"); } },
		);
		app.metadataCache.getFileCache = () => ({ frontmatter: ownKeysProxy } as CachedMetadata);

		clock.advance(1000);
		await tick();
		assert.deepEqual(dispatched, []);
		assert.deepEqual(skipped, []);
		assert.equal(coordinator.pendingCount(), 1);

		clock.advance(AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS);
		await tick();
		assert.deepEqual(dispatched, []);
		assert.deepEqual(skipped, [{ path: f1.path, reason: "unsafe-frontmatter" }]);
		assert.equal(networkCalls, 0);
		assert.equal(pfmCalls, 0);
		assert.equal(coordinator.pendingCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(lifecycle.activeTaskCount(), 0);
		coordinator.reset();
	}

	// B. Valid event -> timer wake encounters missing frontmatter ({}) until deadline -> skips missing-frontmatter (not unsafe-frontmatter)
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-06.md", { 日期: "2024-01-06", 地点: "上海" });
		const app = vault.createApp();
		const lifecycle = new TaskLifecycleManager();
		lifecycle.startGeneration();
		const skipped: Array<{ path: string; reason: string }> = [];
		const coordinator = new AutoFillReadinessCoordinator({
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			hasSettingsIssues: () => false,
			getDiaryFolderPath: () => "日记",
			onDispatch: async () => {
				throw new Error("must not dispatch");
			},
			onSkip: (file, reason) => {
				skipped.push({ path: file.path, reason });
			},
		});

		coordinator.handleCreate(f1);
		coordinator.handleMetadataChanged(f1, "", vault.getFileCache(f1));
		app.metadataCache.getFileCache = () => ({}) as CachedMetadata;
		clock.advance(1000);
		await tick();
		assert.deepEqual(skipped, []);
		clock.advance(AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS);
		await tick();
		assert.deepEqual(skipped, [{ path: f1.path, reason: "missing-frontmatter" }]);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(lifecycle.activeTaskCount(), 0);
		coordinator.reset();
	}

	// C. Valid event -> wake throws -> recovers on subsequent valid event before deadline -> dispatches cleanly
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-07.md", { 日期: "2024-01-07", 地点: "上海" });
		const app = vault.createApp();
		const lifecycle = new TaskLifecycleManager();
		lifecycle.startGeneration();
		const dispatched: string[] = [];
		const skipped: Array<{ path: string; reason: string }> = [];
		const coordinator = new AutoFillReadinessCoordinator({
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			hasSettingsIssues: () => false,
			getDiaryFolderPath: () => "日记",
			onDispatch: async (file) => {
				dispatched.push(file.path);
			},
			onSkip: (file, reason) => {
				skipped.push({ path: file.path, reason });
			},
		});

		const origGetCache = app.metadataCache.getFileCache.bind(app.metadataCache);
		let shouldThrow = true;
		app.metadataCache.getFileCache = (file) => {
			if (shouldThrow) throw new Error("transient getFileCache boom");
			return origGetCache(file);
		};

		coordinator.handleCreate(f1);
		coordinator.handleMetadataChanged(f1, "", origGetCache(f1));
		clock.advance(1000);
		await tick();
		assert.deepEqual(dispatched, []);
		assert.equal(coordinator.pendingCount(), 1);

		shouldThrow = false;
		clock.advance(500);
		vault.setFrontmatter(f1.path, { 日期: "2024-01-07", 地点: "北京" });
		coordinator.handleMetadataChanged(f1, "", origGetCache(f1));
		clock.advance(1000);
		await tick();
		assert.deepEqual(dispatched, [f1.path]);
		assert.deepEqual(skipped, []);
		assert.equal(coordinator.pendingCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(lifecycle.activeTaskCount(), 0);
		coordinator.reset();
	}

	// D. Full plugin integration: onunload during unsafe pending state leaks 0 timers/tasks/notices
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-08.md", {});
		const app = vault.createApp();
		const plugin = new DiaryWeatherPlugin(app, {} as never);
		(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () => ({
			...settings,
			settingsSchemaVersion: 1,
			cityCacheVersion: 1,
		});
		(plugin as unknown as { saveData(): Promise<void> }).saveData = async () => {};
		await plugin.onload();

		const badProxy = new Proxy({}, { getPrototypeOf() { throw new Error("proto boom"); } });
		vault.emitCreate(f1);
		vault.emitMetadataChanged(f1, "", { frontmatter: badProxy } as CachedMetadata);
		assert.equal(plugin.getActiveTaskCount(), 1);
		assert.equal(clock.pendingTimers(), 1);

		plugin.onunload();
		assert.equal(plugin.getActiveTaskCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		clock.advance(AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS + 5000);
		await tick();
		assert.equal(networkCalls, 0);
	}
});

test("ADV-R2-3: multirow batchPlanner + runner + revalidator fail closed on unsafe rows while committing valid rows", async () => {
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
	const good1 = vault.createFile("日记/2024-01-01.md", { 日期: "2024-01-01", 地点: "上海" });
	const badOwnKeys = vault.createFile("日记/2024-01-02.md", {});
	const badHasOwn = vault.createFile("日记/2024-01-03.md", {});
	const badGet = vault.createFile("日记/2024-01-04.md", {});
	const badNonEnum = vault.createFile("日记/2024-01-05.md", {});
	const badExtraNested = vault.createFile("日记/2024-01-06.md", {});
	const badLocSecond = vault.createFile("日记/2024-01-07.md", {});
	const good2 = vault.createFile("日记/2024-01-08.md", { 日期: "2024-01-08", 地点: "上海" });

	const app = vault.createApp();
	let pfmCalls = 0;
	const origPfm = app.fileManager.processFrontMatter;
	app.fileManager.processFrontMatter = async (...args) => {
		pfmCalls++;
		return origPfm(...args);
	};

	const ownKeysProxy = new Proxy({}, { ownKeys() { throw new Error("ownKeys boom"); } });
	const hasOwnProxy = new Proxy(
		{ 日期: "2024-01-03", 地点: "上海" },
		{ getOwnPropertyDescriptor() { throw new Error("hasOwn boom"); } },
	);
	const getProxy = new Proxy(
		{ 日期: "2024-01-04", 地点: "上海" },
		{ get() { throw new Error("get boom"); } },
	);
	const nonEnumFm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(nonEnumFm, "日期", { value: "2024-01-05", enumerable: false });
	const extraNestedProxy = new Proxy({ a: 1 }, { getPrototypeOf() { throw new Error("extra nested boom"); } });

	let locGets = 0;
	const locSecondBoomFm: Record<string, unknown> = { 日期: "2024-01-07" };
	Object.defineProperty(locSecondBoomFm, "地点", {
		enumerable: true,
		get() {
			locGets++;
			if (locGets > 1) throw new Error("loc 2nd boom");
			return "上海";
		},
	});

	const origGetCache = app.metadataCache.getFileCache.bind(app.metadataCache);
	app.metadataCache.getFileCache = (file) => {
		if (file === badOwnKeys) return { frontmatter: ownKeysProxy } as CachedMetadata;
		if (file === badHasOwn) return { frontmatter: hasOwnProxy } as CachedMetadata;
		if (file === badGet) return { frontmatter: getProxy } as CachedMetadata;
		if (file === badNonEnum) return { frontmatter: nonEnumFm } as CachedMetadata;
		if (file === badExtraNested) {
			return { frontmatter: { 日期: "2024-01-06", 地点: "上海", extra: extraNestedProxy } } as CachedMetadata;
		}
		if (file === badLocSecond) return { frontmatter: locSecondBoomFm } as CachedMetadata;
		return origGetCache(file);
	};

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

	// Planning caused 0 network and 0 writes
	assert.equal(requests.calls.length, 0);
	assert.equal(pfmCalls, 0);
	assert.equal(planRes.plan.rows.length, 8);
	assert.equal(planRes.plan.summary.eligibleCount, 2);
	assert.equal(planRes.plan.summary.conflictCount, 6);

	const byPath = new Map(planRes.plan.rows.map((r) => [r.path, r]));
	assert.equal(byPath.get(good1.path)?.eligible, true);
	assert.equal(byPath.get(good2.path)?.eligible, true);
	for (const bad of [badOwnKeys, badHasOwn, badGet, badNonEnum, badExtraNested, badLocSecond]) {
		const row = byPath.get(bad.path)!;
		assert.equal(row.disposition, "conflict");
		assert.equal(row.reasonCode, "unsafe-frontmatter");
	}

	// Revalidator non-null conflict checks for all unsafe variants
	const goodPre = byPath.get(good1.path)!.precondition!;
	for (const unsafeFm of [ownKeysProxy, hasOwnProxy, getProxy, nonEnumFm, { 日期: "2024-01-01", 地点: "上海", extra: extraNestedProxy }]) {
		assert.notEqual(
			revalidateBatchRowFrontmatter(unsafeFm as Record<string, unknown>, planRes.plan.config, goodPre),
			null,
		);
		assert.notEqual(
			revalidateBatchRowPrecondition({
				app,
				settings,
				settingsVersion: 1,
				config: planRes.plan.config,
				precondition: goodPre,
				batchResolvedCities: new Map(),
				hasFrontmatter: true,
				frontmatter: unsafeFm,
			}),
			null,
		);
	}

	// Execute plan: good1 & good2 commit cleanly even though conflict rows exist in plan
	const batchToken = lifecycle.createTask("batch", "日记");
	const execRes = await runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows.filter((r) => r.eligible),
			batchToken,
			delayMs: 0,
		},
	);
	batchToken.dispose();
	assert.equal(execRes.status, "completed");
	assert.equal(execRes.success, 2);
	assert.equal(execRes.committedFiles, 2);
	assert.equal(vault.frontmatter(good1.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(good2.path)["天气"], "晴（1~10℃）");

	// Also verify in-flight fillNote with batchGuard fails closed if transaction callback receives Proxy/drifting fm
	const fTx = vault.createFile("日记/2024-01-09.md", { 日期: "2024-01-09", 地点: "上海" });
	const planTx = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(planTx.status, "ready");
	if (planTx.status !== "ready") return;
	const rowTx = planTx.plan.rows.find((r) => r.path === fTx.path)!;
	app.fileManager.processFrontMatter = async (_file, mutate) => {
		mutate(ownKeysProxy as Record<string, unknown>);
	};
	const txToken = lifecycle.createTask("fill", fTx.path);
	const txRes = await fillNote(
		{
			app,
			settings,
			cacheLocation: async () => null,
			getSettingsVersion: () => 1,
			token: txToken,
			batchGuard: {
				allowedWriteKeys: new Set(rowTx.precondition!.allowedWriteKeys),
				validatePreRequest: () => null,
				validateInTransaction: (fm) => revalidateBatchRowFrontmatter(fm, planTx.plan.config, rowTx.precondition!),
			},
		},
		fTx,
		false,
	);
	txToken.dispose();
	assert.equal(txRes.status, "conflict");
	assert.equal(txRes.updated.length, 0);
	lifecycle.invalidateAndUnload();
});

test("ADV-R2-4: boundedSnapshot new detached clone, topLevelCanonicals, readVerifiedFrontmatterField, budget/isolation/absent-vs-undefined semantics", () => {
	// 1. Canonical compatibility & detached mutation isolation
	const srcDate = new Date("2024-01-05T12:34:56.000Z");
	const srcNested = { b: -0, a: [undefined, srcDate, null, true] };
	const sharedLeaf = { tag: "shared" };
	const origFm: Record<string, unknown> = {
		z: srcNested,
		dag1: sharedLeaf,
		dag2: sharedLeaf,
		explicitUndef: undefined,
		explicitNull: null,
	};
	Object.defineProperty(origFm, "__proto__", {
		value: { polluted: false },
		enumerable: true,
		configurable: true,
		writable: true,
	});

	const fmSnap = createBoundedFrontmatterSnapshotWithFields(origFm);
	assert.equal(fmSnap.ok, true);
	assert.ok(fmSnap.topLevelCanonicals);
	const topMap = fmSnap.topLevelCanonicals!;

	// Check topLevelCanonicals exact match with createBoundedValueSnapshot
	assert.equal(topMap.get("z"), createBoundedValueSnapshot(srcNested).canonical);
	assert.equal(topMap.get("explicitUndef"), "__undefined__");
	assert.equal(topMap.get("explicitNull"), "null");
	assert.equal(topMap.get("__proto__"), '{"polluted":false}');

	// Read verified fields and verify absent vs present-undefined vs present-null
	const zRead = readVerifiedFrontmatterField(origFm, "z", topMap);
	assert.equal(zRead.ok, true);
	assert.equal(zRead.present, true);
	assert.equal(zRead.canonical, '{"a":[__undefined__,"2024-01-05T12:34:56.000Z",null,true],"b":0}');

	const absentRead = readVerifiedFrontmatterField(origFm, "notPresent", topMap);
	assert.equal(absentRead.ok, true);
	assert.equal(absentRead.present, false);
	assert.equal(absentRead.value, undefined);

	const undefRead = readVerifiedFrontmatterField(origFm, "explicitUndef", topMap);
	assert.equal(undefRead.ok, true);
	assert.equal(undefRead.present, true);
	assert.equal(undefRead.value, undefined);

	const nullRead = readVerifiedFrontmatterField(origFm, "explicitNull", topMap);
	assert.equal(nullRead.ok, true);
	assert.equal(nullRead.present, true);
	assert.equal(nullRead.value, null);

	const protoRead = readVerifiedFrontmatterField(origFm, "__proto__", topMap);
	assert.equal(protoRead.ok, true);
	assert.equal(protoRead.present, true);
	assert.deepEqual(protoRead.value, { polluted: false });
	assert.equal(({} as Record<string, unknown>)["polluted"], undefined);

	// Mutation isolation: mutating source Date/array/object does NOT mutate detached clone, and vice versa
	const clonedZ = zRead.value as { a: unknown[]; b: number };
	assert.ok(Object.is(clonedZ.b, 0));
	srcDate.setUTCFullYear(1999);
	srcNested.a.push("tamper");
	assert.equal((clonedZ.a[1] as Date).toISOString(), "2024-01-05T12:34:56.000Z");
	assert.equal(clonedZ.a.length, 4);

	// DAG shared leaf clones independently
	const dag1Read = readVerifiedFrontmatterField(origFm, "dag1", topMap);
	const dag2Read = readVerifiedFrontmatterField(origFm, "dag2", topMap);
	assert.equal(dag1Read.ok, true);
	assert.equal(dag2Read.ok, true);
	assert.notEqual(dag1Read.value, sharedLeaf);
	(dag1Read.value as { tag: string }).tag = "mutated";
	assert.equal(sharedLeaf.tag, "shared");
	assert.equal((dag2Read.value as { tag: string }).tag, "shared");

	// Inherited prototype enumerable property is ignored and does not enter topLevelCanonicals
	const protoProto = Object.prototype as Record<string, unknown>;
	Object.defineProperty(protoProto, "__qa_inherited_enum__", {
		value: "should-be-ignored",
		enumerable: true,
		configurable: true,
	});
	try {
		const cleanFm = { 日期: "2024-01-05" };
		const cleanSnap = createBoundedFrontmatterSnapshotWithFields(cleanFm);
		assert.equal(cleanSnap.ok, true);
		assert.equal(cleanSnap.topLevelCanonicals!.has("__qa_inherited_enum__"), false);
		const inhRead = readVerifiedFrontmatterField(cleanFm, "__qa_inherited_enum__", cleanSnap.topLevelCanonicals!);
		assert.equal(inhRead.ok, true);
		assert.equal(inhRead.present, false);
		assert.equal(inhRead.value, undefined);
	} finally {
		delete protoProto["__qa_inherited_enum__"];
	}

	// 2. Deep 15000 nesting & cycle & unsupported values fail closed in captureBoundedValue
	let deep: Record<string, unknown> = { leaf: 1 };
	for (let i = 0; i < 15_000; i++) {
		deep = { next: deep };
	}
	const deepCap = captureBoundedValue(deep);
	assert.equal(deepCap.ok, false);
	assert.equal(deepCap.status, "depth-limit");
	assert.equal(deepCap.value, undefined);
	assert.equal(deepCap.digest, null);

	const cyclic: Record<string, unknown> = {};
	cyclic["self"] = cyclic;
	const cycCap = captureBoundedValue(cyclic);
	assert.equal(cycCap.ok, false);
	assert.equal(cycCap.status, "cycle");
	assert.equal(cycCap.value, undefined);
	assert.equal(cycCap.digest, null);

	for (const unsupported of [BigInt(1), Symbol("s"), () => 1, NaN, Infinity, -Infinity, new Date("invalid"), /re/]) {
		const res = captureBoundedValue(unsupported);
		assert.equal(res.ok, false);
		assert.equal(res.status, "unsupported-value");
		assert.equal(res.value, undefined);
		assert.equal(res.digest, null);
	}

	// Exact depth=64 boundary & constants check
	assert.equal(SNAPSHOT_MAX_DEPTH, 64);
	assert.equal(SNAPSHOT_MAX_NODES, 4096);
	assert.equal(SNAPSHOT_MAX_CHARS, 262_144);
	let exact64: Record<string, unknown> = {};
	for (let i = 0; i < SNAPSHOT_MAX_DEPTH; i++) {
		exact64 = { n: exact64 };
	}
	assert.equal(createBoundedFrontmatterSnapshotWithFields(exact64).ok, true);
	const over65 = { n: exact64 };
	assert.equal(createBoundedFrontmatterSnapshotWithFields(over65).status, "depth-limit");
});
