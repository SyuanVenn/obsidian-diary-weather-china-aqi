import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import {
	autoUpdateWeatherNote,
	fillNote,
} from "../src/core/noteProcessor";
import type { FillDeps } from "../src/core/noteProcessor";
import { sha256HexPure } from "../src/core/provenanceHash";
import type { FieldProvenance } from "../src/types";
import type { PluginSettings } from "../src/settings";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import type { TestRequestHandler } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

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

function archiveHandler(tmax = 5): TestRequestHandler {
	return async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		if (url.includes("archive-api")) {
			return { json: weatherResponse(date, { tmax, tmin: 1.2 }) };
		}
		return { json: weatherResponse(date) };
	};
}

function setup(
	settingsOverrides: Record<string, unknown> = {},
	clock = CLOCK,
	date = DATE,
	frontmatter: Record<string, unknown> = { 日期: date, 地点: "上海" },
): Harness {
	const clockInstance = new FakeClock(clock);
	installWindow(clockInstance);
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const path = `${date}.md`;
	const file = vault.createFile(path, frontmatter, "正文");
	const settings = testSettings({
		provenanceEnabled: true,
		autoUpdateWeatherArchive: true,
		...(settingsOverrides as Partial<PluginSettings>),
	});
	const version = { value: 1 };
	const deps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name: string, location: unknown) =>
			location as never,
		getSettingsVersion: () => version.value,
	} as unknown as FillDeps;
	requests.handler = archiveHandler();
	return { clock: clockInstance, requests, vault, file, path, settings, version, deps };
}

function fmOf(h: Harness): Record<string, unknown> {
	return h.vault.frontmatter(h.path);
}

function metaOf(h: Harness): Record<string, unknown> | undefined {
	return h.vault.frontmatter(h.path)["diary_weather_meta"] as
		| Record<string, unknown>
		| undefined;
}

function weatherRecordOf(h: Harness): FieldProvenance | undefined {
	return metaOf(h)?.weather as FieldProvenance | undefined;
}

function aqiRecordOf(h: Harness): FieldProvenance | undefined {
	return metaOf(h)?.aqi as FieldProvenance | undefined;
}

async function seed(h: Harness, force = false): Promise<void> {
	await fillNote(h.deps, h.file, force);
}

async function until(
	predicate: () => boolean,
	label: string,
): Promise<void> {
	const deadline = Date.now() + 2000;
	while (!predicate()) {
		if (Date.now() > deadline) {
			throw new Error(`Timed out waiting for ${label}`);
		}
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
}

/** 填好预报值并把时钟推进到目标日期达到归档资格。 */
async function seedEligible(
	options: Record<string, unknown> = {},
): Promise<Harness> {
	const h = setup(options);
	await seed(h);
	h.clock.advance(6 * DAY_MS);
	assert.equal(h.requests.weatherCalls().length, 1);
	return h;
}

test("C1: a legacy handwritten field with no provenance is skipped", async () => {
	const h = setup();
	const fm = fmOf(h);
	fm["天气"] = "手写天气";
	h.vault.setFrontmatter(h.path, fm);
	h.clock.advance(6 * DAY_MS);
	const calls = h.requests.weatherCalls().length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(fmOf(h)["天气"], "手写天气");
});

test("B9: a default-city note stays fixed after defaultCity changes", async () => {
	const h = setup(
		{ defaultCity: "上海" },
		CLOCK,
		DATE,
		{ 日期: DATE },
	);
	await seed(h);
	assert.equal(fmOf(h)["地点"], "上海");
	assert.equal(weatherRecordOf(h)?.location.resolvedFrom, "default");
	h.clock.advance(6 * DAY_MS);

	// 地点字段已被正常填充为固定文本；之后改默认城市不阻止这条笔记。
	h.settings.defaultCity = "北京";
	h.version.value++;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "updated");
	assert.equal(weatherRecordOf(h)?.state, "historical-model");
	assert.equal(fmOf(h)["地点"], "上海");
});

