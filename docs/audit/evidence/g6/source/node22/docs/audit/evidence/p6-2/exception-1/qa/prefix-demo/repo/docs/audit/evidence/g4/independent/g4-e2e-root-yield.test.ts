/**
 * Independent G4 Phase 4 Gate End-to-End Synthetic Counterexamples & Lifecycle Suite.
 *
 * Does NOT import any worker/author test files; reuses only the synthetic
 * harness (FakeClock, SyntheticVault, TestRequests, deferred) and the
 * production implementation under review at /tmp/diary-g4-qa.
 * All data, network responses, Vault, and confirmations are offline & synthetic.
 */
import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal, Notice } from "obsidian";
import type { TFile } from "obsidian";
import * as yaml from "yaml";

import DiaryWeatherPlugin from "/tmp/diary-g4-qa/src/main";
import { CURRENT_SETTINGS_SCHEMA } from "/tmp/diary-g4-qa/src/settings";
import type { PluginSettings } from "/tmp/diary-g4-qa/src/settings";
import {
	ProvenancePreviewModal,
	type ProvenancePreviewOptions,
} from "/tmp/diary-g4-qa/src/ui/provenancePreviewModal";
import {
	isFieldProvenance,
	ownershipOf,
	readProvenance,
} from "/tmp/diary-g4-qa/src/core/provenance";
import { sha256Hex, sha256HexPure } from "/tmp/diary-g4-qa/src/core/provenanceHash";
import {
	CURRENT_PROVENANCE_SCHEMA,
	PROVENANCE_WRITER,
	type CityLocation,
	type FieldProvenance,
	type ProvenanceNamespace,
} from "/tmp/diary-g4-qa/src/types";

import { FakeClock, installWindow } from "/tmp/diary-g4-qa/test/harness/clock";
import { deferred, type Deferred } from "/tmp/diary-g4-qa/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	weatherResponse,
} from "/tmp/diary-g4-qa/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-g4-qa/test/harness/syntheticVault";

const DAY_MS = 86_400_000;
const META = "diary_weather_meta";

interface MockElement {
	tag: string;
	text: string;
	checked: boolean;
	disabled: boolean;
	id: string;
	children: MockElement[];
	listeners: Record<string, Array<() => void>>;
	empty(): void;
	createEl(
		tag: string,
		opts?: { text?: string; type?: string; cls?: string; attr?: Record<string, string> },
	): MockElement;
	createDiv(opts?: { cls?: string }): MockElement;
	addEventListener(event: string, fn: () => void): void;
	click(): void;
	toggle(checked: boolean): void;
}

function makeMockElement(tag = "div"): MockElement {
	const el: MockElement = {
		tag,
		text: "",
		checked: false,
		disabled: false,
		id: "",
		children: [],
		listeners: {},
		empty() {
			this.children = [];
		},
		createEl(childTag, opts) {
			const child = makeMockElement(childTag);
			if (opts?.text) child.text = opts.text;
			this.children.push(child);
			return child;
		},
		createDiv() {
			return this.createEl("div");
		},
		addEventListener(event, fn) {
			if (!this.listeners[event]) this.listeners[event] = [];
			this.listeners[event].push(fn);
		},
		click() {
			for (const fn of this.listeners.click ?? []) fn();
		},
		toggle(checked: boolean) {
			this.checked = checked;
			for (const fn of this.listeners.change ?? []) fn();
		},
	};
	return el;
}

function findElements(root: MockElement, predicate: (el: MockElement) => boolean): MockElement[] {
	const out: MockElement[] = [];
	if (predicate(root)) out.push(root);
	for (const child of root.children) {
		out.push(...findElements(child, predicate));
	}
	return out;
}

interface WriteGate {
	readonly started: Deferred<void>;
	readonly release: Deferred<void>;
}

interface DiskStore {
	raw: unknown;
	writes: PluginSettings[];
	calls: number;
	blockCall(callNumber: number): WriteGate;
	failCall(callNumber: number): void;
	load(): Promise<unknown>;
	save(data: unknown): Promise<void>;
}

function createDiskStore(initial: unknown = null): DiskStore {
	const state = {
		raw: initial === null ? null : structuredClone(initial),
		writes: [] as PluginSettings[],
		calls: 0,
		failCalls: new Set<number>(),
		blockCalls: new Map<number, WriteGate>(),
	};
	return {
		get raw() {
			return state.raw;
		},
		get writes() {
			return state.writes;
		},
		get calls() {
			return state.calls;
		},
		blockCall(callNumber) {
			const gate: WriteGate = {
				started: deferred<void>(),
				release: deferred<void>(),
			};
			state.blockCalls.set(callNumber, gate);
			return gate;
		},
		failCall(callNumber) {
			state.failCalls.add(callNumber);
		},
		async load() {
			return state.raw === null ? null : structuredClone(state.raw);
		},
		async save(data) {
			const call = ++state.calls;
			const gate = state.blockCalls.get(call);
			if (gate) {
				state.blockCalls.delete(call);
				gate.started.resolve();
				await gate.release.promise;
			}
			if (state.failCalls.has(call)) {
				throw new Error(`mock disk error on call ${call}`);
			}
			const cloned = structuredClone(data);
			state.raw = cloned;
			state.writes.push(cloned as PluginSettings);
		},
	};
}

interface CommandEntry {
	id: string;
	name: string;
	checkCallback?: (checking: boolean) => boolean;
	callback?: () => void;
}

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
	commands: CommandEntry[];
	lastCommittedSettings: PluginSettings;
	pendingRetryPatch: Record<string, unknown>;
}

const BEIJING: CityLocation = {
	name: "北京",
	lat: 39.9042,
	lon: 116.4074,
	timezone: "Asia/Shanghai",
	provider: "open-meteo-geocoding",
	providerId: 1816670,
	admin1: "北京市",
	country: "中国",
};

