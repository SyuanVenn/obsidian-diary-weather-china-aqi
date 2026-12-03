import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal } from "obsidian";
import type { CachedMetadata } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p53-qa3/src/main";
import {
	planBatchFill,
	validateBatchCityResolution,
} from "/tmp/diary-p53-qa3/src/core/batchPlanner";
import { runBatchPlan } from "/tmp/diary-p53-qa3/src/core/batchRunner";
import { TaskLifecycleManager } from "/tmp/diary-p53-qa3/src/core/taskLifecycle";
import { BatchPreviewModal } from "/tmp/diary-p53-qa3/src/ui/batchPreviewModal";
import { BatchProgressModal } from "/tmp/diary-p53-qa3/src/ui/batchProgressModal";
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
import type { TestRequestResponse } from "/tmp/diary-p53-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p53-qa3/test/harness/syntheticVault";
import { SyntheticElement, createSyntheticElement } from "/tmp/diary-p53-qa3/test/stubs/obsidian";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("PROBE-G1: same-name city cache coordinate/timezone mutation via getter before fillNote read triggers unplanned network coordinates", async () => {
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
	const f1 = vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "上海" });
	const settings = testSettings({ diaryFolder: "日记" });
	const app = vault.createApp();
	let reads = 0;
	const origGetCache = app.metadataCache.getFileCache.bind(app.metadataCache);
	app.metadataCache.getFileCache = (file) => {
		reads++;
		// Read 1 (plan), 2 (runner validatePre), 3 (fillNote validatePreRequest) see original SHANGHAI;
		// Read 4 (fillNote line 277 frontmatter read) mutates live cached city coords & timezone!
		if (file === f1 && reads === 4) {
			settings.savedLocations["上海"] = {
				name: "上海",
				lat: 40.7128,
				lon: -74.006,
				timezone: "America/New_York",
			};
		}
		return origGetCache(file);
	};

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
	const res = await runBatchPlan(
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
			batchToken: token,
			delayMs: 0,
		},
	);
	token.dispose();

	console.log(`PROBE_G1 calls=${requests.calls.length} urls=${JSON.stringify(requests.calls)} conflict=${res.conflict} committed=${res.committedFiles}`);
	assert.equal(res.committedFiles, 0);
	assert.equal(requests.calls.length, 0, "must emit ZERO requests with mutated cache coordinates/timezone");
});

test("PROBE-G2: unknown city requires-lookup edited during geocodeCity await still fires weather/AQI requests before processFrontMatter", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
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

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-05.md", { 日期: "2024-01-05", 地点: "杭州" });
	const settings = testSettings({ diaryFolder: "日记" });
	const app = vault.createApp();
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
			cacheLocation: async (_name, loc) => loc,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken: token,
			delayMs: 0,
		},
	);

	await tick();
	assert.equal(requests.geoCalls().length, 1);

	// User deletes or edits note WHILE geocoding is in flight!
	vault.setFrontmatter(f1.path, { 日期: "2024-01-05", 地点: "杭州", 天气: "手写晴" });
	geoGate.resolve({
		json: {
			results: [{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Shanghai" }],
		},
	});
	const res = await runPromise;
	token.dispose();

	console.log(`PROBE_G2 geo=${requests.geoCalls().length} weather=${requests.weatherCalls().length} air=${requests.airCalls().length} conflict=${res.conflict} committed=${res.committedFiles}`);
	assert.equal(res.committedFiles, 0);
	assert.equal(requests.weatherCalls().length, 0, "must NOT fire weather request after note edited during geocode");
	assert.equal(requests.airCalls().length, 0, "must NOT fire air-quality request after note edited during geocode");
});

test("PROBE-G3: validateBatchCityResolution rejects conflicting identity overwrite on requires-lookup alias", () => {
	const resolvedMap = new Map<string, string>();
	const pre = {
		cityStatus: "requires-lookup" as const,
		locationName: "杭州",
		knownCityIdentityKey: null,
		knownCityTimezone: null,
	} as Parameters<typeof validateBatchCityResolution>[0];
	const rec1 = {
		provider: "open-meteo",
		providerId: 1,
		name: "杭州",
		lat: 30.27,
		lon: 120.15,
		timezone: "Asia/Shanghai",
	};
	const rec2 = {
		provider: "open-meteo",
		providerId: 2,
		name: "杭州",
		lat: 31.0,
		lon: 121.0,
		timezone: "Asia/Shanghai",
	};
	assert.equal(validateBatchCityResolution(pre, "杭州", rec1, resolvedMap), null);
	const err = validateBatchCityResolution(pre, "杭州", rec2, resolvedMap);
	assert.notEqual(err, null, "must reject overwriting already-resolved city identity for same alias");
});

test("PROBE-G4: UI XSS & privacy safety across BatchPreviewModal and BatchProgressModal", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async () => ({ status: 500, json: {} });

	const vault = new SyntheticVault();
	const xssName = "<script>alert(1)</script>";
	const f = vault.createFile(`日记/2024-01-01-${xssName}.md`, {
		日期: "2024-01-01",
		地点: "<img src=x onerror=alert(2)>",
	}, "TOP_SECRET_NOTE_BODY");
	// Use date-named file with xss city
	const fValid = vault.createFile("日记/2024-01-02.md", {
		地点: "<svg onload=alert(3)>",
	}, "TOP_SECRET_NOTE_BODY_2");
	void f;
	void fValid;

	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () =>
		testSettings({ diaryFolder: "日记", settingsSchemaVersion: 1, cityCacheVersion: 1 });
	(plugin as unknown as { saveData(): Promise<void> }).saveData = async () => {};
	await plugin.onload();

	const logs: string[] = [];
	const origWarn = console.warn;
	const origErr = console.error;
	console.warn = (...args: unknown[]) => logs.push(args.map(String).join(" "));
	console.error = (...args: unknown[]) => logs.push(args.map(String).join(" "));

	let pm: BatchPreviewModal | null = null;
	let prog: BatchProgressModal | null = null;
	const domMap = new WeakMap<Modal, SyntheticElement>();
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) {
		const el = createSyntheticElement();
		this.contentEl = el as unknown as HTMLElement;
		domMap.set(this, el);
		if (this instanceof BatchPreviewModal) pm = this;
		if (this instanceof BatchProgressModal) prog = this;
		origOpen.call(this);
	};

	try {
		await plugin.openBatchPreview();
		assert.ok(pm);
		const dom = domMap.get(pm as BatchPreviewModal)!;
		const allEls = dom.allElements();
		// No <script> or <img> elements created from untrusted text!
		assert.equal(allEls.some((e) => e.tagName === "script" || e.tagName === "img" || e.tagName === "svg"), false);
		const txt = dom.collectText();
		assert.ok(txt.includes("<svg onload=alert(3)>"));
		assert.equal(txt.includes("TOP_SECRET_NOTE_BODY"), false);
		assert.equal(txt.includes("https://"), false);
		assert.equal(/[0-9a-f]{64}/.test(txt), false);
		assert.equal(txt.includes(String(SHANGHAI.lat)), false);
		(pm as BatchPreviewModal).triggerConfirm();
		await new Promise<void>((r) => setTimeout(r, 20));
		for (const line of logs) {
			assert.equal(line.includes("TOP_SECRET_NOTE_BODY"), false);
			assert.equal(line.includes("https://"), false);
			assert.equal(line.includes(String(SHANGHAI.lat)), false);
		}
		(prog as BatchProgressModal | null)?.close();
	} finally {
		console.warn = origWarn;
		console.error = origErr;
		Modal.prototype.open = origOpen;
		plugin.onunload();
	}
});
