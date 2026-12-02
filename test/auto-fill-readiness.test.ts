import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { CachedMetadata, TFile } from "obsidian";
import { CURRENT_PROVENANCE_SCHEMA, PROVENANCE_WRITER, PROVENANCE_WRITER_VERSION } from "../src/types";
import {
	AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS,
	AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS,
	AutoFillReadinessCoordinator,
	assessNoteAutoFillReadiness,
	canonicalFrontmatterSnapshot,
	clampAutoFillQuietWindowMs,
	computeAutoFillAbsoluteDeadlineMs,
	hasUnresolvedTemplateMarker,
	isEligibleAutoFillPath,
	normalizeDiaryFolderPath,
} from "../src/core/autoFillReadiness";
import {
	SNAPSHOT_MAX_CHARS,
	SNAPSHOT_MAX_DEPTH,
	SNAPSHOT_MAX_NODES,
	boundedValueDigest,
	createBoundedFrontmatterSnapshot,
	createBoundedValueSnapshot,
} from "../src/core/boundedSnapshot";
import { TaskLifecycleManager } from "../src/core/taskLifecycle";
import { FakeClock, installWindow } from "./harness/clock";
import { testSettings } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

test("quiet window clamping and bounded absolute deadline math", () => {
	assert.equal(clampAutoFillQuietWindowMs(100), 500);
	assert.equal(clampAutoFillQuietWindowMs(1500), 1500);
	assert.equal(clampAutoFillQuietWindowMs(9000), 5000);
	assert.equal(clampAutoFillQuietWindowMs(Number.NaN), 1500);

	assert.equal(
		computeAutoFillAbsoluteDeadlineMs(500),
		AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS,
	);
	assert.equal(
		computeAutoFillAbsoluteDeadlineMs(1500),
		AUTO_FILL_MIN_ABSOLUTE_DEADLINE_MS,
	);
	assert.equal(computeAutoFillAbsoluteDeadlineMs(3000), 9000);
	assert.equal(
		computeAutoFillAbsoluteDeadlineMs(5000),
		AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS,
	);
});

test("directory normalization and path eligibility enforce folder/extension boundaries", () => {
	assert.equal(normalizeDiaryFolderPath(""), null);
	assert.equal(normalizeDiaryFolderPath("   "), null);
	assert.equal(normalizeDiaryFolderPath("/"), "/");
	assert.equal(normalizeDiaryFolderPath("日记/"), "日记");
	assert.equal(normalizeDiaryFolderPath("20_Areas//日记/"), "20_Areas/日记");

	assert.equal(isEligibleAutoFillPath("日记/2024-01-01.md", "md", null), false);
	assert.equal(isEligibleAutoFillPath("日记/2024-01-01.md", "md", "日记"), true);
	assert.equal(isEligibleAutoFillPath("日记/2024/2024-01-01.md", "md", "日记"), true);
	assert.equal(isEligibleAutoFillPath("日记-备份/2024-01-01.md", "md", "日记"), false);
	assert.equal(isEligibleAutoFillPath("日记/2024-01-01.txt", "txt", "日记"), false);
	assert.equal(isEligibleAutoFillPath("2024-01-01.md", "md", "/"), true);
	assert.equal(isEligibleAutoFillPath("2024-01-01.txt", "txt", "/"), false);
});

test("unresolved template detection and canonical frontmatter snapshot", () => {
	assert.equal(hasUnresolvedTemplateMarker("{{date}}"), true);
	assert.equal(hasUnresolvedTemplateMarker("<% tp.date.now() %>"), true);
	assert.equal(hasUnresolvedTemplateMarker("${city}"), true);
	assert.equal(hasUnresolvedTemplateMarker("{{partial"), true);
	assert.equal(hasUnresolvedTemplateMarker("上海"), false);
	assert.equal(hasUnresolvedTemplateMarker(123), false);

	assert.equal(canonicalFrontmatterSnapshot(undefined), null);
	assert.equal(canonicalFrontmatterSnapshot(null), null);
	assert.equal(canonicalFrontmatterSnapshot([]), null);

	const a = { b: 2, a: { x: 1, y: 2 }, d: new Date("2024-01-01T00:00:00.000Z") };
	const b = { d: new Date("2024-01-01T00:00:00.000Z"), a: { y: 2, x: 1 }, b: 2 };
	assert.equal(canonicalFrontmatterSnapshot(a), canonicalFrontmatterSnapshot(b));

	a.a.x = 99;
	assert.notEqual(canonicalFrontmatterSnapshot(a), canonicalFrontmatterSnapshot(b));
});

