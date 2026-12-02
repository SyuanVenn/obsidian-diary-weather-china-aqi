import { test } from "node:test";
import * as assert from "node:assert/strict";
import type { App, TFile } from "obsidian";
import {
	migrateProvenanceNamespace,
	canonicalProvenanceJson,
} from "../src/core/provenance";
import {
	migrateNoteProvenance,
	writeMigrationTransaction,
} from "../src/core/provenanceActions";
import type { ProvenanceActionDeps } from "../src/core/provenanceActions";
import { sha256HexPure } from "../src/core/provenanceHash";
import { testSettings } from "./harness/fixtures";
import { FakeClock, installWindow } from "./harness/clock";
import { SyntheticVault } from "./harness/syntheticVault";
import type {
	FieldProvenance,
	ProvenanceLocation,
	ProvenanceNamespace,
} from "../src/types";

const IDENTITY = "a".repeat(64);
const TEMPLATE_SHA = sha256HexPure("{{condition}}（{{tmin}}~{{tmax}}℃）");

function location(): ProvenanceLocation {
	return {
		alias: "上海",
		resolvedFrom: "note",
		name: "上海",
		provider: "legacy-cache",
		providerId: 0,
		timezone: "Asia/Shanghai",
		identity: IDENTITY,
	};
}

function weatherRecord(
	overrides: Partial<FieldProvenance> = {},
): FieldProvenance {
	const value = overrides.value ?? "晴（1~10℃）";
	return {
		fieldKey: "天气",
		value,
		valueSha256: sha256HexPure(value),
		date: "2024-01-01",
		location: location(),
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
		templateSha256: TEMPLATE_SHA,
		provenanceOrigin: "observed",
		...overrides,
	};
}

function namespace(
	extra: Record<string, unknown> = {},
): ProvenanceNamespace {
	return {
		schemaVersion: 1,
		writer: "diary-weather-china-aqi",
		writerVersion: "0.1.0",
		weather: {
			...weatherRecord(),
			futureRecord: "keep-me",
		} as FieldProvenance,
		...extra,
	};
}

function harness(frontmatter: Record<string, unknown>): {
	app: App;
	file: TFile;
	vault: SyntheticVault;
	deps: ProvenanceActionDeps;
} {
	installWindow(new FakeClock(Date.UTC(2024, 0, 2, 4)));
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", frontmatter);
	const app = vault.createApp(file);
	const settings = testSettings({ provenanceEnabled: true });
	const deps: ProvenanceActionDeps = {
		app,
		settings,
		getSettingsVersion: () => 1,
		now: () => "2024-01-02T04:00:00.000Z",
	};
	return { app, file, vault, deps };
}

test("current schema migrates as a pure no-op and preserves every unknown key", () => {
	const value = namespace({
		futureTop: { keep: true },
		weatherChild: 7,
	});
	const before = structuredClone(value);
	const result = migrateProvenanceNamespace(value);
	assert.equal(result.ok, true);
	if (!result.ok) {
		return;
	}
	assert.equal(result.changed, false);
	assert.equal(
		canonicalProvenanceJson(result.value),
		canonicalProvenanceJson(before),
	);
	const record = result.value.weather as Record<string, unknown>;
	assert.equal(record.futureRecord, "keep-me");
	assert.deepEqual(result.value.futureTop, { keep: true });
	assert.equal(result.value.weatherChild, 7);
});

test("future, foreign, damaged and unsupported versions are refused", () => {
	const cases: Array<[string, unknown]> = [
		["future", { ...namespace(), schemaVersion: 2 }],
		["foreign", { ...namespace(), writer: "someone-else" }],
		["missing version", { writer: "diary-weather-china-aqi" }],
		["version zero", { ...namespace(), schemaVersion: 0 }],
		[
			"damaged weather",
			{ ...namespace(), weather: { value: "晴" } },
		],
		["not an object", "diary_weather_meta: broken"],
	];
	for (const [label, value] of cases) {
		const result = migrateProvenanceNamespace(value);
		assert.equal(result.ok, false, label);
	}
});