test("B10: after default-city fixation, editing the note location skips without geocoding", async () => {
	const h = setup(
		{ defaultCity: "上海" },
		CLOCK,
		DATE,
		{ 日期: DATE },
	);
	await seed(h);
	h.clock.advance(6 * DAY_MS);
	const fm = fmOf(h);
	fm["地点"] = "北京";
	h.vault.setFrontmatter(h.path, fm);
	const geo = h.requests.geoCalls().length;
	const calls = h.requests.weatherCalls().length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.geoCalls().length, geo);
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(fmOf(h)["地点"], "北京");
});

test("C3: a matching forecast record is archived with one-layer previous", async () => {
	const h = await seedEligible();
	const before = weatherRecordOf(h);
	assert.ok(before);
	const aqiBefore = aqiRecordOf(h);
	assert.ok(aqiBefore);
	const fmBefore = fmOf(h);
	const meta = fmBefore["diary_weather_meta"] as Record<string, unknown>;
	meta.futureTop = { keep: true };
	(meta.weather as Record<string, unknown>).futureRecord = "keep-me";
	h.vault.setFrontmatter(h.path, fmBefore);

	const result = await autoUpdateWeatherNote(h.deps, h.file);

	assert.equal(result.status, "updated");
	assert.deepEqual(result.updated, ["天气"]);
	assert.equal(result.metadataUpdated, true);
	assert.equal(result.pendingRecorded, false);
	const fm = fmOf(h);
	assert.equal(fm["天气"], "晴（1~5℃）");
	const record = weatherRecordOf(h);
	assert.ok(record);
	assert.equal(record.state, "historical-model");
	assert.equal(record.source.endpoint, "archive");
	assert.equal(record.value, "晴（1~5℃）");
	assert.equal(record.previous?.value, before.value);
	assert.equal(record.previous?.state, "provisional");
	assert.equal(record.previous?.previous, undefined);
	assert.equal(record.pending, undefined);
	assert.deepEqual((fm["diary_weather_meta"] as Record<string, unknown>).futureTop, {
		keep: true,
	});
	assert.equal(
		((fm["diary_weather_meta"] as Record<string, unknown>).weather as Record<string, unknown>)
			.futureRecord,
		"keep-me",
	);
	// AQI 独立的开关默认关闭：值、记录都不变。
	assert.equal(aqiRecordOf(h)?.value, aqiBefore.value);
	assert.equal(JSON.stringify(aqiRecordOf(h)), JSON.stringify(aqiBefore));
	assert.ok(h.requests.weatherCalls().some((url) => url.includes("archive-api")));

	const calls = h.requests.weatherCalls().length;
	const second = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(second.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(fmOf(h)["天气"], "晴（1~5℃）");
});

test("C4: archive failure keeps the old value and records only a sanitized pending", async () => {
	const h = await seedEligible();
	const before = weatherRecordOf(h);
	assert.ok(before);
	const valueBefore = fmOf(h)["天气"];
	const callsBefore = h.requests.weatherCalls().length;
	h.requests.handler = async (url) => {
		if (url.includes("archive-api")) {
			throw Object.assign(new Error("mock down with 上海 and 31.2"), {
				status: 500,
			});
		}
		return archiveHandler()(url);
	};

	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "failed");
	assert.deepEqual(result.updated, []);
	assert.equal(result.metadataUpdated, true);
	assert.equal(result.pendingRecorded, true);
	assert.equal(fmOf(h)["天气"], valueBefore);
	const record = weatherRecordOf(h);
	assert.ok(record);
	assert.equal(record.value, before.value);
	assert.equal(record.state, "provisional");
	assert.equal(record.pending?.reasonKind, "http");
	assert.equal(typeof record.pending?.since, "string");
	assert.equal(record.pending?.since, record.pending?.lastAttemptAt);
	const notices = result.notices.join("\n");
	assert.ok(!notices.includes("mock down"));
	assert.ok(!notices.includes("上海"));
	assert.ok(!notices.includes("31.2"));
	assert.equal(h.requests.weatherCalls().length, callsBefore + 1);

	// 再次失败：since 保留首次失败时间，lastAttemptAt 前进。
	const firstSince = record.pending?.since;
	h.clock.advance(3_600_000);
	const second = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(second.status, "failed");
	assert.equal(second.pendingRecorded, true);
	const retried = weatherRecordOf(h);
	assert.equal(retried?.pending?.since, firstSince);
	assert.notEqual(retried?.pending?.lastAttemptAt, firstSince);

	// 归档恢复后成功：pending 清除，previous 为失败前的旧记录。
	h.requests.handler = archiveHandler(4);
	const third = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(third.status, "updated");
	const archived = weatherRecordOf(h);
	assert.equal(archived?.pending, undefined);
	assert.equal(archived?.state, "historical-model");
	assert.equal(archived?.previous?.value, before.value);
	assert.equal(fmOf(h)["天气"], "晴（1~4℃）");
});