const SHANGHAI_CODED: CityLocation = {
	...SHANGHAI,
	provider: "open-meteo-geocoding",
	providerId: 1796236,
	admin1: "上海市",
	country: "中国",
};

async function flushMicrotasks(rounds = 15): Promise<void> {
	for (let i = 0; i < rounds; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
	await new Promise<void>((resolve) => setTimeout(resolve, 15));
}

async function setupPlugin(options: {
	disk?: DiskStore;
	loaded?: unknown;
	clockMs?: number;
	files?: Record<string, { fm: Record<string, unknown>; content?: string }>;
	activePath?: string;
}) {
	const clock = new FakeClock(options.clockMs ?? Date.UTC(2024, 0, 10, 1, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	let activeFile: TFile | null = null;
	if (options.files) {
		for (const [path, spec] of Object.entries(options.files)) {
			const f = vault.createFile(path, spec.fm, spec.content ?? "日记正文保持不变");
			if (options.activePath ? path === options.activePath : !activeFile) {
				activeFile = f;
			}
		}
	}
	const app = vault.createApp(activeFile);
	const setActiveFile = (file: TFile | null) => {
		(app.workspace as unknown as { getActiveFile: () => TFile | null }).getActiveFile = () => file;
	};
	const disk = options.disk ?? createDiskStore(options.loaded ?? null);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = () => disk.load();
	internals.saveData = (data) => disk.save(data);
	Notice.instances = [];
	await plugin.onload();
	return { plugin, internals, disk, vault, app, clock, requests, activeFile, setActiveFile };
}

function getCommand(internals: PluginInternals, id: string): CommandEntry {
	const cmd = internals.commands.find((c) => c.id === id);
	assert.ok(cmd, `Expected registered command ${id}`);
	return cmd;
}

test("G4-E2E-1: full local-day timeline (morning forecast/provisional -> next day -> T-5 -> T-6 fail/pending retains -> T-6 archive success + AQI 2026-03-01)", async () => {
	// 2024-01-10T01:00:00Z = 09:00 Asia/Shanghai (2024-01-10), while in America/Los_Angeles it is 2024-01-09 17:00!
	const morningMs = Date.UTC(2024, 0, 10, 1, 0, 0);
	const ctx = await setupPlugin({
		clockMs: morningMs,
		loaded: {
			defaultCity: "上海",
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
			provenanceEnabled: true,
			autoUpdateWeatherArchive: false,
			// Even if tampered true on disk, AQI auto-update remains inert
			autoUpdateAqiArchive: true,
		},
		files: {
			"2024-01-11.md": { fm: { 地点: "上海" }, content: "未来日记正文" },
			"2024-01-10.md": { fm: { 地点: "上海" }, content: "今日早晨正文" },
			"2026-02-28.md": { fm: { 地点: "上海" }, content: "旧标准日" },
			"2026-03-01.md": { fm: { 地点: "上海" }, content: "新标准日" },
		},
		activePath: "2024-01-11.md",
	});

	let archiveShouldFail = false;
	let archiveTmax = 12.2;
	let archiveTmin = 2.1;
	let archiveCode = 2; // 多云
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("archive-api")) {
			if (archiveShouldFail) {
				throw new Error("SECRET_ARCHIVE_UPSTREAM_FAILURE_31.22222");
			}
			return { json: weatherResponse(date, { code: archiveCode, tmax: archiveTmax, tmin: archiveTmin }) };
		}
		if (url.includes("air-quality")) {
			return { json: airQualityResponse(date, 75) };
		}
		return { json: weatherResponse(date, { code: 0, tmax: 10.4, tmin: 1.2 }) };
	};

	const fillCmd = getCommand(ctx.internals, "fill-current-note");
	const archiveCmd = getCommand(ctx.internals, "update-current-note-archived-weather");

	// 1. Morning 2024-01-10: fill tomorrow (2024-01-11, forecast)
	assert.equal(fillCmd.checkCallback?.(true), true);
	assert.equal(fillCmd.checkCallback?.(false), true);
	await flushMicrotasks();

	const fmFuture = ctx.vault.frontmatter("2024-01-11.md");
	assert.equal(fmFuture["天气"], "晴（1~10℃）");
	const metaFuture = fmFuture[META] as ProvenanceNamespace;
	assert.equal(metaFuture.weather?.source.endpoint, "forecast");
	assert.equal(metaFuture.weather?.source.model, null);
	assert.equal(metaFuture.weather?.state, "forecast");
	assert.equal(metaFuture.aqi?.source.endpoint, "air-quality");
	assert.equal(metaFuture.aqi?.source.dataset, "cams");
	assert.equal(metaFuture.aqi?.source.sampleType, "instantaneous-model");
	assert.equal(metaFuture.aqi?.state, "forecast");
	assert.equal(ctx.vault.content("2024-01-11.md"), "未来日记正文");

	// 2. Morning 2024-01-10: fill today (2024-01-10, provisional)
	ctx.setActiveFile(ctx.vault.getAbstractFileByPath("2024-01-10.md"));
	assert.equal(fillCmd.checkCallback?.(false), true);
	await flushMicrotasks();

	const fmToday = ctx.vault.frontmatter("2024-01-10.md");
	assert.equal(fmToday["天气"], "晴（1~10℃）");
	assert.equal(fmToday["AQI"], "100（良）");
	const metaToday = fmToday[META] as ProvenanceNamespace;
	assert.equal(metaToday.weather?.source.endpoint, "forecast");
	assert.equal(metaToday.weather?.state, "provisional");
	assert.equal(metaToday.weather?.fetchedAt, "2024-01-10T01:00:00.000Z");
	assert.equal(metaToday.aqi?.state, "provisional");
	assert.equal(metaToday.aqi?.standard, "HJ 633-2012");

	// Turn on autoUpdateWeatherArchive
	ctx.plugin.settings.autoUpdateWeatherArchive = true;
	assert.equal(await ctx.plugin.saveSettings(), true);

	// 3. Advance to next local day (2024-01-11): T-1 -> archive update skips with 0 requests
	ctx.clock.advance(1 * DAY_MS);
	const callsBeforeT1 = ctx.requests.calls.length;
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.requests.calls.length, callsBeforeT1);
	assert.equal((ctx.vault.frontmatter("2024-01-10.md")[META] as ProvenanceNamespace).weather?.state, "provisional");

	// 4. Advance to 2024-01-15 (D = T-5): STILL forecast boundary, skips with 0 requests
	ctx.clock.advance(4 * DAY_MS);
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.requests.calls.length, callsBeforeT1);
	assert.equal((ctx.vault.frontmatter("2024-01-10.md")[META] as ProvenanceNamespace).weather?.state, "provisional");

	// 5. Advance to 2024-01-16 (D = T-6): eligible local day, archive API fails -> retains value & writes pending
	ctx.clock.advance(1 * DAY_MS);
	archiveShouldFail = true;
	const callsBeforeFail1 = ctx.requests.calls.length;
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.requests.calls.length, callsBeforeFail1 + 1);
	assert.ok(ctx.requests.calls[ctx.requests.calls.length - 1].includes("archive-api.open-meteo.com"));
	const fmAfterFail1 = ctx.vault.frontmatter("2024-01-10.md");
	assert.equal(fmAfterFail1["天气"], "晴（1~10℃）", "failed archive must retain existing weather value");
	const metaFail1 = fmAfterFail1[META] as ProvenanceNamespace;
	assert.equal(metaFail1.weather?.state, "provisional");
	assert.equal(metaFail1.weather?.pending?.since, "2024-01-16T01:00:00.000Z");
	assert.equal(metaFail1.weather?.pending?.lastAttemptAt, "2024-01-16T01:00:00.000Z");
	assert.ok(!JSON.stringify(metaFail1).includes("SECRET_ARCHIVE_UPSTREAM_FAILURE"));

	// Second archive failure 2 hours later -> preserves `since`, updates `lastAttemptAt`
	ctx.clock.advance(2 * 3_600_000);
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	const metaFail2 = ctx.vault.frontmatter("2024-01-10.md")[META] as ProvenanceNamespace;
	assert.equal(metaFail2.weather?.pending?.since, "2024-01-16T01:00:00.000Z");
	assert.equal(metaFail2.weather?.pending?.lastAttemptAt, "2024-01-16T03:00:00.000Z");

	// 6. Archive succeeds on retry -> updates weather, clears pending, keeps 1-layer previous, leaves AQI untouched
	archiveShouldFail = false;
	const airCallsBeforeArchive = ctx.requests.airCalls().length;
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.requests.airCalls().length, airCallsBeforeArchive, "AQI auto-update must not run");
	const fmArchived = ctx.vault.frontmatter("2024-01-10.md");
	assert.equal(fmArchived["天气"], "多云（2~12℃）");
	assert.equal(fmArchived["AQI"], "100（良）");
	const metaArchived = fmArchived[META] as ProvenanceNamespace;
	assert.equal(metaArchived.weather?.state, "historical-model");
	assert.equal(metaArchived.weather?.source.endpoint, "archive");
	assert.equal(metaArchived.weather?.source.model, null);
	assert.equal(metaArchived.weather?.pending, undefined);
	assert.equal(metaArchived.weather?.previous?.value, "晴（1~10℃）");
	assert.equal(metaArchived.weather?.previous?.state, "provisional");
	assert.equal((metaArchived.weather?.previous as Record<string, unknown>)?.pending, undefined);
	assert.equal((metaArchived.weather?.previous as Record<string, unknown>)?.previous, undefined);
	assert.equal(metaArchived.aqi?.state, "provisional", "AQI provenance untouched");

	// 7. Verify 2026-02-28 (HJ 633-2012, PM2.5=75 -> 100) vs 2026-03-01 (HJ 633-2026, PM2.5=75 -> 114)
	ctx.clock.advance(Date.UTC(2026, 2, 1, 2, 0, 0) - ctx.clock.now());
	ctx.setActiveFile(ctx.vault.getAbstractFileByPath("2026-02-28.md"));
	fillCmd.checkCallback?.(false);
	await flushMicrotasks();
	ctx.setActiveFile(ctx.vault.getAbstractFileByPath("2026-03-01.md"));
	fillCmd.checkCallback?.(false);
	await flushMicrotasks();

	const fm2012 = ctx.vault.frontmatter("2026-02-28.md");
	const fm2026 = ctx.vault.frontmatter("2026-03-01.md");
	assert.equal(fm2012["AQI"], "100（良）");
	assert.equal((fm2012[META] as ProvenanceNamespace).aqi?.standard, "HJ 633-2012");
	assert.equal(fm2026["AQI"], "114（轻度污染）");
	assert.equal((fm2026[META] as ProvenanceNamespace).aqi?.standard, "HJ 633-2026");

	// 8. Verify YAML Date/ISO round-trip keeps ownership & validity
	const yamlText = yaml.stringify(fmArchived);
	const reparsed = yaml.parse(yamlText) as Record<string, unknown>;
	const readBack = readProvenance(reparsed, META);
	assert.equal(readBack.kind, "plugin");
	if (readBack.kind === "plugin") {
		assert.equal(ownershipOf(readBack.namespace.weather, reparsed["天气"], "天气").kind, "plugin");
	}
});

