import { test } from "node:test";
import * as assert from "node:assert/strict";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import type { Deferred } from "./harness/deferred";
import {
	RequestQueue,
	RequestQueueError,
	parseRetryAfter,
	resetRequestQueue,
} from "../src/api/requestQueue";
import type { Attempt, RequestQueueOptions, RetryDecision } from "../src/api/requestQueue";

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(options: Partial<RequestQueueOptions> = {}) {
	const clock = new FakeClock(0);
	installWindow(clock);
	resetRequestQueue();
	const queue = new RequestQueue({
		maxConcurrency: 1,
		maxAttempts: 3,
		baseBackoffMs: 100,
		maxBackoffMs: 1_000,
		jitterRatio: 0,
		cacheTtlMs: 0,
		random: () => 0,
		...options,
	});
	return { clock, queue };
}

function ok<T>(value: T): Attempt<T> {
	return { result: Promise.resolve(value), settled: Promise.resolve() };
}

function fail(error: unknown): Attempt<never> {
	const result = Promise.reject(error);
	result.catch(() => undefined);
	return { result, settled: Promise.resolve() };
}

const noRetry = (): RetryDecision => ({ retry: false });
const circuitFailure = (): RetryDecision => ({ retry: false, countCircuit: true });

test("queue never exceeds the configured concurrency", async () => {
	const { queue } = setup({ maxConcurrency: 2 });
	const gates: Deferred<string>[] = [deferred(), deferred(), deferred()];
	let active = 0;
	let peak = 0;

	const run = (index: number) =>
		queue.run(`key-${index}`, () => {
			active++;
			peak = Math.max(peak, active);
			return {
				result: gates[index].promise.then((value) => {
					active--;
					return value;
				}),
				settled: Promise.resolve(),
			};
		});

	const first = run(0);
	const second = run(1);
	const third = run(2);
	await tick();
	assert.equal(peak, 2);
	assert.equal(active, 2);

	gates[0].resolve("a");
	await tick();
	assert.equal(peak, 2);
	assert.equal(active, 2);

	gates[1].resolve("b");
	gates[2].resolve("c");
	assert.deepEqual(await Promise.all([first, second, third]), ["a", "b", "c"]);
});

test("in-flight requests with the same key are merged", async () => {
	const { queue } = setup();
	const gate = deferred<number>();
	let factoryCalls = 0;
	const factory = () => {
		factoryCalls++;
		return { result: gate.promise, settled: Promise.resolve() };
	};

	const first = queue.run("same", factory);
	const second = queue.run("same", factory);
	await tick();
	assert.equal(factoryCalls, 1);
	gate.resolve(7);
	assert.deepEqual(await Promise.all([first, second]), [7, 7]);
});

test("cache entries expire after their TTL and then refetch", async () => {
	const { clock, queue } = setup({ cacheTtlMs: 1_000 });
	let calls = 0;
	const factory = (value: number) => () => {
		calls++;
		return ok(value);
	};

	assert.equal(await queue.run("k", factory(1)), 1);
	assert.equal(await queue.run("k", factory(2)), 1);
	assert.equal(calls, 1);

	clock.advance(999);
	await tick();
	assert.equal(await queue.run("k", factory(3)), 1);
	assert.equal(calls, 1);

	clock.advance(1);
	await tick();
	assert.equal(await queue.run("k", factory(4)), 4);
	assert.equal(calls, 2);
});

test("cache evicts the least recently used entry at capacity", async () => {
	const { queue } = setup({ cacheTtlMs: 10_000, cacheMaxEntries: 2 });
	const calls = new Map<string, number>();
	const factory = (key: string) => () => {
		calls.set(key, (calls.get(key) ?? 0) + 1);
		return ok(`${key}:${calls.get(key)}`);
	};

	assert.equal(await queue.run("a", factory("a")), "a:1");
	assert.equal(await queue.run("b", factory("b")), "b:1");
	// Touch "a" so "b" becomes the least recently used entry.
	assert.equal(await queue.run("a", factory("a")), "a:1");
	assert.equal(await queue.run("c", factory("c")), "c:1");

	assert.equal(await queue.run("a", factory("a")), "a:1");
	assert.equal(await queue.run("b", factory("b")), "b:2");
	// Inserting "b" again evicted "c", which was least recently used at that point.
	assert.equal(await queue.run("c", factory("c")), "c:2");
	assert.deepEqual([...calls.entries()], [["a", 1], ["b", 2], ["c", 2]]);
});

test("failures are not cached", async () => {
	const { queue } = setup({ cacheTtlMs: 10_000 });
	let calls = 0;
	const failing = () => {
		calls++;
		return fail(new Error("boom"));
	};
	const succeeding = () => {
		calls++;
		return ok(42);
	};

	await assert.rejects(queue.run("k", failing, { classify: noRetry }), /boom/);
	await tick();
	assert.equal(await queue.run("k", succeeding, { classify: noRetry }), 42);
	assert.equal(calls, 2);
});

test("bounded retries are dispatched and recorded", async () => {
	const { clock, queue } = setup({ maxAttempts: 3, baseBackoffMs: 10, maxBackoffMs: 100 });
	let calls = 0;
	const factory = () => {
		calls++;
		return calls < 3 ? fail(new Error("boom")) : ok(calls);
	};

	const result = queue.run("k", factory, { classify: () => ({ retry: true }) });
	await tick();
	clock.advance(10);
	await tick();
	clock.advance(20);
	await tick();

	assert.equal(await result, 3);
	assert.deepEqual(queue.getStats(), {
		dispatches: 3,
		retries: 2,
		failures: 0,
		circuitOpens: 0,
	});
});