test("C5: a user edit is never overwritten and its provenance is not rewritten", async () => {
	const h = await seedEligible();
	const before = structuredClone(weatherRecordOf(h));
	const calls = h.requests.weatherCalls().length;
	const fm = fmOf(h);
	fm["天气"] = "用户手写天气";
	h.vault.setFrontmatter(h.path, fm);

	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.deepEqual(result.updated, []);
	assert.equal(fmOf(h)["天气"], "用户手写天气");
	assert.deepEqual(weatherRecordOf(h), before);
	assert.equal(h.requests.weatherCalls().length, calls);
});

test("C5b: a whitespace-only edit also blocks automatic overwrite", async () => {
	const h = await seedEligible();
	const fm = fmOf(h);
	const edited = ` ${fm["天气"] as string} `;
	fm["天气"] = edited;
	h.vault.setFrontmatter(h.path, fm);
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(fmOf(h)["天气"], edited);
});

test("C6: a changed location skips without geocoding or overwriting", async () => {
	const h = await seedEligible();
	const fm = fmOf(h);
	fm["地点"] = "北京";
	h.vault.setFrontmatter(h.path, fm);
	const geo = h.requests.geoCalls().length;
	const calls = h.requests.weatherCalls().length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.geoCalls().length, geo);
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(fmOf(h)["地点"], "北京");
});

test("C7: a date edit during the archive request aborts with a conflict", async () => {
	const h = await seedEligible();
	const archive = deferred<{ json: unknown }>();
	const base = h.requests.handler;
	h.requests.handler = async (url) =>
		url.includes("archive-api") ? archive.promise : base(url);
	const calls = h.requests.weatherCalls().length;
	const pending = autoUpdateWeatherNote(h.deps, h.file);
	await until(() => h.requests.weatherCalls().length > calls, "archive request");
	const fm = fmOf(h);
	fm["日期"] = "2024-01-02";
	h.vault.setFrontmatter(h.path, fm);
	archive.resolve({ json: weatherResponse(DATE, { tmax: 5 }) });
	const result = await pending;

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.metadataUpdated, false);
	assert.equal(fmOf(h)["日期"], "2024-01-02");
	assert.equal(fmOf(h)["天气"], "晴（1~10℃）");
});

test("C8: a changed template skips automatic updates", async () => {
	const h = await seedEligible();
	const before = structuredClone(weatherRecordOf(h));
	const calls = h.requests.weatherCalls().length;
	h.settings.weatherTemplate = "{{condition}}!";
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.deepEqual(weatherRecordOf(h), before);
	assert.equal(fmOf(h)["天气"], "晴（1~10℃）");
});

test("C10: eligibility flips exactly at T-5 / T-6", async () => {
	const h = setup();
	await seed(h);
	// 初始 1/2；推进 4 天到 1/6，目标 1/1 仍是 T-5。
	h.clock.advance(4 * DAY_MS);
	const calls = h.requests.weatherCalls().length;
	const atFive = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(atFive.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, calls);

	h.clock.advance(DAY_MS); // 1/7，目标 1/1 = T-6
	const atSix = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(atSix.status, "updated");
	assert.equal(weatherRecordOf(h)?.state, "historical-model");
	assert.equal(h.requests.weatherCalls().length, calls + 1);
});

test("C11: a settings version change during the archive request aborts", async () => {
	const h = await seedEligible();
	const archive = deferred<{ json: unknown }>();
	const base = h.requests.handler;
	h.requests.handler = async (url) =>
		url.includes("archive-api") ? archive.promise : base(url);
	const calls = h.requests.weatherCalls().length;
	const pending = autoUpdateWeatherNote(h.deps, h.file);
	await until(() => h.requests.weatherCalls().length > calls, "archive request");
	h.version.value++;
	archive.resolve({ json: weatherResponse(DATE, { tmax: 5 }) });
	const result = await pending;
	assert.equal(result.status, "conflict");
	assert.equal(fmOf(h)["天气"], "晴（1~10℃）");
	assert.equal(weatherRecordOf(h)?.state, "provisional");
});

