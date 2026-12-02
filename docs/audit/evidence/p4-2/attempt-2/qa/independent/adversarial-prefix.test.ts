/**
 * Independent adversarial probes for P4.2 structural validity.
 *
 * These encode the contract expectation: a writer/schemaVersion-valid
 * namespace whose known record fields are malformed must be classified as
 * invalid/damaged and must not be silently treated as plugin-owned. A failing
 * test here is evidence of a candidate defect; no implementation is modified.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import {
	autoUpdateWeatherNote,
	fillNote,
} from "/tmp/diary-p42-worker/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p42-worker/src/core/noteProcessor";
import {
	readProvenance,
} from "/tmp/diary-p42-worker/src/core/provenance";
import { sha256HexPure } from "/tmp/diary-p42-worker/src/core/provenanceHash";
import type { FieldProvenance } from "/tmp/diary-p42-worker/src/types";
import type { PluginSettings } from "/tmp/diary-p42-worker/src/settings";
import { FakeClock, installWindow } from "/tmp/diary-p42-worker/test/harness/clock";
import {
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p42-worker/test/harness/fixtures";
import type { TestRequestHandler } from "/tmp/diary-p42-worker/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p42-worker/test/harness/syntheticVault";

const DAY_MS = 86_400_000;
const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DATE = "2024-01-01";

interface Harness {
	clock: FakeClock;
	requests: TestRequests;
	vault: SyntheticVault;
	file: TFile;
	path: string;
	settings: PluginSettings;
	version: { value: number };
	deps: FillDeps;
}

function startDateOf(url: string): string {
	return new URL(url).searchParams.get("start_date") ?? "";
}

function defaultRespond(): TestRequestHandler {
	return async (url) => {
		const date = startDateOf(url);
		return {
			json: url.includes("air-quality")
				? airQualityResponse(date)
				: weatherResponse(date),
		};
	};
}

function setup(frontmatter: Record<string, unknown>): Harness {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const path = `${DATE}.md`;
	const file = vault.createFile(path, frontmatter, "正文");
	const settings = testSettings({
		provenanceEnabled: true,
		autoUpdateWeatherArchive: true,
	});
	const version = { value: 1 };
	const deps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => version.value,
	} as unknown as FillDeps;
	requests.handler = defaultRespond();
	return { clock, requests, vault, file, path, settings, version, deps };
}

function sampleRecord(): FieldProvenance {
	const value = "晴（1~10℃）";
	return {
		fieldKey: "天气",
		value,
		valueSha256: sha256HexPure(value),
		date: DATE,
		location: {
			alias: "上海",
			resolvedFrom: "note",
			name: "上海",
			provider: "legacy-cache",
			providerId: 0,
			timezone: "Asia/Shanghai",
			identity: "a".repeat(64),
		},
		source: {
			provider: "open-meteo",
			endpoint: "forecast",
			dataset: "weather",
			model: null,
			sampleType: "daily-model",
			measurement: "model",
		},
		standard: null,
		fetchedAt: "2024-01-02T04:00:00.000Z",
		state: "provisional",
		stateBasis: "endpoint+plugin-policy",
		coverage: {
			kind: "weather-daily",
			expectedDays: 1,
			validDays: 1,
			fields: [
				"weather_code",
				"temperature_2m_max",
				"temperature_2m_min",
			],
		},
		templateSha256: "b".repeat(64),
		provenanceOrigin: "observed",
	};
}

function namespace(record: FieldProvenance): Record<string, unknown> {
	return {
		schemaVersion: 1,
		writer: "diary-weather-china-aqi",
		weather: record,
	};
}

function mergeRecord(
	base: FieldProvenance,
	patch: Record<string, unknown>,
): FieldProvenance {
	return { ...base, ...patch } as FieldProvenance;
}

test("a required fetchedAt value that is not a timestamp is not a valid record", () => {
	const record = mergeRecord(sampleRecord(), { fetchedAt: "not-a-timestamp" });
	const read = readProvenance({ diary_weather_meta: namespace(record) }, "diary_weather_meta");
	assert.equal(read.kind, "invalid");
});

test("an optional valueSha256 of the wrong type is not a valid record", () => {
	const record = mergeRecord(sampleRecord(), { valueSha256: 123 });
	const read = readProvenance({ diary_weather_meta: namespace(record) }, "diary_weather_meta");
	assert.equal(read.kind, "invalid");
});

test("malformed known optional structures (pending/previous/adopted markers) are not valid", () => {
	const patches: Array<Record<string, unknown>> = [
		{ pending: "not-an-object" },
		{ previous: 7 },
		{
			provenanceOrigin: "adopted-match",
			adoptedAt: 123,
			matchedAgainst: "not-an-object",
		},
		{
			provenanceOrigin: "adopted-match",
			adoptedAt: "2024-01-02T04:00:00.000Z",
			matchedAgainst: {
				endpoint: "forecast",
				fetchedAt: "not-a-timestamp",
				date: DATE,
				identity: "a".repeat(64),
				value: "晴（1~10℃）",
			},
		},
	];
	const observed = patches.map(
		(patch) =>
			readProvenance(
				{ diary_weather_meta: namespace(mergeRecord(sampleRecord(), patch)) },
				"diary_weather_meta",
			).kind,
	);
	assert.deepEqual(
		observed,
		patches.map(() => "invalid"),
		JSON.stringify(patches),
	);
});

test("incoherent source/coverage/standard on a weather record is not valid", () => {
	const patches: Array<Record<string, unknown>> = [
		{ standard: "not-an-aqi-standard" },
		{
			source: {
				provider: "open-meteo",
				endpoint: "forecast",
				dataset: "cams",
				model: null,
				sampleType: "instantaneous-model",
				measurement: "model",
			},
		},
		{
			coverage: {
				kind: "aqi-daily",
				expectedHours: 24,
				o3ValidWindows: 17,
				o3ExpectedWindows: 17,
				missing: [],
				perPollutant: {},
			},
		},
		{
			coverage: {
				kind: "weather-daily",
				expectedDays: 1,
				validDays: 1,
				fields: "not-an-array",
			},
		},
	];
	const observed = patches.map(
		(patch) =>
			readProvenance(
				{ diary_weather_meta: namespace(mergeRecord(sampleRecord(), patch)) },
				"diary_weather_meta",
			).kind,
	);
	assert.deepEqual(
		observed,
		patches.map(() => "invalid"),
		JSON.stringify(patches),
	);
});

test("normal fill / force does not silently rewrite a damaged plain-object record", async () => {
	const observed: Array<{
		force: boolean;
		status: string;
		updated: string[];
		unchanged: boolean;
	}> = [];
	for (const force of [false, true]) {
		const damaged = mergeRecord(sampleRecord(), {
			fetchedAt: "not-a-timestamp",
		});
		const h = setup({
			日期: DATE,
			地点: "上海",
			diary_weather_meta: namespace(damaged),
		});
		const before = structuredClone(h.vault.frontmatter(h.path));
		const result = await fillNote(h.deps, h.file, force);
		observed.push({
			force,
			status: result.status,
			updated: result.updated,
			unchanged:
				JSON.stringify(h.vault.frontmatter(h.path)) ===
				JSON.stringify(before),
		});
	}
	assert.deepEqual(
		observed,
		[
			{ force: false, status: "conflict", updated: [], unchanged: true },
			{ force: true, status: "conflict", updated: [], unchanged: true },
		],
	);
});

test("auto-update does not overwrite a weather record with a CAMS/incoherent source", async () => {
	const h = setup({
		日期: DATE,
		地点: "上海",
	});
	await fillNote(h.deps, h.file, false);
	h.clock.advance(6 * DAY_MS);
	const fm = h.vault.frontmatter(h.path);
	const meta = fm["diary_weather_meta"] as Record<string, unknown>;
	(meta.weather as Record<string, unknown>).source = {
		provider: "open-meteo",
		endpoint: "forecast",
		dataset: "cams",
		model: null,
		sampleType: "instantaneous-model",
		measurement: "model",
	};
	h.vault.setFrontmatter(h.path, fm);
	const valueBefore = h.vault.frontmatter(h.path)["天气"];
	const calls = h.requests.weatherCalls().length;

	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.notEqual(result.status, "updated");
	assert.deepEqual(result.updated, []);
	assert.equal(h.vault.frontmatter(h.path)["天气"], valueBefore);
	assert.equal(h.requests.weatherCalls().length, calls);
});

test("auto-update does not overwrite a damaged matching record", async () => {
	const h = setup({
		日期: DATE,
		地点: "上海",
	});
	await fillNote(h.deps, h.file, false);
	h.clock.advance(6 * DAY_MS);
	const fm = h.vault.frontmatter(h.path);
	const meta = fm["diary_weather_meta"] as Record<string, unknown>;
	(meta.weather as Record<string, unknown>).fetchedAt = "not-a-timestamp";
	h.vault.setFrontmatter(h.path, fm);
	const valueBefore = h.vault.frontmatter(h.path)["天气"];
	const calls = h.requests.weatherCalls().length;

	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.notEqual(result.status, "updated");
	assert.deepEqual(result.updated, []);
	assert.equal(h.vault.frontmatter(h.path)["天气"], valueBefore);
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(
		(h.vault.frontmatter(h.path)["diary_weather_meta"] as Record<string, unknown>)
			.weather,
		meta.weather,
	);
});
