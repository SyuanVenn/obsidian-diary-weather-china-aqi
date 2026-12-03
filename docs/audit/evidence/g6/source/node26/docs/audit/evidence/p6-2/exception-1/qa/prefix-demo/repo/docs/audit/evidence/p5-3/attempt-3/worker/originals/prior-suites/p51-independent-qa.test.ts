/**
 * Independent P5.1 QA & Adversarial Verification Suite
 *
 * Does NOT import any worker/author test files; reuses only the synthetic
 * test harness (FakeClock, SyntheticVault, TestRequests, deferred) and
 * production implementation at /tmp/diary-p53-qa.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal, Notice, TFile } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p53-qa2/src/main";
import { CURRENT_SETTINGS_SCHEMA, DEFAULT_SETTINGS } from "/tmp/diary-p53-qa2/src/settings";
import type { PluginSettings } from "/tmp/diary-p53-qa2/src/settings";
import {
	fillNote,
	autoUpdateWeatherNote,
	type FillDeps,
} from "/tmp/diary-p53-qa2/src/core/noteProcessor";
import {
	adoptLegacyFields,
	migrateNoteProvenance,
	previewLegacyAdoption,
	previewProvenanceRemoval,
	previewProvenanceRollback,
	removeProvenanceFields,
	rollbackProvenanceFields,
	writeMigrationTransaction,
} from "/tmp/diary-p53-qa2/src/core/provenanceActions";
import {
	TaskCancelledError,
	TaskLifecycleManager,
	createTaskToken,
	isCancelledError,
} from "/tmp/diary-p53-qa2/src/core/taskLifecycle";
import {
	RequestQueue,
	RequestQueueError,
	configureRequestQueue,
	defaultRequestQueue,
	resetRequestQueue,
} from "/tmp/diary-p53-qa2/src/api/requestQueue";
import {
	OpenMeteoError,
	fetchAirQuality,
	fetchWeather,
	geocodeCity,
} from "/tmp/diary-p53-qa2/src/api/openMeteo";
import { ProvenancePreviewModal, type ProvenancePreviewOptions } from "/tmp/diary-p53-qa2/src/ui/provenancePreviewModal";
import { sha256Hex } from "/tmp/diary-p53-qa2/src/core/provenanceHash";
import { cityIdentityDigest } from "/tmp/diary-p53-qa2/src/core/provenance";
import { cityIdentityKey, cityRecordFromLocation } from "/tmp/diary-p53-qa2/src/core/cityCache";
import { CURRENT_PROVENANCE_SCHEMA, PROVENANCE_WRITER, type CityLocation, type ProvenanceNamespace } from "/tmp/diary-p53-qa2/src/types";

import { FakeClock, installWindow } from "/tmp/diary-p53-qa2/test/harness/clock";
import { deferred, type Deferred } from "/tmp/diary-p53-qa2/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "/tmp/diary-p53-qa2/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p53-qa2/test/harness/syntheticVault";

const META = DEFAULT_SETTINGS.provenanceKey;

const SHANGHAI_CODED: CityLocation = {
	...SHANGHAI,
	provider: "open-meteo-geocoding",
	providerId: 1796236,
	admin1: "Shanghai",
	country: "China",
};

interface MockElement {
	tag: string;
	text: string;
	type?: string;
	checked?: boolean;
	disabled?: boolean;
	children: MockElement[];
	listeners: Record<string, Array<() => void>>;
	empty(): void;
	createEl(tag: string, opts?: Record<string, unknown>): MockElement;
	createDiv(opts?: Record<string, unknown>): MockElement;
	addEventListener(ev: string, cb: () => void): void;
	click(): void;
}

function makeMockElement(tag = "div", opts: Record<string, unknown> = {}): MockElement {
	const el: MockElement = {
		tag,
		text: typeof opts.text === "string" ? opts.text : "",
		type: typeof opts.type === "string" ? opts.type : undefined,
		children: [],
		listeners: {},
		empty() {
			this.children.length = 0;
		},
		createEl(childTag: string, childOpts: Record<string, unknown> = {}) {
			const child = makeMockElement(childTag, childOpts);
			this.children.push(child);
			return child;
		},
		createDiv(childOpts: Record<string, unknown> = {}) {
			return this.createEl("div", childOpts);
		},
		addEventListener(ev: string, cb: () => void) {
			(this.listeners[ev] ??= []).push(cb);
		},
		click() {
			for (const cb of this.listeners["click"] ?? []) {
				cb();
			}
		},
	};
	return el;
}

function findElements(root: MockElement, pred: (el: MockElement) => boolean): MockElement[] {
	const out: MockElement[] = [];
	if (pred(root)) out.push(root);
	for (const c of root.children) out.push(...findElements(c, pred));
	return out;
}

async function flushAsyncTurns(turns = 4): Promise<void> {
	for (let i = 0; i < turns; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
	await new Promise<void>((resolve) => setTimeout(resolve, 15));
	for (let i = 0; i < 2; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
}

function createDiskStore(initial: unknown = null) {
	let raw: unknown = initial === null ? null : structuredClone(initial);
	let calls = 0;
	let gate: Deferred<void> | null = null;
	let failNext = false;
	return {
		get calls() { return calls; },
		get raw() { return raw; },
		setRaw(val: unknown) { raw = val === null ? null : structuredClone(val); },
		setGate(g: Deferred<void> | null) { gate = g; },
		setFailNext(v: boolean) { failNext = v; },
		async loadData() {
			if (gate) await gate.promise;
			return raw === null ? null : structuredClone(raw);
		},
		async saveData(data: unknown) {
			calls++;
			if (gate) await gate.promise;
			if (failNext) {
				failNext = false;
				throw new Error("disk write failed");
			}
			raw = structuredClone(data);
		},
	};
}

interface PluginInternals {
	commands: Array<{ id: string; checkCallback?: (checking: boolean) => boolean; callback?: () => void }>;
	lastCommittedSettings: PluginSettings;
	pendingRetryPatch: Record<string, unknown>;
}

async function setupPlugin(opts: {
	clockMs?: number;
	diskInitial?: unknown;
	files?: Record<string, { fm?: Record<string, unknown>; content?: string }>;
	activePath?: string;
} = {}) {
	const clock = new FakeClock(opts.clockMs ?? Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const fileMap: Record<string, TFile> = {};
	for (const [path, spec] of Object.entries(opts.files ?? {})) {
		fileMap[path] = vault.createFile(path, spec.fm ?? {}, spec.content ?? "");
	}
	let activeFile: TFile | null = opts.activePath ? fileMap[opts.activePath] ?? null : null;
	const app = vault.createApp();
	(app.workspace as unknown as { getActiveFile: () => TFile | null }).getActiveFile = () => activeFile;

	const disk = createDiskStore(opts.diskInitial ?? null);
	const plugin = new DiaryWeatherPlugin(app, { id: "diary-weather-china-aqi", version: "0.1.0" } as never);
	plugin.loadData = () => disk.loadData();
	plugin.saveData = (d: unknown) => disk.saveData(d);
	await plugin.onload();

	const internals = plugin as unknown as PluginInternals;
	return {
		clock,
		requests,
		vault,
		app,
		disk,
		plugin,
		internals,
		fileMap,
		setActiveFile(f: TFile | null) { activeFile = f; },
		getCommand(id: string) {
			const cmd = internals.commands.find((c) => c.id === id);
			assert.ok(cmd, `missing command ${id}`);
			return cmd;
		},
	};
}

function geocodeSingleResponse(name = "杭州") {
	return {
		results: [
			{
				id: 1808926,
				name,
				latitude: 30.29365,
				longitude: 120.16142,
				timezone: "Asia/Shanghai",
				admin1: "Zhejiang",
				country: "China",
			},
		],
	};
}

// ---------------------------------------------------------------------------
// 1. fillNote & autoUpdateWeatherNote: every await boundary + fallback/pending
// ---------------------------------------------------------------------------

test("QA-1: fillNote cancels cleanly at EVERY boundary (pre-start, cache-hit, queue, geocode, cacheLocation, weather, between weather&AQI, AQI, native WebCrypto hashing, pre-commit callback) without defaultCity fallback or stale writes", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const baseSettings = testSettings({
		defaultCity: "上海",
		provenanceEnabled: true,
		savedLocations: { 上海: { ...SHANGHAI_CODED } },
	});

	// A) Cancel BEFORE first await -> 0 requests, 0 writes, no defaultCity write
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {});
		const token = createTaskToken("fill");
		token.cancel();
		const res = await fillNote(
			{
				app: vault.createApp(file),
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		assert.equal(res.status, "cancelled");
		assert.deepEqual(res.updated, []);
		assert.equal(requests.calls.length, 0);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
	}

	// B) Cancel on RequestQueue cache-hit -> must reject as cancelled, not deliver cached value
	{
		resetRequestQueue();
		configureRequestQueue({ maxAttempts: 1, cacheTtlMs: 60_000, circuitFailureThreshold: 0 });
		requests.calls.length = 0;
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
			return { json: weatherResponse("2026-03-10") };
		};
		// Warm cache
		await fetchWeather(SHANGHAI_CODED, "2026-03-10");
		await fetchAirQuality(SHANGHAI_CODED, "2026-03-10");
		const warmedCalls = requests.calls.length;
		assert.equal(warmedCalls, 2);

		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {}); // blank location -> would write defaultCity if not cancelled
		const token = createTaskToken("fill");
		token.cancel();
		const res = await fillNote(
			{
				app: vault.createApp(file),
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		assert.equal(res.status, "cancelled");
		assert.equal(requests.calls.length, warmedCalls);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
		requests.install();
	}

	// C) Cancel DURING geocodeCity -> 0 cacheLocation calls, 0 weather/AQI, 0 defaultCity write
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", { 地点: "杭州" });
		const geoGate = deferred<{ json: unknown }>();
		requests.calls.length = 0;
		requests.handler = () => geoGate.promise;
		let cacheCalls = 0;
		const token = createTaskToken("fill");
		const p = fillNote(
			{
				app: vault.createApp(file),
				settings: testSettings({ defaultCity: "上海", savedLocations: {} }),
				cacheLocation: async () => {
					cacheCalls++;
					return SHANGHAI_CODED;
				},
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		await flushAsyncTurns(2);
		assert.equal(requests.geoCalls().length, 1);
		token.cancel();
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.equal(cacheCalls, 0);
		assert.equal(requests.weatherCalls().length, 0);
		assert.equal(requests.airCalls().length, 0);
		// Settle physical geocode late
		geoGate.resolve({ json: geocodeSingleResponse("杭州") });
		await flushAsyncTurns(2);
		assert.equal(cacheCalls, 0);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), { 地点: "杭州" });
	}

	// D) Cancel DURING cacheLocation -> 0 weather/AQI, 0 frontmatter write
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", { 地点: "杭州" });
		requests.calls.length = 0;
		requests.handler = async () => ({ json: geocodeSingleResponse("杭州") });
		const cacheGate = deferred<CityLocation | null>();
		const token = createTaskToken("fill");
		const p = fillNote(
			{
				app: vault.createApp(file),
				settings: testSettings({ savedLocations: {} }),
				cacheLocation: () => cacheGate.promise,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		await flushAsyncTurns(2);
		token.cancel();
		cacheGate.resolve({ name: "杭州", lat: 30.29, lon: 120.16, timezone: "Asia/Shanghai" });
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.equal(requests.weatherCalls().length, 0);
		assert.equal(requests.airCalls().length, 0);
	}

	// E) Cancel DURING fetchWeather (even when weather errors AFTER cancel) -> 0 AQI, 0 defaultCity fallback
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {}); // blank location -> defaultCity fallback normally writes on error
		const weatherGate = deferred<{ json: unknown; status?: number }>();
		requests.calls.length = 0;
		requests.handler = () => weatherGate.promise;
		const token = createTaskToken("fill");
		const p = fillNote(
			{
				app: vault.createApp(file),
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		await flushAsyncTurns(2);
		assert.equal(requests.weatherCalls().length, 1);
		token.cancel();
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.equal(requests.airCalls().length, 0);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
		weatherGate.resolve({ json: {}, status: 500 });
		await flushAsyncTurns(2);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
	}

	// F) Cancel BETWEEN fetchWeather & fetchAirQuality (via now() after weather succeeds) -> 0 AQI, 0 weather write
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {});
		requests.calls.length = 0;
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
			return { json: weatherResponse("2026-03-10") };
		};
		const token = createTaskToken("fill");
		let nowCalls = 0;
		const res = await fillNote(
			{
				app: vault.createApp(file),
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
				now: () => {
					nowCalls++;
					if (nowCalls === 1) token.cancel();
					return "2026-03-10T04:00:00.000Z";
				},
			},
			file,
			false,
		);
		assert.equal(res.status, "cancelled");
		assert.equal(requests.weatherCalls().length, 1);
		assert.equal(requests.airCalls().length, 0);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
	}

	// G) Cancel DURING fetchAirQuality -> 0 writes (neither weather nor defaultCity)
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {});
		const aqiGate = deferred<{ json: unknown; status?: number }>();
		requests.calls.length = 0;
		requests.handler = (url) => {
			if (url.includes("air-quality")) return aqiGate.promise;
			return Promise.resolve({ json: weatherResponse("2026-03-10") });
		};
		const token = createTaskToken("fill");
		const p = fillNote(
			{
				app: vault.createApp(file),
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		await flushAsyncTurns(2);
		assert.equal(requests.airCalls().length, 1);
		token.cancel();
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
		aqiGate.resolve({ json: {}, status: 500 });
		await flushAsyncTurns(2);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
	}

	// H) Cancel DURING provenance hashing (both location/weather/AQI hash steps using real WebCrypto + deferred)
	for (const cancelAtHashCall of [1, 2, 3, 4, 5]) {
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {});
		requests.calls.length = 0;
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
			return { json: weatherResponse("2026-03-10") };
		};
		let pfmCalled = false;
		const app = vault.createApp(file);
		const origPfm = app.fileManager.processFrontMatter.bind(app.fileManager);
		app.fileManager.processFrontMatter = async (f, cb) => {
			pfmCalled = true;
			return origPfm(f, cb);
		};
		const token = createTaskToken("fill");
		let hashCount = 0;
		const hashGate = deferred<void>();
		const p = fillNote(
			{
				app,
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
				hash: async (input: string) => {
					const idx = ++hashCount;
					const digest = await sha256Hex(input);
					if (idx === cancelAtHashCall) {
						token.cancel();
						await hashGate.promise;
					}
					return digest;
				},
			},
			file,
			false,
		);
		await flushAsyncTurns(3);
		hashGate.resolve();
		const res = await p;
		assert.equal(res.status, "cancelled", `hash step ${cancelAtHashCall} must cancel`);
		assert.equal(pfmCalled, false, `hash step ${cancelAtHashCall} must not enter processFrontMatter`);
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), {});
	}

	// I) Cancel INSIDE queued processFrontMatter callback BEFORE any mutation
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", { 用户备注: "保留" });
		requests.calls.length = 0;
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
			return { json: weatherResponse("2026-03-10") };
		};
		const token = createTaskToken("fill");
		const app = vault.createApp(file);
		const pfmGate = deferred<void>();
		let callbackMutated = false;
		app.fileManager.processFrontMatter = async (f, cb) => {
			await pfmGate.promise;
			const copy = { ...vault.frontmatter(f.path) };
			cb(copy);
			callbackMutated = true;
			vault.setFrontmatter(f.path, copy);
		};
		const p = fillNote(
			{
				app,
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		await flushAsyncTurns(4);
		token.cancel();
		pfmGate.resolve();
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.equal(callbackMutated, false, "callback must throw before any mutation");
		assert.deepEqual(vault.frontmatter("2026-03-10.md"), { 用户备注: "保留" });
	}

	// J) Cancel BEFORE RequestQueue dispatch (queued behind maxConcurrency=1) -> never dispatches physical request
	{
		resetRequestQueue();
		configureRequestQueue({ maxConcurrency: 1, maxAttempts: 1, cacheTtlMs: 0, circuitFailureThreshold: 0 });
		requests.calls.length = 0;
		const blocker = deferred<{ json: unknown }>();
		requests.handler = (url) => {
			if (url.includes("2026-03-09")) return blocker.promise;
			return Promise.resolve({ json: weatherResponse("2026-03-10") });
		};
		const blockerP = fetchWeather(SHANGHAI_CODED, "2026-03-09");
		await flushAsyncTurns(1);

		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {});
		const token = createTaskToken("fill");
		const p = fillNote(
			{
				app: vault.createApp(file),
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		await flushAsyncTurns(1);
		token.cancel();
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.equal(requests.calls.length, 1, "queued fillNote must never dispatch after cancel");
		blocker.resolve({ json: weatherResponse("2026-03-09") });
		await blockerP;
		assert.equal(requests.calls.length, 1);
		requests.install();
	}

	// K) Post-commit cancel on fillNote retains actual updated fields & status="success"
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", {});
		requests.calls.length = 0;
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
			return { json: weatherResponse("2026-03-10") };
		};
		const token = createTaskToken("fill");
		const app = vault.createApp(file);
		app.fileManager.processFrontMatter = async (f, cb) => {
			const copy = { ...vault.frontmatter(f.path) };
			cb(copy);
			vault.setFrontmatter(f.path, copy);
			token.cancel("user-cancelled");
		};
		const res = await fillNote(
			{
				app,
				settings: baseSettings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
			false,
		);
		assert.equal(res.status, "success");
		assert.deepEqual(res.updated, ["地点", "天气", "AQI"]);
		assert.equal(vault.frontmatter("2026-03-10.md")["天气"], "晴（1~10℃）");
	}
});

test("QA-2: autoUpdateWeatherNote cancels at hash/fetch/error-pending/inside-callback without stale pending; post-commit cancel retains actual metadata/value writes", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const settings = testSettings({
		provenanceEnabled: true,
		autoUpdateWeatherArchive: true,
		savedLocations: { 上海: { ...SHANGHAI_CODED } },
	});
	const locDigest = await cityIdentityDigest(
		cityIdentityKey(cityRecordFromLocation("上海", SHANGHAI_CODED)),
		SHANGHAI_CODED.timezone,
	);
	const tplHash = await sha256Hex(settings.weatherTemplate);
	const valHash = await sha256Hex("晴（1~10℃）");

	function makeOwnedVault(noteDate = "2026-03-01") {
		const vault = new SyntheticVault();
		const ns: ProvenanceNamespace = {
			schemaVersion: CURRENT_PROVENANCE_SCHEMA,
			writer: PROVENANCE_WRITER,
			writerVersion: "0.1.0",
			weather: {
				fieldKey: "天气",
				value: "晴（1~10℃）",
				valueSha256: valHash,
				date: noteDate,
				location: {
					alias: "上海",
					resolvedFrom: "note",
					name: "上海",
					provider: "open-meteo-geocoding",
					providerId: 1796236,
					identity: locDigest,
					timezone: "Asia/Shanghai",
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
				fetchedAt: `${noteDate}T08:00:00.000Z`,
				state: "provisional",
				stateBasis: "endpoint+plugin-policy",
				coverage: {
					kind: "weather-daily",
					expectedDays: 1,
					validDays: 1,
					fields: ["weather_code", "temperature_2m_max", "temperature_2m_min"],
				},
				templateSha256: tplHash,
				provenanceOrigin: "observed",
			},
		};
		const file = vault.createFile(`${noteDate}.md`, {
			地点: "上海",
			天气: "晴（1~10℃）",
			[META]: ns,
		});
		return { vault, file };
	}

	// A) Cancel during cityIdentityDigest (hash #1) and templateSha256 (hash #2) and newRecord (hash #3/4)
	for (const cancelOnHash of [1, 2, 3, 4]) {
		const { vault, file } = makeOwnedVault();
		requests.calls.length = 0;
		requests.handler = async () => ({ json: weatherResponse("2026-03-01", { tmax: 8.2 }) });
		const token = createTaskToken("archive-update");
		let h = 0;
		const res = await autoUpdateWeatherNote(
			{
				app: vault.createApp(file),
				settings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
				hash: async (s) => {
					h++;
					if (h === cancelOnHash) token.cancel();
					return sha256Hex(s);
				},
			},
			file,
		);
		assert.equal(res.status, "cancelled", `hash #${cancelOnHash}`);
		assert.equal(res.metadataUpdated, false);
		assert.equal(res.pendingRecorded, false);
		assert.equal(vault.frontmatter("2026-03-01.md")["天气"], "晴（1~10℃）");
	}

	// B) Archive error AFTER cancel must NOT write pending
	{
		const { vault, file } = makeOwnedVault();
		const gate = deferred<{ json: unknown; status?: number }>();
		requests.calls.length = 0;
		requests.handler = () => gate.promise;
		const token = createTaskToken("archive-update");
		const p = autoUpdateWeatherNote(
			{
				app: vault.createApp(file),
				settings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
		);
		await flushAsyncTurns(3);
		token.cancel();
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.equal(res.pendingRecorded, false);
		gate.resolve({ json: {}, status: 502 });
		await flushAsyncTurns(2);
		const ns = vault.frontmatter("2026-03-01.md")[META] as ProvenanceNamespace;
		assert.equal(ns.weather?.pending, undefined);
	}

	// C) Cancel inside writePending's queued processFrontMatter callback -> zero pending write
	{
		const { vault, file } = makeOwnedVault();
		requests.calls.length = 0;
		requests.handler = async () => ({ json: {}, status: 500 });
		const app = vault.createApp(file);
		const pfmGate = deferred<void>();
		app.fileManager.processFrontMatter = async (f, cb) => {
			await pfmGate.promise;
			const copy = { ...vault.frontmatter(f.path) };
			cb(copy);
			vault.setFrontmatter(f.path, copy);
		};
		const token = createTaskToken("archive-update");
		const p = autoUpdateWeatherNote(
			{
				app,
				settings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
		);
		await flushAsyncTurns(3);
		token.cancel();
		pfmGate.resolve();
		const res = await p;
		assert.equal(res.status, "cancelled");
		assert.equal(res.metadataUpdated, false);
		assert.equal(res.pendingRecorded, false);
		const ns = vault.frontmatter("2026-03-01.md")[META] as ProvenanceNamespace;
		assert.equal(ns.weather?.pending, undefined);
	}

	// D) Non-cancelled failure still records metadata-only pending truthfully; post-commit cancel on writePending reports metadataUpdated=true
	{
		const { vault, file } = makeOwnedVault();
		requests.calls.length = 0;
		requests.handler = async () => ({ json: {}, status: 500 });
		const app = vault.createApp(file);
		const token = createTaskToken("archive-update");
		app.fileManager.processFrontMatter = async (f, cb) => {
			const copy = { ...vault.frontmatter(f.path) };
			cb(copy);
			vault.setFrontmatter(f.path, copy);
			// Cancel AFTER commit while processFrontMatter resolves
			token.cancel("user-cancelled");
		};
		const res = await autoUpdateWeatherNote(
			{
				app,
				settings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
		);
		assert.equal(res.status, "failed");
		assert.equal(res.metadataUpdated, true);
		assert.equal(res.pendingRecorded, true);
		const ns = vault.frontmatter("2026-03-01.md")[META] as ProvenanceNamespace;
		assert.equal(ns.weather?.pending?.reasonKind, "http");
	}

	// E) Post-commit cancel on archive update retains actual updated fields & status="updated"
	{
		const { vault, file } = makeOwnedVault();
		requests.calls.length = 0;
		requests.handler = async () => ({ json: weatherResponse("2026-03-01", { tmax: 12.1 }) });
		const app = vault.createApp(file);
		const token = createTaskToken("archive-update");
		app.fileManager.processFrontMatter = async (f, cb) => {
			const copy = { ...vault.frontmatter(f.path) };
			cb(copy);
			vault.setFrontmatter(f.path, copy);
			token.cancel("user-cancelled");
		};
		const res = await autoUpdateWeatherNote(
			{
				app,
				settings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => 1,
				token,
			},
			file,
		);
		assert.equal(res.status, "updated");
		assert.deepEqual(res.updated, ["天气"]);
		assert.equal(res.metadataUpdated, true);
		assert.equal(vault.frontmatter("2026-03-01.md")["天气"], "晴（1~12℃）");
	}
});

// ---------------------------------------------------------------------------
// 2. RequestQueue honest cancellation, slot retention, epoch reset, dedup
// ---------------------------------------------------------------------------

test("QA-3: RequestQueue honest cancellation: logical reject immediately, withTimeout timer removed, physical slots retained until settled, late 500/429 does not trip circuit, dedup waiters & cache-hit", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	configureRequestQueue({
		maxConcurrency: 2,
		maxAttempts: 1,
		cacheTtlMs: 60_000,
		circuitFailureThreshold: 1,
		circuitCooldownMs: 30_000,
	});

	// A) Two hung physical requests cancelled -> logical callers reject immediately, timers removed, slots retained!
	const g1 = deferred<{ json: unknown; status?: number }>();
	const g2 = deferred<{ json: unknown; status?: number }>();
	const g3 = deferred<{ json: unknown; status?: number }>();
	requests.handler = (url) => {
		if (url.includes("2026-03-01")) return g1.promise;
		if (url.includes("2026-03-02")) return g2.promise;
		if (url.includes("2026-03-03")) return g3.promise;
		return Promise.resolve({ json: weatherResponse(startDateOf(url)) });
	};

	const t1 = createTaskToken("fill");
	const t2 = createTaskToken("fill");
	const p1 = fetchWeather(SHANGHAI_CODED, "2026-03-01", { signal: t1 });
	const p2 = fetchWeather(SHANGHAI_CODED, "2026-03-02", { signal: t2 });
	await flushAsyncTurns(1);
	assert.equal(requests.active, 2);
	assert.equal(clock.pendingTimers(), 2, "2 withTimeout timers active before cancel");

	t1.cancel();
	t2.cancel();
	await assert.rejects(p1, (e: unknown) => e instanceof OpenMeteoError && e.kind === "cancelled");
	await assert.rejects(p2, (e: unknown) => e instanceof OpenMeteoError && e.kind === "cancelled");
	assert.equal(clock.pendingTimers(), 0, "withTimeout timers MUST be removed on logical cancel");
	assert.equal(requests.active, 2, "physical requests still active; no fake physical abort");

	// Advancing clock past 15s must not fire any removed timeout timers
	clock.advance(20_000);
	assert.equal(clock.pendingTimers(), 0);

	// New logical tasks MUST NOT bypass maxConcurrency=2 while physical slots are occupied
	const p3 = fetchWeather(SHANGHAI_CODED, "2026-03-03");
	const p4 = fetchWeather(SHANGHAI_CODED, "2026-03-04");
	await flushAsyncTurns(1);
	assert.equal(requests.weatherCalls().length, 2, "p3 and p4 must remain queued");

	// Settle first hung request with HTTP 500 -> ONLY ONE slot opens (p3 starts, p4 still waits!), AND circuit must NOT open!
	g1.resolve({ json: {}, status: 500 });
	await flushAsyncTurns(2);
	assert.equal(requests.weatherCalls().length, 3, "only p3 dispatched after 1 slot opened");
	g3.resolve({ json: weatherResponse("2026-03-03") });
	assert.equal((await p3).route, "archive");

	// Settle second hung request with 200 -> second slot opens, p4 dispatches, AND late 2026-03-02 response must NOT populate cache!
	g2.resolve({ json: weatherResponse("2026-03-02", { tmax: 99 }) });
	await flushAsyncTurns(2);
	assert.equal((await p4).route, "archive");
	assert.equal(requests.weatherCalls().length, 4);

	// Requesting 2026-03-02 now must hit network (not late cancelled cache)
	requests.handler = async (url) => ({ json: weatherResponse(startDateOf(url), { tmax: 15.2 }) });
	const p2Fresh = await fetchWeather(SHANGHAI_CODED, "2026-03-02");
	assert.equal(p2Fresh.tmax, 15);
	assert.equal(requests.weatherCalls().length, 5);

	// B) Shared same-key dedup waiters: cancel 1 -> other stays live and caches; cancel all -> no late cache write
	const dedupQueue = new RequestQueue({
		maxConcurrency: 2,
		maxAttempts: 1,
		cacheTtlMs: 60_000,
		scheduler: {
			setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
			clearTimeout: (h) => clock.clearTimeout(h as number),
			now: () => clock.now(),
		},
	});
	const dShared = deferred<string>();
	let sharedAttemptCount = 0;
	const sigA = new AbortController();
	const sigB = new AbortController();
	const wA = dedupQueue.run("shared-k", () => {
		sharedAttemptCount++;
		return { result: dShared.promise, settled: dShared.promise.then(() => undefined, () => undefined) };
	}, { signal: sigA.signal });
	const wB = dedupQueue.run("shared-k", () => {
		sharedAttemptCount++;
		return { result: dShared.promise, settled: dShared.promise.then(() => undefined, () => undefined) };
	}, { signal: sigB.signal });
	assert.equal(sharedAttemptCount, 1);

	sigA.abort();
	await assert.rejects(wA, (e: unknown) => e instanceof RequestQueueError && e.kind === "cancelled");
	dShared.resolve("shared-ok");
	assert.equal(await wB, "shared-ok");

	// Cancelled caller on cached key must still reject
	const sigCached = new AbortController();
	sigCached.abort();
	await assert.rejects(
		dedupQueue.run("shared-k", () => ({ result: Promise.resolve("bad") }), { signal: sigCached.signal }),
		(e: unknown) => e instanceof RequestQueueError && e.kind === "cancelled",
	);

	// All waiters cancelled -> no late cache write
	const dAllCancel = deferred<string>();
	let allCancelAttempts = 0;
	const s1 = new AbortController();
	const s2 = new AbortController();
	const r1 = dedupQueue.run("all-cancel-k", () => {
		allCancelAttempts++;
		return { result: dAllCancel.promise, settled: dAllCancel.promise.then(() => undefined, () => undefined) };
	}, { signal: s1.signal });
	const r2 = dedupQueue.run("all-cancel-k", () => {
		allCancelAttempts++;
		return { result: dAllCancel.promise, settled: dAllCancel.promise.then(() => undefined, () => undefined) };
	}, { signal: s2.signal });
	s1.abort();
	s2.abort();
	await assert.rejects(r1, (e: unknown) => e instanceof RequestQueueError && e.kind === "cancelled");
	await assert.rejects(r2, (e: unknown) => e instanceof RequestQueueError && e.kind === "cancelled");
	dAllCancel.resolve("late-do-not-cache");
	await flushAsyncTurns(1);
	const r3 = await dedupQueue.run("all-cancel-k", () => {
		allCancelAttempts++;
		return { result: Promise.resolve("fresh-after-all-cancel") };
	});
	assert.equal(r3, "fresh-after-all-cancel");
	assert.equal(allCancelAttempts, 2);

	// C) resetState() epoch isolation: old failure cannot open circuit or corrupt slots/cache in new epoch
	const epochQueue = new RequestQueue({
		maxConcurrency: 1,
		maxAttempts: 1,
		cacheTtlMs: 60_000,
		circuitFailureThreshold: 1,
		circuitCooldownMs: 30_000,
		scheduler: {
			setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
			clearTimeout: (h) => clock.clearTimeout(h as number),
			now: () => clock.now(),
		},
	});
	const oldFailGate = deferred<string>();
	let epochAttempts = 0;
	const oldReq = epochQueue.run("ep-k1", () => {
		epochAttempts++;
		return { result: oldFailGate.promise, settled: oldFailGate.promise.then(() => undefined, () => undefined) };
	});
	epochQueue.resetState();
	await assert.rejects(oldReq, (e: unknown) => e instanceof RequestQueueError && e.kind === "cancelled");

	const newGate = deferred<string>();
	const newReq1 = epochQueue.run("ep-k2", () => {
		epochAttempts++;
		return { result: newGate.promise, settled: newGate.promise.then(() => undefined, () => undefined) };
	});
	const newReq2 = epochQueue.run("ep-k3", () => {
		epochAttempts++;
		return { result: Promise.resolve("ep-v3") };
	});
	await flushAsyncTurns(1);
	assert.equal(epochAttempts, 2, "newReq2 queued behind newReq1 (maxConcurrency=1)");

	// Old epoch failure settles -> MUST NOT release newReq1's slot or trip circuit!
	oldFailGate.reject(new Error("boom-old-epoch"));
	await flushAsyncTurns(1);
	assert.equal(epochAttempts, 2, "stale failure must NOT free new epoch slot");
	assert.equal(epochQueue.getStats().failures, 0);
	assert.equal(epochQueue.getStats().circuitOpens, 0);

	newGate.resolve("ep-v2");
	assert.equal(await newReq1, "ep-v2");
	assert.equal(await newReq2, "ep-v3");
});

// ---------------------------------------------------------------------------
// 3. Real entry paths, cancel command, create/metadata poll, reload same & fresh
// ---------------------------------------------------------------------------

test("QA-4: registered commands (manual, force, archive, cancel), auto-create delay & metadata poll cancellation, onload/onunload idempotency", async () => {
	const notePath = "日记/2026-03-10.md";
	const ctx = await setupPlugin({
		clockMs: Date.UTC(2026, 2, 10, 4, 0, 0),
		diskInitial: {
			settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
			cityCacheVersion: 1,
			diaryFolder: "日记",
			defaultCity: "上海",
			autoFillOnCreate: true,
			autoFillDelayMs: 800,
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
			cityRecords: { [cityIdentityKey(cityRecordFromLocation("上海", SHANGHAI_CODED))]: cityRecordFromLocation("上海", SHANGHAI_CODED) },
			cityAliases: { 上海: cityIdentityKey(cityRecordFromLocation("上海", SHANGHAI_CODED)) },
		},
		files: {
			[notePath]: { fm: {} },
		},
		activePath: notePath,
	});

	const cancelCmd = ctx.getCommand("cancel-running-tasks");
	const fillCmd = ctx.getCommand("fill-current-note");
	const forceCmd = ctx.getCommand("force-refresh-current-note");
	const archiveCmd = ctx.getCommand("update-current-note-archived-weather");

	// Idle: cancel command checkCallback(true) is false
	assert.equal(cancelCmd.checkCallback?.(true), false);

	// 1) Registered manual fill command -> cancel via registered cancel-running-tasks command
	const weatherGate = deferred<{ json: unknown }>();
	ctx.requests.handler = () => weatherGate.promise;
	assert.equal(fillCmd.checkCallback?.(true), true);
	assert.equal(fillCmd.checkCallback?.(false), true);
	await flushAsyncTurns(1);
	assert.equal(ctx.plugin.getActiveTaskCount(), 1);
	assert.equal(cancelCmd.checkCallback?.(true), true);
	assert.equal(cancelCmd.checkCallback?.(false), true);
	await flushAsyncTurns(1);
	assert.equal(ctx.plugin.getActiveTaskCount(), 0);
	assert.deepEqual(ctx.vault.frontmatter(notePath), {});
	weatherGate.resolve({ json: weatherResponse("2026-03-10") });
	await flushAsyncTurns(2);
	assert.deepEqual(ctx.vault.frontmatter(notePath), {});

	// 2) Normal fill + force refresh + archive command still work end-to-end when not cancelled
	ctx.requests.calls.length = 0;
	let tmax = 10.4;
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		return { json: weatherResponse(date, { tmax }) };
	};
	assert.equal(fillCmd.checkCallback?.(false), true);
	await flushAsyncTurns(4);
	assert.equal(ctx.vault.frontmatter(notePath)["天气"], "晴（1~10℃）");
	assert.equal(ctx.vault.frontmatter(notePath)["AQI"], "50（优）");

	tmax = 14.2;
	assert.equal(forceCmd.checkCallback?.(false), true);
	await flushAsyncTurns(4);
	assert.equal(ctx.vault.frontmatter(notePath)["天气"], "晴（1~14℃）");

	// Advance clock forward past T-6 (2026-03-10 -> 2026-03-19) and test archive command on notePath
	ctx.clock.advance(9 * 86_400_000);
	tmax = 16.1;
	assert.equal(archiveCmd.checkCallback?.(false), true);
	await flushAsyncTurns(4);
	assert.equal(ctx.vault.frontmatter(notePath)["天气"], "晴（1~16℃）");

	// 3) Auto-create during metadataCache wait (getFileCache returns null initially) -> cancel stops polling immediately!
	ctx.requests.calls.length = 0;
	const newAutoFile = ctx.vault.createFile("日记/2026-03-11.md", {});
	const origGetCache = ctx.app.metadataCache.getFileCache.bind(ctx.app.metadataCache);
	ctx.app.metadataCache.getFileCache = (f) => (f === newAutoFile ? null : origGetCache(f));

	ctx.vault.emitCreate(newAutoFile);
	await flushAsyncTurns(1);
	assert.equal(ctx.clock.pendingTimers(), 1, "auto-fill initial delay timer owned");
	ctx.clock.advance(800); // fires initial delay, enters waitForMetadataCache
	await flushAsyncTurns(1);
	assert.equal(ctx.clock.pendingTimers(), 1, "metadata poll timer owned");
	// Cancel via command while polling metadata
	assert.equal(cancelCmd.checkCallback?.(true), true);
	assert.equal(cancelCmd.checkCallback?.(false), true);
	await flushAsyncTurns(1);
	assert.equal(ctx.clock.pendingTimers(), 0, "metadata poll timer cleaned immediately on cancel");
	assert.equal(ctx.requests.calls.length, 0);

	// Restore getFileCache and test unload detaching create listener + repeated unload idempotency
	ctx.app.metadataCache.getFileCache = origGetCache;
	assert.equal(ctx.vault.listenerCount("create"), 1);
	ctx.plugin.onunload();
	ctx.plugin.unload();
	ctx.plugin.onunload();
	assert.equal(ctx.vault.listenerCount("create"), 0, "create listener detached on unload");
	assert.equal(ctx.clock.pendingTimers(), 0);
	assert.equal(ctx.plugin.getGeneration(), 0);

	// Emitting create after unload must create zero tasks/timers
	ctx.vault.emitCreate(ctx.vault.createFile("日记/2026-03-12.md", {}));
	await flushAsyncTurns(1);
	assert.equal(ctx.plugin.getActiveTaskCount(), 0);
	assert.equal(ctx.clock.pendingTimers(), 0);
});

test("QA-5: same-instance & fresh-instance reload: old hung hash/fetch/modal cannot release new file lock, write to vault, or leak cache; onunload during onload aborts cleanly", async () => {
	const notePath = "日记/2026-03-10.md";
	const ctx = await setupPlugin({
		clockMs: Date.UTC(2026, 2, 10, 4, 0, 0),
		diskInitial: {
			settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
			cityCacheVersion: 1,
			diaryFolder: "日记",
			defaultCity: "上海",
			provenanceEnabled: true,
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
		},
		files: {
			[notePath]: { fm: { 地点: "上海", 天气: "晴（1~10℃）" } },
			"日记/2026-03-11.md": { fm: {} },
		},
		activePath: notePath,
	});

	// A) Same-instance reload: Gen1 holds file lock while awaiting hung processFrontMatter / fetch;
	// unload -> onload (Gen2) -> Gen2 acquires lock on SAME file -> Gen1 finally settles -> Gen3 MUST get busy!
	const lockFile = ctx.fileMap["日记/2026-03-11.md"];
	const gen1PfmGate = deferred<void>();
	const gen2FetchGate = deferred<{ json: unknown }>();
	let pfmCalls = 0;
	const origPfm = ctx.app.fileManager.processFrontMatter.bind(ctx.app.fileManager);
	ctx.app.fileManager.processFrontMatter = async (f, cb) => {
		pfmCalls++;
		if (pfmCalls === 1) {
			await gen1PfmGate.promise;
		}
		return origPfm(f, cb);
	};
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		if (ctx.plugin.getGeneration() === 2) return gen2FetchGate.promise;
		return { json: weatherResponse(date) };
	};

	ctx.setActiveFile(lockFile);
	const gen1FillCmd = ctx.getCommand("fill-current-note");
	gen1FillCmd.checkCallback?.(false);
	await flushAsyncTurns(4);
	assert.equal(pfmCalls, 1, "Gen1 entered processFrontMatter and is holding lock on gate");

	// Unload Gen1 and reload SAME plugin instance -> Gen2
	ctx.plugin.onunload();
	assert.equal(ctx.plugin.getGeneration(), 0);
	await ctx.plugin.onload();
	assert.equal(ctx.plugin.getGeneration(), 2);

	// Gen2 starts fill on the SAME file (and rename file mid-flight to verify TFile object identity lock!)
	const gen2FillCmd = ctx.getCommand("fill-current-note");
	gen2FillCmd.checkCallback?.(false);
	await flushAsyncTurns(2);
	ctx.vault.renameFile("日记/2026-03-11.md", "日记/归档/2026-03-11.md");

	// Now settle Gen1's old processFrontMatter -> Gen1 callback throws TaskCancelledError, Gen1 finally calls releaseFileLock!
	gen1PfmGate.resolve();
	await flushAsyncTurns(3);
	assert.deepEqual(ctx.vault.frontmatter("日记/归档/2026-03-11.md"), {});

	// Third task in Gen2 MUST still see busy because Gen1's finally could NOT release Gen2's lock!
	assert.equal(await ctx.plugin.runArchiveUpdate(lockFile, true), "busy");

	// Settle Gen2 fetch -> renamed note aborts as conflict (Phase 2 write safety), lock is now released
	gen2FetchGate.resolve({ json: weatherResponse("2026-03-11") });
	await flushAsyncTurns(4);
	assert.deepEqual(ctx.vault.frontmatter("日记/归档/2026-03-11.md"), {});
	// Now Gen2 can acquire lock on the renamed file and fill it cleanly
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		return { json: weatherResponse(date) };
	};
	assert.equal(gen2FillCmd.checkCallback?.(false), true);
	await flushAsyncTurns(4);
	assert.equal(ctx.vault.frontmatter("日记/归档/2026-03-11.md")["天气"], "晴（1~10℃）");

	// B) Modal retained callback across same-instance reload + fresh-instance reload
	const opened: Array<{ el: MockElement; opts: ProvenancePreviewOptions }> = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal & { options?: ProvenancePreviewOptions }) {
		const el = makeMockElement("div");
		this.contentEl = el as unknown as HTMLElement;
		this.onOpen();
		if (this.options) opened.push({ el, opts: this.options });
	};
	try {
		ctx.requests.handler = async (url) => {
			const date = startDateOf(url);
			if (url.includes("air-quality")) return { json: airQualityResponse(date) };
			return { json: weatherResponse(date) };
		};
		const adoptFile = ctx.fileMap[notePath];
		ctx.setActiveFile(adoptFile);
		assert.equal(await ctx.plugin.runAdoptionPreview(adoptFile), "previewed");
		assert.equal(opened.length, 1);

		const retainedBtn = findElements(opened[0].el, (e) => e.tag === "button" && e.text === "确认采用")[0];
		const retainedOnConfirm = opened[0].opts.onConfirm;

		// Reload SAME instance -> modal closed & generation invalidated
		ctx.plugin.onunload();
		await ctx.plugin.onload();

		retainedBtn.click();
		await retainedOnConfirm(["weather"]);
		await flushAsyncTurns(2);
		assert.equal(ctx.vault.frontmatter(notePath)[META], undefined, "stale Gen1 modal callback blocked after same-instance reload");

		// C) Fresh instance isolation + RequestQueue cache cleared on unload + onunload during onload
		configureRequestQueue({ cacheTtlMs: 60_000, maxAttempts: 1, circuitFailureThreshold: 0 });
		ctx.requests.calls.length = 0;
		const cached = await fetchWeather(SHANGHAI_CODED, "2026-03-09");
		assert.equal(cached.tmax, 10);
		assert.equal(ctx.requests.weatherCalls().length, 1);

		// Unload instance 1 -> clears RequestQueue cache
		ctx.plugin.onunload();

		const app2 = ctx.vault.createApp(adoptFile);
		const disk2 = createDiskStore(ctx.disk.raw);
		const instance2 = new DiaryWeatherPlugin(app2, { id: "diary-weather-china-aqi", version: "0.1.0" } as never);
		instance2.loadData = () => disk2.loadData();
		instance2.saveData = (d: unknown) => disk2.saveData(d);
		await instance2.onload();

		// Instance 2 fetching same date must NOT hit Instance 1's cached weather!
		ctx.requests.handler = async () => ({ json: weatherResponse("2026-03-09", { tmax: 22.4 }) });
		const freshRes = await fetchWeather(SHANGHAI_CODED, "2026-03-09");
		assert.equal(freshRes.tmax, 22);
		assert.equal(ctx.requests.weatherCalls().length, 2);
		instance2.onunload();

		// D) onunload() called while onload() is suspended inside loadData()
		const app3 = ctx.vault.createApp(adoptFile);
		const loadGate = deferred<void>();
		const disk3 = createDiskStore({ defaultCity: "上海", savedLocations: { 上海: { ...SHANGHAI_CODED } } });
		disk3.setGate(loadGate);
		const instance3 = new DiaryWeatherPlugin(app3, { id: "diary-weather-china-aqi", version: "0.1.0" } as never);
		instance3.loadData = () => disk3.loadData();
		instance3.saveData = (d: unknown) => disk3.saveData(d);
		const onloadPromise = instance3.onload();
		await flushAsyncTurns(1);
		instance3.onunload();
		loadGate.resolve();
		await onloadPromise;
		assert.equal((instance3 as unknown as PluginInternals).commands.length, 0, "aborted onload must register 0 commands");
		assert.equal(ctx.vault.listenerCount("create"), 0, "aborted onload must register 0 listeners");
	} finally {
		Modal.prototype.open = origOpen;
	}
});

// ---------------------------------------------------------------------------
// 4. Provenance actions cancellation & post-commit reporting
// ---------------------------------------------------------------------------

test("QA-6: provenance actions (adopt, rollback, removal, migrate) cancel before/inside callback, preserve post-commit writes, and Modal closes on cancelActiveTasks", async () => {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const settings = testSettings({
		provenanceEnabled: true,
		savedLocations: { 上海: { ...SHANGHAI_CODED } },
	});

	// A) previewLegacyAdoption cancelled during buildProvenanceLocation / fetchWeather / fetchAirQuality
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", { 地点: "上海", 天气: "晴（1~10℃）", AQI: "50（优）" });
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
			return { json: weatherResponse("2026-03-10") };
		};
		const token = createTaskToken("adopt-preview");
		const res = await previewLegacyAdoption(
			{
				app: vault.createApp(file),
				settings,
				getSettingsVersion: () => 1,
				token,
				hash: async (s) => {
					token.cancel();
					return sha256Hex(s);
				},
			},
			file,
		);
		assert.equal(res.status, "cancelled");
		assert.equal(requests.calls.length, 0);
	}

	// B) adoptLegacyFields: cancel during hash, inside processFrontMatter callback, and post-commit retain
	{
		const vault = new SyntheticVault();
		const file = vault.createFile("2026-03-10.md", { 地点: "上海", 天气: "晴（1~10℃）", AQI: "50（优）" });
		requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-10") };
			return { json: weatherResponse("2026-03-10") };
		};
		const previewRes = await previewLegacyAdoption(
			{ app: vault.createApp(file), settings, getSettingsVersion: () => 1 },
			file,
		);
		assert.equal(previewRes.status, "ready");
		const preview = previewRes.preview;

		// Cancel during adopt hashing
		const tokHash = createTaskToken("adopt-confirm");
		const rHash = await adoptLegacyFields(
			{
				app: vault.createApp(file),
				settings,
				getSettingsVersion: () => 1,
				token: tokHash,
				hash: async (s) => {
					tokHash.cancel();
					return sha256Hex(s);
				},
			},
			file,
			preview,
			{ weather: true, aqi: true },
		);
		assert.equal(rHash.status, "cancelled");
		assert.equal(vault.frontmatter("2026-03-10.md")[META], undefined);

		// Cancel inside queued processFrontMatter callback
		const tokCb = createTaskToken("adopt-confirm");
		const appCb = vault.createApp(file);
		const gateCb = deferred<void>();
		appCb.fileManager.processFrontMatter = async (f, cb) => {
			await gateCb.promise;
			const copy = { ...vault.frontmatter(f.path) };
			cb(copy);
			vault.setFrontmatter(f.path, copy);
		};
		const pCb = adoptLegacyFields(
			{ app: appCb, settings, getSettingsVersion: () => 1, token: tokCb },
			file,
			preview,
			{ weather: true },
		);
		await flushAsyncTurns(2);
		tokCb.cancel();
		gateCb.resolve();
		assert.equal((await pCb).status, "cancelled");
		assert.equal(vault.frontmatter("2026-03-10.md")[META], undefined);

		// Post-commit cancel retains actual adopted fields
		const tokPost = createTaskToken("adopt-confirm");
		const appPost = vault.createApp(file);
		appPost.fileManager.processFrontMatter = async (f, cb) => {
			const copy = { ...vault.frontmatter(f.path) };
			cb(copy);
			vault.setFrontmatter(f.path, copy);
			tokPost.cancel("user-cancelled");
		};
		const rPost = await adoptLegacyFields(
			{ app: appPost, settings, getSettingsVersion: () => 1, token: tokPost },
			file,
			preview,
			{ weather: true },
		);
		assert.equal(rPost.status, "adopted");
		assert.deepEqual(rPost.written, ["天气"]);
	}

	// C) rollbackProvenanceFields & removeProvenanceFields & writeMigrationTransaction: pre-callback cancel + post-commit retain
	{
		const ctx = await setupPlugin({
			clockMs: Date.UTC(2026, 2, 1, 4, 0, 0),
			diskInitial: {
				settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
				cityCacheVersion: 1,
				defaultCity: "上海",
				provenanceEnabled: true,
				autoUpdateWeatherArchive: true,
				savedLocations: { 上海: { ...SHANGHAI_CODED } },
			},
			files: {
				"2026-03-01.md": { fm: { 地点: "上海" } },
			},
		});
		let tmax = 10.4;
		ctx.requests.handler = async (url) => {
			if (url.includes("air-quality")) return { json: airQualityResponse("2026-03-01") };
			return { json: weatherResponse("2026-03-01", { tmax }) };
		};
		const f = ctx.fileMap["2026-03-01.md"];
		await fillNote(
			{
				app: ctx.app,
				settings: ctx.plugin.settings,
				cacheLocation: async () => SHANGHAI_CODED,
				getSettingsVersion: () => ctx.plugin.getSettingsVersion(),
			},
			f,
			false,
		);
		ctx.clock.advance(9 * 86_400_000); // 2026-03-10 -> T-9 eligible for archive
		tmax = 15.2;
		assert.equal(await ctx.plugin.runArchiveUpdate(f, true), "updated");

		const rbPreviewRes = previewProvenanceRollback(
			{ app: ctx.app, settings: ctx.plugin.settings, getSettingsVersion: () => ctx.plugin.getSettingsVersion() },
			f,
		);
		assert.equal(rbPreviewRes.status, "ready");
		const tokRbPre = createTaskToken("rollback-confirm");
		const appRbPre = ctx.vault.createApp(f);
		const gateRb = deferred<void>();
		appRbPre.fileManager.processFrontMatter = async (fileObj, cb) => {
			await gateRb.promise;
			const copy = { ...ctx.vault.frontmatter(fileObj.path) };
			cb(copy);
			ctx.vault.setFrontmatter(fileObj.path, copy);
		};
		const pRbPre = rollbackProvenanceFields(
			{ app: appRbPre, settings: ctx.plugin.settings, getSettingsVersion: () => ctx.plugin.getSettingsVersion(), token: tokRbPre },
			f,
			rbPreviewRes.preview,
			{ weather: true },
		);
		tokRbPre.cancel();
		gateRb.resolve();
		assert.equal((await pRbPre).status, "cancelled");
		assert.equal(ctx.vault.frontmatter("2026-03-01.md")["天气"], "晴（1~15℃）");

		// Post-commit rollback retains applied status & written
		const tokRbPost = createTaskToken("rollback-confirm");
		const appRbPost = ctx.vault.createApp(f);
		appRbPost.fileManager.processFrontMatter = async (fileObj, cb) => {
			const copy = { ...ctx.vault.frontmatter(fileObj.path) };
			cb(copy);
			ctx.vault.setFrontmatter(fileObj.path, copy);
			tokRbPost.cancel();
		};
		const rRbPost = await rollbackProvenanceFields(
			{ app: appRbPost, settings: ctx.plugin.settings, getSettingsVersion: () => ctx.plugin.getSettingsVersion(), token: tokRbPost },
			f,
			rbPreviewRes.preview,
			{ weather: true },
		);
		assert.equal(rRbPost.status, "applied");
		assert.deepEqual(rRbPost.written, ["天气"]);
		assert.equal(ctx.vault.frontmatter("2026-03-01.md")["天气"], "晴（1~10℃）");

		// Removal pre-callback cancel & post-commit retain
		const rmPreviewRes = previewProvenanceRemoval(
			{ app: ctx.app, settings: ctx.plugin.settings, getSettingsVersion: () => ctx.plugin.getSettingsVersion() },
			f,
		);
		assert.equal(rmPreviewRes.status, "ready");
		const tokRmPost = createTaskToken("remove-confirm");
		const appRmPost = ctx.vault.createApp(f);
		appRmPost.fileManager.processFrontMatter = async (fileObj, cb) => {
			const copy = { ...ctx.vault.frontmatter(fileObj.path) };
			cb(copy);
			ctx.vault.setFrontmatter(fileObj.path, copy);
			tokRmPost.cancel();
		};
		const rRmPost = await removeProvenanceFields(
			{ app: appRmPost, settings: ctx.plugin.settings, getSettingsVersion: () => ctx.plugin.getSettingsVersion(), token: tokRmPost },
			f,
			rmPreviewRes.preview,
			{ weather: true },
		);
		assert.equal(rRmPost.status, "applied");
		assert.deepEqual(rRmPost.written, ["天气"]);
		assert.equal((ctx.vault.frontmatter("2026-03-01.md")[META] as ProvenanceNamespace).weather, undefined);

		// writeMigrationTransaction pre-callback cancel
		const tokMig = createTaskToken("migrate");
		const appMig = ctx.vault.createApp(f);
		const gateMig = deferred<void>();
		appMig.fileManager.processFrontMatter = async (fileObj, cb) => {
			await gateMig.promise;
			const copy = { ...ctx.vault.frontmatter(fileObj.path) };
			cb(copy);
			ctx.vault.setFrontmatter(fileObj.path, copy);
		};
		const rawNs = ctx.vault.frontmatter("2026-03-01.md")[META] as ProvenanceNamespace;
		const pMig = writeMigrationTransaction(
			{ app: appMig, settings: ctx.plugin.settings, getSettingsVersion: () => ctx.plugin.getSettingsVersion(), token: tokMig },
			f,
			JSON.stringify(rawNs),
			rawNs,
		);
		tokMig.cancel();
		gateMig.resolve();
		const rMig = await pMig;
		assert.equal(rMig.ok, false);
		if (!rMig.ok) assert.equal(rMig.cancelled, true);

		// migrateNoteProvenance cancelled at entry
		const tokMigEntry = createTaskToken("migrate");
		tokMigEntry.cancel();
		const rMigEntry = await migrateNoteProvenance(
			{ app: ctx.app, settings: ctx.plugin.settings, getSettingsVersion: () => ctx.plugin.getSettingsVersion(), token: tokMigEntry },
			f,
		);
		assert.equal(rMigEntry.status, "cancelled");

		ctx.plugin.onunload();
	}

	// D) cancelActiveTasks() closes open ProvenancePreviewModal
	{
		const ctx = await setupPlugin({
			clockMs: Date.UTC(2026, 2, 10, 4, 0, 0),
			diskInitial: {
				settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
				cityCacheVersion: 1,
				defaultCity: "上海",
				provenanceEnabled: true,
				savedLocations: { 上海: { ...SHANGHAI_CODED } },
			},
			files: {
				"2026-03-10.md": { fm: { 地点: "上海", 天气: "晴（1~10℃）" } },
			},
			activePath: "2026-03-10.md",
		});
		ctx.requests.handler = async () => ({ json: weatherResponse("2026-03-10") });
		let closedCount = 0;
		const origOpen = Modal.prototype.open;
		const origClose = Modal.prototype.close;
		Modal.prototype.open = function (this: Modal) {
			this.contentEl = makeMockElement("div") as unknown as HTMLElement;
			origOpen.call(this);
		};
		Modal.prototype.close = function (this: Modal) {
			closedCount++;
			origClose.call(this);
		};
		try {
			assert.equal(await ctx.plugin.runAdoptionPreview(ctx.fileMap["2026-03-10.md"]), "previewed");
			assert.equal(ctx.plugin.getActiveTaskCount(), 1);
			const cancelledCount = ctx.plugin.cancelActiveTasks("user-cancelled");
			assert.equal(cancelledCount, 1);
			assert.ok(closedCount >= 1, "open modal closed on cancelActiveTasks");
			assert.equal(ctx.plugin.getActiveTaskCount(), 0);
		} finally {
			Modal.prototype.open = origOpen;
			Modal.prototype.close = origClose;
			ctx.plugin.onunload();
		}
	}
});

// ---------------------------------------------------------------------------
// 5. Batch partial accounting & explicit settings intent preservation
// ---------------------------------------------------------------------------

test("QA-7: runBatch partial/cancelled/notStarted/post-commit counts accurate & bounded; explicit settings intents survive task cancellation & reload", async () => {
	const ctx = await setupPlugin({
		clockMs: Date.UTC(2026, 2, 10, 4, 0, 0),
		diskInitial: {
			settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
			cityCacheVersion: 1,
			diaryFolder: "日记",
			defaultCity: "上海",
			provenanceEnabled: false,
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
		},
		files: {
			"日记/2026-03-07.md": { fm: {} }, // 1: will succeed
			"日记/2026-03-08.md": { fm: {} }, // 2: will partial (weather ok, AQI 400)
			"日记/2026-03-09.md": { fm: {} }, // 3: will cancel mid-fetch
			"日记/2026-03-10.md": { fm: {} }, // 4: notStarted
		},
	});

	const f3Gate = deferred<{ json: unknown }>();
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (date === "2026-03-08" && url.includes("air-quality")) {
			return { json: {}, status: 400 };
		}
		if (date === "2026-03-09" && url.includes("air-quality")) {
			return f3Gate.promise;
		}
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date) };
		}
		return { json: weatherResponse(date) };
	};

	const batchPromise = ctx.plugin.runBatch();
	// File 1 completes -> sleep 500ms -> File 2 completes (partial) -> sleep 500ms -> File 3 hangs on AQI
	await flushAsyncTurns(4);
	assert.equal(ctx.clock.pendingTimers(), 1, "waiting on inter-file BATCH_DELAY_MS after file 1");
	ctx.clock.advance(500);
	await flushAsyncTurns(4);
	assert.equal(ctx.clock.pendingTimers(), 1, "waiting on inter-file BATCH_DELAY_MS after file 2");
	ctx.clock.advance(500);
	await flushAsyncTurns(4);

	// Now File 3 is awaiting AQI; cancel via registered cancel command!
	const cancelCmd = ctx.getCommand("cancel-running-tasks");
	assert.equal(cancelCmd.checkCallback?.(true), true);
	cancelCmd.checkCallback?.(false);

	const res = await batchPromise;
	assert.equal(res.status, "cancelled");
	assert.equal(res.total, 4);
	assert.equal(res.success, 1);
	assert.equal(res.partial, 1);
	assert.equal(res.cancelled, 1);
	assert.equal(res.notStarted, 1);
	assert.equal(res.failed, 0);
	assert.equal(ctx.clock.pendingTimers(), 0, "no dangling batch timers after cancel");
	assert.equal(ctx.vault.frontmatter("日记/2026-03-07.md")["天气"], "晴（1~10℃）");
	assert.equal(ctx.vault.frontmatter("日记/2026-03-08.md")["天气"], "晴（1~10℃）");
	assert.equal(ctx.vault.frontmatter("日记/2026-03-09.md")["天气"], undefined);
	assert.equal(ctx.vault.frontmatter("日记/2026-03-10.md")["天气"], undefined);
	f3Gate.resolve({ json: airQualityResponse("2026-03-09") });
	await flushAsyncTurns(2);

	// Explicit settings intents survive task cancellation & cacheLocation cancellation!
	const saveGate = deferred<void>();
	ctx.disk.setGate(saveGate);
	ctx.plugin.settings.dateKey = "CustomDate";
	const explicitSave = ctx.plugin.saveSettings();
	const explicitCity = ctx.plugin.saveCityChoice(
		{ name: "北京", lat: 39.9, lon: 116.4, timezone: "Asia/Shanghai" },
		true,
	);
	// Automatic cacheLocation with a task token cancelled while queued behind saveGate
	const cacheTok = ctx.plugin.createTaskToken("fill", "auto-cache");
	const autoCache = (ctx.plugin as unknown as {
		cacheLocation: (name: string, loc: CityLocation, ver: number, token?: unknown) => Promise<CityLocation | null>;
	}).cacheLocation(
		"杭州",
		{ name: "杭州", lat: 30.29, lon: 120.16, timezone: "Asia/Shanghai" },
		ctx.plugin.getSettingsVersion(),
		cacheTok,
	);
	cacheTok.cancel();
	assert.equal(await autoCache, null, "cancelled auto cacheLocation resolves null immediately");

	// Also unload plugin while explicit writes are still queued -> explicit user intents MUST STILL COMMIT!
	ctx.plugin.onunload();
	saveGate.resolve();
	assert.equal(await explicitSave, true);
	assert.equal(await explicitCity, true);
	const rawDisk = ctx.disk.raw as PluginSettings;
	assert.equal(rawDisk.dateKey, "CustomDate");
	assert.equal(rawDisk.defaultCity, "北京");
	assert.equal(rawDisk.savedLocations["杭州"], undefined, "cancelled auto cacheLocation must NOT write to disk");
});

test("QA-8: runBatch post-commit cancel on file 2 retains success=2 and stops before file 3/4", async () => {
	const ctx = await setupPlugin({
		clockMs: Date.UTC(2026, 2, 10, 4, 0, 0),
		diskInitial: {
			settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
			cityCacheVersion: 1,
			diaryFolder: "日记",
			defaultCity: "上海",
			provenanceEnabled: false,
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
		},
		files: {
			"日记/2026-03-07.md": { fm: {} },
			"日记/2026-03-08.md": { fm: {} },
			"日记/2026-03-09.md": { fm: {} },
			"日记/2026-03-10.md": { fm: {} },
		},
	});
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		return { json: weatherResponse(date) };
	};
	const origPfm = ctx.app.fileManager.processFrontMatter.bind(ctx.app.fileManager);
	let commits = 0;
	ctx.app.fileManager.processFrontMatter = async (f, cb) => {
		await origPfm(f, cb);
		commits++;
		if (commits === 2) {
			ctx.plugin.cancelActiveTasks("user-cancelled");
		}
	};
	const batchPromise = ctx.plugin.runBatch();
	await flushAsyncTurns(4);
	ctx.clock.advance(500);
	const res = await batchPromise;
	assert.equal(res.status, "cancelled");
	assert.equal(res.total, 4);
	assert.equal(res.success, 2);
	assert.equal(res.cancelled, 0);
	assert.equal(res.notStarted, 2);
	assert.equal(ctx.clock.pendingTimers(), 0);
	assert.equal(ctx.requests.calls.length, 4, "only 2 files fetched (2*2=4 requests)");
	assert.equal(ctx.vault.frontmatter("日记/2026-03-08.md")["天气"], "晴（1~10℃）");
	assert.equal(ctx.vault.frontmatter("日记/2026-03-09.md")["天气"], undefined);
	ctx.plugin.onunload();
});
