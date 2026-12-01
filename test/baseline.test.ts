import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import { fillNote } from "../src/core/noteProcessor";
import type { FillDeps } from "../src/core/noteProcessor";
import type { PluginSettings } from "../src/settings";
import type { PollutantKey } from "../src/types";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
	SHANGHAI_API_LOCATION,
} from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

interface Harness {
	clock: FakeClock;
	requests: TestRequests;
	vault: SyntheticVault;
	file: TFile;
	settings: PluginSettings;
	deps: {
		app: App;
		settings: PluginSettings;
		cacheLocation: FillDeps["cacheLocation"];
		getSettingsVersion: () => number;
	};
}

interface SetupOptions {
	path?: string;
	frontmatter?: Record<string, unknown>;
	settings?: Partial<PluginSettings>;
}

const TODAY = new Date(2024, 0, 2, 12, 0, 0);

function setup(options: SetupOptions = {}): Harness {
	const clock = new FakeClock(TODAY);
	installWindow(clock);

	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const path = options.path ?? "2024-01-01.md";
	const file = vault.createFile(path, options.frontmatter ?? {});
	const settings = testSettings(options.settings);
	const deps: Harness["deps"] = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name, location) => location,
		getSettingsVersion: () => 1,
	};

	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		return { json: weatherResponse(date) };
	};

	return { clock, requests, vault, file, settings, deps };
}

test("default mode preserves existing weather/AQI and sends no requests", async () => {
	const h = setup({
		frontmatter: {
			日期: "2024-01-01",
			地点: "上海",
			天气: "旧天气",
			AQI: "旧 AQI",
		},
	});

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated, []);
	assert.deepEqual(result.notices, []);
	assert.equal(h.requests.calls.length, 0);
	assert.equal(h.vault.frontmatter("2024-01-01.md")["天气"], "旧天气");
	assert.equal(h.vault.frontmatter("2024-01-01.md")["AQI"], "旧 AQI");
});

test("default mode fills only the missing field", async () => {
	const h = setup({
		frontmatter: {
			日期: "2024-01-01",
			地点: "上海",
			天气: "旧天气",
		},
	});

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated, ["AQI"]);
	assert.equal(h.requests.weatherCalls().length, 0);
	assert.equal(h.requests.airCalls().length, 1);

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["天气"], "旧天气");
	assert.equal(fm["AQI"], "50（优）");
});

test("force refresh overwrites weather/AQI and preserves location", async () => {
	const h = setup({
		frontmatter: {
			日期: "2024-01-01",
			地点: "上海",
			天气: "旧天气",
			AQI: "1（优）",
		},
	});

	const result = await fillNote(h.deps, h.file, true);

	assert.deepEqual(result.updated.sort(), ["AQI", "天气"].sort());
	assert.equal(h.requests.weatherCalls().length, 1);
	assert.equal(h.requests.airCalls().length, 1);

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["地点"], "上海");
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], "50（优）");
});

test("weather failure degrades independently and still writes AQI", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-01-01", 地点: "上海" },
	});

	const weather = deferred<{ json: unknown }>();
	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(startDateOf(url)) };
		}
		return weather.promise;
	};

	const pending = fillNote(h.deps, h.file, false);
	// Let fillNote resolve the cached city before it issues the weather call.
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal(h.requests.weatherCalls().length, 1);

	weather.reject(
		Object.assign(new Error("mock weather down"), {
			status: 500,
			json: { reason: "boom" },
		}),
	);
	const result = await pending;

	assert.deepEqual(result.updated, ["AQI"]);
	assert.equal(result.notices.length, 1);
	assert.match(result.notices[0], /天气获取失败.*HTTP 500/);
	assert.doesNotMatch(result.notices[0], /boom/);

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["天气"], undefined);
	assert.equal(fm["AQI"], "50（优）");
	assert.equal(h.clock.pendingTimers(), 0);
});

test("AQI failure degrades independently and still writes weather", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-01-01", 地点: "上海" },
	});

	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) {
			throw Object.assign(new Error("mock aqi down"), {
				status: 429,
				json: { reason: "limited" },
			});
		}
		return { json: weatherResponse(startDateOf(url)) };
	};

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated, ["天气"]);
	assert.equal(result.notices.length, 1);
	assert.match(result.notices[0], /AQI 获取失败.*HTTP 429/);

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], undefined);
});

test("both upstream failures write nothing and report both notices", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-01-01", 地点: "上海" },
	});

	h.requests.handler = async () => {
		throw Object.assign(new Error("mock down"), { status: 500 });
	};

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated, []);
	assert.equal(result.notices.length, 2);

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["天气"], undefined);
	assert.equal(fm["AQI"], undefined);
});

test("custom templates render weather and AQI placeholders", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-01-01", 地点: "上海" },
		settings: {
			weatherTemplate: "{{condition}}|{{tmin}}|{{tmax}}",
			aqiTemplate: "{{aqi}}|{{category}}|{{primary}}",
		},
	});

	h.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date, 100) };
		}
		return { json: weatherResponse(date, { code: 2 }) };
	};

	const result = await fillNote(h.deps, h.file, false);
	assert.deepEqual(result.updated.sort(), ["AQI", "天气"].sort());

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["天气"], "多云|1|10");
	// HJ 633-2012 IAQI 131.25 is rounded up to 132.
	assert.equal(fm["AQI"], "132|轻度污染|PM2.5");
});

