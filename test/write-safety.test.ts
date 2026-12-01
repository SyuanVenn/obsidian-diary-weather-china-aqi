import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import { parse, stringify } from "yaml";
import { fillNote } from "../src/core/noteProcessor";
import type { FillDeps } from "../src/core/noteProcessor";
import type { PluginSettings } from "../src/settings";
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
import { SyntheticVault } from "./harness/syntheticVault";

interface FillFieldView {
	outcome?: string;
	reason?: string;
}

interface FillView {
	status?: string;
	updated?: string[];
	fields?: Record<string, FillFieldView>;
	notices?: string[];
}

interface Harness {
	clock: FakeClock;
	requests: TestRequests;
	vault: SyntheticVault;
	file: TFile;
	path: string;
	settings: PluginSettings;
	version: { value: number };
	deps: {
		app: App;
		settings: PluginSettings;
		cacheLocation: FillDeps["cacheLocation"];
		getSettingsVersion: () => number;
	};
}

const TODAY = new Date(2024, 0, 2, 12, 0, 0);
const DEFAULT_FRONTMATTER = { 日期: "2024-01-01", 地点: "上海" };

function setup(
	frontmatter: Record<string, unknown> = DEFAULT_FRONTMATTER,
	settingsOverrides: Partial<PluginSettings> = {},
	path = "2024-01-01.md",
	content = "正文内容",
): Harness {
	const clock = new FakeClock(TODAY);
	installWindow(clock);

	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const file = vault.createFile(path, frontmatter, content);
	const settings = testSettings(settingsOverrides);
	const version = { value: 1 };
	const deps: Harness["deps"] = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name, location) => location,
		getSettingsVersion: () => version.value,
	};

	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		return { json: weatherResponse(date) };
	};

	return { clock, requests, vault, file, path, settings, version, deps };
}

function view(result: unknown): FillView {
	return result as FillView;
}

function callFill(
	h: Harness,
	force = false,
): Promise<unknown> {
	return fillNote(h.deps as unknown as FillDeps, h.file, force);
}

function setField(h: Harness, key: string, value: unknown): void {
	h.vault.setFrontmatter(h.path, {
		...h.vault.frontmatter(h.path),
		[key]: value,
	});
}

function deferWeather(h: Harness) {
	const weather = deferred<{ json: unknown }>();
	const base = h.requests.handler;
	h.requests.handler = async (url) =>
		url.includes("air-quality") ? base(url) : weather.promise;
	return weather;
}

async function startFill(
	h: Harness,
	force = false,
): Promise<{ pending: Promise<unknown> }> {
	const pending = callFill(h, force);
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal(h.requests.weatherCalls().length, 1);
	return { pending };
}

function airQualityWithFewerHours(dateISO: string): unknown {
	const raw = airQualityResponse(dateISO) as {
		hourly: {
			time: string[];
			pm2_5: Array<number | null>;
		};
		hourly_units: Record<string, string>;
	};
	raw.hourly.pm2_5 = raw.hourly.time.map((_, hour) =>
		hour < 19 ? 60 : null,
	);
	return raw;
}

test("dangerous location names are rejected before geocoding or caching", async () => {
	const h = setup({ 日期: "2024-01-01", 地点: "__proto__" });

	await assert.rejects(() => callFill(h), /地点名/);
	assert.equal(h.requests.calls.length, 0);
	assert.equal(
		(Object.prototype as Record<string, unknown>)["polluted"],
		undefined,
	);
});

test("invalid settings abort before any request or write", async () => {
	const h = setup();
	h.settings.weatherKey = "";

	await assert.rejects(() => callFill(h), /配置有误/);
	assert.equal(h.requests.calls.length, 0);
	assert.deepEqual(h.vault.frontmatter(h.path), DEFAULT_FRONTMATTER);
});