test("migrateNoteProvenance leaves bare legacy fields untouched", async () => {
	const { app, file, vault, deps } = harness({
		日期: "2024-01-01",
		地点: "上海",
		天气: "手写天气",
	});
	let processed = 0;
	const original = app.fileManager.processFrontMatter.bind(app.fileManager);
	app.fileManager.processFrontMatter = async (target, mutate) => {
		processed++;
		return original(target, mutate);
	};

	const result = await migrateNoteProvenance(deps, file);
	assert.equal(result.status, "absent");
	assert.equal(processed, 0, "no namespace means no write and no inferred source");
	assert.deepEqual(vault.frontmatter(file.path), {
		日期: "2024-01-01",
		地点: "上海",
		天气: "手写天气",
	});
});

test("a current valid namespace migration is unchanged and writes nothing", async () => {
	const fm = {
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
		diary_weather_meta: namespace(),
	};
	const { app, file, vault, deps } = harness(fm);
	const before = structuredClone(vault.frontmatter(file.path));
	let processed = 0;
	const original = app.fileManager.processFrontMatter.bind(app.fileManager);
	app.fileManager.processFrontMatter = async (target, mutate) => {
		processed++;
		return original(target, mutate);
	};

	const result = await migrateNoteProvenance(deps, file);
	assert.equal(result.status, "unchanged");
	assert.equal(processed, 0);
	assert.deepEqual(vault.frontmatter(file.path), before);
});

test("a future namespace is refused without touching the note", async () => {
	const future = { ...namespace(), schemaVersion: 2 };
	const { file, vault, deps } = harness({
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
		diary_weather_meta: future,
	});
	const before = structuredClone(vault.frontmatter(file.path));
	const result = await migrateNoteProvenance(deps, file);
	assert.equal(result.status, "refused");
	assert.deepEqual(vault.frontmatter(file.path), before);
});

test("a throwing transaction leaves the original namespace unchanged", async () => {
	const { app, file, vault, deps } = harness({
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
		diary_weather_meta: namespace(),
	});
	const before = structuredClone(vault.frontmatter(file.path));
	app.fileManager.processFrontMatter = async () => {
		throw new Error("mock transaction failure");
	};

	const result = await writeMigrationTransaction(
		deps,
		file,
		canonicalProvenanceJson(before.diary_weather_meta),
		namespace(),
	);
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.match(result.reason, /mock transaction failure/);
	}
	assert.deepEqual(vault.frontmatter(file.path), before);
});

test("a namespace changed after the snapshot is a conflict, not an overwrite", async () => {
	const { file, vault, deps } = harness({
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
		diary_weather_meta: namespace(),
	});
	const before = structuredClone(vault.frontmatter(file.path));
	// Simulate another device writing between preview and transaction.
	vault.setFrontmatter(file.path, {
		...before,
		diary_weather_meta: {
			...namespace(),
			futureTop: { otherDevice: true },
		},
	});
	const afterRace = structuredClone(vault.frontmatter(file.path));

	const result = await writeMigrationTransaction(
		deps,
		file,
		canonicalProvenanceJson(before.diary_weather_meta),
		namespace(),
	);
	assert.equal(result.ok, false);
	assert.deepEqual(vault.frontmatter(file.path), afterRace);
});

test("a valid synthetic migration transaction writes once and stays valid", async () => {
	const { file, vault, deps } = harness({
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
		diary_weather_meta: namespace(),
	});
	const canonical = canonicalProvenanceJson(
		vault.frontmatter(file.path).diary_weather_meta,
	);
	const result = await writeMigrationTransaction(
		deps,
		file,
		canonical,
		namespace(),
	);
	assert.equal(result.ok, true);
	const after = vault.frontmatter(file.path).diary_weather_meta;
	const check = migrateProvenanceNamespace(after);
	assert.equal(check.ok, true);
});