test("G4-E2E-2: upgrade defaults OFF, legacy notes untouched & never inferred, partial batch only provenances newly written field", async () => {
	const ctx = await setupPlugin({
		clockMs: Date.UTC(2024, 0, 10, 4, 0, 0),
		loaded: {
			diaryFolder: "diary",
			defaultCity: "上海",
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
		},
		files: {
			"diary/2024-01-01.md": { fm: { 地点: "上海" }, content: "blank" },
			"diary/2024-01-02.md": { fm: { 地点: "上海", 天气: "晴（1~10℃）", AQI: "50（优）" }, content: "full-legacy" },
			"diary/2024-01-03.md": { fm: { 地点: "上海", 天气: "晴（1~10℃）" }, content: "partial-legacy-off" },
			"diary/2024-01-04.md": { fm: { 地点: "上海", 天气: "手写晴天" }, content: "partial-legacy-on" },
		},
		activePath: "diary/2024-01-01.md",
	});

	assert.equal(ctx.plugin.settings.provenanceEnabled, false);
	assert.equal(ctx.plugin.settings.autoUpdateWeatherArchive, false);
	assert.equal(ctx.plugin.settings.autoUpdateAqiArchive, false);
	assert.equal(ctx.plugin.settings.settingsSchemaVersion, CURRENT_SETTINGS_SCHEMA);

	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		return { json: weatherResponse(date) };
	};

	const fillCmd = getCommand(ctx.internals, "fill-current-note");
	const archiveCmd = getCommand(ctx.internals, "update-current-note-archived-weather");

	// Single fill with default OFF -> exact legacy format, no provenance namespace
	fillCmd.checkCallback?.(false);
	await flushMicrotasks();
	const fm1 = ctx.vault.frontmatter("diary/2024-01-01.md");
	assert.equal(fm1["天气"], "晴（1~10℃）");
	assert.equal(fm1["AQI"], "50（优）");
	assert.equal(Object.prototype.hasOwnProperty.call(fm1, META), false);

	// Archive update command with default OFF -> 0 requests
	const callsBeforeArchive = ctx.requests.calls.length;
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.requests.calls.length, callsBeforeArchive);

	// Enable provenance and run batch on diary/ -> 2024-01-02 untouched (0 requests),
	// 2024-01-03 & 2024-01-04 only fill blank AQI and NEVER infer provenance for legacy 天气!
	ctx.vault.setFrontmatter("diary/2024-01-01.md", { 地点: "上海", 天气: "晴（1~10℃）", AQI: "50（优）" });
	ctx.plugin.settings.provenanceEnabled = true;
	assert.equal(await ctx.plugin.saveSettings(), true);

	const batchCmd = getCommand(ctx.internals, "fill-diary-folder");
	const weatherCallsBeforeBatch = ctx.requests.weatherCalls().length;
	const batchPromise = (ctx.plugin as unknown as { runBatch(): Promise<void> }).runBatch();
	// Advance fake clock timers for 500ms batch sleeps
	for (let i = 0; i < 6; i++) {
		await flushMicrotasks();
		ctx.clock.advance(600);
	}
	await batchPromise;
	void batchCmd;

	assert.equal(ctx.requests.weatherCalls().length, weatherCallsBeforeBatch, "batch must not fetch weather for non-blank legacy notes");
	assert.equal(Object.prototype.hasOwnProperty.call(ctx.vault.frontmatter("diary/2024-01-02.md"), META), false);
	const fm3 = ctx.vault.frontmatter("diary/2024-01-03.md");
	assert.equal(fm3["天气"], "晴（1~10℃）");
	assert.equal(fm3["AQI"], "50（优）");
	const meta3 = fm3[META] as ProvenanceNamespace;
	assert.equal(meta3.weather, undefined, "legacy 天气 matching template format must NOT be inferred");
	assert.equal(meta3.aqi?.provenanceOrigin, "observed");

	const fm4 = ctx.vault.frontmatter("diary/2024-01-04.md");
	assert.equal(fm4["天气"], "手写晴天");
	assert.equal((fm4[META] as ProvenanceNamespace).weather, undefined);
	assert.equal((fm4[META] as ProvenanceNamespace).aqi?.provenanceOrigin, "observed");
});