test("default fill reports success and per-field writes", async () => {
	const h = setup();
	const result = view(await callFill(h));

	assert.equal(result.status, "success");
	assert.deepEqual([...(result.updated ?? [])].sort(), ["AQI", "天气"].sort());
	assert.equal(result.fields?.["地点"]?.outcome, "preserved");
	assert.equal(result.fields?.["天气"]?.outcome, "written");
	assert.equal(result.fields?.["AQI"]?.outcome, "written");

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["地点"], "上海");
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], "50（优）");
});

test("existing text values are unchanged and preserved", async () => {
	const h = setup({
		日期: "2024-01-01",
		地点: "上海",
		天气: "旧天气",
		AQI: "旧 AQI",
	});
	const result = view(await callFill(h));

	assert.equal(result.status, "unchanged");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "preserved");
	assert.equal(result.fields?.["AQI"]?.outcome, "preserved");
	assert.equal(h.requests.calls.length, 0);
	assert.deepEqual(h.vault.frontmatter(h.path), {
		日期: "2024-01-01",
		地点: "上海",
		天气: "旧天气",
		AQI: "旧 AQI",
	});
});

test("force overwrites text targets and preserves location", async () => {
	const h = setup({
		日期: "2024-01-01",
		地点: "上海",
		天气: "旧天气",
		AQI: "1（优）",
	});
	const result = view(await callFill(h, true));

	assert.equal(result.status, "success");
	assert.deepEqual([...(result.updated ?? [])].sort(), ["AQI", "天气"].sort());
	assert.equal(result.fields?.["天气"]?.outcome, "written");
	assert.equal(result.fields?.["AQI"]?.outcome, "written");
	assert.equal(result.fields?.["地点"]?.outcome, "preserved");

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["地点"], "上海");
	assert.equal(fm["天气"], "晴（1~10℃）");
	assert.equal(fm["AQI"], "50（优）");
});

test("force does not overwrite a user edit made while the request is in flight", async () => {
	const h = setup({
		日期: "2024-01-01",
		地点: "上海",
		天气: "旧天气",
		AQI: "旧 AQI",
	});
	const weather = deferWeather(h);
	const { pending } = await startFill(h, true);

	setField(h, "天气", "用户新值");
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "partial");
	assert.deepEqual(result.updated, ["AQI"]);
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(result.fields?.["AQI"]?.outcome, "written");
	assert.ok(
		(result.notices ?? []).some((notice) => notice.includes("冲突")),
	);

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], "用户新值");
	assert.equal(fm["AQI"], "50（优）");
});

test("default mode keeps a user value added while weather is in flight", async () => {
	const h = setup();
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	setField(h, "天气", "用户新值");
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "partial");
	assert.deepEqual(result.updated, ["AQI"]);
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(result.fields?.["AQI"]?.outcome, "written");
	assert.equal(h.vault.frontmatter(h.path)["天气"], "用户新值");
});

test("changing the date field during a request aborts all writes", async () => {
	const h = setup();
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	setField(h, "日期", "2024-01-02");
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["地点"]?.outcome, "conflict");
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(result.fields?.["AQI"]?.outcome, "conflict");

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], undefined);
	assert.equal(fm["AQI"], undefined);
});

test("adding a location while default city is in use aborts all writes", async () => {
	const h = setup(
		{ 日期: "2024-01-01" },
		{ defaultCity: "上海" },
	);
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	setField(h, "地点", "北京");
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(result.fields?.["AQI"]?.outcome, "conflict");

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["地点"], "北京");
	assert.equal(fm["天气"], undefined);
});

test("settings version is snapshotted before geocoding", async () => {
	const h = setup(
		{ 日期: "2024-01-01", 地点: "上海" },
		{ savedLocations: {} },
	);
	const geo = deferred<{ json: unknown }>();
	const base = h.requests.handler;
	h.requests.handler = async (url) =>
		url.includes("geocoding") ? geo.promise : base(url);

	const pending = callFill(h);
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal(h.requests.geoCalls().length, 1);

	h.version.value++;
	geo.resolve({
		json: {
			results: [
				{
					id: 1796236,
					name: SHANGHAI.name,
					latitude: SHANGHAI.lat,
					longitude: SHANGHAI.lon,
					timezone: SHANGHAI.timezone,
				},
			],
		},
	});
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(h.vault.frontmatter(h.path)["天气"], undefined);
});

