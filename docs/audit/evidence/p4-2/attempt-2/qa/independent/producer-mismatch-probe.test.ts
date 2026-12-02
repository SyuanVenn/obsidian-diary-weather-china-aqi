/**
 * Independent probe: does the producer ever emit a provenance location that
 * the strict validator then classifies as damaged? Uses a tolerated legacy
 * city record whose optional admin1/country are null (isUsableCityRecord does
 * not type-check them).
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import { fillNote } from "/tmp/diary-p42-qa2/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p42-qa2/src/core/noteProcessor";
import { readProvenance } from "/tmp/diary-p42-qa2/src/core/provenance";
import type { PluginSettings } from "/tmp/diary-p42-qa2/src/settings";
import { FakeClock, installWindow } from "/tmp/diary-p42-qa2/test/harness/clock";
import {
	TestRequests,
	airQualityResponse,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p42-qa2/test/harness/fixtures";
import type { TestRequestHandler } from "/tmp/diary-p42-qa2/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p42-qa2/test/harness/syntheticVault";

const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DATE = "2024-01-01";
const META = "diary_weather_meta";

test("producer emits optional location fields verbatim, including null", async () => {
	installWindow(new FakeClock(CLOCK));
	const requests = new TestRequests();
	requests.install();
	requests.handler = (async (url: string) => ({
		json: url.includes("air-quality")
			? airQualityResponse(new URL(url).searchParams.get("start_date") ?? "")
			: weatherResponse(new URL(url).searchParams.get("start_date") ?? ""),
	})) as TestRequestHandler;

	const vault = new SyntheticVault();
	const file = vault.createFile(`${DATE}.md`, {
		日期: DATE,
		地点: "上海",
	}) as TFile & { path: string };
	const settings: PluginSettings = testSettings({
		provenanceEnabled: true,
		cityAliases: { 上海: "k" },
		cityRecords: {
			k: {
				name: "上海",
				lat: 31.22222,
				lon: 121.45806,
				timezone: "Asia/Shanghai",
				provider: "legacy-cache",
				providerId: 0,
				// Runtime-tolerated values: isUsableCityRecord ignores these types.
				admin1: null,
				country: null,
			} as unknown as PluginSettings["cityRecords"][string],
		},
	});
	const version = { value: 1 };
	const deps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name: string, location: unknown) => location,
		getSettingsVersion: () => version.value,
	} as unknown as FillDeps;

	const first = await fillNote(deps, file, false);
	assert.equal(first.status, "success");
	const fm = vault.frontmatter(file.path);
	const weather = (fm[META] as Record<string, unknown>).weather as Record<
		string,
		unknown
	>;
	const location = weather.location as Record<string, unknown>;
	console.log("PROBE location.admin1 =", JSON.stringify(location.admin1));
	console.log("PROBE location.country =", JSON.stringify(location.country));
	console.log(
		"PROBE readProvenance kind =",
		readProvenance(fm, META).kind,
	);

	// A later fill cannot proceed because the producer's own output is invalid.
	const second = await fillNote(deps, file, false);
	console.log("PROBE second fill status =", second.status);
	assert.equal(readProvenance(fm, META).kind, "plugin");
});