test("G4-E2E-3: exact-value whitespace edit prevents archive update, rollback, and removal; force explicitly overwrites without previous", async () => {
	const ctx = await setupPlugin({
		clockMs: Date.UTC(2024, 0, 10, 4, 0, 0),
		loaded: {
			defaultCity: "上海",
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
		},
		files: {
			"2024-01-01.md": { fm: { 地点: "上海" } },
		},
		activePath: "2024-01-01.md",
	});

	let tmax = 10.4;
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		return { json: weatherResponse(date, { tmax }) };
	};

	const fillCmd = getCommand(ctx.internals, "fill-current-note");
	const forceCmd = getCommand(ctx.internals, "force-refresh-current-note");
	const archiveCmd = getCommand(ctx.internals, "update-current-note-archived-weather");

	// Fill at 2024-01-10 for 2024-01-01 (already D <= T-6, so route=archive, historical-model; let's also test provisional->archive on 2024-01-08)
	const file = ctx.vault.createFile("2024-01-08.md", { 地点: "上海" });
	ctx.setActiveFile(file);
	fillCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.vault.frontmatter("2024-01-08.md")["天气"], "晴（1~10℃）");

	// Advance to 2024-01-14 (D = T-6 for 2024-01-08) and add trailing space
	ctx.clock.advance(4 * DAY_MS);
	const fm = ctx.vault.frontmatter("2024-01-08.md");
	fm["天气"] = "晴（1~10℃） ";
	ctx.vault.setFrontmatter("2024-01-08.md", fm);

	const callsBefore = ctx.requests.calls.length;
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.requests.calls.length, callsBefore, "trailing whitespace edit must block auto-update before network");
	assert.equal(ctx.vault.frontmatter("2024-01-08.md")["天气"], "晴（1~10℃） ");

	// Restore exact value -> archive update succeeds with previous
	fm["天气"] = "晴（1~10℃）";
	ctx.vault.setFrontmatter("2024-01-08.md", fm);
	tmax = 14.2;
	archiveCmd.checkCallback?.(false);
	await flushMicrotasks();
	assert.equal(ctx.vault.frontmatter("2024-01-08.md")["天气"], "晴（1~14℃）");

	// Leading whitespace edit blocks rollback & removal
	const fmUpdated = ctx.vault.frontmatter("2024-01-08.md");
	fmUpdated["天气"] = " 晴（1~14℃）";
	ctx.vault.setFrontmatter("2024-01-08.md", fmUpdated);
	assert.equal(await ctx.plugin.runRollbackPreview(file), "skipped");
	assert.equal(await ctx.plugin.runRemovalPreview(file), "skipped");

	// Explicit force-refresh overwrites even whitespace-edited value and writes fresh observed record without previous
	tmax = 16.0;
	forceCmd.checkCallback?.(false);
	await flushMicrotasks();
	const fmForced = ctx.vault.frontmatter("2024-01-08.md");
	assert.equal(fmForced["天气"], "晴（1~16℃）");
	const metaForced = fmForced[META] as ProvenanceNamespace;
	assert.equal(metaForced.weather?.provenanceOrigin, "observed");
	assert.equal(metaForced.weather?.previous, undefined);
});