function deferredFirstHash(h: Harness): {
	started: ReturnType<typeof deferred<void>>;
	release: ReturnType<typeof deferred<void>>;
} {
	const started = deferred<void>();
	const release = deferred<void>();
	let calls = 0;
	h.deps.hash = async (text) => {
		calls++;
		if (calls === 1) {
			started.resolve();
			await release.promise;
		}
		return sha256HexPure(text);
	};
	return { started, release };
}

test("hash-window settings change is a conflict, not a stale acceptance", async () => {
	const h = await seedEligible();
	const before = structuredClone(weatherRecordOf(h));
	const calls = h.requests.weatherCalls().length;
	const { started, release } = deferredFirstHash(h);
	const pending = autoUpdateWeatherNote(h.deps, h.file);
	await started.promise;
	h.version.value++;
	release.resolve();
	const result = await pending;

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.metadataUpdated, false);
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(fmOf(h)["天气"], "晴（1~10℃）");
	assert.deepEqual(weatherRecordOf(h), before);
});

test("hash-window note rename is a conflict, not a stale filename-date write", async () => {
	const h = setup();
	await seed(h);
	h.clock.advance(6 * DAY_MS);
	// 让日期改由文件名提供；改名后目标日期会改变。
	const fm = fmOf(h);
	delete fm["日期"];
	h.vault.setFrontmatter(h.path, fm);

	const calls = h.requests.weatherCalls().length;
	const { started, release } = deferredFirstHash(h);
	const pending = autoUpdateWeatherNote(h.deps, h.file);
	await started.promise;
	const newPath = "2024-01-02.md";
	h.vault.renameFile(h.path, newPath);
	release.resolve();
	const result = await pending;

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(h.requests.weatherCalls().length, calls);
	const renamed = h.vault.frontmatter(newPath);
	assert.equal(renamed["天气"], "晴（1~10℃）");
	const renamedMeta = renamed["diary_weather_meta"] as Record<
		string,
		unknown
	>;
	assert.equal(
		(renamedMeta.weather as Record<string, unknown>).state,
		"provisional",
	);
});

test("hash-window namespace change is a conflict, not an orphan record", async () => {
	const h = await seedEligible();
	const calls = h.requests.weatherCalls().length;
	const { started, release } = deferredFirstHash(h);
	const pending = autoUpdateWeatherNote(h.deps, h.file);
	await started.promise;
	const fm = fmOf(h);
	(fm["diary_weather_meta"] as Record<string, unknown>).futureTop = "changed";
	h.vault.setFrontmatter(h.path, fm);
	release.resolve();
	const result = await pending;

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.metadataUpdated, false);
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.equal(
		(fmOf(h)["diary_weather_meta"] as Record<string, unknown>).futureTop,
		"changed",
	);
});

test("C12: a future forecast updates only after reaching archive eligibility", async () => {
	const future = "2024-01-03";
	const h = setup({}, CLOCK, future);
	await seed(h);
	assert.equal(weatherRecordOf(h)?.state, "forecast");

	h.clock.advance(3 * DAY_MS); // 1/5，目标 1/3 未到 T-6
	const early = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(early.status, "skipped");

	h.clock.advance(4 * DAY_MS); // 1/9，目标 1/3 = T-6
	const eligible = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(eligible.status, "updated");
	assert.equal(weatherRecordOf(h)?.state, "historical-model");
});

test("rollback suppression and untrusted adopted records block automatic updates", async () => {
	const suppressed = await seedEligible();
	const fm = fmOf(suppressed);
	const meta = fm["diary_weather_meta"] as Record<string, unknown>;
	(meta.weather as Record<string, unknown>).rollbackSuppressedAt =
		"2024-01-09T00:00:00.000Z";
	suppressed.vault.setFrontmatter(suppressed.path, fm);
	const calls = suppressed.requests.weatherCalls().length;
	assert.equal(
		(await autoUpdateWeatherNote(suppressed.deps, suppressed.file)).status,
		"skipped",
	);
	assert.equal(suppressed.requests.weatherCalls().length, calls);

	const adopted = await seedEligible();
	const fm2 = adopted.vault.frontmatter(adopted.path);
	const meta2 = fm2["diary_weather_meta"] as Record<string, unknown>;
	(meta2.weather as Record<string, unknown>).provenanceOrigin = "adopted-match";
	adopted.vault.setFrontmatter(adopted.path, fm2);
	assert.equal(
		(await autoUpdateWeatherNote(adopted.deps, adopted.file)).status,
		"skipped",
	);
});