test("assessNoteAutoFillReadiness covers date/location fallbacks, invalid types, templates, and already-filled", () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const baseSettings = testSettings({ defaultCity: "上海" });
	const makeFile = (path: string) => {
		const name = path.split("/").pop() ?? path;
		const dot = name.lastIndexOf(".");
		return {
			path,
			basename: dot > 0 ? name.slice(0, dot) : name,
			extension: dot > 0 ? name.slice(dot + 1) : "",
		} as Pick<TFile, "path" | "basename" | "extension">;
	};
	const cache = (frontmatter?: Record<string, unknown>) =>
		(frontmatter === undefined ? {} : { frontmatter }) as CachedMetadata;

	// Missing frontmatter
	assert.equal(
		assessNoteAutoFillReadiness(makeFile("日记/2024-01-01.md"), null, baseSettings).reason,
		"missing-frontmatter",
	);
	assert.equal(
		assessNoteAutoFillReadiness(makeFile("日记/2024-01-01.md"), cache(undefined), baseSettings).reason,
		"missing-frontmatter",
	);

	// Legitimate filename + defaultCity fallback
	const fallbackReady = assessNoteAutoFillReadiness(
		makeFile("日记/2024-01-01.md"),
		cache({}),
		baseSettings,
	);
	assert.equal(fallbackReady.status, "ready");
	assert.equal(fallbackReady.dateISO, "2024-01-01");
	assert.equal(fallbackReady.dateSource, "filename");
	assert.equal(fallbackReady.locationName, "上海");
	assert.equal(fallbackReady.locationSource, "default");

	// Unresolved template date must NOT fall back to filename
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 日期: "{{date}}", 地点: "北京" }),
			baseSettings,
		).reason,
		"unresolved-template-date",
	);

	// Invalid typed date must NOT fall back to filename
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 日期: 20240101, 地点: "北京" }),
			baseSettings,
		).reason,
		"invalid-date-field",
	);

	// Unresolved template location must NOT fall back to defaultCity
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 地点: "<% tp.system.prompt('city') %>" }),
			baseSettings,
		).reason,
		"unresolved-template-location",
	);

	// Invalid location type
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 地点: ["上海"] }),
			baseSettings,
		).reason,
		"invalid-location-type",
	);

	// Missing location when defaultCity is empty
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 日期: "2024-01-01" }),
			testSettings({ defaultCity: "" }),
		).reason,
		"missing-location",
	);

	// Unresolved weather/AQI placeholders
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 地点: "上海", 天气: "{{weather}}" }),
			baseSettings,
		).reason,
		"unresolved-template-weather",
	);
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 地点: "上海", AQI: "${aqi}" }),
			baseSettings,
		).reason,
		"unresolved-template-aqi",
	);

	// Already filled both fields
	assert.equal(
		assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			cache({ 地点: "上海", 天气: "晴", AQI: "50（优）" }),
			baseSettings,
		).status,
		"already-filled",
	);

	// One field filled + one blank is ready
	const partialReady = assessNoteAutoFillReadiness(
		makeFile("日记/2024-01-01.md"),
		cache({ 地点: "上海", 天气: "晴" }),
		baseSettings,
	);
	assert.equal(partialReady.status, "ready");
	assert.equal(partialReady.needsWeather, false);
	assert.equal(partialReady.needsAqi, true);
});

test("TaskToken.scheduleTimeout cleans up FakeClock timers on cancel, dispose, and manual clear", () => {
	const clock = new FakeClock(0);
	installWindow(clock);
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();

	const token = lifecycle.createTask("auto-fill", "日记/2024-01-01.md");
	let fired = 0;
	const cancelA = token.scheduleTimeout(() => {
		fired++;
	}, 500);
	assert.equal(clock.pendingTimers(), 1);
	cancelA();
	assert.equal(clock.pendingTimers(), 0);

	token.scheduleTimeout(() => {
		fired++;
	}, 500);
	assert.equal(clock.pendingTimers(), 1);
	token.cancel("user-cancelled");
	assert.equal(clock.pendingTimers(), 0);
	clock.advance(1000);
	assert.equal(fired, 0);

	const token2 = lifecycle.createTask("auto-fill", "日记/2024-01-02.md");
	token2.scheduleTimeout(() => {
		fired++;
	}, 500);
	assert.equal(clock.pendingTimers(), 1);
	token2.dispose();
	assert.equal(clock.pendingTimers(), 0);
	clock.advance(1000);
	assert.equal(fired, 0);
});

