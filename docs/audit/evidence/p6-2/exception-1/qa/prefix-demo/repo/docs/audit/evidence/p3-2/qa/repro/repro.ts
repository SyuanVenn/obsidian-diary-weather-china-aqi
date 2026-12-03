/* Independent P3.2 reproduction harness. Read-only: does not touch the repo. */
import * as assert from "node:assert/strict";
import {
	RequestQueue,
	RequestQueueError,
	parseRetryAfter,
	configureRequestQueue,
	resetRequestQueue,
} from "/tmp/diary-p32-qa.YOXxnV/src/api/requestQueue";
import type { Attempt, RequestQueueOptions } from "/tmp/diary-p32-qa.YOXxnV/src/api/requestQueue";
import { fetchWeather, OpenMeteoError } from "/tmp/diary-p32-qa.YOXxnV/src/api/openMeteo";
import { FakeClock, installWindow } from "/tmp/diary-p32-qa.YOXxnV/test/harness/clock";
import { deferred } from "/tmp/diary-p32-qa.YOXxnV/test/harness/deferred";

const DATE = "2024-01-02";
const NEXT_DATE = "2024-01-03";
const NOW = Date.UTC(2024, 0, 2, 2);
const SHANGHAI = { name: "上海", lat: 31.22222, lon: 121.45806, timezone: "Asia/Shanghai" };

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function drive(clock: FakeClock, ms: number, chunk = 25): Promise<void> {
	let remaining = ms;
	while (remaining > 0) {
		const step = Math.min(chunk, remaining);
		clock.advance(step);
		remaining -= step;
		await tick();
	}
	await tick();
}

function weatherBody(date = DATE, tmax = 12) {
	return {
		latitude: 31.25,
		longitude: 121.5,
		timezone: "Asia/Shanghai",
		utc_offset_seconds: 28_800,
		daily_units: {
			time: "iso8601",
			weather_code: "wmo code",
			temperature_2m_max: "°C",
			temperature_2m_min: "°C",
		},
		daily: { time: [date], weather_code: [1], temperature_2m_max: [tmax], temperature_2m_min: [4] },
	};
}

interface Resp {
	status?: number;
	headers?: Record<string, string>;
	json: unknown;
}

function installMock(handler: (url: string) => Promise<Resp>) {
	const calls: string[] = [];
	let active = 0;
	let maxActive = 0;
	(globalThis as any).__requestUrl = async (options: { url: string }) => {
		calls.push(options.url);
		active++;
		maxActive = Math.max(maxActive, active);
		try {
			const response = await handler(options.url);
			return {
				status: response.status ?? 200,
				headers: response.headers ?? {},
				get json() {
					return response.json;
				},
			};
		} finally {
			active--;
		}
	};
	return {
		calls,
		get active() {
			return active;
		},
		get maxActive() {
			return maxActive;
		},
	};
}

function setupGlobalQueue(clock: FakeClock, options: Partial<RequestQueueOptions> = {}) {
	installWindow(clock);
	resetRequestQueue();
	configureRequestQueue({
		maxAttempts: 3,
		baseBackoffMs: 100,
		maxBackoffMs: 1_000,
		jitterRatio: 0,
		cacheTtlMs: 0,
		cacheMaxEntries: 32,
		circuitFailureThreshold: 0,
		minIntervalMs: 0,
		...options,
	});
}

function setupQueue(clock: FakeClock, options: Partial<RequestQueueOptions> = {}) {
	installWindow(clock);
	return new RequestQueue({
		maxConcurrency: 2,
		maxAttempts: 3,
		baseBackoffMs: 10,
		maxBackoffMs: 100,
		jitterRatio: 0,
		cacheTtlMs: 0,
		circuitFailureThreshold: 0,
		random: () => 0,
		...options,
	});
}

const ok = <T>(value: T): Attempt<T> => ({ result: Promise.resolve(value), settled: Promise.resolve() });
const boom = (): Attempt<never> => {
	const result = Promise.reject(new Error("boom"));
	result.catch(() => undefined);
	return { result, settled: Promise.resolve() };
};

let passed = 0;
let failed = 0;
const lines: string[] = [];

async function check(name: string, fn: () => Promise<void>): Promise<void> {
	try {
		await fn();
		passed++;
		lines.push(`PASS ${name}`);
		console.log(`PASS ${name}`);
	} catch (error) {
		failed++;
		lines.push(`FAIL ${name}\n${error instanceof Error ? error.stack ?? error.message : String(error)}`);
		console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
	}
}