test("a disabled switch performs no request and touches nothing", async () => {
	const h = setup({ autoUpdateWeatherArchive: false });
	await seed(h);
	h.clock.advance(6 * DAY_MS);
	const calls = h.requests.weatherCalls().length;
	const before = h.vault.frontmatter(h.path);
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.deepEqual(h.vault.frontmatter(h.path), before);
});

test("a non-matching cached identity skips without rewriting metadata", async () => {
	const h = await seedEligible();
	// 让缓存指向同名的另一座城市：身份不再匹配。
	h.settings.savedLocations = {
		上海: { name: "上海", lat: 30, lon: 120, timezone: "Asia/Shanghai" },
	};
	const before = structuredClone(weatherRecordOf(h));
	const calls = h.requests.weatherCalls().length;
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
	assert.equal(h.requests.weatherCalls().length, calls);
	assert.deepEqual(weatherRecordOf(h), before);
	assert.equal(h.requests.geoCalls().length, 0);
});

test("a note without provenance is left alone", async () => {
	const h = setup({
		provenanceEnabled: false,
		autoUpdateWeatherArchive: false,
	});
	await fillNote(h.deps, h.file, false);
	assert.equal(h.vault.frontmatter(h.path)["diary_weather_meta"], undefined);
	h.clock.advance(6 * DAY_MS);
	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "skipped");
});

test("damaged known weather records block automatic archive updates without requests", async () => {
	const damages: Array<
		[string, (weather: Record<string, unknown>) => void]
	> = [
		["fetchedAt", (weather) => {
			weather.fetchedAt = "not-a-timestamp";
		}],
		["valueSha256", (weather) => {
			weather.valueSha256 = 123;
		}],
		["incoherent source", (weather) => {
			weather.source = {
				provider: "open-meteo",
				endpoint: "forecast",
				dataset: "cams",
				model: null,
				sampleType: "instantaneous-model",
				measurement: "model",
			};
		}],
		["incoherent coverage", (weather) => {
			weather.coverage = {
				kind: "aqi-daily",
				expectedHours: 24,
				o3ValidWindows: 17,
				o3ExpectedWindows: 17,
				missing: [],
				perPollutant: {},
			};
		}],
	];

	for (const [label, damage] of damages) {
		const h = await seedEligible();
		const fm = fmOf(h);
		const meta = fm["diary_weather_meta"] as Record<string, unknown>;
		damage(meta.weather as Record<string, unknown>);
		h.vault.setFrontmatter(h.path, fm);
		const valueBefore = fmOf(h)["天气"];
		const recordBefore = structuredClone(weatherRecordOf(h));
		const calls = h.requests.weatherCalls().length;

		const result = await autoUpdateWeatherNote(h.deps, h.file);
		assert.notEqual(result.status, "updated", label);
		assert.deepEqual(result.updated, [], label);
		assert.equal(fmOf(h)["天气"], valueBefore, label);
		assert.equal(h.requests.weatherCalls().length, calls, label);
		assert.deepEqual(weatherRecordOf(h), recordBefore, label);
	}
});

test("a whitespace-only location uses the blank/default-city rule", async () => {
	const h = setup(
		{ defaultCity: "上海" },
		CLOCK,
		DATE,
		{ 日期: DATE },
	);
	await seed(h);
	assert.equal(fmOf(h)["地点"], "上海");
	h.clock.advance(6 * DAY_MS);
	const fm = fmOf(h);
	fm["地点"] = "   ";
	h.vault.setFrontmatter(h.path, fm);

	const result = await autoUpdateWeatherNote(h.deps, h.file);
	assert.equal(result.status, "updated");
	assert.equal(fmOf(h)["地点"], "   ");
});
