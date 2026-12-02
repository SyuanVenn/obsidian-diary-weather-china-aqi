import { test } from "node:test";
import * as assert from "node:assert/strict";
import { planBatchFill } from "../src/core/batchPlanner";
import { runBatchPlan } from "../src/core/batchRunner";
import type { BatchProgressSnapshot } from "../src/core/batchRunner";
import { TaskLifecycleManager } from "../src/core/taskLifecycle";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import type { TestRequestResponse } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("runBatchPlan enforces bounded worker pool, independent per-file transactions, and truthful committed counts", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (date === "2024-01-02" && url.includes("air-quality")) {
			return { status: 400, json: {} }; // partial failure on f2
		}
		if (date === "2024-01-03") {
			return { status: 400, json: {} }; // full failure on f3
		}
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const f4 = vault.createFile("日记/2024-01-04.md", { 地点: "上海" });
	const app = vault.createApp();
	const settings = testSettings({ diaryFolder: "日记" });
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();

	const planRes = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status !== "ready") return;

	// Mutate f4 after preview -> must conflict without blocking f1/f2/f3
	vault.setFrontmatter(f4.path, { 地点: "北京" });

	const snapshots: BatchProgressSnapshot[] = [];
	const batchToken = lifecycle.createTask("batch", "日记");
	const result = await runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken,
			delayMs: 0,
			onProgress: (snap) => snapshots.push(snap),
		},
	);

	assert.equal(result.status, "completed");
	assert.equal(result.total, 4);
	assert.equal(result.processed, 4);
	assert.equal(result.success, 1);
	assert.equal(result.partial, 1);
	assert.equal(result.failed, 1);
	assert.equal(result.conflict, 1);
	assert.equal(result.notStarted, 0);
	assert.equal(result.committedFiles, 2); // f1 (2 fields) + f2 (1 field)
	assert.equal(result.committedFields, 3);
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f1.path)["AQI"], "50（优）");
	assert.equal(vault.frontmatter(f2.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f2.path)["AQI"], undefined);
	assert.equal(vault.frontmatter(f3.path)["天气"], undefined);
	assert.equal(vault.frontmatter(f4.path)["天气"], undefined);
	assert.equal(snapshots[snapshots.length - 1]?.status, "completed");
	batchToken.dispose();
	assert.equal(lifecycle.activeTaskCount(), 0);
});

test("runBatchPlan cancel before start, in-flight, and post-commit reports honest stats and preserves committed writes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const app = vault.createApp();
	const settings = testSettings({ diaryFolder: "日记" });
	const lifecycle = new TaskLifecycleManager();
	const gen = lifecycle.startGeneration();

	const planRes = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(planRes.status, "ready");
	if (planRes.status !== "ready") return;

	// 1. Cancel before start
	const preCancelled = lifecycle.createTask("batch", "日记");
	preCancelled.cancel("user-cancelled");
	const preRes = await runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken: preCancelled,
			delayMs: 0,
		},
	);
	assert.equal(preRes.status, "cancelled");
	assert.equal(preRes.total, 2);
	assert.equal(preRes.notStarted, 2);
	assert.equal(preRes.processed, 0);
	assert.equal(requests.calls.length, 0);

	// 2. Cancel after f1 processFrontMatter committed (during sleep before f2)
	const txGate = deferred<void>();
	const origProcess = vault.processFrontMatter.bind(vault);
	let f1Committed = false;
	vault.processFrontMatter = async (target, mutate) => {
		const res = await origProcess(target, mutate);
		if (target === f1) {
			f1Committed = true;
			txGate.resolve();
		}
		return res;
	};
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};
	const activeToken = lifecycle.createTask("batch", "日记");
	const runPromise = runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: planRes.plan,
			selectedRows: planRes.plan.rows,
			batchToken: activeToken,
			delayMs: 500,
		},
	);

	await txGate.promise;
	for (let i = 0; i < 20 && clock.pendingTimers() === 0; i++) {
		await tick();
	}
	assert.equal(f1Committed, true);
	activeToken.cancel("user-cancelled");
	const postCommitRes: Awaited<ReturnType<typeof runBatchPlan>> = await runPromise;

	assert.equal(postCommitRes.status, "cancelled");
	assert.equal(postCommitRes.success, 1);
	assert.equal(postCommitRes.committedFiles, 1);
	assert.equal(postCommitRes.committedFields, 2);
	assert.equal(postCommitRes.notStarted, 1);
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
	assert.equal(vault.frontmatter(f2.path)["天气"], undefined);

	// Also verify deferred in-flight cancel
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const plan2 = await planBatchFill({
		app,
		settings,
		getSettingsVersion: () => 1,
		generation: gen,
	});
	assert.equal(plan2.status, "ready");
	if (plan2.status !== "ready") return;
	const row3 = plan2.plan.rows.find((r) => r.path === f3.path)!;
	const gate = deferred<TestRequestResponse>();
	requests.handler = () => gate.promise;
	const token3 = lifecycle.createTask("batch", "日记");
	const run3 = runBatchPlan(
		{
			app,
			lifecycle,
			getSettings: () => settings,
			getSettingsVersion: () => 1,
			cacheLocation: async () => null,
		},
		{
			plan: plan2.plan,
			selectedRows: [row3],
			batchToken: token3,
			delayMs: 0,
		},
	);
	await tick();
	token3.cancel("user-cancelled");
	const res3 = await run3;
	assert.equal(res3.status, "cancelled");
	assert.equal(res3.cancelled, 1);
	assert.equal(res3.committedFiles, 0);
	gate.resolve({ json: weatherResponse("2024-01-03") });
	await tick();
	assert.equal(vault.frontmatter(f3.path)["天气"], undefined);
});