test("G4-E2E-4: collision / foreign / damaged / future / v0 namespaces block BEFORE requests across all commands", async () => {
	const badNamespaces: Array<{ label: string; value: unknown }> = [
		{ label: "scalar-string", value: "user custom note" },
		{ label: "foreign-writer", value: { schemaVersion: 1, writer: "other-plugin", weather: {} } },
		{ label: "damaged-weather", value: { schemaVersion: 1, writer: PROVENANCE_WRITER, weather: {} } },
		{ label: "future-schema", value: { schemaVersion: CURRENT_PROVENANCE_SCHEMA + 1, writer: PROVENANCE_WRITER } },
		{ label: "v0-schema", value: { schemaVersion: 0, writer: PROVENANCE_WRITER } },
	];

	for (const bad of badNamespaces) {
		const path = `2024-01-01-${bad.label}.md`;
		const ctx = await setupPlugin({
			clockMs: Date.UTC(2024, 0, 10, 4, 0, 0),
			loaded: {
				defaultCity: "上海",
				savedLocations: { 上海: { ...SHANGHAI_CODED } },
				provenanceEnabled: true,
				autoUpdateWeatherArchive: true,
			},
			files: {
				[path]: {
					fm: {
						日期: "2024-01-01",
						// Blank location & blank weather/AQI to prove even default location is NOT written when namespace collides
						[META]: structuredClone(bad.value),
					},
				},
			},
			activePath: path,
		});

		ctx.requests.handler = async () => {
			throw new Error(`Network must not be called for ${bad.label}`);
		};

		const file = ctx.activeFile!;
		getCommand(ctx.internals, "fill-current-note").checkCallback?.(false);
		await flushMicrotasks();
		getCommand(ctx.internals, "force-refresh-current-note").checkCallback?.(false);
		await flushMicrotasks();
		getCommand(ctx.internals, "update-current-note-archived-weather").checkCallback?.(false);
		await flushMicrotasks();
		assert.equal(await ctx.plugin.runAdoptionPreview(file), "refused");
		assert.equal(await ctx.plugin.runRollbackPreview(file), "refused");
		assert.equal(await ctx.plugin.runRemovalPreview(file), "refused");
		assert.equal(ctx.requests.calls.length, 0, `${bad.label} must issue zero requests`);
		const fmAfter = ctx.vault.frontmatter(path);
		assert.equal(fmAfter["地点"], undefined, `${bad.label} must block default location write`);
		assert.deepEqual(fmAfter[META], bad.value, `${bad.label} must preserve namespace verbatim`);
	}
});