test("AutoFillReadinessCoordinator catches implicit in-place cache mutation at wake and keeps bounded state across 1000 notes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();

	const settings = testSettings({
		diaryFolder: "日记",
		autoFillOnCreate: true,
		autoFillDelayMs: 1000,
	});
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

	// Implicit in-place mutation without a second changed event must re-wait quiet window.
	const mutableFm: Record<string, unknown> = {
		日期: "2024-01-01",
		地点: "上海",
		nested: { v: 1 },
	};
	const f = vault.createFile("日记/2024-01-01.md", mutableFm);
	vault.setFileCacheOverride(f.path, { frontmatter: mutableFm } as CachedMetadata);
	coordinator.handleCreate(f);
	coordinator.handleMetadataChanged(f, "", { frontmatter: mutableFm } as CachedMetadata);

	clock.advance(500);
	(mutableFm.nested as { v: number }).v = 2; // no changed event emitted!
	clock.advance(500); // quiet wake at +1000ms detects mutation and resets quiet to +2000ms
	assert.deepEqual(dispatched, []);

	clock.advance(999);
	assert.deepEqual(dispatched, []);
	clock.advance(1);
	assert.deepEqual(dispatched, ["日记/2024-01-01.md"]);
	assert.equal(coordinator.pendingCount(), 0);
	assert.equal(clock.pendingTimers(), 0);

	// 1000-note bounded resource check: all controllers and timers freed after dispatch/skip.
	for (let i = 0; i < 1000; i++) {
		const path = `日记/2024-01-${String((i % 28) + 1).padStart(2, "0")}-${i}.md`;
		const note = vault.createFile(path, {
			日期: "2024-01-01",
			地点: "上海",
		});
		coordinator.handleCreate(note);
		if (i % 2 === 0) {
			coordinator.handleMetadataChanged(note, "", vault.getFileCache(note));
		}
	}
	clock.advance(AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS + 1000);
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal(coordinator.pendingCount(), 0);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(lifecycle.activeTaskCount(), 0);
	assert.equal(dispatched.length, 501);
	assert.equal(skipped.length, 500);
});