test("circuit breaker rejects new work, probes once, then closes", async () => {
	const { clock, queue } = setup({
		maxAttempts: 1,
		circuitFailureThreshold: 2,
		circuitCooldownMs: 1_000,
	});
	let calls = 0;
	const boom = () => {
		calls++;
		return fail(new Error("boom"));
	};

	await assert.rejects(queue.run("a", boom, { classify: circuitFailure }));
	await assert.rejects(queue.run("b", boom, { classify: circuitFailure }));
	assert.equal(calls, 2);

	await assert.rejects(
		queue.run("c", () => {
			calls++;
			return ok(1);
		}),
		(error: unknown) => error instanceof RequestQueueError && error.kind === "circuit-open",
	);
	assert.equal(calls, 2);

	clock.advance(1_000);
	await tick();

	const probe = deferred<number>();
	const probeResult = queue.run("probe", () => ({ result: probe.promise, settled: Promise.resolve() }));
	await tick();
	// Half-open allows exactly one probe; further work waits instead of starting.
	const queued = queue.run("after", () => {
		calls++;
		return ok(2);
	});
	await tick();
	assert.equal(calls, 2);

	probe.resolve(1);
	assert.equal(await probeResult, 1);
	assert.equal(await queued, 2);
	assert.equal(calls, 3);

	// Circuit is closed again.
	assert.equal(await queue.run("final", () => ok(3)), 3);
});

test("cancelling a waiter before dispatch performs no work", async () => {
	const { queue } = setup();
	const controller = new AbortController();
	controller.abort();
	let calls = 0;

	await assert.rejects(
		queue.run("k", () => {
			calls++;
			return ok(1);
		}, { signal: controller.signal }),
		(error: unknown) => error instanceof RequestQueueError && error.kind === "cancelled",
	);
	assert.equal(calls, 0);
});

test("cancelling an in-flight waiter does not free its slot before the network settles", async () => {
	const { queue } = setup({ maxConcurrency: 1 });
	const controller = new AbortController();
	const gate = deferred<number>();
	let calls = 0;

	const cancelled = queue.run("first", () => {
		calls++;
		return { result: gate.promise, settled: gate.promise.then(() => undefined, () => undefined) };
	}, { signal: controller.signal });
	await tick();
	assert.equal(calls, 1);

	controller.abort();
	await assert.rejects(
		cancelled,
		(error: unknown) => error instanceof RequestQueueError && error.kind === "cancelled",
	);

	const next = queue.run("second", () => {
		calls++;
		return ok(2);
	});
	await tick();
	// The abandoned network call still owns the only slot.
	assert.equal(calls, 1);

	gate.resolve(1);
	await tick();
	assert.equal(calls, 2);
	assert.equal(await next, 2);
});

test("Retry-After accepts both delta seconds and HTTP dates", () => {
	const now = Date.UTC(2024, 0, 1, 0, 0, 0);
	assert.equal(parseRetryAfter("120", now), 120_000);
	assert.equal(parseRetryAfter(" 3 ", now), 3_000);
	assert.equal(parseRetryAfter(new Date(now + 5_000).toUTCString(), now), 5_000);
	assert.equal(parseRetryAfter(undefined, now), undefined);
	assert.equal(parseRetryAfter("not a date", now), undefined);
	assert.equal(parseRetryAfter(new Date(now - 5_000).toUTCString(), now), 0);
});

test("cancelled signal on cache hit rejects as cancelled instead of returning cached value", async () => {
	const { queue } = setup({ cacheTtlMs: 60_000 });
	let calls = 0;
	const value = await queue.run("cached-key", () => {
		calls++;
		return ok("fresh");
	});
	assert.equal(value, "fresh");
	assert.equal(calls, 1);

	const controller = new AbortController();
	controller.abort();
	await assert.rejects(
		queue.run("cached-key", () => {
			calls++;
			return ok("should-not-run");
		}, { signal: controller.signal }),
		(error: unknown) => error instanceof RequestQueueError && error.kind === "cancelled",
	);
	assert.equal(calls, 1);
});

test("stale physical settlement after resetState does not corrupt new epoch concurrency slots or cache", async () => {
	const { queue } = setup({ maxConcurrency: 1, maxAttempts: 1, cacheTtlMs: 60_000 });
	const staleGate = deferred<string>();
	let calls = 0;

	const stalePromise = queue.run("k1", () => {
		calls++;
		return {
			result: staleGate.promise,
			settled: staleGate.promise.then(() => undefined, () => undefined),
		};
	});
	await tick();
	assert.equal(calls, 1);

	queue.resetState();
	let staleRejected = false;
	stalePromise.catch((error: unknown) => {
		if (error instanceof RequestQueueError && error.kind === "cancelled") {
			staleRejected = true;
		}
	});
	await tick();
	assert.equal(staleRejected, true);

	const gate2 = deferred<string>();
	const gate3 = deferred<string>();
	const p2 = queue.run("k2", () => {
		calls++;
		return { result: gate2.promise, settled: gate2.promise.then(() => undefined, () => undefined) };
	});
	await tick();
	assert.equal(calls, 2);

	// Settle the stale request from the previous epoch; it must NOT free p2's slot or populate cache.
	staleGate.resolve("stale-value");
	await tick();

	const p3 = queue.run("k3", () => {
		calls++;
		return { result: gate3.promise, settled: gate3.promise.then(() => undefined, () => undefined) };
	});
	await tick();
	// With maxConcurrency=1 and p2 still pending, p3 MUST NOT have started yet!
	assert.equal(calls, 2);

	gate2.resolve("v2");
	gate3.resolve("v3");
	assert.equal(await p2, "v2");
	assert.equal(await p3, "v3");
	assert.equal(calls, 3);
});
