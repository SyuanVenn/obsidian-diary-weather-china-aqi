import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import { autoUpdateWeatherNote, fillNote } from "../src/core/noteProcessor";
import type { FillDeps } from "../src/core/noteProcessor";
import { createTaskToken } from "../src/core/taskLifecycle";
import type { TaskToken } from "../src/core/taskLifecycle";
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

const TODAY = new Date(2024, 0, 10, 12, 0, 0);
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(options: {
	path?: string;
	frontmatter?: Record<string, unknown>;
	settings?: Partial<ReturnType<typeof testSettings>>;
	token?: TaskToken;
} = {}) {
	const clock = new FakeClock(TODAY);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const file = vault.createFile(
		options.path ?? "2024-01-10.md",
		options.frontmatter ?? { 日期: "2024-01-10", 地点: "上海" },
	);
	const settings = testSettings(options.settings);
	const deps: FillDeps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name, location) => location,
		getSettingsVersion: () => 1,
		token: options.token,
	};
	return { clock, requests, vault, file, settings, deps };
}

test("fillNote cancelled before start performs zero requests and zero writes", async () => {
	const token = createTaskToken("fill");
	token.cancel("pre-cancelled");
	const h = setup({ token });
	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "cancelled");
	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.calls.length, 0);
	assert.equal(h.vault.frontmatter(h.file.path)["天气"], undefined);
});

test("fillNote cancelled during geocode skips cacheLocation and weather/AQI without writing defaultCity", async () => {
	const token = createTaskToken("fill");
	const h = setup({
		frontmatter: { 日期: "2024-01-10" },
		settings: { defaultCity: "杭州", savedLocations: {} },
		token,
	});
	let cacheCalled = false;
	h.deps.cacheLocation = async (_n, loc) => {
		cacheCalled = true;
		return loc;
	};
	const geoGate = deferred<TestRequestResponse>();
	h.requests.handler = () => geoGate.promise;

	const pending = fillNote(h.deps, h.file, false);
	await tick();
	assert.equal(h.requests.geoCalls().length, 1);

	token.cancel("abort-geocode");
	const result = await pending;
	assert.equal(result.status, "cancelled");
	assert.deepEqual(result.updated, []);
	assert.equal(cacheCalled, false);
	assert.equal(h.requests.weatherCalls().length, 0);
	assert.equal(h.requests.airCalls().length, 0);
	assert.equal(h.vault.frontmatter(h.file.path)["地点"], undefined);

	geoGate.resolve({
		json: {
			results: [{ id: 1808926, name: "杭州", latitude: 30.29, longitude: 120.16, timezone: "Asia/Shanghai" }],
		},
	});
	await tick();
});

test("fillNote cancelled during fetchWeather never starts AQI and never writes defaultCity fallback", async () => {
	const token = createTaskToken("fill");
	const h = setup({
		frontmatter: { 日期: "2024-01-10" },
		settings: { defaultCity: "上海" },
		token,
	});
	const weatherGate = deferred<TestRequestResponse>();
	h.requests.handler = (url) => {
		if (url.includes("air-quality")) {
			return Promise.resolve({ json: airQualityResponse(startDateOf(url)) });
		}
		return weatherGate.promise;
	};

	const pending = fillNote(h.deps, h.file, false);
	await tick();
	assert.equal(h.requests.weatherCalls().length, 1);

	token.cancel("abort-weather");
	const result = await pending;
	assert.equal(result.status, "cancelled");
	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.airCalls().length, 0);
	assert.deepEqual(h.vault.frontmatter(h.file.path), { 日期: "2024-01-10" });

	weatherGate.resolve({ json: weatherResponse("2024-01-10") });
	await tick();
});

test("fillNote cancelled between weather and AQI skips AQI and writes nothing", async () => {
	const token = createTaskToken("fill");
	const h = setup({
		frontmatter: { 日期: "2024-01-10" },
		settings: { defaultCity: "上海" },
		token,
	});
	h.deps.now = () => {
		// Triggered right after fetchWeather succeeds, before AQI fetch starts.
		token.cancel("between-weather-and-aqi");
		return "2024-01-10T12:00:00.000Z";
	};
	h.requests.handler = async (url) =>
		url.includes("air-quality")
			? { json: airQualityResponse(startDateOf(url)) }
			: { json: weatherResponse(startDateOf(url)) };

	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "cancelled");
	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.weatherCalls().length, 1);
	assert.equal(h.requests.airCalls().length, 0);
	assert.deepEqual(h.vault.frontmatter(h.file.path), { 日期: "2024-01-10" });
});