async function main(): Promise<void> {
	console.log(`repro harness against HEAD 8cb38c77b6aa6d3395a139f842de39d4c621a179`);
	console.log(`node ${process.version}\n`);

	await check("R1 retry storm: peak network concurrency never exceeds configured max (2)", async () => {
		const clock = new FakeClock(0);
		const queue = setupQueue(clock, {
			maxConcurrency: 2,
			maxAttempts: 4,
			baseBackoffMs: 5,
			maxBackoffMs: 20,
			cacheTtlMs: 0,
		});
		const counts = new Map<string, number>();
		let active = 0;
		let peak = 0;
		let dispatches = 0;
		const jobs = Array.from({ length: 30 }, (_, index) => {
			const key = `k${index}`;
			return queue.run(
				key,
				() => {
					dispatches++;
					const attempt = (counts.get(key) ?? 0) + 1;
					counts.set(key, attempt);
					active++;
					peak = Math.max(peak, active);
					const result = new Promise<number>((resolve, reject) => {
						setImmediate(() => {
							active--;
							if (attempt < 3) reject(new Error(`flaky-${key}-${attempt}`));
							else resolve(attempt);
						});
					});
					return { result, settled: result.then(() => undefined, () => undefined) };
				},
				{ classify: () => ({ retry: true }) },
			);
		});
		let done = 0;
		for (const job of jobs) job.then(() => done++, () => done++);
		let loops = 0;
		while (done < jobs.length && loops++ < 20_000) {
			clock.advance(10);
			await tick();
		}
		const values = await Promise.all(jobs);
		assert.equal(done, jobs.length, "all retried jobs settled");
		assert.equal(peak, 2, `peak concurrency was ${peak}`);
		assert.equal(dispatches, 90, `dispatches was ${dispatches}`);
		assert.ok(values.every((value) => value === 3));
	});

	await check("R2 timeout holds its slot; late response neither re-runs parse nor frees a new slot early", async () => {
		const clock = new FakeClock(NOW);
		setupGlobalQueue(clock, { maxConcurrency: 1, maxAttempts: 3 });
		const late = deferred<Resp>();
		const mock = installMock((url) =>
			url.includes(`start_date=${DATE}`)
				? late.promise
				: Promise.resolve({ json: weatherBody(NEXT_DATE) }),
		);
		const firstOutcome = fetchWeather(SHANGHAI, DATE).then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await tick();
		assert.equal(mock.calls.length, 1);
		await drive(clock, 15_000);
		const first = await firstOutcome;
		assert.equal(first.ok, false);
		if (!first.ok) {
			assert.ok(first.error instanceof OpenMeteoError);
			assert.equal(first.error.kind, "timeout");
			assert.equal(first.error.attempts, 1);
		}
		const second = fetchWeather(SHANGHAI, NEXT_DATE);
		await tick();
		assert.equal(mock.calls.length, 1, "timed-out network call still owns the only slot");
		assert.equal(mock.active, 1);
		late.resolve({ json: weatherBody(DATE) });
		await tick();
		await tick();
		assert.equal((await second).tmax, 12);
		assert.equal(mock.calls.length, 2);
		assert.equal(mock.maxActive, 1, "no second concurrent network call appeared");
		// Slot accounting recovered: another request can run, still one at a time.
		const third = await fetchWeather(SHANGHAI, NEXT_DATE);
		assert.equal(third.tmax, 12);
		assert.equal(mock.maxActive, 1);
	});

	await check("R3 Retry-After parser boundaries (invalid, negative, decimal, huge, strict HTTP date)", () => {
		const now = Date.UTC(2024, 0, 1, 0, 0, 0);
		assert.equal(parseRetryAfter(undefined, now), undefined);
		assert.equal(parseRetryAfter("", now), undefined);
		assert.equal(parseRetryAfter("abc", now), undefined);
		assert.equal(parseRetryAfter("-5", now), undefined);
		assert.equal(parseRetryAfter("1.5", now), undefined);
		assert.equal(parseRetryAfter("+5", now), undefined);
		assert.equal(parseRetryAfter(" 7 ", now), 7_000);
		assert.equal(parseRetryAfter("0", now), 0);
		assert.equal(parseRetryAfter(new Date(now - 5_000).toUTCString(), now), 0);
		assert.equal(parseRetryAfter(new Date(now + 5_000).toUTCString(), now), 5_000);
		assert.equal(parseRetryAfter("Mon, 01 Jan 2024 00:00:05 GMT", now), 5_000);
		assert.equal(parseRetryAfter("Mon, 01 Jan 2024 00:00:05 UTC", now), undefined);
		assert.equal(parseRetryAfter("Mon, 32 Jan 2024 00:00:05 GMT", now), undefined);
		const huge = parseRetryAfter("9".repeat(400), now);
		assert.ok(huge !== undefined);
		assert.ok(Number.isFinite(huge) ? huge > 300_000 : true, `huge=${String(huge)}`);
		assert.equal(Math.min(huge as number, 300_000), 300_000);
	});

	await check("R4 absurd 429 Retry-After is truncated to maxRetryAfterMs, never immediate/overflowing", async () => {
		const clock = new FakeClock(NOW);
		setupGlobalQueue(clock, { maxAttempts: 2, maxRetryAfterMs: 5_000 });
		let attempt = 0;
		const mock = installMock(async () => {
			attempt++;
			return attempt === 1
				? { status: 429, headers: { "Retry-After": "9".repeat(400) }, json: {} }
				: { json: weatherBody() };
		});
		const outcome = fetchWeather(SHANGHAI, DATE);
		await tick();
		assert.equal(mock.calls.length, 1);
		await drive(clock, 4_999);
		assert.equal(mock.calls.length, 1, "no retry before the clamped delay");
		await drive(clock, 1);
		assert.equal((await outcome).tmax, 12);
		assert.equal(mock.calls.length, 2);
	});

	await check("R5 malformed 429 Retry-After falls back to exponential backoff", async () => {
		const clock = new FakeClock(NOW);
		setupGlobalQueue(clock, { maxAttempts: 2, baseBackoffMs: 100 });
		let attempt = 0;
		const mock = installMock(async () => {
			attempt++;
			return attempt === 1
				? { status: 429, headers: { "Retry-After": "soon-ish" }, json: {} }
				: { json: weatherBody() };
		});
		const outcome = fetchWeather(SHANGHAI, DATE);
		await tick();
		assert.equal(mock.calls.length, 1);
		await drive(clock, 99);
		assert.equal(mock.calls.length, 1, "not retried before exponential backoff");
		await drive(clock, 1);
		assert.equal((await outcome).tmax, 12);
		assert.equal(mock.calls.length, 2);
	});

	await check("R6 429 Retry-After: lowercase header and whitespace are honoured; past HTTP date retries at once", async () => {
		const clock = new FakeClock(NOW);
		setupGlobalQueue(clock, { maxAttempts: 2, baseBackoffMs: 100 });
		let attempt = 0;
		const mock = installMock(async () => {
			attempt++;
			return attempt === 1
				? { status: 429, headers: { "retry-after": " 2 " }, json: {} }
				: { json: weatherBody() };
		});
		const outcome = fetchWeather(SHANGHAI, DATE);
		await tick();
		await drive(clock, 1_999);
		assert.equal(mock.calls.length, 1);
		await drive(clock, 1);
		assert.equal((await outcome).tmax, 12);
		assert.equal(mock.calls.length, 2);

		const clock2 = new FakeClock(NOW);
		setupGlobalQueue(clock2, { maxAttempts: 2, baseBackoffMs: 100 });
		let attempt2 = 0;
		const past = new Date(clock2.now() - 5_000).toUTCString();
		const mock2 = installMock(async () => {
			attempt2++;
			return attempt2 === 1
				? { status: 429, headers: { "Retry-After": past }, json: {} }
				: { json: weatherBody() };
		});
		const outcome2 = fetchWeather(SHANGHAI, DATE);
		await tick();
		await tick();
		await tick();
		assert.equal((await outcome2).tmax, 12);
		assert.equal(mock2.calls.length, 2);
	});

	await check("R7 half-open allows exactly one probe; probe success closes, concurrent probe failures reopen", async () => {
		const clock = new FakeClock(0);
		const queue = setupQueue(clock, {
			maxConcurrency: 2,
			maxAttempts: 1,
			circuitFailureThreshold: 1,
			circuitCooldownMs: 1_000,
		});
		await assert.rejects(
			queue.run("trigger", boom, { classify: () => ({ retry: false, countCircuit: true }) }),
			/boom/,
		);
		clock.advance(1_000);
		await tick();

		let calls = 0;
		const gate = deferred<number>();
		const probe = queue.run("probe", () => {
			calls++;
			return { result: gate.promise, settled: gate.promise.then(() => undefined, () => undefined) };
		});
		const follower = queue.run("follower", () => {
			calls++;
			return ok(2);
		});
		await tick();
		assert.equal(calls, 1, "only one half-open probe dispatched");
		gate.resolve(1);
		assert.equal(await probe, 1);
		assert.equal(await follower, 2);
		assert.equal(calls, 2, "followers proceed only after the probe succeeds");

		const clock2 = new FakeClock(0);
		const queue2 = setupQueue(clock2, {
			maxConcurrency: 2,
			maxAttempts: 1,
			circuitFailureThreshold: 1,
			circuitCooldownMs: 1_000,
		});
		await assert.rejects(
			queue2.run("trigger", boom, { classify: () => ({ retry: false, countCircuit: true }) }),
			/boom/,
		);
		clock2.advance(1_000);
		await tick();
		const probeGate = deferred<number>();
		const failingProbe = queue2.run("probe", () => ({
			result: probeGate.promise,
			settled: probeGate.promise.then(() => undefined, () => undefined),
		}), { classify: () => ({ retry: false, countCircuit: true }) });
		let followerCalls = 0;
		const rejectedFollower = queue2.run("follower", () => {
			followerCalls++;
			return ok(2);
		});
		await tick();
		probeGate.reject(new Error("probe-failed"));
		await assert.rejects(failingProbe, /probe-failed/);
		await assert.rejects(
			rejectedFollower,
			(error: unknown) => error instanceof RequestQueueError && error.kind === "circuit-open",
		);
		assert.equal(followerCalls, 0, "queued follower never ran while the probe was open");
	});

	await check("R8 deduped waiters cancel independently (queued and in-flight)", async () => {
		const clock = new FakeClock(0);
		const queue = setupQueue(clock, { maxConcurrency: 1 });

		// Queued phase: hold the only slot, queue two waiters on one key, cancel one.
		const blocker = deferred<number>();
		const running = queue.run("blocker", () => ({
			result: blocker.promise,
			settled: blocker.promise.then(() => undefined, () => undefined),
		}));
		await tick();
		const controllerA = new AbortController();
		let factoryCalls = 0;
		const first = queue.run("same", () => {
			factoryCalls++;
			return ok(7);
		}, { signal: controllerA.signal });
		const second = queue.run("same", () => {
			factoryCalls++;
			return ok(7);
		});
		await tick();
		controllerA.abort();
		await assert.rejects(
			first,
			(error: unknown) => error instanceof RequestQueueError && error.kind === "cancelled",
		);
		blocker.resolve(0);
		await running;
		assert.equal(await second, 7);
		assert.equal(factoryCalls, 1);

		// In-flight phase: join a request, cancel the joiner, original still resolves.
		const gate = deferred<number>();
		let inFlightCalls = 0;
		const owner = queue.run("inflight", () => {
			inFlightCalls++;
			return { result: gate.promise, settled: gate.promise.then(() => undefined, () => undefined) };
		});
		const joinerController = new AbortController();
		const joiner = queue.run("inflight", () => {
			inFlightCalls++;
			return ok(9);
		}, { signal: joinerController.signal });
		await tick();
		joinerController.abort();
		await assert.rejects(
			joiner,
			(error: unknown) => error instanceof RequestQueueError && error.kind === "cancelled",
		);
		gate.resolve(9);
		assert.equal(await owner, 9);
		assert.equal(inFlightCalls, 1, "solo network call survived the joiner cancellation");
	});

	await check("R9 cancellation only cancels the logical waiter; a late network settle releases the slot exactly once", async () => {
		const clock = new FakeClock(0);
		const queue = setupQueue(clock, { maxConcurrency: 1 });
		const controller = new AbortController();
		const gate = deferred<number>();
		let calls = 0;
		const cancelled = queue.run("first", () => {
			calls++;
			return { result: gate.promise, settled: gate.promise.then(() => undefined, () => undefined) };
		}, { signal: controller.signal });
		await tick();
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
		assert.equal(calls, 1, "slot still held by the abandoned network call");
		gate.resolve(1);
		await tick();
		assert.equal(await next, 2);
		assert.equal(calls, 2);
		// Slot accounting did not leak after the late settle.
		assert.equal(await queue.run("third", () => ok(3)), 3);
		const stats = queue.getStats();
		assert.equal(stats.dispatches, 3);
	});

	await check("R10 TTL expiry and LRU eviction ordering are independent", async () => {
		const clock = new FakeClock(0);
		const queue = setupQueue(clock, { cacheTtlMs: 10_000, cacheMaxEntries: 2 });
		const calls = new Map<string, number>();
		const factory = (key: string) => () => {
			calls.set(key, (calls.get(key) ?? 0) + 1);
			return ok(`${key}:${calls.get(key)}`);
		};
		assert.equal(await queue.run("a", factory("a")), "a:1");
		assert.equal(await queue.run("b", factory("b")), "b:1");
		assert.equal(await queue.run("a", factory("a")), "a:1"); // touch a => b is LRU
		assert.equal(await queue.run("c", factory("c")), "c:1"); // evicts b
		assert.equal(await queue.run("a", factory("a")), "a:1");
		assert.equal(await queue.run("c", factory("c")), "c:1");
		assert.equal(await queue.run("b", factory("b")), "b:2"); // b was evicted
		assert.deepEqual([...calls.entries()], [["a", 1], ["b", 2], ["c", 1]]);

		const clock2 = new FakeClock(0);
		const queue2 = setupQueue(clock2, { cacheTtlMs: 1_000, cacheMaxEntries: 8 });
		let ttlCalls = 0;
		const ttlFactory = () => {
			ttlCalls++;
			return ok(ttlCalls);
		};
		assert.equal(await queue2.run("t", ttlFactory), 1);
		clock2.advance(999);
		await tick();
		assert.equal(await queue2.run("t", ttlFactory), 1);
		clock2.advance(1);
		await tick();
		assert.equal(await queue2.run("t", ttlFactory), 2);
		assert.equal(ttlCalls, 2);

		// Touching a cache entry refreshes LRU order but not its absolute TTL.
		const clock3 = new FakeClock(0);
		const queue3 = setupQueue(clock3, { cacheTtlMs: 1_000, cacheMaxEntries: 2 });
		let touchCalls = 0;
		const touchFactory = () => {
			touchCalls++;
			return ok(touchCalls);
		};
		assert.equal(await queue3.run("a", touchFactory), 1);
		clock3.advance(600);
		await tick();
		assert.equal(await queue3.run("b", touchFactory), 2);
		assert.equal(await queue3.run("a", touchFactory), 1); // touch only
		clock3.advance(400);
		await tick();
		assert.equal(await queue3.run("b", touchFactory), 2); // alive until 1600
		assert.equal(await queue3.run("a", touchFactory), 3); // expired at 1000 despite touch
	});

	await check("R11 failures and structurally invalid responses are not cached; success is", async () => {
		const clock = new FakeClock(NOW);
		setupGlobalQueue(clock, { maxAttempts: 1, cacheTtlMs: 60_000 });
		let attempt = 0;
		const mock = installMock(async () => {
			attempt++;
			if (attempt === 1) return { status: 500, json: { reason: "private" } };
			if (attempt === 2) {
				const body = weatherBody();
				body.daily_units.temperature_2m_max = "°F";
				return { json: body };
			}
			return { json: weatherBody(undefined, 20) };
		});
		await assert.rejects(fetchWeather(SHANGHAI, DATE), (error: unknown) => {
			assert.ok(error instanceof OpenMeteoError);
			assert.equal(error.kind, "http");
			assert.equal(error.status, 500);
			assert.equal(error.attempts, 1);
			return true;
		});
		await assert.rejects(fetchWeather(SHANGHAI, DATE), (error: unknown) => {
			assert.ok(error instanceof OpenMeteoError);
			assert.equal(error.kind, "invalid-response");
			assert.equal(error.attempts, 1);
			return true;
		});
		assert.equal((await fetchWeather(SHANGHAI, DATE)).tmax, 20);
		assert.equal(mock.calls.length, 3, "each failed attempt was re-executed, then the success cached");
		assert.equal((await fetchWeather(SHANGHAI, DATE)).tmax, 20);
		assert.equal(mock.calls.length, 3, "successful validated response served from cache");
	});

	await check("R12 4xx never retries; 5xx/network retries are bounded and annotate attempts", async () => {
		const clock = new FakeClock(NOW);
		setupGlobalQueue(clock, { maxAttempts: 3, baseBackoffMs: 10 });
		for (const status of [400, 401, 403, 404, 418, 422, 499]) {
			let calls = 0;
			const mock = installMock(async () => {
				calls++;
				return { status, json: { reason: "private" } };
			});
			await assert.rejects(fetchWeather(SHANGHAI, DATE), (error: unknown) => {
				assert.ok(error instanceof OpenMeteoError);
				assert.equal(error.status, status);
				assert.equal(error.attempts, 1);
				return true;
			});
			assert.equal(calls, 1, `HTTP ${status} retried`);
			assert.equal(mock.calls.length, 1);
		}

		let fiveHundredCalls = 0;
		installMock(async () => {
			fiveHundredCalls++;
			return { status: 503, json: { reason: "private" } };
		});
		const outcome = fetchWeather(SHANGHAI, DATE).then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await tick();
		await drive(clock, 100);
		const fiveHundred = await outcome;
		assert.equal(fiveHundred.ok, false);
		if (!fiveHundred.ok) {
			assert.ok(fiveHundred.error instanceof OpenMeteoError);
			assert.equal(fiveHundred.error.status, 503);
			assert.equal(fiveHundred.error.attempts, 3);
		}
		assert.equal(fiveHundredCalls, 3);

		let networkCalls = 0;
		installMock(async () => {
			networkCalls++;
			throw new Error("private-url");
		});
		const networkOutcome = fetchWeather(SHANGHAI, NEXT_DATE).then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await tick();
		await drive(clock, 100);
		const network = await networkOutcome;
		assert.equal(network.ok, false);
		if (!network.ok) {
			assert.ok(network.error instanceof OpenMeteoError);
			assert.equal(network.error.kind, "network");
			assert.equal(network.error.attempts, 3);
		}
		assert.equal(networkCalls, 3);
	});

	await check("R13 identical callers stay deduped across retries (one network call per attempt)", async () => {
		const clock = new FakeClock(NOW);
		setupGlobalQueue(clock, { maxAttempts: 3, baseBackoffMs: 10 });
		let calls = 0;
		const mock = installMock(async () => {
			calls++;
			return calls < 3 ? { status: 500, json: {} } : { json: weatherBody() };
		});
		const first = fetchWeather(SHANGHAI, DATE);
		const second = fetchWeather(SHANGHAI, DATE);
		await tick();
		assert.equal(calls, 1);
		await drive(clock, 10);
		assert.equal(calls, 2);
		await drive(clock, 20);
		const values = await Promise.all([first, second]);
		assert.deepEqual(values.map((value) => value.tmax), [12, 12]);
		assert.equal(calls, 3);
		assert.equal(mock.calls.length, 3);
	});

	await check("OBSERVE cache hit is served even when the caller's signal was already aborted", async () => {
		const clock = new FakeClock(0);
		const queue = setupQueue(clock, { cacheTtlMs: 10_000 });
		assert.equal(await queue.run("cached", () => ok("value")), "value");
		const controller = new AbortController();
		controller.abort();
		const result = await queue.run("cached", () => ok("fresh"), { signal: controller.signal });
		lines.push(`OBSERVATION pre-aborted signal + cache hit resolved with ${JSON.stringify(result)}`);
		console.log(`OBSERVATION pre-aborted signal + cache hit resolved with ${JSON.stringify(result)}`);
	});

	await check("OBSERVE two hung networks with maxConcurrency=2 stall all further dispatch", async () => {
		const clock = new FakeClock(0);
		const queue = setupQueue(clock, { maxConcurrency: 2, cacheTtlMs: 0 });
		let thirdCalls = 0;
		const hangA = deferred<number>();
		const hangB = deferred<number>();
		const a = queue.run("a", () => ({ result: hangA.promise, settled: hangA.promise }));
		const b = queue.run("b", () => ({ result: hangB.promise, settled: hangB.promise }));
		const c = queue.run("c", () => {
			thirdCalls++;
			return ok(3);
		});
		await tick();
		assert.equal(thirdCalls, 0);
		clock.advance(60_000);
		await tick();
		assert.equal(thirdCalls, 0, "third job still queued after 60s because both slots are held");
		lines.push("OBSERVATION two forever-pending settled promises block all further dispatch (documented limitation)");
		console.log("OBSERVATION two forever-pending settled promises block all further dispatch (documented limitation)");
		hangA.resolve(1);
		await tick();
		assert.equal(await a, 1);
		hangB.resolve(1);
		await tick();
		assert.equal(await b, 1);
		assert.equal(await c, 3);
	});

	console.log(`\nSUMMARY passed=${passed} failed=${failed}`);
	if (failed > 0) {
		console.log(lines.join("\n"));
		process.exitCode = 1;
	}
}

main().catch((error) => {
	console.error("HARNESS CRASH", error);
	process.exitCode = 2;
});