test("a settings version change during a request aborts all writes", async () => {
	const h = setup();
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	h.version.value++;
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(h.vault.frontmatter(h.path)["天气"], undefined);
});

test("deleting the note during a request aborts with a conflict", async () => {
	const h = setup();
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	h.vault.deleteFile(h.path);
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
});

test("renaming the note during a request aborts with a conflict", async () => {
	const h = setup();
	const oldPath = h.path;
	const newPath = "2024-01-01-renamed.md";
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	h.vault.renameFile(oldPath, newPath);
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(h.vault.frontmatter(newPath)["天气"], undefined);
});

test("renaming a note that supplies the filename date aborts all writes", async () => {
	const h = setup({ 地点: "上海" }, {}, "2024-01-01.md");
	const newPath = "2024-01-02.md";
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	h.vault.renameFile(h.path, newPath);
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.status, "conflict");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(h.vault.frontmatter(newPath)["天气"], undefined);
});

test("false and zero values are treated as user data, not blanks", async () => {
	const h = setup({
		日期: "2024-01-01",
		地点: "上海",
		天气: 0,
		AQI: false,
	});
	const result = view(await callFill(h));

	assert.equal(result.status, "unchanged");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "preserved");
	assert.equal(result.fields?.["AQI"]?.outcome, "preserved");
	assert.equal(h.requests.calls.length, 0);

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], 0);
	assert.equal(fm["AQI"], false);
});

test("force does not overwrite non-text or complex values", async () => {
	const h = setup({
		日期: "2024-01-01",
		地点: "上海",
		天气: ["复杂值"],
		AQI: { nested: true },
	});
	const result = view(await callFill(h, true));

	assert.equal(result.status, "unchanged");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "preserved");
	assert.equal(result.fields?.["AQI"]?.outcome, "preserved");
	assert.equal(h.requests.calls.length, 0);

	const fm = h.vault.frontmatter(h.path);
	assert.deepEqual(fm["天气"], ["复杂值"]);
	assert.deepEqual(fm["AQI"], { nested: true });
});

test("both API failures produce failed status and no writes", async () => {
	const h = setup();
	h.requests.handler = async () => {
		throw Object.assign(new Error("mock down"), { status: 500 });
	};
	const result = view(await callFill(h));

	assert.equal(result.status, "failed");
	assert.deepEqual(result.updated, []);
	assert.equal(result.fields?.["天气"]?.outcome, "failed");
	assert.equal(result.fields?.["AQI"]?.outcome, "failed");
	assert.equal((result.notices ?? []).length, 2);

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["天气"], undefined);
	assert.equal(fm["AQI"], undefined);
});

test("one API failure produces partial status and writes the other field", async () => {
	const h = setup();
	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(startDateOf(url)) };
		}
		throw Object.assign(new Error("weather down"), { status: 500 });
	};
	const result = view(await callFill(h));

	assert.equal(result.status, "partial");
	assert.deepEqual(result.updated, ["AQI"]);
	assert.equal(result.fields?.["天气"]?.outcome, "failed");
	assert.equal(result.fields?.["AQI"]?.outcome, "written");
	assert.equal(h.vault.frontmatter(h.path)["AQI"], "50（优）");
});

test("AQI NA is reported as missing, while weather is still written", async () => {
	const h = setup();
	h.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityWithFewerHours(date) };
		}
		return { json: weatherResponse(date) };
	};
	const result = view(await callFill(h));

	assert.equal(result.status, "partial");
	assert.deepEqual(result.updated, ["天气"]);
	assert.equal(result.fields?.["天气"]?.outcome, "written");
	assert.equal(result.fields?.["AQI"]?.outcome, "missing");
	assert.equal(h.vault.frontmatter(h.path)["AQI"], undefined);
});

