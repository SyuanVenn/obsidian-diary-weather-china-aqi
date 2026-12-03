import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import {
	adoptLegacyFields,
	previewLegacyAdoption,
	previewProvenanceRemoval,
	previewProvenanceRollback,
	removeProvenanceFields,
	rollbackProvenanceFields,
} from "../src/core/provenanceActions";
import type { ProvenanceActionDeps } from "../src/core/provenanceActions";
import {
	isFieldProvenance,
	provenanceOriginIsTrusted,
} from "../src/core/provenance";
import { fillNote, autoUpdateWeatherNote } from "../src/core/noteProcessor";
import type { PluginSettings } from "../src/settings";
import type { FieldProvenance, ProvenanceNamespace } from "../src/types";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DATE = "2024-01-01";
const META = "diary_weather_meta";
const WEATHER = "晴（1~10℃）";
const AQI = "50（优）";
const DAY_MS = 86_400_000;

interface Harness {
	app: App;
	file: TFile;
	vault: SyntheticVault;
	requests: TestRequests;
	clock: FakeClock;
	settings: PluginSettings;
	deps: ProvenanceActionDeps;
}

function archiveAwareHandler(url: string) {
	const date = new URL(url).searchParams.get("start_date") ?? "";
	if (url.includes("air-quality")) {
		return { json: airQualityResponse(date) };
	}
	if (url.includes("archive-api")) {
		return { json: weatherResponse(date, { tmax: 5, tmin: 1.2 }) };
	}
	return { json: weatherResponse(date) };
}

function createHarness(
	frontmatter: Record<string, unknown>,
	overrides: Partial<PluginSettings> = {},
): Harness {
	const clock = new FakeClock(CLOCK);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => archiveAwareHandler(url);
	const vault = new SyntheticVault();
	const file = vault.createFile(`${DATE}.md`, frontmatter);
	const app = vault.createApp(file);
	const settings = testSettings({
		provenanceEnabled: true,
		autoUpdateWeatherArchive: false,
		...overrides,
	});
	const deps: ProvenanceActionDeps = {
		app,
		settings,
		getSettingsVersion: () => 1,
		now: () => new Date(clock.now()).toISOString(),
	};
	return { app, file, vault, requests, clock, settings, deps };
}

function namespaceOf(fm: Record<string, unknown>): Record<string, unknown> {
	return (fm[META] ?? {}) as Record<string, unknown>;
}

function weatherOf(fm: Record<string, unknown>): FieldProvenance {
	return namespaceOf(fm).weather as FieldProvenance;
}

function aqiOf(fm: Record<string, unknown>): FieldProvenance {
	return namespaceOf(fm).aqi as FieldProvenance;
}

/* -------------------------------------------------------------------------- */
/* Explicit legacy adoption                                                   */
/* -------------------------------------------------------------------------- */

test("adoption preview is read-only and exact-match adoption writes adopted-match", async () => {
	const h = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER, AQI });
	const before = structuredClone(h.vault.frontmatter(h.file.path));
	const preview = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	assert.deepEqual(h.vault.frontmatter(h.file.path), before, "preview writes nothing");
	assert.equal(preview.preview.fields.length, 2);
	assert.ok(preview.preview.fields.every((field) => field.eligible));

	const result = await adoptLegacyFields(h.deps, h.file, preview.preview, {
		weather: true,
		aqi: true,
	});
	assert.equal(result.status, "adopted");
	assert.deepEqual(result.written, ["天气", "AQI"]);
	assert.ok(result.notices.some((notice) => notice.includes("原始作者")));

	const fm = h.vault.frontmatter(h.file.path);
	assert.equal(fm.天气, WEATHER, "user field is not rewritten");
	assert.equal(fm.AQI, AQI);
	assert.equal(fm.地点, "上海");
	assert.equal(fm.日期, DATE);

	for (const record of [weatherOf(fm), aqiOf(fm)]) {
		assert.equal(record.provenanceOrigin, "adopted-match");
		assert.ok(record.adoptedAt);
		assert.equal(isFieldProvenance(record), true);
		assert.equal(provenanceOriginIsTrusted(record), true);
		const match = record.matchedAgainst;
		assert.ok(match);
		assert.equal(match.value, record.value);
		assert.equal(match.date, record.date);
		assert.equal(match.identity, record.location.identity);
		assert.equal(match.endpoint, record.source.endpoint);
		assert.equal(match.fetchedAt, record.fetchedAt);
	}
});