test("fillNote cancelled during fetchAirQuality writes neither weather nor defaultCity", async () => {
	const token = createTaskToken("fill");
	const h = setup({
		frontmatter: { 日期: "2024-01-10" },
		settings: { defaultCity: "上海" },
		token,
	});
	const aqiGate = deferred<TestRequestResponse>();
	h.requests.handler = (url) => {
		if (url.includes("air-quality")) {
			return aqiGate.promise;
		}
		return Promise.resolve({ json: weatherResponse(startDateOf(url)) });
	};

	const pending = fillNote(h.deps, h.file, false);
	await tick();
	assert.equal(h.requests.weatherCalls().length, 1);
	assert.equal(h.requests.airCalls().length, 1);

	token.cancel("abort-aqi");
	const result = await pending;
	assert.equal(result.status, "cancelled");
	assert.deepEqual(result.updated, []);
	assert.deepEqual(h.vault.frontmatter(h.file.path), { 日期: "2024-01-10" });

	aqiGate.resolve({ json: airQualityResponse("2024-01-10") });
	await tick();
});

test("fillNote cancelled during provenance hash skips processFrontMatter and writes nothing", async () => {
	const token = createTaskToken("fill");
	const h = setup({
		settings: { provenanceEnabled: true },
		token,
	});
	const hashGate = deferred<string>();
	let txCalled = false;
	h.deps.app.fileManager.processFrontMatter = async () => {
		txCalled = true;
	};
	h.deps.hash = () => hashGate.promise;
	h.requests.handler = async (url) =>
		url.includes("air-quality")
			? { json: airQualityResponse(startDateOf(url)) }
			: { json: weatherResponse(startDateOf(url)) };

	const pending = fillNote(h.deps, h.file, false);
	for (let i = 0; i < 20 && h.requests.airCalls().length === 0; i++) {
		await tick();
	}
	await tick();

	token.cancel("abort-hash");
	hashGate.resolve("deadbeef".repeat(8));
	const result = await pending;
	assert.equal(result.status, "cancelled");
	assert.deepEqual(result.updated, []);
	assert.equal(txCalled, false);
});

test("fillNote cancelled before or inside processFrontMatter callback aborts before any mutation", async () => {
	// Case A: cancelled while processFrontMatter is queued before running callback
	const tokenA = createTaskToken("fill");
	const hA = setup({
		frontmatter: { 日期: "2024-01-10" },
		settings: { defaultCity: "上海", provenanceEnabled: true },
		token: tokenA,
	});
	hA.requests.handler = async (url) =>
		url.includes("air-quality")
			? { json: airQualityResponse(startDateOf(url)) }
			: { json: weatherResponse(startDateOf(url)) };

	const preTxGate = deferred<void>();
	const origProcessA = hA.vault.processFrontMatter.bind(hA.vault);
	let mutatedBeforeGuard = false;
	hA.deps.app.fileManager.processFrontMatter = async (file, mutate) => {
		await preTxGate.promise;
		return origProcessA(file, (fm) => {
			mutate(fm);
			mutatedBeforeGuard = true;
		});
	};

	const pendingA = fillNote(hA.deps, hA.file, false);
	for (let i = 0; i < 20 && hA.requests.airCalls().length === 0; i++) {
		await tick();
	}
	await tick();
	tokenA.cancel("before-callback");
	preTxGate.resolve();

	const resA = await pendingA;
	assert.equal(resA.status, "cancelled");
	assert.deepEqual(resA.updated, []);
	assert.equal(mutatedBeforeGuard, false);
	assert.deepEqual(hA.vault.frontmatter(hA.file.path), { 日期: "2024-01-10" });

	// Case B: cancelled inside processFrontMatter callback immediately before running mutate
	const tokenB = createTaskToken("fill");
	const hB = setup({
		frontmatter: { 日期: "2024-01-10", 地点: "上海" },
		token: tokenB,
	});
	hB.requests.handler = async (url) =>
		url.includes("air-quality")
			? { json: airQualityResponse(startDateOf(url)) }
			: { json: weatherResponse(startDateOf(url)) };
	const origProcessB = hB.vault.processFrontMatter.bind(hB.vault);
	hB.deps.app.fileManager.processFrontMatter = async (file, mutate) => {
		return origProcessB(file, (fm) => {
			tokenB.cancel("inside-callback-start");
			mutate(fm);
		});
	};
	const resB = await fillNote(hB.deps, hB.file, false);
	assert.equal(resB.status, "cancelled");
	assert.deepEqual(resB.updated, []);
	assert.deepEqual(hB.vault.frontmatter(hB.file.path), { 日期: "2024-01-10", 地点: "上海" });
});

test("cancellation AFTER actual processFrontMatter commit retains and reports actual written fields", async () => {
	const token = createTaskToken("fill");
	const h = setup({
		frontmatter: { 日期: "2024-01-10", 地点: "上海" },
		settings: { provenanceEnabled: true },
		token,
	});
	h.requests.handler = async (url) =>
		url.includes("air-quality")
			? { json: airQualityResponse(startDateOf(url)) }
			: { json: weatherResponse(startDateOf(url)) };

	const origProcess = h.vault.processFrontMatter.bind(h.vault);
	h.deps.app.fileManager.processFrontMatter = async (file, mutate) => {
		await origProcess(file, mutate);
		// Cancel right after transaction has actually committed on disk/vault.
		token.cancel("after-commit");
	};

	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "success");
	assert.deepEqual(result.updated.sort(), ["AQI", "天气"].sort());
	assert.equal(result.fields["天气"].outcome, "written");
	assert.equal(result.fields["AQI"].outcome, "written");
	assert.equal(h.vault.frontmatter(h.file.path)["天气"], "晴（1~10℃）");
	assert.equal(h.vault.frontmatter(h.file.path)["AQI"], "50（优）");
});

