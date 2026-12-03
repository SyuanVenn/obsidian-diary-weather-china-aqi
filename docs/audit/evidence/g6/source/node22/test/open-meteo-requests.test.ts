import { test } from "node:test";
import * as assert from "node:assert/strict";
import { fetchWeather, OpenMeteoError } from "../src/api/openMeteo";
import { configureRequestQueue, resetRequestQueueState } from "../src/api/requestQueue";
import type { RequestQueueOptions } from "../src/api/requestQueue";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import type { Deferred } from "./harness/deferred";
import { SHANGHAI, TestRequests, startDateOf } from "./harness/fixtures";
import type { TestRequestResponse } from "./harness/fixtures";

const DATE = "2024-01-02";
const NEXT_DATE = "2024-01-03";
const NOW = Date.UTC(2024, 0, 2, 2);

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function advance(clock: FakeClock, ms: number, chunk = 25): Promise<void> {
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
		daily: {
			time: [date],
			weather_code: [1],
			temperature_2m_max: [tmax],
			temperature_2m_min: [4],
		},
	};
}

function setup(options: Partial<RequestQueueOptions> = {}) {
	const clock = new FakeClock(NOW);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	resetRequestQueueState();
	configureRequestQueue({
		maxAttempts: 4,
		baseBackoffMs: 100,
		maxBackoffMs: 1_000,
		jitterRatio: 0,
		cacheTtlMs: 0,
		cacheMaxEntries: 32,
		circuitFailureThreshold: 0,
		minIntervalMs: 0,
		...options,
	});
	return { clock, requests };
}

function isHttp(error: unknown, status: number): error is OpenMeteoError {
	return error instanceof OpenMeteoError && error.kind === "http" && error.status === status;
}

test("HTTP 400 and other 4xx responses are never retried", async () => {
	const { requests } = setup({ maxAttempts: 4 });
	for (const status of [400, 401, 404, 422]) {
		requests.handler = async () => ({ status, json: { reason: "private" } });
		await assert.rejects(fetchWeather(SHANGHAI, DATE), (error: unknown) => {
			assert.ok(isHttp(error, status));
			assert.equal(error.attempts, 1);
			assert.equal(error.retryAfter, undefined);
			return true;
		});
	}
	assert.equal(requests.calls.length, 4);
});

test("429 Retry-After in seconds delays the retry and the whole queue", async () => {
	const { clock, requests } = setup({ maxAttempts: 3 });
	let attempt = 0;
	requests.handler = async () => {
		attempt++;
		return attempt === 1
			? { status: 429, headers: { "Retry-After": "2" }, json: { reason: "quota" } }
			: { json: weatherBody() };
	};

	const outcome = fetchWeather(SHANGHAI, DATE).then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await tick();
	assert.equal(requests.calls.length, 1);

	await advance(clock, 1_999);
	assert.equal(requests.calls.length, 1);

	await advance(clock, 1);
	assert.equal(requests.calls.length, 2);

	const result = await outcome;
	assert.equal(result.ok, true);
	if (result.ok) {
		assert.equal(result.value.tmax, 12);
	}
});

test("429 Retry-After as an HTTP date is honoured", async () => {
	const { clock, requests } = setup({ maxAttempts: 3 });
	const retryAt = new Date(clock.now() + 3_000).toUTCString();
	let attempt = 0;
	requests.handler = async () => {
		attempt++;
		return attempt === 1
			? { status: 429, headers: { "Retry-After": retryAt }, json: {} }
			: { json: weatherBody() };
	};

	const outcome = fetchWeather(SHANGHAI, DATE).then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await tick();
	assert.equal(requests.calls.length, 1);

	await advance(clock, 2_999);
	assert.equal(requests.calls.length, 1);

	await advance(clock, 1);
	assert.equal(requests.calls.length, 2);
	assert.equal((await outcome).ok, true);
});

test("429 Retry-After pauses other queued requests too", async () => {
	const { clock, requests } = setup({ maxConcurrency: 2, maxAttempts: 2 });
	let firstAttempt = 0;
	requests.handler = async (url) => {
		if (url.includes(`start_date=${DATE}`)) {
			firstAttempt++;
			return firstAttempt === 1
				? { status: 429, headers: { "Retry-After": "2" }, json: {} }
				: { json: weatherBody(DATE) };
		}
		return { json: weatherBody(NEXT_DATE) };
	};

	const first = fetchWeather(SHANGHAI, DATE).then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await tick();
	assert.equal(requests.calls.length, 1);

	const second = fetchWeather(SHANGHAI, NEXT_DATE).then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await tick();
	// The 429 pauses the whole queue, so the unrelated request waits.
	assert.equal(requests.calls.length, 1);

	await advance(clock, 1_999);
	assert.equal(requests.calls.length, 1);
	await advance(clock, 1);
	assert.equal(requests.calls.length, 3);
	assert.equal((await first).ok, true);
	assert.equal((await second).ok, true);
});