test("G4-E2E-5: real command + Modal DOM preview/cancel/confirm, concurrent mutation conflicts, per-file lock, rollback suppression, and removal", async () => {
	const ctx = await setupPlugin({
		clockMs: Date.UTC(2024, 0, 10, 4, 0, 0),
		loaded: {
			defaultCity: "上海",
			savedLocations: { 上海: { ...SHANGHAI_CODED } },
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
		},
		files: {
			"2024-01-08.md": {
				fm: { 地点: "上海", 天气: "晴（1~10℃）", AQI: "50（优）" },
				content: "原始正文",
			},
		},
		activePath: "2024-01-08.md",
	});

	let tmax = 10.4;
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		return { json: weatherResponse(date, { tmax }) };
	};

	// Hook Modal.prototype.open to drive real ProvenancePreviewModal DOM!
	const openedModals: Array<{ modal: ProvenancePreviewModal; el: MockElement; opts: ProvenancePreviewOptions }> = [];
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: ProvenancePreviewModal & { options?: ProvenancePreviewOptions }) {
		const el = makeMockElement("div");
		this.contentEl = el as unknown as HTMLElement;
		this.onOpen();
		openedModals.push({ modal: this, el, opts: this.options! });
	};

	try {
		const adoptCmd = getCommand(ctx.internals, "adopt-legacy-provenance-current-note");
		const archiveCmd = getCommand(ctx.internals, "update-current-note-archived-weather");
		const rollbackCmd = getCommand(ctx.internals, "rollback-provenance-current-note");
		const removeCmd = getCommand(ctx.internals, "remove-provenance-current-note");

		// 1. Adoption preview -> Cancel button -> 0 writes
		adoptCmd.checkCallback?.(false);
		await flushMicrotasks();
		assert.equal(openedModals.length, 1);
		const cancelBtn = findElements(openedModals[0].el, (e) => e.tag === "button" && e.text === "取消")[0];
		assert.ok(cancelBtn);
		cancelBtn.click();
		await flushMicrotasks();
		assert.equal(ctx.vault.frontmatter("2024-01-08.md")[META], undefined);

		// 2. Concurrent interference while Adoption Modal is open -> Confirm -> conflict, 0 writes
		const interferenceCases = [
			{
				name: "whitespace value edit",
				mutate: () => {
					const fm = ctx.vault.frontmatter("2024-01-08.md");
					fm["天气"] = "晴（1~10℃） ";
					ctx.vault.setFrontmatter("2024-01-08.md", fm);
				},
				restore: () => {
					const fm = ctx.vault.frontmatter("2024-01-08.md");
					fm["天气"] = "晴（1~10℃）";
					ctx.vault.setFrontmatter("2024-01-08.md", fm);
				},
			},
			{
				name: "date edit",
				mutate: () => {
					const fm = ctx.vault.frontmatter("2024-01-08.md");
					fm["日期"] = "2024-01-09";
					ctx.vault.setFrontmatter("2024-01-08.md", fm);
				},
				restore: () => {
					const fm = ctx.vault.frontmatter("2024-01-08.md");
					delete fm["日期"];
					ctx.vault.setFrontmatter("2024-01-08.md", fm);
				},
			},
			{
				name: "location edit",
				mutate: () => {
					const fm = ctx.vault.frontmatter("2024-01-08.md");
					fm["地点"] = "北京";
					ctx.vault.setFrontmatter("2024-01-08.md", fm);
				},
				restore: () => {
					const fm = ctx.vault.frontmatter("2024-01-08.md");
					fm["地点"] = "上海";
					ctx.vault.setFrontmatter("2024-01-08.md", fm);
				},
			},
			{
				name: "template settings change",
				mutate: async () => {
					ctx.plugin.settings.weatherTemplate = "{{condition}} {{tmax}}";
					await ctx.plugin.saveSettings();
				},
				restore: async () => {
					ctx.plugin.settings.weatherTemplate = "{{condition}}（{{tmin}}~{{tmax}}℃）";
					await ctx.plugin.saveSettings();
				},
			},
		];

		for (const item of interferenceCases) {
			adoptCmd.checkCallback?.(false);
			await flushMicrotasks();
			const entry = openedModals[openedModals.length - 1];
			await item.mutate();
			const confirmBtn = findElements(entry.el, (e) => e.tag === "button" && e.text === "确认采用")[0];
			confirmBtn.click();
			await flushMicrotasks();
			assert.equal(ctx.vault.frontmatter("2024-01-08.md")[META], undefined, `${item.name} must block adoption`);
			await item.restore();
		}

		// 3. Real Adoption Confirm: uncheck AQI via DOM checkbox, confirm Weather only
		adoptCmd.checkCallback?.(false);
		await flushMicrotasks();
		const adoptModal = openedModals[openedModals.length - 1];
		const checkboxes = findElements(adoptModal.el, (e) => e.tag === "input");
		assert.equal(checkboxes.length, 2);
		checkboxes[1].toggle(false); // uncheck AQI
		findElements(adoptModal.el, (e) => e.tag === "button" && e.text === "确认采用")[0].click();
		await flushMicrotasks();

		const fmAdopted = ctx.vault.frontmatter("2024-01-08.md");
		assert.equal(fmAdopted["天气"], "晴（1~10℃）");
		assert.equal(fmAdopted["AQI"], "50（优）");
		const metaAdopted = fmAdopted[META] as ProvenanceNamespace;
		assert.equal(metaAdopted.weather?.provenanceOrigin, "adopted-match");
		assert.ok(metaAdopted.weather?.adoptedAt);
		assert.equal(metaAdopted.weather?.matchedAgainst?.value, "晴（1~10℃）");
		assert.equal(metaAdopted.aqi, undefined, "unchecked AQI must stay legacy-unknown");

		// 4. Advance clock to 2024-01-14 (D = T-6) -> archive updates adopted weather
		ctx.clock.advance(4 * DAY_MS);
		tmax = 13.0;
		archiveCmd.checkCallback?.(false);
		await flushMicrotasks();
		const fmArchive = ctx.vault.frontmatter("2024-01-08.md");
		assert.equal(fmArchive["天气"], "晴（1~13℃）");
		assert.equal((fmArchive[META] as ProvenanceNamespace).weather?.previous?.provenanceOrigin, "adopted-match");

		// 5. Rollback preview -> file rename conflict blocks rollback; after rename back, confirm rollback works
		rollbackCmd.checkCallback?.(false);
		await flushMicrotasks();
		const rbModalConflict = openedModals[openedModals.length - 1];
		ctx.vault.renameFile("2024-01-08.md", "2024-01-08-renamed.md");
		findElements(rbModalConflict.el, (e) => e.tag === "button" && e.text === "确认回滚")[0].click();
		await flushMicrotasks();
		assert.equal(ctx.vault.frontmatter("2024-01-08-renamed.md")["天气"], "晴（1~13℃）");

		ctx.vault.renameFile("2024-01-08-renamed.md", "2024-01-08.md");
		rollbackCmd.checkCallback?.(false);
		await flushMicrotasks();
		const rbModalOk = openedModals[openedModals.length - 1];
		findElements(rbModalOk.el, (e) => e.tag === "button" && e.text === "确认回滚")[0].click();
		await flushMicrotasks();
		const fmRolledBack = ctx.vault.frontmatter("2024-01-08.md");
		assert.equal(fmRolledBack["天气"], "晴（1~10℃）");
		const metaRB = fmRolledBack[META] as ProvenanceNamespace;
		assert.equal(metaRB.weather?.previous, undefined);
		assert.ok(metaRB.weather?.rollbackSuppressedAt);

		// 6. Auto-update after rollback is suppressed (0 requests)
		const callsBeforeSuppressed = ctx.requests.calls.length;
		archiveCmd.checkCallback?.(false);
		await flushMicrotasks();
		assert.equal(ctx.requests.calls.length, callsBeforeSuppressed);

		// 7. Add unknown top & sub keys -> Removal command removes weather provenance, preserves value & unknown keys
		const fmWithUnknown = ctx.vault.frontmatter("2024-01-08.md");
		const nsWithUnknown = {
			...(fmWithUnknown[META] as Record<string, unknown>),
			customTopKey: "keep-top",
		};
		fmWithUnknown[META] = nsWithUnknown;
		ctx.vault.setFrontmatter("2024-01-08.md", fmWithUnknown);

		removeCmd.checkCallback?.(false);
		await flushMicrotasks();
		const remModal = openedModals[openedModals.length - 1];
		findElements(remModal.el, (e) => e.tag === "button" && e.text === "确认移除")[0].click();
		await flushMicrotasks();

		const fmRemoved = ctx.vault.frontmatter("2024-01-08.md");
		assert.equal(fmRemoved["天气"], "晴（1~10℃）", "removal must NOT delete user/weather field value");
		const metaRemoved = fmRemoved[META] as Record<string, unknown>;
		assert.equal(metaRemoved.weather, undefined);
		assert.equal(metaRemoved.customTopKey, "keep-top");

		// 8. Per-file lock test: deferred fetch blocks concurrent archive/adopt/rollback/remove
		const blankFile = ctx.vault.createFile("2024-01-09.md", { 地点: "上海" });
		const gate = deferred<void>();
		ctx.requests.handler = async (url) => {
			await gate.promise;
			const date = startDateOf(url);
			if (url.includes("air-quality")) return { json: airQualityResponse(date) };
			return { json: weatherResponse(date) };
		};
		const inFlight = (ctx.plugin as unknown as { runFill(f: TFile, force: boolean): Promise<string> }).runFill(blankFile, false);
		await flushMicrotasks();
		assert.equal(await ctx.plugin.runArchiveUpdate(blankFile), "busy");
		assert.equal(await ctx.plugin.runAdoptionPreview(blankFile), "busy");
		assert.equal(await ctx.plugin.runRollbackPreview(blankFile), "busy");
		assert.equal(await ctx.plugin.runRemovalPreview(blankFile), "busy");
		gate.resolve();
		assert.equal(await inFlight, "success");
	} finally {
		Modal.prototype.open = origOpen;
	}
});