test("boundedSnapshot handles depth/node/size limits, cycles, BigInt, non-finite, invalid Date, and unsupported values without throwing or sentinel collisions", () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);

	// 1. Normal canonical form remains unchanged & key-order independent
	const n1 = {
		b: "hello",
		a: [1, true, null, undefined, new Date("2024-01-01T00:00:00.000Z")],
		c: { y: 2, x: 1 },
	};
	const n2 = {
		c: { x: 1, y: 2 },
		a: [1, true, null, undefined, new Date("2024-01-01T00:00:00.000Z")],
		b: "hello",
	};
	const s1 = createBoundedFrontmatterSnapshot(n1);
	const s2 = createBoundedFrontmatterSnapshot(n2);
	assert.equal(s1.ok, true);
	assert.equal(s1.status, "ok");
	assert.equal(s1.canonical, s2.canonical);
	assert.equal(canonicalFrontmatterSnapshot(n1), s1.canonical);

	// 2. 15,000-level deep nesting fails closed with depth-limit without RangeError
	let deep: Record<string, unknown> = { leaf: 1 };
	for (let i = 0; i < 15_000; i++) {
		deep = { next: deep };
	}
	const deepRes = createBoundedFrontmatterSnapshot({ 日期: "2024-01-01", 地点: "上海", deep });
	assert.equal(deepRes.ok, false);
	assert.equal(deepRes.status, "depth-limit");
	assert.equal(deepRes.canonical, null);
	assert.ok(deepRes.maxDepthObserved <= SNAPSHOT_MAX_DEPTH + 1);
	assert.equal(canonicalFrontmatterSnapshot({ deep }), null);

	// 3. Node limit fails closed cleanly
	const wide: Record<string, unknown> = {};
	for (let i = 0; i < SNAPSHOT_MAX_NODES + 100; i++) {
		wide[`k${i}`] = i;
	}
	const wideRes = createBoundedFrontmatterSnapshot(wide);
	assert.equal(wideRes.ok, false);
	assert.equal(wideRes.status, "node-limit");
	assert.equal(wideRes.canonical, null);

	// 4. Size limit fails closed cleanly
	const huge = { text: "x".repeat(SNAPSHOT_MAX_CHARS + 100) };
	const hugeRes = createBoundedFrontmatterSnapshot(huge);
	assert.equal(hugeRes.ok, false);
	assert.equal(hugeRes.status, "size-limit");
	assert.equal(hugeRes.canonical, null);

	// 5. Cycles, BigInt, Symbol, Function, NaN/Infinity/-Infinity, Invalid Date, non-plain objects fail closed
	const cyclic: Record<string, unknown> = { a: 1 };
	cyclic.self = cyclic;
	assert.equal(createBoundedFrontmatterSnapshot(cyclic).status, "cycle");

	const sharedLeaf = { x: 1 };
	const dag = { first: sharedLeaf, second: sharedLeaf };
	assert.equal(createBoundedFrontmatterSnapshot(dag).ok, true);

	assert.equal(createBoundedFrontmatterSnapshot({ a: BigInt(9) }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: Symbol("s") }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: () => 1 }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: Number.NaN }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: Infinity }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: -Infinity }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: new Date("invalid") }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: new Map() }).status, "unsupported-value");
	assert.equal(createBoundedFrontmatterSnapshot({ a: /abc/ }).status, "unsupported-value");

	// Prototype-polluting own key is serialized safely without mutating Object.prototype
	const protoSafe: Record<string, unknown> = {};
	Object.defineProperty(protoSafe, "__proto__", {
		value: { polluted: true },
		enumerable: true,
		configurable: true,
		writable: true,
	});
	const protoRes = createBoundedFrontmatterSnapshot(protoSafe);
	assert.equal(protoRes.ok, true);
	assert.equal(({} as Record<string, unknown>).polluted, undefined);

	// Unsafe value digest never produces a valid digest
	assert.equal(boundedValueDigest(BigInt(1)).ok, false);
	assert.equal(boundedValueDigest(BigInt(1)).digest, null);
	assert.equal(createBoundedValueSnapshot(undefined).ok, true);
	assert.equal(createBoundedValueSnapshot(undefined).canonical, "__undefined__");

	// Auto-fill readiness & coordinator must fail closed (never dispatch or throw) on unsafe frontmatter
	const settings = testSettings({ diaryFolder: "日记", autoFillOnCreate: true });
	const makeFile = (path: string) =>
		({ path, basename: "2024-01-01", extension: "md" }) as Pick<
			TFile,
			"path" | "basename" | "extension"
		>;
	for (const badFm of [
		{ 日期: "2024-01-01", 地点: "上海", deep },
		{ 日期: "2024-01-01", 地点: "上海", big: BigInt(123) },
		{ 日期: "2024-01-01", 地点: "上海", nan: Number.NaN },
		{ 日期: "2024-01-01", 地点: "上海", badDate: new Date("invalid") },
		cyclic,
	]) {
		const res = assessNoteAutoFillReadiness(
			makeFile("日记/2024-01-01.md"),
			{ frontmatter: badFm } as CachedMetadata,
			settings,
		);
		assert.equal(res.status, "not-ready");
		assert.equal(res.reason, "unsafe-frontmatter");
	}
});

test("boundedSnapshot covers root Proxy traps without throwing and enforces budgets before sort/stringify", () => {
	// Root Proxy with throwing getPrototypeOf trap must fail closed without throwing
	const protoProxy = new Proxy(
		{},
		{
			getPrototypeOf() {
				throw new Error("root proxy getPrototypeOf boom");
			},
		},
	);
	const protoRes = createBoundedFrontmatterSnapshot(protoProxy);
	assert.equal(protoRes.ok, false);
	assert.equal(protoRes.canonical, null);

	// Root Proxy with throwing ownKeys trap must fail closed without throwing
	const keysProxy = new Proxy(
		{},
		{
			ownKeys() {
				throw new Error("root proxy ownKeys boom");
			},
		},
	);
	const keysRes = createBoundedFrontmatterSnapshot(keysProxy);
	assert.equal(keysRes.ok, false);
	assert.equal(keysRes.canonical, null);

	// Over-budget wide object must stop at bounded prefix without reading later properties
	let touchedHighKey = false;
	const wideGuarded: Record<string, unknown> = {};
	for (let i = 0; i < SNAPSHOT_MAX_NODES + 200; i++) {
		if (i === SNAPSHOT_MAX_NODES + 150) {
			Object.defineProperty(wideGuarded, `k_${i}`, {
				enumerable: true,
				get() {
					touchedHighKey = true;
					return i;
				},
			});
		} else {
			wideGuarded[`k_${i}`] = i;
		}
	}
	const wideRes = createBoundedFrontmatterSnapshot(wideGuarded);
	assert.equal(wideRes.ok, false);
	assert.equal(wideRes.status, "node-limit");
	assert.equal(touchedHighKey, false);

	// Huge object key exceeding SNAPSHOT_MAX_CHARS must fail closed cleanly with size-limit
	const hugeKeyObj: Record<string, unknown> = {
		["k".repeat(SNAPSHOT_MAX_CHARS + 10)]: 1,
	};
	const hugeKeyRes = createBoundedFrontmatterSnapshot(hugeKeyObj);
	assert.equal(hugeKeyRes.ok, false);
	assert.equal(hugeKeyRes.status, "size-limit");

	// Exact char boundary check (UTF-16 code units)
	assert.equal(createBoundedValueSnapshot("abc", { maxChars: 5 }).ok, true);
	assert.equal(createBoundedValueSnapshot("abcd", { maxChars: 5 }).status, "size-limit");
});