test("non-matching and whitespace-only values are never adopted", async () => {
	const h = createHarness({
		日期: DATE,
		地点: "上海",
		天气: " 晴（1~10℃） ",
		AQI: "999（严重污染）",
	});
	const preview = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(preview.status, "skipped");
	assert.equal(h.vault.frontmatter(h.file.path)[META], undefined);

	const partial = createHarness({
		日期: DATE,
		地点: "上海",
		天气: "晴（9~9℃）",
		AQI,
	});
	const partialPreview = await previewLegacyAdoption(
		partial.deps,
		partial.file,
	);
	assert.equal(partialPreview.status, "ready");
	if (partialPreview.status !== "ready") {
		return;
	}
	assert.equal(
		partialPreview.preview.fields.find((f) => f.field === "weather")?.eligible,
		false,
	);

	const noneSelected = await adoptLegacyFields(
		partial.deps,
		partial.file,
		partialPreview.preview,
		{ weather: true },
	);
	assert.equal(noneSelected.status, "cancelled");
	assert.deepEqual(noneSelected.written, []);
	assert.equal(partial.vault.frontmatter(partial.file.path)[META], undefined);

	const onlyAqi = await adoptLegacyFields(
		partial.deps,
		partial.file,
		partialPreview.preview,
		{ weather: true, aqi: true },
	);
	assert.equal(onlyAqi.status, "adopted");
	assert.deepEqual(onlyAqi.written, ["AQI"]);
	const fm = partial.vault.frontmatter(partial.file.path);
	assert.equal(fm.天气, "晴（9~9℃）", "non-matching user value is untouched");
	assert.equal(fm.天气 !== undefined, true);
	assert.equal(weatherOf(fm), undefined);
	assert.equal(aqiOf(fm).value, AQI);
});

test("adoption refuses default-city, cache-miss and non-text-only notes without requests", async () => {
	const blank = createHarness({ 日期: DATE }, { defaultCity: "上海" });
	const blankPreview = await previewLegacyAdoption(blank.deps, blank.file);
	assert.equal(blankPreview.status, "refused");
	assert.equal(blank.requests.calls.length, 0);

	const miss = createHarness({
		日期: DATE,
		地点: "不存在的城市",
		天气: WEATHER,
	});
	const missPreview = await previewLegacyAdoption(miss.deps, miss.file);
	assert.equal(missPreview.status, "refused");
	assert.equal(miss.requests.geoCalls().length, 0);
	assert.equal(miss.requests.calls.length, 0);

	const numeric = createHarness({
		日期: DATE,
		地点: "上海",
		天气: 123,
	});
	const numericPreview = await previewLegacyAdoption(
		numeric.deps,
		numeric.file,
	);
	assert.equal(numericPreview.status, "skipped");
	assert.equal(numeric.requests.calls.length, 0);
});

test("a user edit between preview and confirm is a conflict with zero writes", async () => {
	const h = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER, AQI });
	const preview = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	const fm = h.vault.frontmatter(h.file.path);
	h.vault.setFrontmatter(h.file.path, { ...fm, 天气: "用户中途改了" });
	const raced = structuredClone(h.vault.frontmatter(h.file.path));

	const result = await adoptLegacyFields(h.deps, h.file, preview.preview, {
		weather: true,
		aqi: true,
	});
	assert.equal(result.status, "conflict");
	assert.deepEqual(result.written, []);
	assert.deepEqual(h.vault.frontmatter(h.file.path), raced);
	assert.equal(h.vault.frontmatter(h.file.path)[META], undefined);
});

test("a namespace change between preview and confirm is a conflict", async () => {
	const h = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER });
	const preview = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	h.vault.setFrontmatter(h.file.path, {
		...h.vault.frontmatter(h.file.path),
		[META]: {
			schemaVersion: 1,
			writer: "diary-weather-china-aqi",
			unknown: { otherDevice: true },
		},
	});
	const raced = structuredClone(h.vault.frontmatter(h.file.path));
	const result = await adoptLegacyFields(h.deps, h.file, preview.preview, {
		weather: true,
	});
	assert.equal(result.status, "conflict");
	assert.deepEqual(h.vault.frontmatter(h.file.path), raced);
});