test("fillNote cancelled on RequestQueue cache hit does not return stale cached data", async () => {
	const h = setup();
	configureRequestQueue({ cacheTtlMs: 60_000, maxAttempts: 1, circuitFailureThreshold: 0 });
	h.requests.handler = async (url) =>
		url.includes("air-quality")
			? { json: airQualityResponse(startDateOf(url)) }
			: { json: weatherResponse(startDateOf(url)) };

	// Warm queue cache
	const warm = await fillNote(h.deps, h.file, false);
	assert.equal(warm.status, "success");

	// Second file with pre-cancelled token must cancel rather than consume cached responses
	const token = createTaskToken("force-fill");
	token.cancel("entry-cancelled");
	const file2 = h.vault.createFile("2024-01-10-b.md", {
		日期: "2024-01-10",
		地点: "上海",
	});
	const res = await fillNote({ ...h.deps, token }, file2, false);
	assert.equal(res.status, "cancelled");
	assert.deepEqual(res.updated, []);
	assert.equal(h.vault.frontmatter(file2.path)["天气"], undefined);
});

test("autoUpdateWeatherNote cancelled during fetch or failure never writes pending or overwrites weather", async () => {
	const DAY_MS = 86_400_000;
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 4, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) =>
		url.includes("air-quality")
			? { json: airQualityResponse(startDateOf(url)) }
			: { json: weatherResponse(startDateOf(url)) };

	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-09.md", { 日期: "2024-01-09", 地点: "上海" });
	const settings = testSettings({
		provenanceEnabled: true,
		autoUpdateWeatherArchive: true,
		savedLocations: { 上海: { ...SHANGHAI } },
	});
	const depsBase: FillDeps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_n, loc) => loc,
		getSettingsVersion: () => 1,
	};
	assert.equal((await fillNote(depsBase, file, false)).status, "success");
	// Advance to 2024-01-16 so 2024-01-09 is archive-eligible (T-7 <= T-6).
	clock.advance(7 * DAY_MS);
	const initialMeta = JSON.stringify(vault.frontmatter(file.path)["diary_weather_meta"]);

	// Scenario A: cancelled while archive fetch is in flight -> no pending written
	const tokenA = createTaskToken("archive-update");
	const gateA = deferred<TestRequestResponse>();
	requests.handler = () => gateA.promise;
	const pendingA = autoUpdateWeatherNote({ ...depsBase, token: tokenA }, file);
	for (let i = 0; i < 20 && requests.weatherCalls().length < 2; i++) {
		await tick();
	}
	tokenA.cancel("abort-archive-fetch");
	const resA = await pendingA;
	assert.equal(resA.status, "cancelled");
	assert.equal(resA.pendingRecorded, false);
	assert.equal(resA.metadataUpdated, false);
	assert.equal(JSON.stringify(vault.frontmatter(file.path)["diary_weather_meta"]), initialMeta);

	// Scenario B: cancelled concurrently with upstream 500 -> late error path must NOT write pending!
	const tokenB = createTaskToken("archive-update");
	const gateB = deferred<TestRequestResponse>();
	requests.handler = () => gateB.promise;
	const pendingB = autoUpdateWeatherNote({ ...depsBase, token: tokenB }, file);
	for (let i = 0; i < 20 && requests.weatherCalls().length < 3; i++) {
		await tick();
	}
	tokenB.cancel("abort-before-500");
	gateB.resolve({ status: 500, json: {} });
	const resB = await pendingB;
	assert.equal(resB.status, "cancelled");
	assert.equal(resB.pendingRecorded, false);
	assert.equal(JSON.stringify(vault.frontmatter(file.path)["diary_weather_meta"]), initialMeta);

	// Scenario C: cancelled inside processFrontMatter callback -> zero writes
	const tokenC = createTaskToken("archive-update");
	requests.handler = async (url) => ({ json: weatherResponse(startDateOf(url), { tmax: 99 }) });
	const origProcess = vault.processFrontMatter.bind(vault);
	const appC = vault.createApp(file);
	(appC.fileManager as unknown as {
		processFrontMatter: (f: TFile, m: (fm: Record<string, unknown>) => void) => Promise<void>;
	}).processFrontMatter = async (target, mutate) =>
		origProcess(target, (fm) => {
			tokenC.cancel("inside-archive-callback");
			mutate(fm);
		});
	const resC = await autoUpdateWeatherNote({ ...depsBase, app: appC, token: tokenC }, file);
	assert.equal(resC.status, "cancelled");
	assert.equal(vault.frontmatter(file.path)["天气"], "晴（1~10℃）");
	assert.equal(JSON.stringify(vault.frontmatter(file.path)["diary_weather_meta"]), initialMeta);

	gateA.resolve({ json: weatherResponse("2024-01-09", { tmax: 20 }) });
	await tick();
});