test("assessNoteAutoFillReadiness fails closed on root/nested Proxy traps, throwing getters, and 2nd-read drift", () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-05.md", {});
	const settings = testSettings({ diaryFolder: "日记", provenanceEnabled: true });

	// Absent frontmatter keeps missing-frontmatter
	assert.equal(assessNoteAutoFillReadiness(f1, null, settings).reason, "missing-frontmatter");
	assert.equal(
		assessNoteAutoFillReadiness(f1, { frontmatter: undefined } as CachedMetadata, settings).reason,
		"missing-frontmatter",
	);

	// Throwing cache.frontmatter getter
	const throwingCache = {} as CachedMetadata;
	Object.defineProperty(throwingCache, "frontmatter", {
		enumerable: true,
		get() {
			throw new Error("cache.frontmatter getter boom");
		},
	});
	const getterRes = assessNoteAutoFillReadiness(f1, throwingCache, settings);
	assert.equal(getterRes.status, "not-ready");
	assert.equal(getterRes.reason, "unsafe-frontmatter");

	// Root Proxy traps (getPrototypeOf, ownKeys, get)
	for (const proxyFm of [
		new Proxy({}, { getPrototypeOf() { throw new Error("root proto boom"); } }),
		new Proxy({}, { ownKeys() { throw new Error("root ownKeys boom"); } }),
		new Proxy({ 日期: "2024-01-05" }, { get() { throw new Error("root get boom"); } }),
	]) {
		const res = assessNoteAutoFillReadiness(f1, { frontmatter: proxyFm } as CachedMetadata, settings);
		assert.equal(res.status, "not-ready");
		assert.equal(res.reason, "unsafe-frontmatter");
	}

	// Nested Proxy inside provenance object
	const nestedProvProxy = new Proxy(
		{
			schemaVersion: CURRENT_PROVENANCE_SCHEMA,
			writer: PROVENANCE_WRITER,
			writerVersion: PROVENANCE_WRITER_VERSION,
		},
		{
			getPrototypeOf() {
				throw new Error("nested prov proto boom");
			},
		},
	);
	const nestedRes = assessNoteAutoFillReadiness(
		f1,
		{ frontmatter: { 日期: "2024-01-05", 地点: "上海", diary_weather_meta: nestedProvProxy } } as CachedMetadata,
		settings,
	);
	assert.equal(nestedRes.status, "not-ready");
	assert.equal(nestedRes.reason, "unsafe-frontmatter");

	// Field getter throwing on 2nd read (after snapshot succeeds on 1st read)
	let secondReadGets = 0;
	const secondBoomFm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(secondBoomFm, "日期", {
		enumerable: true,
		get() {
			secondReadGets++;
			if (secondReadGets > 1) {
				throw new Error("second date getter boom");
			}
			return "2024-01-05";
		},
	});
	const secondBoomRes = assessNoteAutoFillReadiness(f1, { frontmatter: secondBoomFm } as CachedMetadata, settings);
	assert.equal(secondBoomRes.status, "not-ready");
	assert.equal(secondBoomRes.reason, "unsafe-frontmatter");

	// Non-throwing 2nd-read value drift (no reread-after-validation gap)
	let driftGets = 0;
	const driftFm: Record<string, unknown> = { 地点: "上海" };
	Object.defineProperty(driftFm, "日期", {
		enumerable: true,
		get() {
			driftGets++;
			return driftGets === 1 ? "2024-01-05" : "2024-01-06";
		},
	});
	const driftRes = assessNoteAutoFillReadiness(f1, { frontmatter: driftFm } as CachedMetadata, settings);
	assert.equal(driftRes.status, "not-ready");
	assert.equal(driftRes.reason, "unsafe-frontmatter");
});