test("special characters and body/unrelated fields survive the write", async () => {
	const body = "正文：保留 # 与 --- 分隔线\n\n第二段";
	const h = setup(
		{ 日期: "2024-01-01", 地点: "上海", 心情: "平静" },
		{
			weatherTemplate: '{{condition}}": {{tmin}} # {{tmax}}',
			aqiTemplate: "{{aqi}} / {{category}}",
		},
		"2024-01-01.md",
		body,
	);
	const result = view(await callFill(h));

	assert.equal(result.status, "success");
	assert.equal(h.vault.content(h.path), body);

	const fm = h.vault.frontmatter(h.path);
	assert.equal(fm["心情"], "平静");
	assert.equal(fm["天气"], '晴": 1 # 10');
	assert.equal(fm["AQI"], "50 / 优");
});

test("null and empty-string targets are writable", async () => {
	const h = setup({
		日期: "2024-01-01",
		地点: "上海",
		天气: null,
		AQI: "",
	});
	const result = view(await callFill(h));

	assert.equal(result.status, "success");
	assert.equal(result.fields?.["天气"]?.outcome, "written");
	assert.equal(result.fields?.["AQI"]?.outcome, "written");
	assert.equal(h.vault.frontmatter(h.path)["AQI"], "50（优）");
});

test("location is completed from the default city and reported as written", async () => {
	const h = setup(
		{ 日期: "2024-01-01" },
		{ defaultCity: "上海" },
	);
	const result = view(await callFill(h));

	assert.equal(result.status, "success");
	assert.deepEqual(
		[...(result.updated ?? [])].sort(),
		["AQI", "地点", "天气"].sort(),
	);
	assert.equal(result.fields?.["地点"]?.outcome, "written");
	assert.equal(h.vault.frontmatter(h.path)["地点"], "上海");
});

for (const changedValue of [undefined, "", "  手写天气  "]) {
	test(`force preserves an in-flight edit to ${JSON.stringify(changedValue)}`, async () => {
		const h = setup({ ...DEFAULT_FRONTMATTER, 天气: "手写天气" });
		const weather = deferWeather(h);
		const { pending } = await startFill(h, true);

		const fm = h.vault.frontmatter(h.path);
		if (changedValue === undefined) {
			delete fm["天气"];
		} else {
			fm["天气"] = changedValue;
		}
		h.vault.setFrontmatter(h.path, fm);
		weather.resolve({ json: weatherResponse("2024-01-01") });
		const result = view(await pending);

		assert.equal(result.status, "partial");
		assert.deepEqual(result.updated, ["AQI"]);
		assert.equal(result.fields?.["天气"]?.outcome, "conflict");
		assert.equal(h.vault.frontmatter(h.path)["天气"], changedValue);
	});
}

test("blank targets are fillable only while their original value remains unchanged", async () => {
	const h = setup();
	const weather = deferWeather(h);
	const { pending } = await startFill(h);

	setField(h, "天气", null);
	weather.resolve({ json: weatherResponse("2024-01-01") });
	const result = view(await pending);

	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(h.vault.frontmatter(h.path)["天气"], null);
	assert.deepEqual(result.updated, ["AQI"]);
});

for (const change of ["rename", "replace"]) {
	test(`a ${change} inside the frontmatter transaction aborts the write`, async () => {
		const sources = { 地点: "上海" };
		const h = setup(sources);
		const newPath = change === "rename" ? "2024-01-02.md" : h.path;
		const process = h.deps.app.fileManager.processFrontMatter;
		h.deps.app.fileManager.processFrontMatter = async (file, mutate) => {
			if (change === "rename") {
				h.vault.renameFile(h.path, newPath);
			} else {
				h.vault.deleteFile(h.path);
				h.vault.createFile(h.path, sources, "replacement");
			}
			await process(file, mutate);
		};
		const result = view(await callFill(h));

		assert.equal(result.status, "conflict");
		assert.deepEqual(result.updated, []);
		assert.deepEqual(h.vault.frontmatter(newPath), sources);
	});
}