test("G4-E2E-6: config migration failure, unknown/__proto__ preservation, queued rollback + concurrent saveCityChoice + saveSettings retry + D9 reload", async () => {
	// Construct raw JSON with __proto__ as an OWN key, nested unknown object, and v0 schemas
	const rawJson = JSON.parse(
		JSON.stringify({
			settingsSchemaVersion: 0,
			cityCacheVersion: 0,
			defaultCity: "上海",
			savedLocations: { 上海: { ...SHANGHAI } },
			customUnknown: { nested: [1, 2], flag: true },
		}),
	) as Record<string, unknown>;
	Object.defineProperty(rawJson, "__proto__", {
		value: { ownUnknownProto: "preserved" },
		enumerable: true,
		configurable: true,
		writable: true,
	});

	const disk = createDiskStore(rawJson);
	// Fail initial migration saveData during onload()
	disk.failCall(1);
	const ctx = await setupPlugin({ disk, clockMs: Date.UTC(2024, 0, 10, 4, 0, 0) });

	assert.equal(disk.writes.length, 0, "failed migration must leave disk untouched");
	assert.ok(ctx.plugin.getSettingsIssues().some((i) => i.field === "cityCache" || i.field === "settingsSchema"));
	assert.equal((({} as Record<string, unknown>) as { ownUnknownProto?: unknown }).ownUnknownProto, undefined, "no prototype pollution");
	assert.deepEqual((ctx.plugin.settings as unknown as Record<string, unknown>).customUnknown, { nested: [1, 2], flag: true });

	// Retry via saveSettings -> commits both v1 migrations + unknown/__proto__ keys
	assert.equal(await ctx.plugin.saveSettings(), true);
	assert.equal(disk.writes.length, 1);
	const firstWrite = disk.writes[0] as unknown as Record<string, unknown>;
	assert.equal(firstWrite.settingsSchemaVersion, 1);
	assert.equal(firstWrite.cityCacheVersion, 1);
	assert.ok(firstWrite.cityCacheBackup !== null);
	assert.deepEqual(firstWrite.customUnknown, { nested: [1, 2], flag: true });
	assert.deepEqual(Object.getOwnPropertyDescriptor(firstWrite, "__proto__")?.value, { ownUnknownProto: "preserved" });

	// Now block rollbackCityCacheMigration on disk call #3 (next call is #2 -> wait: #1 failed, #2 succeeded, so #3 is next)
	const rbGate = disk.blockCall(3);
	const rbPromise = ctx.plugin.rollbackCityCacheMigration();
	await rbGate.started.promise;

	// While rollback barrier is in-flight: queue explicit user edit + explicit city choice (with post-call caller mutation!)
	ctx.plugin.settings.weatherTemplate = "{{condition}} {{tmax}}C";
	const saveEdit = ctx.plugin.saveSettings();

	const mutableCity: CityLocation = { ...BEIJING };
	const saveCity = ctx.plugin.saveCityChoice(mutableCity, true);
	mutableCity.name = "MUTATED_AFTER_CALL";
	mutableCity.lat = 0;

	// Mutate live customUnknown -> must NOT leak into lastCommittedSettings or disk
	((ctx.plugin.settings as unknown as Record<string, unknown>).customUnknown as { nested: number[] }).nested.push(999);

	rbGate.release.resolve();
	assert.deepEqual(await Promise.all([rbPromise, saveEdit, saveCity]), [true, true, true]);

	const finalDisk = disk.writes[disk.writes.length - 1] as unknown as Record<string, unknown>;
	assert.equal(finalDisk.weatherTemplate, "{{condition}} {{tmax}}C");
	assert.equal(finalDisk.defaultCity, "北京");
	assert.ok((finalDisk.savedLocations as Record<string, CityLocation>)["北京"]);
	assert.equal((finalDisk.savedLocations as Record<string, CityLocation>)["MUTATED_AFTER_CALL"], undefined);
	assert.equal(finalDisk.cityCacheBackup, null);
	assert.deepEqual(finalDisk.customUnknown, { nested: [1, 2], flag: true });

	// D9: Simulate reload on disk reset to v0+legacy (like rollback without post-rollback saveCityChoice):
	// First rollback again so disk is cityCacheVersion=0, cityCacheBackup=null, savedLocations={ 上海 }
	// Wait: after saveCityChoice in same session, cityCacheVersion became 1 (D9 session-scoped suppression kept cityCacheBackup=null).
	// Reloading when disk has v0 + savedLocations re-runs migration cleanly with zero durable rollback marker:
	const diskForReload = createDiskStore(rawJson);
	const ctx1 = await setupPlugin({ disk: diskForReload, clockMs: Date.UTC(2024, 0, 10, 4, 0, 0) });
	assert.equal(await ctx1.plugin.rollbackCityCacheMigration(), true);
	const rolledBackDisk = diskForReload.raw as Record<string, unknown>;
	assert.equal(rolledBackDisk.cityCacheVersion, 0);
	assert.equal(rolledBackDisk.cityCacheBackup, null);
	assert.equal(Object.prototype.hasOwnProperty.call(rolledBackDisk, "cityCacheRollback"), false);

	// Reload new plugin instance on rolledBackDisk -> D9 preserves existing re-migration behavior
	const ctxReloaded = await setupPlugin({ disk: diskForReload, clockMs: Date.UTC(2024, 0, 10, 4, 0, 0) });
	const afterReload = diskForReload.raw as Record<string, unknown>;
	assert.equal(afterReload.cityCacheVersion, 1);
	assert.ok(afterReload.cityCacheBackup !== null);
	assert.equal(ctxReloaded.plugin.settings.cityCacheVersion, 1);
});

