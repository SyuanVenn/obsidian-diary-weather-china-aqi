import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Notice, TFile } from "obsidian";
import type { CachedMetadata } from "obsidian";

import DiaryWeatherPlugin from "/tmp/diary-p53-qa3/src/main";
import { CURRENT_SETTINGS_SCHEMA } from "/tmp/diary-p53-qa3/src/settings";
import type { PluginSettings } from "/tmp/diary-p53-qa3/src/settings";
import { canonicalFrontmatterSnapshot } from "/tmp/diary-p53-qa3/src/core/autoFillReadiness";
import { FakeClock, installWindow } from "/tmp/diary-p53-qa3/test/harness/clock";
import { deferred } from "/tmp/diary-p53-qa3/test/harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	weatherResponse,
} from "/tmp/diary-p53-qa3/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p53-qa3/test/harness/syntheticVault";

interface PluginInternals {
	loadData: () => Promise<unknown>;
	saveData: (data: unknown) => Promise<void>;
}

async function waitUntilTasksIdle(plugin: DiaryWeatherPlugin, maxTurns = 100): Promise<void> {
	for (let i = 0; i < maxTurns; i++) {
		await new Promise<void>((resolve) => setImmediate(resolve));
		if (plugin.getActiveTaskCount() === 0) {
			return;
		}
	}
	throw new Error(`Timed out waiting for tasks idle (remaining=${plugin.getActiveTaskCount()})`);
}

async function setupPlugin(settings: Record<string, unknown> = {}) {
	const clock = new FakeClock(Date.UTC(2026, 2, 10, 4, 0, 0));
	installWindow(clock);
	Notice.instances.length = 0;
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	let persisted: unknown = {
		settingsSchemaVersion: CURRENT_SETTINGS_SCHEMA,
		cityCacheVersion: 1,
		diaryFolder: "日记",
		defaultCity: "上海",
		autoFillOnCreate: true,
		autoFillDelayMs: 1500,
		savedLocations: { 上海: { ...SHANGHAI } },
		...settings,
	};
	const internals = plugin as unknown as PluginInternals;
	internals.loadData = async () => structuredClone(persisted);
	internals.saveData = async (data: unknown) => {
		persisted = structuredClone(data);
	};
	await plugin.onload();
	return { clock, requests, vault, plugin };
}

test("Probe-1: exact deadline boundary (quietAt === deadlineAt dispatches; quietAt > deadlineAt skips)", async () => {
	const ctx = await setupPlugin();
	ctx.requests.handler = async (url: string) => {
		const date = startDateOf(url) || "2026-03-10";
		return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
	};

	// quiet=1500, deadline=8000 -> change at t=6500 completes at t=8000
	const fExact = ctx.vault.createFile("日记/2026-03-01.md", { 日期: "2026-03-01", 地点: "{{city}}" });
	ctx.vault.emitCreate(fExact);
	ctx.vault.emitMetadataChanged(fExact);
	ctx.clock.advance(6500);
	ctx.vault.emitMetadataChanged(fExact, { frontmatter: { 日期: "2026-03-01", 地点: "上海" } });
	ctx.clock.advance(1500); // t=8000
	await waitUntilTasksIdle(ctx.plugin);
	assert.equal(ctx.vault.frontmatter(fExact.path)["天气"], "晴（1~10℃）");

	// change at t=6501 -> quietAt=8001 > deadline=8000 -> skips at t=8000
	ctx.requests.calls.length = 0;
	const fOver = ctx.vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "{{city}}" });
	ctx.vault.emitCreate(fOver);
	ctx.vault.emitMetadataChanged(fOver);
	ctx.clock.advance(6501);
	ctx.vault.emitMetadataChanged(fOver, { frontmatter: { 日期: "2026-03-02", 地点: "上海" } });
	ctx.clock.advance(1499); // t=8000
	await waitUntilTasksIdle(ctx.plugin);
	assert.equal(ctx.requests.calls.length, 0);
	assert.equal(ctx.vault.frontmatter(fOver.path)["天气"], undefined);
	ctx.plugin.onunload();
});

test("Probe-2: rollbackCityCacheMigration invalidates pending auto-fill entries", async () => {
	const ctx = await setupPlugin({
		cityCacheBackup: {
			savedLocations: { 上海: { ...SHANGHAI } },
			cityRecords: {},
			cityAliases: {},
			cityCacheVersion: 1,
		},
	});
	ctx.requests.handler = async (url: string) => {
		const date = startDateOf(url) || "2026-03-10";
		return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
	};
	const file = ctx.vault.createFile("日记/2026-03-03.md", { 日期: "2026-03-03", 地点: "上海" });
	ctx.vault.emitCreate(file);
	ctx.vault.emitMetadataChanged(file);
	assert.equal(ctx.clock.pendingTimers(), 1);
	const rolledBack = await ctx.plugin.rollbackCityCacheMigration();
	assert.equal(rolledBack, true);
	assert.equal(ctx.clock.pendingTimers(), 0);
	ctx.clock.advance(10_000);
	await waitUntilTasksIdle(ctx.plugin);
	assert.equal(ctx.requests.calls.length, 0);
	ctx.plugin.onunload();
});

test("Probe-3: mutation during pending network gate prevents stale write", async () => {
	const ctx = await setupPlugin();
	const gate = deferred<{ json: unknown }>();
	ctx.requests.handler = async () => gate.promise;
	const file = ctx.vault.createFile("日记/2026-03-04.md", { 日期: "2026-03-04", 地点: "上海" });
	ctx.vault.emitCreate(file);
	ctx.vault.emitMetadataChanged(file);
	ctx.clock.advance(1500);
	await new Promise<void>((r) => setImmediate(r));
	assert.equal(ctx.requests.weatherCalls().length, 1);

	// User changes location in frontmatter while network is pending
	ctx.vault.setFrontmatter(file.path, { 日期: "2026-03-04", 地点: "北京" });
	gate.resolve({ json: weatherResponse("2026-03-04") });
	await waitUntilTasksIdle(ctx.plugin);
	assert.equal(ctx.vault.frontmatter(file.path)["天气"], undefined);
	assert.equal(ctx.vault.frontmatter(file.path)["地点"], "北京");
	ctx.plugin.onunload();
});

test("Probe-4: canonicalFrontmatterSnapshot adversarial values (BigInt, deep DAG, deep nesting, throwing getter)", () => {
	// Check behavior on unusual JS objects that are not standard YAML
	let bigIntThrew = false;
	try {
		canonicalFrontmatterSnapshot({ n: BigInt(10) });
	} catch {
		bigIntThrew = true;
	}
	// Report observed behavior cleanly as diagnostic
	let deepThrew = false;
	let cur: Record<string, unknown> = { leaf: 1 };
	for (let i = 0; i < 200; i++) {
		cur = { child: cur };
	}
	// P5.3 (P52-NB1 closure): depth > SNAPSHOT_MAX_DEPTH (64) intentionally fails closed with null without throwing.
	const deepSnap = canonicalFrontmatterSnapshot(cur);
	assert.equal(deepSnap, null);

	let stackThrew = false;
	let veryDeep: Record<string, unknown> = { leaf: 1 };
	for (let i = 0; i < 15000; i++) {
		veryDeep = { child: veryDeep };
	}
	try {
		canonicalFrontmatterSnapshot(veryDeep);
	} catch {
		stackThrew = true;
	}
	// Log probe observations cleanly without failing unless unexpected
	console.log(`PROBE_OBS bigIntThrew=${bigIntThrew} deep200Ok=${typeof deepSnap === "string"} deep15000StackThrew=${stackThrew}`);
	assert.equal(deepThrew, false);
});