test("429 retries are bounded and keep status, Retry-After and attempt count", async () => {
	const { clock, requests } = setup({ maxAttempts: 3 });
	requests.handler = async () => ({
		status: 429,
		headers: { "Retry-After": "1" },
		json: { reason: "private" },
	});

	const outcome = fetchWeather(SHANGHAI, DATE).then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await tick();

	await advance(clock, 1_000);
	assert.equal(requests.calls.length, 2);
	await advance(clock, 1_000);
	assert.equal(requests.calls.length, 3);

	const result = await outcome;
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.ok(isHttp(result.error, 429));
		assert.equal(result.error.retryAfter, "1");
		assert.equal(result.error.attempts, 3);
	}
	assert.equal(requests.calls.length, 3);
});

test("5xx responses are retried with bounded backoff and no jitter surprises", async () => {
	const { clock, requests } = setup({ maxAttempts: 3 });
	let attempt = 0;
	requests.handler = async () => {
		attempt++;
		return attempt < 3
			? { status: 500, json: { reason: "private" } }
			: { json: weatherBody() };
	};

	const outcome = fetchWeather(SHANGHAI, DATE).then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await tick();
	assert.equal(requests.calls.length, 1);

	await advance(clock, 100);
	assert.equal(requests.calls.length, 2);
	await advance(clock, 200);
	assert.equal(requests.calls.length, 3);
	assert.equal((await outcome).ok, true);
});

test("network failures are retried a finite number of times and report attempts", async () => {
	const { clock, requests } = setup({ maxAttempts: 2 });
	requests.handler = async () => {
		throw new Error("private URL");
	};

	const outcome = fetchWeather(SHANGHAI, DATE).then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await tick();
	await advance(clock, 100);

	const result = await outcome;
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.ok(result.error instanceof OpenMeteoError);
		assert.equal(result.error.kind, "network");
		assert.equal(result.error.attempts, 2);
	}
	assert.equal(requests.calls.length, 2);
});

test("a timed-out request keeps its slot until the late response settles", async () => {
	const { clock, requests } = setup({ maxAttempts: 3, maxConcurrency: 1 });
	const late = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		if (url.includes(`start_date=${DATE}`)) {
			return late.promise;
		}
		return Promise.resolve({ json: weatherBody(NEXT_DATE) });
	};

	const first = fetchWeather(SHANGHAI, DATE);
	await tick();
	assert.equal(requests.calls.length, 1);
	assert.equal(requests.active, 1);

	const firstOutcome = first.then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	await advance(clock, 15_000);
	const timedOut = await firstOutcome;
	assert.equal(timedOut.ok, false);
	if (!timedOut.ok) {
		assert.ok(timedOut.error instanceof OpenMeteoError);
		assert.equal(timedOut.error.kind, "timeout");
		assert.equal(timedOut.error.attempts, 1);
	}

	const second = fetchWeather(SHANGHAI, NEXT_DATE);
	await tick();
	// The timed-out network call still occupies the only concurrency slot.
	assert.equal(requests.calls.length, 1);
	assert.equal(requests.active, 1);

	try {
		late.resolve({ json: weatherBody(DATE) });
		await tick();
		assert.equal(requests.calls.length, 2);
		assert.equal((await second).tmax, 12);
	} finally {
		late.resolve({ json: weatherBody(DATE) });
	}
});

test("simultaneous identical requests share one network call", async () => {
	const { requests } = setup();
	const gate = deferred<TestRequestResponse>();
	requests.handler = () => gate.promise;

	const first = fetchWeather(SHANGHAI, DATE);
	const second = fetchWeather(SHANGHAI, DATE);
	await tick();
	assert.equal(requests.calls.length, 1);

	gate.resolve({ json: weatherBody() });
	const values = await Promise.all([first, second]);
	assert.deepEqual(values.map((value) => value.tmax), [12, 12]);
	assert.equal(requests.calls.length, 1);
});