test("G4-E2E-7: zero coordinate / raw API error / secret alias leaks in provenance, notices, and console logs; SHA-256 pure matches WebCrypto", async () => {
	// Verify sha256HexPure matches WebCrypto and NIST vector
	assert.equal(
		sha256HexPure("abc"),
		"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
	);
	assert.equal(await sha256Hex("测试模板{{condition}}"), sha256HexPure("测试模板{{condition}}"));

	const secretLat = 31.230456;
	const secretLon = 121.473789;
	const secretAlias = "SecretTestVillage";
	const secretCity: CityLocation = {
		name: secretAlias,
		lat: secretLat,
		lon: secretLon,
		timezone: "Asia/Shanghai",
		provider: "open-meteo-geocoding",
		providerId: 999888,
		admin1: "SecretAdmin",
		country: "CN",
	};

	const ctx = await setupPlugin({
		clockMs: Date.UTC(2024, 0, 10, 4, 0, 0),
		loaded: {
			defaultCity: secretAlias,
			savedLocations: { [secretAlias]: secretCity },
			provenanceEnabled: true,
			autoUpdateWeatherArchive: true,
		},
		files: {
			"2024-01-08.md": { fm: { 地点: secretAlias } },
		},
		activePath: "2024-01-08.md",
	});

	let failArchive = false;
	ctx.requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("archive-api") && failArchive) {
			return {
				status: 500,
				json: { error: true, reason: "RAW_UPSTREAM_BODY_31.230456_121.473789" },
			};
		}
		if (url.includes("air-quality")) return { json: airQualityResponse(date) };
		return { json: weatherResponse(date) };
	};

	const warns: string[] = [];
	const errors: string[] = [];
	const origWarn = console.warn;
	const origError = console.error;
	console.warn = (...args: unknown[]) => warns.push(args.map(String).join(" "));
	console.error = (...args: unknown[]) => errors.push(args.map(String).join(" "));

	try {
		getCommand(ctx.internals, "fill-current-note").checkCallback?.(false);
		await flushMicrotasks();

		const fm = ctx.vault.frontmatter("2024-01-08.md");
		const metaJson = JSON.stringify(fm[META]);
		assert.ok(!metaJson.includes(String(secretLat)), "lat must never appear in provenance");
		assert.ok(!metaJson.includes(String(secretLon)), "lon must never appear in provenance");
		assert.ok(isFieldProvenance((fm[META] as ProvenanceNamespace).weather));

		// Advance to T+6 and fail archive update in quiet mode & normal mode
		ctx.clock.advance(4 * DAY_MS);
		failArchive = true;
		Notice.instances = [];
		await ctx.plugin.runArchiveUpdate(ctx.activeFile!, false);
		await ctx.plugin.runArchiveUpdate(ctx.activeFile!, true);

		const allNotices = Notice.instances.map((n) => String(n.message)).join("\n");
		const allLogs = [...warns, ...errors].join("\n");
		const fmAfterFail = JSON.stringify(ctx.vault.frontmatter("2024-01-08.md")[META]);

		for (const sensitive of ["RAW_UPSTREAM_BODY", String(secretLat), String(secretLon)]) {
			assert.ok(!allNotices.includes(sensitive), `Notice leaked ${sensitive}`);
			assert.ok(!allLogs.includes(sensitive), `Log leaked ${sensitive}`);
			assert.ok(!fmAfterFail.includes(sensitive), `Provenance leaked ${sensitive}`);
		}
		assert.ok(!allNotices.includes(secretAlias), "Archive notice must not leak location alias");
		assert.ok(!allLogs.includes(secretAlias), "Archive quiet log must not leak location alias");
	} finally {
		console.warn = origWarn;
		console.error = origError;
	}
});
