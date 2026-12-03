/**
 * Observation probe (not a pass/fail acceptance test): how strict validation
 * treats cross-field state coherence and origin markers. Logs the observed
 * classifications so the reviewer can decide whether a residual gap matters.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { TFile } from "obsidian";
import { fillNote } from "/tmp/diary-p43-qa3/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p43-qa3/src/core/noteProcessor";
import {
	isFieldProvenance,
	ownershipOf,
	readProvenance,
} from "/tmp/diary-p43-qa3/src/core/provenance";
import { testSettings } from "/tmp/diary-p43-qa3/test/harness/fixtures";
import { airQualityResponse, weatherResponse } from "/tmp/diary-p43-qa3/test/harness/fixtures";
import { FakeClock, installWindow } from "/tmp/diary-p43-qa3/test/harness/clock";
import { TestRequests } from "/tmp/diary-p43-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p43-qa3/test/harness/syntheticVault";

const CLOCK = Date.UTC(2024, 0, 2, 4, 0, 0);
const DATE = "2024-01-01";
const META = "diary_weather_meta";

async function actualWeatherRecord(): Promise<Record<string, unknown>> {
	installWindow(new FakeClock(CLOCK));
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url: string) => ({
		json: url.includes("air-quality")
			? airQualityResponse(new URL(url).searchParams.get("start_date") ?? "")
			: weatherResponse(new URL(url).searchParams.get("start_date") ?? ""),
	});
	const vault = new SyntheticVault();
	const file = vault.createFile(`${DATE}.md`, {
		日期: DATE,
		地点: "上海",
	});
	const deps = {
		app: vault.createApp(file),
		settings: testSettings({ provenanceEnabled: true }),
		cacheLocation: async (_n: string, location: unknown) => location,
		getSettingsVersion: () => 1,
	} as unknown as FillDeps;
	assert.equal((await fillNote(deps, file, false)).status, "success");
	const fm = vault.frontmatter(file.path);
	return structuredClone(
		(fm[META] as Record<string, unknown>).weather as Record<string, unknown>,
	);
}

test("observation: cross-field state/origin coherence in the strict validator", async () => {
	const base = await actualWeatherRecord();
	const cases: Array<[string, Record<string, unknown>]> = [
		["endpoint archive + state provisional", {
			source: { ...(base.source as Record<string, unknown>), endpoint: "archive" },
			state: "provisional",
		}],
		["endpoint forecast + state historical-model", {
			source: { ...(base.source as Record<string, unknown>), endpoint: "forecast" },
			state: "historical-model",
		}],
		["observed origin with adopted markers", {
			provenanceOrigin: "observed",
			adoptedAt: "2024-01-02T04:00:00.000Z",
			matchedAgainst: {
				endpoint: "forecast",
				fetchedAt: "2024-01-02T04:00:00.000Z",
				date: DATE,
				identity: "a".repeat(64),
				value: base.value,
			},
		}],
		["adopted-match with adoptedAt but no matchedAgainst", {
			provenanceOrigin: "adopted-match",
			adoptedAt: "2024-01-02T04:00:00.000Z",
		}],
		["adopted-match markers with a different matched value/date/identity", {
			provenanceOrigin: "adopted-match",
			adoptedAt: "2024-01-02T04:00:00.000Z",
			matchedAgainst: {
				endpoint: "forecast",
				fetchedAt: "2024-01-02T04:00:00.000Z",
				date: "2020-01-01",
				identity: "b".repeat(64),
				value: "完全不同",
			},
		}],
	];
	for (const [label, patch] of cases) {
		const record = { ...base, ...patch };
		const read = readProvenance({ [META]: { schemaVersion: 1, writer: "diary-weather-china-aqi", weather: record } }, META);
		const owned = ownershipOf(
			record as never,
			record.value,
			"天气",
		);
		console.log(
			`PROBE ${label}: isFieldProvenance=${isFieldProvenance(record)} read=${read.kind} ownership=${owned.kind}`,
		);
	}
	assert.ok(true);
});