test("AutoFillReadinessCoordinator handles unsafe metadata/timer throws, recovers on valid metadata, and cleans up on cancel/timeout", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const settings = testSettings({ diaryFolder: "日记", autoFillOnCreate: true, autoFillDelayMs: 1000 });
	const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

	// 1. Unsafe metadata event recovers on subsequent valid metadata event before deadline
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-05.md", {});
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

		const rootProtoProxy = new Proxy({}, { getPrototypeOf() { throw new Error("root proto boom"); } });
		coordinator.handleCreate(f1);
		coordinator.handleMetadataChanged(f1, "", { frontmatter: rootProtoProxy } as CachedMetadata);
		assert.equal(coordinator.pendingCount(), 1);

		// Now valid metadata arrives before deadline
		clock.advance(500);
		vault.setFrontmatter(f1.path, { 日期: "2024-01-05", 地点: "上海" });
		coordinator.handleMetadataChanged(f1, "", vault.getFileCache(f1));
		clock.advance(1000);
		await tick();
		assert.deepEqual(dispatched, ["日记/2024-01-05.md"]);
		assert.deepEqual(skipped, []);
		assert.equal(coordinator.pendingCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(lifecycle.activeTaskCount(), 0);
		coordinator.reset();
	}

	// 2. Timer wake after previously valid event when getFileCache / cache.frontmatter throws -> skips cleanly at deadline
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-06.md", { 日期: "2024-01-06", 地点: "上海" });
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

		coordinator.handleCreate(f1);
		coordinator.handleMetadataChanged(f1, "", vault.getFileCache(f1));

		// Before quiet wake fires, metadataCache.getFileCache throws
		app.metadataCache.getFileCache = () => {
			throw new Error("getFileCache boom on wake");
		};
		clock.advance(1000);
		await tick();
		assert.deepEqual(dispatched, []);
		assert.equal(coordinator.pendingCount(), 1);

		// Swap to throwing cache.frontmatter getter and advance to absolute deadline -> must skip with unsafe-frontmatter
		const throwingCache = {} as CachedMetadata;
		Object.defineProperty(throwingCache, "frontmatter", {
			enumerable: true,
			get() {
				throw new Error("wake frontmatter getter boom");
			},
		});
		app.metadataCache.getFileCache = () => throwingCache;
		clock.advance(AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS);
		await tick();
		assert.deepEqual(dispatched, []);
		assert.deepEqual(skipped, [{ path: f1.path, reason: "unsafe-frontmatter" }]);
		assert.equal(coordinator.pendingCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(lifecycle.activeTaskCount(), 0);
		coordinator.reset();
	}

	// 3. Cancellation/unload cleanup while pending after unsafe metadata event
	{
		const vault = new SyntheticVault();
		const f1 = vault.createFile("日记/2024-01-07.md", {});
		const app = vault.createApp();
		const lifecycle = new TaskLifecycleManager();
		lifecycle.startGeneration();
		const dispatched: string[] = [];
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
		});

		const throwingCache = {} as CachedMetadata;
		Object.defineProperty(throwingCache, "frontmatter", {
			enumerable: true,
			get() {
				throw new Error("event frontmatter getter boom");
			},
		});
		coordinator.handleCreate(f1);
		coordinator.handleMetadataChanged(f1, "", throwingCache);
		assert.equal(coordinator.pendingCount(), 1);
		assert.equal(clock.pendingTimers(), 1);

		coordinator.invalidatePending("user-cancelled");
		lifecycle.invalidateAndUnload();
		coordinator.reset();
		clock.advance(AUTO_FILL_MAX_ABSOLUTE_DEADLINE_MS + 1000);
		await tick();
		assert.deepEqual(dispatched, []);
		assert.equal(coordinator.pendingCount(), 0);
		assert.equal(clock.pendingTimers(), 0);
		assert.equal(lifecycle.activeTaskCount(), 0);
	}
});
