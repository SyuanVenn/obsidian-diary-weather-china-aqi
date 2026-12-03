import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

interface Runner {
	runFill(file: TFile, force: boolean, quiet?: boolean): Promise<string>;
}

interface SettingsHost {
	settings: ReturnType<typeof testSettings>;
}

test("all entries for the same file share one mutex", async () => {
	const clock = new FakeClock(new Date(2024, 0, 2, 12, 0, 0));
	installWindow(clock);

	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", {
		日期: "2024-01-01",
		地点: "上海",
	});
	const app = vault.createApp(file);

	const plugin = new DiaryWeatherPlugin(app, {} as never);
	await plugin.onload();
	(plugin as unknown as SettingsHost).settings = testSettings();

	const weather = deferred<{ json: unknown }>();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		return weather.promise;
	};

	const run = (plugin as unknown as Runner).runFill.bind(plugin);
	const first = run(file, false, true);
	const second = await run(file, false, true);

	assert.equal(second, "busy");
	assert.equal(requests.weatherCalls().length, 1);

	weather.resolve({ json: weatherResponse("2024-01-01") });
	assert.equal(await first, "success");
	assert.equal(requests.weatherCalls().length, 1);
	assert.equal(requests.airCalls().length, 1);
});

test("renaming a file preserves its mutex and leaves the original path reusable", async () => {
	const clock = new FakeClock(new Date(2024, 0, 2, 12, 0, 0));
	installWindow(clock);

	const requests = new TestRequests();
	requests.install();

	const originalPath = "2024-01-01.md";
	const sources = { 地点: "上海" };
	const vault = new SyntheticVault();
	const file = vault.createFile(originalPath, sources);
	const plugin = new DiaryWeatherPlugin(vault.createApp(file), {} as never);
	await plugin.onload();
	plugin.settings = testSettings();

	const weather = deferred<{ json: unknown }>();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality") ? { json: airQualityResponse(date) } : weather.promise;
	};
	const run = (plugin as unknown as Runner).runFill.bind(plugin);
	const first = run(file, false, true);
	await new Promise<void>((resolve) => setImmediate(resolve));

	vault.renameFile(originalPath, "2024-01-02.md");
	const sameFile = run(file, false, true);
	await new Promise<void>((resolve) => setImmediate(resolve));
	const replacement = vault.createFile(originalPath, sources);
	const newFile = run(replacement, false, true);

	weather.resolve({ json: weatherResponse("2024-01-01") });
	assert.deepEqual(await Promise.all([first, sameFile, newFile]), ["conflict", "busy", "success"]);
	assert.deepEqual(vault.frontmatter("2024-01-02.md"), sources);
	// P3.2 合并相同 URL 的进行中请求；两个填充任务共用同一次天气请求。
	assert.equal(requests.weatherCalls().length, 1);
});