test("two failed API requests still permit the baseline default-city write", async () => {
	const h = setup({ 日期: "2024-01-01" }, { defaultCity: "上海" });
	h.requests.handler = async () => {
		throw new Error("mock down");
	};

	const result = view(await callFill(h));

	assert.equal(result.status, "partial");
	assert.deepEqual(result.updated, ["地点"]);
	assert.equal(result.fields?.["天气"]?.outcome, "failed");
	assert.equal(result.fields?.["AQI"]?.outcome, "failed");
	assert.deepEqual(h.vault.frontmatter(h.path), { 日期: "2024-01-01", 地点: "上海" });
});

const YAML_NOTE = [
	"---",
	"# Frontmatter comment with : and #",
	'日期: "2024-01-01"',
	"地点: 上海 # Inline comment",
	'心情: "平静: # 不解析为注释"',
	"喜欢: false",
	"标签: [日记, 旅行]",
	"---",
	"# Markdown 正文",
	"",
	"---",
	"保留这段 : 和 #",
	"",
].join("\n");

function splitYamlNote(markdown: string) {
	const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(markdown);
	assert.ok(match, "test only splits fixtures with an explicit YAML header");
	return { yaml: match[1], body: match[2] };
}

function setupYamlNote(settings: Partial<PluginSettings> = {}) {
	const fixture = splitYamlNote(YAML_NOTE);
	const h = setup(parse(fixture.yaml) as Record<string, unknown>, settings);
	let markdown = YAML_NOTE;
	h.deps.app.fileManager.processFrontMatter = async (_file, mutate) => {
		const { yaml, body } = splitYamlNote(markdown);
		const fields = parse(yaml) as Record<string, unknown>;
		mutate(fields);
		markdown = `---\n${stringify(fields)}---\n${body}`;
	};
	return {
		...h,
		getMarkdown: () => markdown,
		editMarkdown: (edit: (note: string) => string) => { markdown = edit(markdown); },
	};
}

test("a representative YAML round-trip preserves fields, special characters and Markdown body", async () => {
	const h = setupYamlNote({ weatherTemplate: '"{{condition}}": {{tmin}} # {{tmax}}' });
	const result = view(await callFill(h));
	const updated = splitYamlNote(h.getMarkdown());
	const fields = parse(updated.yaml) as Record<string, unknown>;

	assert.equal(result.status, "success");
	assert.equal(fields["天气"], '"晴": 1 # 10');
	assert.equal(fields["AQI"], "50（优）");
	assert.equal(fields["心情"], "平静: # 不解析为注释");
	assert.equal(fields["喜欢"], false);
	assert.deepEqual(fields["标签"], ["日记", "旅行"]);
	assert.equal(updated.body, splitYamlNote(YAML_NOTE).body);
});

test("a field conflict with no writable targets skips YAML serialization", async () => {
	const h = setupYamlNote();
	const weather = deferred<{ json: unknown }>();
	h.requests.handler = async (url) => {
		if (url.includes("air-quality")) {
			throw new Error("mock unavailable");
		}
		return weather.promise;
	};
	const { pending } = await startFill(h);
	h.editMarkdown((note) => note.replace("喜欢: false", '天气: "用户: # 新值"\n喜欢: false'));
	const latest = h.getMarkdown();
	weather.resolve({ json: weatherResponse("2024-01-01") });

	const result = view(await pending);
	assert.equal(result.status, "conflict");
	assert.equal(result.fields?.["天气"]?.outcome, "conflict");
	assert.equal(result.fields?.["AQI"]?.outcome, "failed");
	assert.equal(h.getMarkdown(), latest);
});