test("filename date and default city are used, and location is completed", async () => {
	const h = setup({
		path: "2024-01-03.md",
		frontmatter: { 天气: null, AQI: null },
		settings: { defaultCity: "上海" },
	});

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated.sort(), ["AQI", "地点", "天气"].sort());
	assert.equal(h.requests.geoCalls().length, 0);

	const fm = h.vault.frontmatter("2024-01-03.md");
	assert.equal(fm["地点"], "上海");
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], "50（优）");
});

test("dates beyond both forecast windows produce no data requests or writes", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-02-01", 地点: "上海" },
	});

	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "failed");
	assert.deepEqual(result.updated, []);
	assert.ok(result.notices.some((notice) => notice.includes("超出天气预报日期范围")));
	assert.ok(result.notices.some((notice) => notice.includes("超出空气质量日期范围")));
	assert.equal(h.requests.calls.length, 0);
});

test("a date beyond every gateway is rejected before geocoding an uncached city", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-02-01", 地点: "未知城市" },
	});

	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "failed");
	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.calls.length, 0);
	assert.equal(h.vault.frontmatter("2024-01-01.md")["地点"], "未知城市");
});

test("a date beyond every gateway does not complete a cached default location", async () => {
	const h = setup({
		path: "2024-02-01.md",
		frontmatter: { 日期: "2024-02-01" },
		settings: { defaultCity: "上海" },
	});

	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "failed");
	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.calls.length, 0);
	const fm = h.vault.frontmatter("2024-02-01.md");
	assert.equal(fm["地点"], undefined);
	assert.equal(fm["天气"], undefined);
	assert.equal(fm["AQI"], undefined);
});

test("a date exclusive to the weather forecast still fills weather", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-01-10", 地点: "上海" },
	});

	const result = await fillNote(h.deps, h.file, false);
	assert.equal(result.status, "partial");
	assert.deepEqual(result.updated, ["天气"]);
	assert.equal(h.requests.weatherCalls().length, 1);
	assert.equal(h.requests.airCalls().length, 0);
});

test("an unparseable date aborts without requests", async () => {
	const h = setup({
		path: "not-a-date.md",
		frontmatter: { 地点: "上海" },
	});

	await assert.rejects(
		() => fillNote(h.deps, h.file, false),
		/无法解析日期/,
	);
	assert.equal(h.requests.calls.length, 0);
});

function airQualityWith(
	dateISO: string,
	overrides: Partial<Record<PollutantKey, ReadonlyArray<number | null>>>,
): unknown {
	const times = Array.from(
		{ length: 24 },
		(_, hour) => `${dateISO}T${String(hour).padStart(2, "0")}:00`,
	);
	const zeros = times.map(() => 0);
	return {
		...SHANGHAI_API_LOCATION,
		hourly: {
			time: times,
			pm2_5: zeros,
			pm10: zeros,
			sulphur_dioxide: zeros,
			nitrogen_dioxide: zeros,
			carbon_monoxide: zeros,
			ozone: zeros,
			...overrides,
		},
		hourly_units: {
			time: "iso8601",
			pm2_5: "µg/m³",
			pm10: "µg/m³",
			sulphur_dioxide: "µg/m³",
			nitrogen_dioxide: "µg/m³",
			carbon_monoxide: "mg/m³",
			ozone: "µg/m³",
		},
	};
}

test("AQI NA does not write the AQI field but weather is still written", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-01-01", 地点: "上海" },
	});

	const pm25 = Array.from({ length: 24 }, (_, hour) =>
		hour < 19 ? 60 : null,
	);
	h.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityWith(date, { pm2_5: pm25 }) };
		}
		return { json: weatherResponse(date) };
	};

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated, ["天气"]);
	assert.ok(result.notices.some((notice) => notice.includes("AQI 不可用")));

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], undefined);
});

test("partial AQI is written with a missing-field notice", async () => {
	const h = setup({
		frontmatter: { 日期: "2024-01-01", 地点: "上海" },
	});

	const pm25 = Array.from({ length: 24 }, (_, hour) =>
		hour < 19 ? 60 : null,
	);
	const pm10 = Array.from({ length: 24 }, () => 250);
	h.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityWith(date, { pm2_5: pm25, pm10 }) };
		}
		return { json: weatherResponse(date) };
	};

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated.sort(), ["AQI", "天气"].sort());
	assert.ok(
		result.notices.some((notice) => notice.includes("AQI 为部分结果")),
	);

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["AQI"], "150（轻度污染）");
});

test("present non-string values are treated as user data and preserved", async () => {
	const h = setup({
		frontmatter: {
			日期: "2024-01-01",
			地点: "上海",
			天气: 0,
			AQI: false,
		},
	});

	const result = await fillNote(h.deps, h.file, false);

	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.calls.length, 0);

	const fm = h.vault.frontmatter("2024-01-01.md");
	assert.equal(fm["天气"], 0);
	assert.equal(fm["AQI"], false);
});