test("foreign, damaged and newer namespaces refuse adoption", async () => {
	for (const namespace of [
		{ schemaVersion: 1, writer: "someone-else" },
		{ schemaVersion: 1, writer: "diary-weather-china-aqi", weather: {} },
		{ schemaVersion: 2, writer: "diary-weather-china-aqi" },
	]) {
		const h = createHarness({
			日期: DATE,
			地点: "上海",
			天气: WEATHER,
			[META]: namespace,
		});
		const preview = await previewLegacyAdoption(h.deps, h.file);
		assert.equal(preview.status, "refused", JSON.stringify(namespace));
		assert.equal(h.requests.calls.length, 0);
		assert.deepEqual(h.vault.frontmatter(h.file.path)[META], namespace);
	}
});

test("a throwing processFrontMatter leaves the note unchanged and reports failure", async () => {
	const h = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER });
	const preview = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	const before = structuredClone(h.vault.frontmatter(h.file.path));
	h.app.fileManager.processFrontMatter = async () => {
		throw new Error("mock transaction failure");
	};
	const result = await adoptLegacyFields(h.deps, h.file, preview.preview, {
		weather: true,
	});
	assert.equal(result.status, "failed");
	assert.deepEqual(h.vault.frontmatter(h.file.path), before);
});

test("adopting one field preserves an existing valid record and unknown keys", async () => {
	const h = createHarness({ 日期: DATE, 地点: "上海", AQI });
	// First adopt the AQI-only legacy field.
	const first = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(first.status, "ready");
	if (first.status !== "ready") {
		return;
	}
	const firstResult = await adoptLegacyFields(h.deps, h.file, first.preview, {
		aqi: true,
	});
	assert.equal(firstResult.status, "adopted");
	assert.deepEqual(firstResult.written, ["AQI"]);
	const adoptedAqi = structuredClone(aqiOf(h.vault.frontmatter(h.file.path)));

	// Add a legacy weather field and an unknown namespace key, then adopt weather.
	const fm = h.vault.frontmatter(h.file.path);
	h.vault.setFrontmatter(h.file.path, {
		...fm,
		天气: WEATHER,
		[META]: {
			...namespaceOf(fm),
			unknownTop: { keep: true },
		},
	});
	const unknownBefore = structuredClone(
		h.vault.frontmatter(h.file.path)[META],
	);
	const preview = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	const result = await adoptLegacyFields(h.deps, h.file, preview.preview, {
		weather: true,
	});
	assert.equal(result.status, "adopted");
	assert.deepEqual(result.written, ["天气"]);
	const after = h.vault.frontmatter(h.file.path);
	assert.deepEqual(aqiOf(after), adoptedAqi, "other record preserved");
	assert.deepEqual(
		(namespaceOf(after) as { unknownTop?: unknown }).unknownTop,
		{ keep: true },
	);
	assert.equal(
		(namespaceOf(after) as unknown as Record<string, unknown>).unknownTop !==
			undefined,
		true,
	);
	assert.equal((unknownBefore as Record<string, unknown>).unknownTop !== undefined, true);
});

test("a file rename or settings version change after preview is a conflict", async () => {
	const renamed = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER });
	const preview = await previewLegacyAdoption(renamed.deps, renamed.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	renamed.vault.renameFile(renamed.file.path, "2024-01-03.md");
	const renameResult = await adoptLegacyFields(
		renamed.deps,
		renamed.file,
		preview.preview,
		{ weather: true },
	);
	assert.equal(renameResult.status, "conflict");
	assert.equal(
		renamed.vault.frontmatter("2024-01-03.md")[META],
		undefined,
	);

	const versioned = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER });
	const versionPreview = await previewLegacyAdoption(
		versioned.deps,
		versioned.file,
	);
	assert.equal(versionPreview.status, "ready");
	if (versionPreview.status !== "ready") {
		return;
	}
	const versionResult = await adoptLegacyFields(
		{ ...versioned.deps, getSettingsVersion: () => 2 },
		versioned.file,
		versionPreview.preview,
		{ weather: true },
	);
	assert.equal(versionResult.status, "conflict");
	assert.equal(
		versioned.vault.frontmatter(versioned.file.path)[META],
		undefined,
	);
});