test("successful validated responses are cached for a bounded TTL", async () => {
	const { clock, requests } = setup({ cacheTtlMs: 60_000 });
	requests.handler = async () => ({ json: weatherBody() });

	assert.equal((await fetchWeather(SHANGHAI, DATE)).tmax, 12);
	assert.equal((await fetchWeather(SHANGHAI, DATE)).tmax, 12);
	assert.equal(requests.calls.length, 1);

	await advance(clock, 60_000);
	assert.equal((await fetchWeather(SHANGHAI, DATE)).tmax, 12);
	assert.equal(requests.calls.length, 2);
});

test("failed responses are not cached", async () => {
	const { requests } = setup({ maxAttempts: 1 });
	let attempt = 0;
	requests.handler = async () => {
		attempt++;
		return attempt === 1
			? { status: 400, json: { reason: "private" } }
			: { json: weatherBody() };
	};

	await assert.rejects(fetchWeather(SHANGHAI, DATE), (error: unknown) => isHttp(error, 400));
	assert.equal((await fetchWeather(SHANGHAI, DATE)).tmax, 12);
	assert.equal(requests.calls.length, 2);
});

test("cancellation before dispatch makes no network call and says it is logical only", async () => {
	const { requests } = setup();
	const controller = new AbortController();
	controller.abort();

	await assert.rejects(
		fetchWeather(SHANGHAI, DATE, { signal: controller.signal }),
		(error: unknown) => {
			assert.ok(error instanceof OpenMeteoError);
			assert.equal(error.kind, "cancelled");
			assert.match(error.message, /逻辑/);
			return true;
		},
	);
	assert.equal(requests.calls.length, 0);
});

test("cancellation in flight rejects logically while the network call keeps its slot", async () => {
	const { requests } = setup({ maxConcurrency: 1, maxAttempts: 3 });
	const gate = deferred<TestRequestResponse>();
	requests.handler = (url) => {
		if (url.includes(`start_date=${DATE}`)) {
			return gate.promise;
		}
		return Promise.resolve({ json: weatherBody(NEXT_DATE) });
	};

	const controller = new AbortController();
	const first = fetchWeather(SHANGHAI, DATE, { signal: controller.signal });
	await tick();
	assert.equal(requests.calls.length, 1);

	const firstOutcome = first.then(
		(value) => ({ ok: true as const, value }),
		(error: unknown) => ({ ok: false as const, error }),
	);
	controller.abort();
	await tick();

	const second = fetchWeather(SHANGHAI, NEXT_DATE);
	await tick();
	const callsBeforeLateResponse = requests.calls.length;

	gate.resolve({ json: weatherBody(DATE) });
	await tick();

	const cancelled = await firstOutcome;
	assert.equal(cancelled.ok, false);
	if (!cancelled.ok) {
		assert.ok(cancelled.error instanceof OpenMeteoError);
		assert.equal(cancelled.error.kind, "cancelled");
		assert.match(cancelled.error.message, /逻辑/);
	}
	assert.equal(callsBeforeLateResponse, 1);
	assert.equal(requests.calls.length, 2);
	assert.equal((await second).tmax, 12);
});

test("consecutive transport failures open the circuit and recovery is gradual", async () => {
	const { clock, requests } = setup({
		maxConcurrency: 2,
		maxAttempts: 1,
		circuitFailureThreshold: 2,
		circuitCooldownMs: 1_000,
	});
	requests.handler = async () => ({ status: 500, json: { reason: "private" } });

	await assert.rejects(fetchWeather(SHANGHAI, DATE), (error: unknown) => isHttp(error, 500));
	await assert.rejects(fetchWeather(SHANGHAI, NEXT_DATE), (error: unknown) => isHttp(error, 500));
	const callsBeforeOpen = requests.calls.length;

	await assert.rejects(fetchWeather(SHANGHAI, "2024-01-04"), (error: unknown) => {
		assert.ok(error instanceof OpenMeteoError);
		assert.equal(error.kind, "circuit-open");
		return true;
	});
	assert.equal(requests.calls.length, callsBeforeOpen);

	await advance(clock, 1_000);
	requests.handler = async (url) => ({ json: weatherBody(startDateOf(url)) });
	assert.equal((await fetchWeather(SHANGHAI, "2024-01-04")).tmax, 12);
	// The probe succeeded, so the circuit is closed for the next request.
	assert.equal((await fetchWeather(SHANGHAI, "2024-01-05")).tmax, 12);
	assert.equal(requests.calls.length, callsBeforeOpen + 2);
});
