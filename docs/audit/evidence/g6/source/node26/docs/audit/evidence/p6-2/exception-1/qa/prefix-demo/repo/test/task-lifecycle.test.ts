import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
	TaskCancelledError,
	TaskLifecycleManager,
	createTaskToken,
	isCancelledError,
} from "../src/core/taskLifecycle";
import { FakeClock, installWindow } from "./harness/clock";
import { SyntheticVault } from "./harness/syntheticVault";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

test("generation invalidates before cleanup on unload and is idempotent", () => {
	const lifecycle = new TaskLifecycleManager();
	assert.equal(lifecycle.isLoaded(), false);
	assert.equal(lifecycle.generation, 0);

	const gen1 = lifecycle.startGeneration();
	assert.equal(gen1, 1);
	assert.equal(lifecycle.isLoaded(), true);

	const token = lifecycle.createTask("fill", "2024-01-01.md");
	assert.equal(token.generation, 1);
	assert.equal(token.isCancelled(), false);

	let observedGenInsideCleanup: number | null = null;
	let observedTokenCancelledInsideCleanup: boolean | null = null;
	lifecycle.registerCleanup(() => {
		observedGenInsideCleanup = lifecycle.generation;
		observedTokenCancelledInsideCleanup = token.isCancelled();
	});

	lifecycle.invalidateAndUnload();
	assert.equal(observedGenInsideCleanup, 0);
	assert.equal(observedTokenCancelledInsideCleanup, true);
	assert.equal(lifecycle.isLoaded(), false);
	assert.equal(lifecycle.activeTaskCount(), 0);
	assert.equal(token.isCancelled(), true);

	// Idempotent second unload call
	lifecycle.invalidateAndUnload();
	assert.equal(lifecycle.isLoaded(), false);
	assert.equal(lifecycle.activeTaskCount(), 0);

	// Fresh generation on reload
	const gen2 = lifecycle.startGeneration();
	assert.equal(gen2, 2);
	const token2 = lifecycle.createTask("fill", "2024-01-01.md");
	assert.equal(token2.generation, 2);
	assert.equal(token2.isCancelled(), false);
	assert.equal(token.isCancelled(), true);
	assert.equal(token.isStale(), true);
});

test("token.sleep clears owned FakeClock timers on cancel and unload", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 1, 0, 0, 0));
	installWindow(clock);
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();

	const token = lifecycle.createTask("batch", "日记");
	const sleeping = token.sleep(500);
	assert.equal(clock.pendingTimers(), 1);

	lifecycle.cancelAll("user-cancelled");
	assert.equal(clock.pendingTimers(), 0);
	await assert.rejects(sleeping, (error: unknown) => {
		assert.ok(error instanceof TaskCancelledError);
		assert.equal(isCancelledError(error), true);
		return true;
	});

	// Also verify unload clears timers on a fresh task
	const token2 = lifecycle.createTask("auto-fill", "日记/2024-01-02.md");
	const sleeping2 = token2.sleep(1000);
	assert.equal(clock.pendingTimers(), 1);
	lifecycle.invalidateAndUnload();
	assert.equal(clock.pendingTimers(), 0);
	await assert.rejects(sleeping2, (error: unknown) => isCancelledError(error));
});

test("child token cancels with parent, while cancelling child leaves parent alive", () => {
	const parent = createTaskToken("batch", "日记");
	const childA = parent.createChild("fill", "a.md");
	const childB = parent.createChild("fill", "b.md");

	childA.cancel("single-abort");
	assert.equal(childA.isCancelled(), true);
	assert.equal(parent.isCancelled(), false);
	assert.equal(childB.isCancelled(), false);

	parent.cancel("batch-abort");
	assert.equal(parent.isCancelled(), true);
	assert.equal(childB.isCancelled(), true);
});

test("file lock preserves TFile identity across rename and stale generation cannot release new lock", () => {
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md");

	const token1 = lifecycle.createTask("fill", file.path);
	assert.equal(lifecycle.tryAcquireFileLock(file, token1), true);
	// Rename same TFile instance keeps lock
	vault.renameFile("2024-01-01.md", "2024-01-02.md");

	const competitor = lifecycle.createTask("force-fill", file.path);
	assert.equal(lifecycle.tryAcquireFileLock(file, competitor), false);
	competitor.dispose();

	// Unload + reload starts gen 2
	lifecycle.invalidateAndUnload();
	lifecycle.startGeneration();

	const token2 = lifecycle.createTask("fill", file.path);
	assert.equal(lifecycle.tryAcquireFileLock(file, token2), true);

	// Stale token1 finally releases: must NOT release token2's lock!
	lifecycle.releaseFileLock(file, token1);
	assert.equal(lifecycle.hasFileLock(file), true);
	const competitor2 = lifecycle.createTask("fill", file.path);
	assert.equal(lifecycle.tryAcquireFileLock(file, competitor2), false);
	competitor2.dispose();

	lifecycle.releaseFileLock(file, token2);
	assert.equal(lifecycle.hasFileLock(file), false);
});

test("cancelled token abort listeners do not leak after dispose or cancel", async () => {
	const clock = new FakeClock(0);
	installWindow(clock);
	const lifecycle = new TaskLifecycleManager();
	lifecycle.startGeneration();

	for (let i = 0; i < 50; i++) {
		const token = lifecycle.createTask("fill", `note-${i}.md`);
		const p = token.sleep(100);
		clock.advance(100);
		await p;
		token.dispose();
	}
	assert.equal(clock.pendingTimers(), 0);
	assert.equal(lifecycle.activeTaskCount(), 0);
	await tick();
});