/* -------------------------------------------------------------------------- */
/* Guarded rollback                                                           */
/* -------------------------------------------------------------------------- */

async function seedArchivedWeather(
	overrides: Partial<PluginSettings> = {},
): Promise<Harness> {
	const h = createHarness({ 日期: DATE, 地点: "上海" }, overrides);
	const deps = {
		app: h.app,
		settings: h.settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => 1,
	};
	assert.equal(
		(await fillNote(deps as never, h.file, false)).status,
		"success",
	);
	h.clock.advance(6 * DAY_MS);
	assert.equal(
		(await autoUpdateWeatherNote(deps as never, h.file)).status,
		"updated",
	);
	return h;
}

test("rollback restores one-layer previous, suppresses auto update and keeps values guarded", async () => {
	const h = await seedArchivedWeather({ autoUpdateWeatherArchive: true });
	const seeded = h.vault.frontmatter(h.file.path);
	h.vault.setFrontmatter(h.file.path, {
		...seeded,
		[META]: { ...namespaceOf(seeded), unknownTop: { keep: true } },
	});
	const before = h.vault.frontmatter(h.file.path);
	assert.equal(before.天气, "晴（1~5℃）");
	assert.equal(weatherOf(before).previous?.value, WEATHER);

	const preview = previewProvenanceRollback(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	const field = preview.preview.fields.find((f) => f.field === "weather");
	assert.ok(field);
	assert.equal(field.previousValue, WEATHER);

	const result = await rollbackProvenanceFields(
		h.deps,
		h.file,
		preview.preview,
		{ weather: true },
	);
	assert.equal(result.status, "applied");
	const fm = h.vault.frontmatter(h.file.path);
	assert.equal(fm.天气, WEATHER);
	const record = weatherOf(fm);
	assert.equal(record.value, WEATHER);
	assert.ok(record.rollbackSuppressedAt);
	assert.equal(record.previous, undefined);
	assert.equal(record.pending, undefined);
	assert.equal(isFieldProvenance(record), true);
	assert.deepEqual(
		(namespaceOf(fm) as { unknownTop?: unknown }).unknownTop,
		{ keep: true },
		"unknown namespace keys survive rollback",
	);

	// Subsequent automatic archive updates must skip the rolled-back record.
	const auto = await autoUpdateWeatherNote(
		{
			app: h.app,
			settings: h.settings,
			cacheLocation: async (_name: string, location: unknown) => location,
			getSettingsVersion: () => 1,
		} as never,
		h.file,
	);
	assert.equal(auto.status, "skipped");
	assert.equal(h.vault.frontmatter(h.file.path).天气, WEATHER);
});

test("rollback refuses a user edit or namespace change since preview", async () => {
	const h = await seedArchivedWeather({ autoUpdateWeatherArchive: true });
	const preview = previewProvenanceRollback(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}

	h.vault.setFrontmatter(h.file.path, {
		...h.vault.frontmatter(h.file.path),
		天气: "用户改了",
	});
	const raced = structuredClone(h.vault.frontmatter(h.file.path));
	const result = await rollbackProvenanceFields(
		h.deps,
		h.file,
		preview.preview,
		{ weather: true },
	);
	assert.equal(result.status, "conflict");
	assert.deepEqual(h.vault.frontmatter(h.file.path), raced);
});

test("rollback refuses a namespace change since preview", async () => {
	const h = await seedArchivedWeather({ autoUpdateWeatherArchive: true });
	const preview = previewProvenanceRollback(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	const fm = h.vault.frontmatter(h.file.path);
	h.vault.setFrontmatter(h.file.path, {
		...fm,
		[META]: { ...namespaceOf(fm), unknownTop: { otherDevice: true } },
	});
	const raced = structuredClone(h.vault.frontmatter(h.file.path));
	const result = await rollbackProvenanceFields(
		h.deps,
		h.file,
		preview.preview,
		{ weather: true },
	);
	assert.equal(result.status, "conflict");
	assert.deepEqual(h.vault.frontmatter(h.file.path), raced);
});

test("rollback requires a valid one-layer previous; force refresh has none", async () => {
	const h = createHarness({ 日期: DATE, 地点: "上海", 天气: "旧手写值" });
	const deps = {
		app: h.app,
		settings: h.settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => 1,
	};
	await fillNote(deps as never, h.file, true);
	const preview = previewProvenanceRollback(h.deps, h.file);
	assert.equal(preview.status, "skipped");
	assert.match(
		preview.status === "skipped" ? preview.reason : "",
		/previous/,
	);
});

/* -------------------------------------------------------------------------- */
/* Provenance removal                                                         */
/* -------------------------------------------------------------------------- */

async function seedObservedNote(): Promise<Harness> {
	const h = createHarness({ 日期: DATE, 地点: "上海" });
	const deps = {
		app: h.app,
		settings: h.settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => 1,
	};
	assert.equal(
		(await fillNote(deps as never, h.file, false)).status,
		"success",
	);
	return h;
}

test("removal deletes only the selected record and never touches values or other data", async () => {
	const h = await seedObservedNote();
	const fm = h.vault.frontmatter(h.file.path);
	const aqiBefore = structuredClone(aqiOf(fm));
	h.vault.setFrontmatter(h.file.path, {
		...fm,
		[META]: {
			...namespaceOf(fm),
			unknownTop: { keep: true },
		},
	});

	const preview = previewProvenanceRemoval(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	assert.deepEqual(
		preview.fields.map((field) => field.field).sort(),
		["aqi", "weather"],
	);

	const result = await removeProvenanceFields(
		h.deps,
		h.file,
		preview.preview,
		{ weather: true },
	);
	assert.equal(result.status, "applied");
	const after = h.vault.frontmatter(h.file.path);
	assert.equal(after.天气, fm.天气, "weather value is untouched");
	assert.equal(after.AQI, fm.AQI, "AQI value is untouched");
	assert.equal(weatherOf(after), undefined, "weather record removed");
	assert.deepEqual(aqiOf(after), aqiBefore, "AQI record preserved");
	assert.deepEqual(
		(namespaceOf(after) as { unknownTop?: unknown }).unknownTop,
		{ keep: true },
	);
	assert.equal(
		(namespaceOf(after) as unknown as Record<string, unknown>).writer,
		"diary-weather-china-aqi",
		"namespace shell and unknown keys remain",
	);
});

test("removal refuses when the user has edited the value", async () => {
	const h = await seedObservedNote();
	const preview = previewProvenanceRemoval(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	const fm = h.vault.frontmatter(h.file.path);
	h.vault.setFrontmatter(h.file.path, { ...fm, 天气: "用户改了" });
	const raced = structuredClone(h.vault.frontmatter(h.file.path));
	const result = await removeProvenanceFields(
		h.deps,
		h.file,
		preview.preview,
		{ weather: true },
	);
	assert.equal(result.status, "conflict");
	assert.deepEqual(h.vault.frontmatter(h.file.path), raced);
});

/* -------------------------------------------------------------------------- */
/* NB1: actual produced records and adopted -> archive transition             */
/* -------------------------------------------------------------------------- */

test("NB1: actual produced observed records are coherent and carry no adoption markers", async () => {
	const h = await seedObservedNote();
	const fm = h.vault.frontmatter(h.file.path);
	const record = weatherOf(fm);
	assert.equal(record.provenanceOrigin, "observed");
	assert.equal(record.adoptedAt, undefined);
	assert.equal(record.matchedAgainst, undefined);
	assert.equal(isFieldProvenance(record), true);

	const archiveProvisional = {
		...record,
		source: { ...record.source, endpoint: "archive" as const },
		state: "provisional" as const,
	};
	assert.equal(isFieldProvenance(archiveProvisional), false);
	const forecastHistorical = {
		...record,
		source: { ...record.source, endpoint: "forecast" as const },
		state: "historical-model" as const,
	};
	assert.equal(isFieldProvenance(forecastHistorical), false);
});

test("NB1: adopted markers never leak into a new observed archive record; previous keeps the truth", async () => {
	const h = createHarness(
		{ 日期: DATE, 地点: "上海", 天气: WEATHER },
		{ autoUpdateWeatherArchive: true },
	);
	const preview = await previewLegacyAdoption(h.deps, h.file);
	assert.equal(preview.status, "ready");
	if (preview.status !== "ready") {
		return;
	}
	const adopted = await adoptLegacyFields(h.deps, h.file, preview.preview, {
		weather: true,
	});
	assert.equal(adopted.status, "adopted");
	const adoptedRecord = weatherOf(h.vault.frontmatter(h.file.path));
	assert.equal(adoptedRecord.provenanceOrigin, "adopted-match");
	assert.ok(adoptedRecord.matchedAgainst);

	h.clock.advance(6 * DAY_MS);
	const deps = {
		app: h.app,
		settings: h.settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => 1,
	};
	assert.equal(
		(await autoUpdateWeatherNote(deps as never, h.file)).status,
		"updated",
	);
	const fm = h.vault.frontmatter(h.file.path);
	const updated = weatherOf(fm);
	assert.equal(updated.provenanceOrigin, "observed");
	assert.equal(updated.adoptedAt, undefined);
	assert.equal(updated.matchedAgainst, undefined);
	assert.equal(updated.source.endpoint, "archive");
	assert.equal(updated.state, "historical-model");
	assert.equal(isFieldProvenance(updated), true);

	const previous = updated.previous as FieldProvenance | undefined;
	assert.ok(previous);
	assert.equal(previous.provenanceOrigin, "adopted-match");
	assert.ok(previous.adoptedAt);
	assert.ok(previous.matchedAgainst);
	assert.equal(
		previous.matchedAgainst?.value,
		previous.value,
		"previous retains its own adoption truth",
	);
	assert.equal(isFieldProvenance(previous), true);
});

/* -------------------------------------------------------------------------- */
/* Command wiring                                                             */
/* -------------------------------------------------------------------------- */

test("P4.3 commands are registered as single-active-file entry points", async () => {
	const vault = new SyntheticVault();
	const plugin = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const internals = plugin as unknown as {
		loadData(): Promise<unknown>;
		saveData(data: unknown): Promise<void>;
	};
	internals.loadData = async () => null;
	internals.saveData = async () => {};
	await plugin.onload();

	const commands = (
		plugin as unknown as {
			commands: Array<{
				id: string;
				checkCallback?: (checking: boolean) => boolean;
			}>;
		}
	).commands;
	const ids = commands.map((command) => command.id);
	for (const id of [
		"adopt-legacy-provenance-current-note",
		"rollback-provenance-current-note",
		"remove-provenance-current-note",
	]) {
		const command = commands.find((entry) => entry.id === id);
		assert.ok(command, `missing command ${id}`);
		assert.ok(command?.checkCallback, `${id} must be an active-file command`);
		assert.equal(command.checkCallback?.(true), false);
	}
	// Existing command ids are untouched.
	for (const id of [
		"fill-current-note",
		"force-refresh-current-note",
		"fill-diary-folder",
		"update-current-note-archived-weather",
	]) {
		assert.ok(ids.includes(id));
	}
});

/* -------------------------------------------------------------------------- */
/* Rework regressions: B3 & B4                                                */
/* -------------------------------------------------------------------------- */

test("B3: previewLegacyAdoption freezes settings/enabled/templates before first await and blocks hash/fetch/modal races", async () => {
	// 1) provenanceEnabled=false, cache identity change, template change, and settingsVersion bump during fetch
	{
		const h = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER });
		const fetchGate = deferred<{ json: unknown }>();
		h.requests.handler = async (url) =>
			url.includes("air-quality")
				? { json: airQualityResponse(DATE) }
				: fetchGate.promise;
		let version = 1;
		const deps: ProvenanceActionDeps = {
			...h.deps,
			getSettingsVersion: () => version,
		};
		const previewing = previewLegacyAdoption(deps, h.file);
		await new Promise<void>((resolve) => setImmediate(resolve));

		h.settings.provenanceEnabled = false;
		h.settings.savedLocations["上海"].lat = 35.0;
		h.settings.weatherTemplate = "{{condition}}!";
		version = 2;
		fetchGate.resolve({ json: weatherResponse(DATE) });

		const preview = await previewing;
		assert.notEqual(preview.status, "ready");
		assert.equal(h.vault.frontmatter(h.file.path)[META], undefined);
	}

	// 2) Settings/template/cache change during hash (before fetch) blocks preview
	{
		const h = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER });
		const hashGate = deferred<string>();
		let version = 1;
		const deps: ProvenanceActionDeps = {
			...h.deps,
			getSettingsVersion: () => version,
			hash: async () => hashGate.promise,
		};
		const previewing = previewLegacyAdoption(deps, h.file);
		await new Promise<void>((resolve) => setImmediate(resolve));

		h.settings.weatherTemplate = "{{condition}} changed";
		version = 2;
		hashGate.resolve("a".repeat(64));

		const preview = await previewing;
		assert.notEqual(preview.status, "ready");
		assert.equal(h.vault.frontmatter(h.file.path)[META], undefined);
	}

	// 3) Disabling provenanceEnabled or mutating same-name cached city during modal window blocks adoptLegacyFields
	{
		const h = createHarness({ 日期: DATE, 地点: "上海", 天气: WEATHER });
		const preview = await previewLegacyAdoption(h.deps, h.file);
		assert.equal(preview.status, "ready");
		if (preview.status !== "ready") {
			return;
		}
		h.settings.provenanceEnabled = false;
		const disabledRes = await adoptLegacyFields(h.deps, h.file, preview.preview, {
			weather: true,
		});
		assert.equal(disabledRes.status, "conflict");
		assert.equal(h.vault.frontmatter(h.file.path)[META], undefined);

		h.settings.provenanceEnabled = true;
		h.settings.savedLocations["上海"].lat = 35.0;
		const mutatedCityRes = await adoptLegacyFields(
			h.deps,
			h.file,
			preview.preview,
			{ weather: true },
		);
		assert.equal(mutatedCityRes.status, "conflict");
		assert.equal(h.vault.frontmatter(h.file.path)[META], undefined);
	}
});

