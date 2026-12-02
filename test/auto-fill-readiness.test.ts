import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { CachedMetadata, TFile } from "obsidian";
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