test("B4: rollback validates date, location, cache identity, template, file, and YAMLDate/default-city fixation without geocoding", async () => {
	// 1) Already-mismatched date or location before preview refuses rollback
	{
		const h = await seedArchivedWeather({ autoUpdateWeatherArchive: true });
		const fm = h.vault.frontmatter(h.file.path);
		h.vault.setFrontmatter(h.file.path, { ...fm, 日期: "2024-01-09" });
		assert.equal(previewProvenanceRollback(h.deps, h.file).status, "refused");

		h.vault.setFrontmatter(h.file.path, { ...fm, 地点: "北京" });
		assert.equal(previewProvenanceRollback(h.deps, h.file).status, "refused");
		assert.equal(h.requests.geoCalls().length, 0, "never triggers geocoding");
	}

	// 2) Date/location/same-name cache identity/template/file/provenanceEnabled race between preview and confirm -> conflict
	{
		const h = await seedArchivedWeather({ autoUpdateWeatherArchive: true });
		const preview = previewProvenanceRollback(h.deps, h.file);
		assert.equal(preview.status, "ready");
		if (preview.status !== "ready") {
			return;
		}

		// Date + location change in modal
		const origFm = structuredClone(h.vault.frontmatter(h.file.path));
		h.vault.setFrontmatter(h.file.path, {
			...origFm,
			日期: "2024-01-09",
			地点: "北京",
		});
		assert.equal(
			(
				await rollbackProvenanceFields(h.deps, h.file, preview.preview, {
					weather: true,
				})
			).status,
			"conflict",
		);
		assert.equal(h.vault.frontmatter(h.file.path).天气, origFm.天气);

		// Restore note, mutate same-name cache coordinates without bumping settingsVersion
		h.vault.setFrontmatter(h.file.path, origFm);
		const origLat = h.settings.savedLocations["上海"].lat;
		h.settings.savedLocations["上海"].lat = 35.0;
		assert.equal(previewProvenanceRollback(h.deps, h.file).status, "refused");
		assert.equal(
			(
				await rollbackProvenanceFields(h.deps, h.file, preview.preview, {
					weather: true,
				})
			).status,
			"conflict",
		);
		h.settings.savedLocations["上海"].lat = origLat;

		// Template mutation without bumping settingsVersion
		const origTpl = h.settings.weatherTemplate;
		h.settings.weatherTemplate = "{{condition}}!";
		assert.equal(previewProvenanceRollback(h.deps, h.file).status, "refused");
		assert.equal(
			(
				await rollbackProvenanceFields(h.deps, h.file, preview.preview, {
					weather: true,
				})
			).status,
			"conflict",
		);
		h.settings.weatherTemplate = origTpl;

		// provenanceEnabled toggle during modal
		h.settings.provenanceEnabled = false;
		assert.equal(
			(
				await rollbackProvenanceFields(h.deps, h.file, preview.preview, {
					weather: true,
				})
			).status,
			"conflict",
		);
		h.settings.provenanceEnabled = true;

		// Missing cached city triggers zero geocoding and rejects
		const savedLoc = h.settings.savedLocations["上海"];
		delete h.settings.savedLocations["上海"];
		assert.equal(previewProvenanceRollback(h.deps, h.file).status, "refused");
		assert.equal(
			(
				await rollbackProvenanceFields(h.deps, h.file, preview.preview, {
					weather: true,
				})
			).status,
			"conflict",
		);
		assert.equal(h.requests.geoCalls().length, 0);
		h.settings.savedLocations["上海"] = savedLoc;

		// File rename during modal
		h.vault.renameFile(h.file.path, "2024-01-01-renamed.md");
		assert.equal(
			(
				await rollbackProvenanceFields(h.deps, h.file, preview.preview, {
					weather: true,
				})
			).status,
			"conflict",
		);
	}

	// 3) YAMLDate matching succeeds, mismatched YAMLDate rejects
	{
		const h = await seedArchivedWeather({ autoUpdateWeatherArchive: true });
		const fm = h.vault.frontmatter(h.file.path);
		h.vault.setFrontmatter(h.file.path, {
			...fm,
			日期: new Date("2024-01-09T00:00:00Z"),
		});
		assert.equal(previewProvenanceRollback(h.deps, h.file).status, "refused");

		h.vault.setFrontmatter(h.file.path, {
			...fm,
			日期: new Date("2024-01-01T00:00:00Z"),
		});
		const preview = previewProvenanceRollback(h.deps, h.file);
		assert.equal(preview.status, "ready");
		if (preview.status === "ready") {
			const res = await rollbackProvenanceFields(
				h.deps,
				h.file,
				preview.preview,
				{ weather: true },
			);
			assert.equal(res.status, "applied");
		}
	}

	// 4) default-city fixation: fixed 地点 in frontmatter survives defaultCity change, while blank 地点 rejects
	{
		const h = createHarness(
			{ 日期: DATE },
			{ defaultCity: "上海", autoUpdateWeatherArchive: true },
		);
		const fillDeps = {
			app: h.app,
			settings: h.settings,
			cacheLocation: async (_name: string, location: unknown) => location,
			getSettingsVersion: () => 1,
		};
		assert.equal((await fillNote(fillDeps as never, h.file, false)).status, "success");
		h.clock.advance(6 * DAY_MS);
		assert.equal((await autoUpdateWeatherNote(fillDeps as never, h.file)).status, "updated");
		assert.equal(h.vault.frontmatter(h.file.path).地点, "上海");

		// Change defaultCity after note's 地点 was already fixed to 上海
		h.settings.defaultCity = "北京";
		h.settings.savedLocations["北京"] = {
			name: "北京",
			lat: 39.9042,
			lon: 116.4074,
			timezone: "Asia/Shanghai",
		};
		const fixedPreview = previewProvenanceRollback(h.deps, h.file);
		assert.equal(fixedPreview.status, "ready");

		// If frontmatter 地点 is blank and record was resolvedFrom="default", defaultCity change rejects
		const fm = h.vault.frontmatter(h.file.path);
		delete fm.地点;
		h.vault.setFrontmatter(h.file.path, fm);
		assert.equal(previewProvenanceRollback(h.deps, h.file).status, "refused");
		assert.equal(h.requests.geoCalls().length, 0);
	}
});
