/**
 * G3 independent reproduction harness.
 *
 * Read-only: imports the checked-out sources directly, uses SyntheticVault /
 * TestRequests stubs, never touches a real Vault or the network.
 *
 * Bundle:
 *   <repo>/node_modules/.bin/esbuild repro.ts --bundle --platform=node \
 *     --format=cjs --target=node20 --alias:obsidian=<repo>/test/stubs/obsidian.ts \
 *     --outfile=repro.cjs
 * Run with a deliberately different device timezone:
 *   TZ=America/Los_Angeles node repro.cjs
 */

const R = "/tmp/diary-g02.Was4HG/integration";

import {
	fetchAirQuality,
	fetchWeather,
	geocodeCity,
	OpenMeteoError,
} from "/tmp/diary-g02.Was4HG/integration/src/api/openMeteo";
import {
	RequestQueue,
	RequestQueueError,
	configureRequestQueue,
	resetRequestQueue,
	resetRequestQueueState,
} from "/tmp/diary-g02.Was4HG/integration/src/api/requestQueue";
import {
	CITY_PROVIDER,
	cityIdentityKey,
	planCityMigration,
	resolveCachedCity,
	rollbackCityCache,
} from "/tmp/diary-g02.Was4HG/integration/src/core/cityCache";
import { fillNote } from "/tmp/diary-g02.Was4HG/integration/src/core/noteProcessor";
import { computeDailyAqi, standardForDate } from "/tmp/diary-g02.Was4HG/integration/src/core/aqi";
import { validateSettings } from "/tmp/diary-g02.Was4HG/integration/src/core/settingsValidation";
import DiaryWeatherPlugin from "/tmp/diary-g02.Was4HG/integration/src/main";
import { CitySearchModal } from "/tmp/diary-g02.Was4HG/integration/src/ui/citySearchModal";
import { DEFAULT_SETTINGS } from "/tmp/diary-g02.Was4HG/integration/src/settings";
import type { PluginSettings } from "/tmp/diary-g02.Was4HG/integration/src/settings";
import { FakeClock, installWindow } from "/tmp/diary-g02.Was4HG/integration/test/harness/clock";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	weatherResponse,
} from "/tmp/diary-g02.Was4HG/integration/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-g02.Was4HG/integration/test/harness/syntheticVault";
import { deferred } from "/tmp/diary-g02.Was4HG/integration/test/harness/deferred";

const assert = (cond: unknown, msg: string): void => {
	if (!cond) {
		throw new Error("assertion failed: " + msg);
	}
};

let pass = 0;
let fail = 0;
const failures: string[] = [];
const observations: string[] = [];

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
	try {
		await fn();
		pass++;
		console.log(`PASS  ${name}`);
	} catch (error) {
		fail++;
		const message = error instanceof Error ? error.message : String(error);
		failures.push(`${name} :: ${message}`);
		console.log(`FAIL  ${name} :: ${message}`);
	}
}

function observe(name: string, detail: string): void {
	observations.push(`${name} :: ${detail}`);
	console.log(`OBS   ${name} :: ${detail}`);
}

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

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

function setupRequests(now = Date.UTC(2024, 0, 2, 2)): { clock: FakeClock; requests: TestRequests } {
	const clock = new FakeClock(now);
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	return { clock, requests };
}

function weatherAt(date: string, timezone = "Asia/Shanghai", offset = 28_800): unknown {
	const base = weatherResponse(date) as Record<string, any>;
	return {
		...base,
		latitude: 31.25,
		longitude: 121.5,
		timezone,
		utc_offset_seconds: offset,
	};
}

function airAt(date: string, timezone = "Asia/Shanghai", offset = 28_800): unknown {
	const base = airQualityResponse(date) as Record<string, any>;
	return {
		...base,
		latitude: 31.25,
		longitude: 121.5,
		timezone,
		utc_offset_seconds: offset,
	};
}

const ok = <T>(value: T) => ({ result: Promise.resolve(value), settled: Promise.resolve() });
const failed = (error: unknown) => {
	const result = Promise.reject(error);
	result.catch(() => undefined);
	return { result, settled: Promise.resolve() };
};

/* ------------------------------------------------------------------ */
/* Group 1: capability / independent date ranges                       */
/* ------------------------------------------------------------------ */

async function groupDateRanges(): Promise<void> {
	await check("weather window is local/UTC-bounded at +15 days while AQI stops at +6", async () => {
		const { clock, requests } = setupRequests(Date.UTC(2024, 0, 2, 2)); // Shanghai local 2024-01-02
		requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url)),
		});
		assert((await fetchWeather(SHANGHAI, "2024-01-17")).tmax === 10, "weather +15 accepted");
		await assertRejects(fetchWeather(SHANGHAI, "2024-01-18"), "date-out-of-range", "weather +16 rejected");
		assert((await fetchAirQuality(SHANGHAI, "2024-01-08")).times.length === 24, "AQI +6 accepted");
		await assertRejects(fetchAirQuality(SHANGHAI, "2024-01-09"), "date-out-of-range", "AQI +7 rejected");
		// Weather is still independently valid on the date AQI rejects.
		assert((await fetchWeather(SHANGHAI, "2024-01-09")).tmax === 10, "weather +7 accepted");
		void clock;
	});

	await check("archive lower bounds: weather 1940-01-01, air quality 2013-01-01", async () => {
		const { requests } = setupRequests(Date.UTC(2024, 0, 2, 2));
		requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url)),
		});
		await assertRejects(fetchWeather(SHANGHAI, "1939-12-31"), "date-out-of-range", "weather <1940");
		await assertRejects(fetchAirQuality(SHANGHAI, "2012-12-31"), "date-out-of-range", "AQI <2013");
		assert((await fetchWeather(SHANGHAI, "1950-01-01")).tmax === 10, "weather 1950 archive");
		assert((await fetchAirQuality(SHANGHAI, "2013-01-01")).times.length === 24, "AQI 2013 archive");
	});
}

/* ------------------------------------------------------------------ */
/* Group 2: HTTP / structure / units / timestamps                     */
/* ------------------------------------------------------------------ */

async function assertRejects(
	promise: Promise<unknown>,
	kind: string,
	label: string,
): Promise<OpenMeteoError> {
	try {
		await promise;
	} catch (error) {
		if (!(error instanceof OpenMeteoError)) {
			throw new Error(`${label}: expected OpenMeteoError, got ${String(error)}`);
		}
		if (error.kind !== kind) {
			throw new Error(`${label}: expected kind ${kind}, got ${error.kind}`);
		}
		return error;
	}
	throw new Error(`${label}: expected rejection`);
}

async function groupHttpValidation(): Promise<void> {
	await check("HTTP 400 is never retried and reports one attempt", async () => {
		const { requests } = setupRequests();
		requests.handler = async () => ({ status: 400, json: { reason: "PRIVATE_BODY" } });
		const error = await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "http", "400");
		assert(error.status === 400, "status 400 kept");
		assert(error.attempts === 1, `attempts ${error.attempts}`);
		assert(requests.calls.length === 1, "one network call");
		assert(!error.message.includes("PRIVATE_BODY"), "no provider body in message");
	});

	await check("HTTP 500 retries up to the configured bound and keeps status/attempts", async () => {
		const { clock, requests } = setupRequests();
		configureRequestQueue({ maxAttempts: 3, baseBackoffMs: 10, maxBackoffMs: 50, jitterRatio: 0 });
		requests.handler = async () => ({ status: 500, json: { reason: "PRIVATE_BODY" } });
		const outcome = fetchWeather(SHANGHAI, "2024-01-02").then(
			(value) => ({ ok: true as const, value }),
			(error: unknown) => ({ ok: false as const, error }),
		);
		await tick();
		await advance(clock, 200);
		const result = await outcome;
		assert(!result.ok, "must fail");
		if (!result.ok) {
			assert(result.error instanceof OpenMeteoError, "OpenMeteoError");
			assert(result.error.kind === "http" && result.error.status === 500, "status 500");
			assert(result.error.attempts === 3, `attempts ${result.error.attempts}`);
			assert(!result.error.message.includes("PRIVATE_BODY"), "no provider body");
		}
		assert(requests.calls.length === 3, `calls ${requests.calls.length}`);
	});

	await check("429 Retry-After seconds delays retry and pauses the whole queue", async () => {
		const { clock, requests } = setupRequests();
		configureRequestQueue({ maxConcurrency: 2, maxAttempts: 2, jitterRatio: 0 });
		let dateAttempts = 0;
		requests.handler = async (url) => {
			if (url.includes("start_date=2024-01-02")) {
				dateAttempts++;
				return dateAttempts === 1
					? { status: 429, headers: { "Retry-After": "2" }, json: {} }
					: { json: weatherAt("2024-01-02") };
			}
			return { json: weatherAt("2024-01-03") };
		};
		const first = fetchWeather(SHANGHAI, "2024-01-02").then(
			(v) => ({ ok: true as const, v }),
			(e) => ({ ok: false as const, e }),
		);
		await tick();
		assert(requests.calls.length === 1, "one call before pause");
		const second = fetchWeather(SHANGHAI, "2024-01-03").then(
			(v) => ({ ok: true as const, v }),
			(e) => ({ ok: false as const, e }),
		);
		await tick();
		assert(requests.calls.length === 1, "unrelated request paused by 429");
		await advance(clock, 1_999);
		assert(requests.calls.length === 1, "still paused at 1999ms");
		await advance(clock, 1);
		assert(requests.calls.length === 3, `dispatched retry + other at 2000ms (got ${requests.calls.length})`);
		assert((await first).ok && (await second).ok, "both succeed");
	});

	await check("429 Retry-After HTTP-date is honoured", async () => {
		const { clock, requests } = setupRequests();
		configureRequestQueue({ maxAttempts: 2, jitterRatio: 0 });
		const retryAt = new Date(clock.now() + 3_000).toUTCString();
		let attempt = 0;
		requests.handler = async () => {
			attempt++;
			return attempt === 1
				? { status: 429, headers: { "Retry-After": retryAt }, json: {} }
				: { json: weatherAt("2024-01-02") };
		};
		const outcome = fetchWeather(SHANGHAI, "2024-01-02").then(
			(v) => ({ ok: true as const, v }),
			(e) => ({ ok: false as const, e }),
		);
		await tick();
		assert(requests.calls.length === 1, "one call");
		await advance(clock, 2_999);
		assert(requests.calls.length === 1, "not yet");
		await advance(clock, 1);
		assert(requests.calls.length === 2, "retried on HTTP date");
		assert((await outcome).ok, "succeeded");
	});

	await check("malformed JSON / upstream error envelope are structural errors without body leakage", async () => {
		const { requests } = setupRequests();
		requests.handler = async () => ({
			get json(): unknown {
				throw new SyntaxError("PRIVATE_BODY");
			},
		});
		let error = await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "invalid-response", "bad JSON");
		assert(!error.message.includes("PRIVATE_BODY"), "no JSON body leak");
		requests.handler = async () => ({ json: { ...(weatherAt("2024-01-02") as object), error: true, reason: "PRIVATE_REASON" } });
		error = await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "invalid-response", "error envelope");
		assert(!error.message.includes("PRIVATE_REASON"), "no reason leak");
		requests.handler = async () => ({ json: undefined });
		await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), "invalid-response", "undefined JSON");
	});

	await check("weather structure/units/date arrays are validated", async () => {
		const { requests } = setupRequests();
		const good = weatherAt("2024-01-02") as any;
		const badBodies = [
			{ ...good, latitude: 91 },
			{ ...good, daily_units: { ...good.daily_units, temperature_2m_max: "°F" } },
			{ ...good, daily: { ...good.daily, time: ["2024-01-03"] } },
			{ ...good, daily: { ...good.daily, temperature_2m_min: [] } },
			{ ...good, daily: { ...good.daily, weather_code: [1.5] } },
			{ ...good, daily: { ...good.daily, temperature_2m_max: [Infinity] } },
			{ ...good, timezone: "Asia/Tokyo" },
			{ ...good, utc_offset_seconds: 36_000 },
		];
		for (const bad of badBodies) {
			requests.handler = async () => ({ json: bad });
			const kind =
				(bad as any).timezone !== good.timezone || (bad as any).utc_offset_seconds !== good.utc_offset_seconds
					? "unsupported-local-time"
					: "invalid-response";
			await assertRejects(fetchWeather(SHANGHAI, "2024-01-02"), kind, "bad weather");
		}
	});

	await check("AQI timestamps, lengths and units are validated; missing hours stay allowed", async () => {
		const { requests } = setupRequests();
		const good = airAt("2024-01-02") as any;
		const badBodies = [
			{ ...good, hourly: { ...good.hourly, time: [`2024-01-02T00:00`, `2024-01-02T00:00`] } },
			{ ...good, hourly: { ...good.hourly, time: [`2024-01-02T01:00`, `2024-01-02T00:00`] } },
			{ ...good, hourly: { ...good.hourly, time: [`2024-01-02T00:00`, `2024-01-02T00:00:00.5`] } },
			{ ...good, hourly: { ...good.hourly, time: [`2024-01-02T00:00`, `2024-01-03T01:00`] } },
			{ ...good, hourly: { ...good.hourly, time: [`2024-01-02T24:00`] } },
			{ ...good, hourly: { ...good.hourly, pm2_5: [0] } },
			{ ...good, hourly: { ...good.hourly, pm2_5: [0, "1"] } },
			{ ...good, hourly_units: { ...good.hourly_units, pm2_5: "mg/m²" } },
			{ ...good, hourly_units: { ...good.hourly_units, pm2_5: "μg/m2" } },
		];
		for (const bad of badBodies) {
			requests.handler = async () => ({ json: bad });
			await assertRejects(fetchAirQuality(SHANGHAI, "2024-01-02"), "invalid-response", "bad AQI payload");
		}
		// A missing hour is legitimate; the AQI layer reports coverage.
		requests.handler = async () => {
			const body = airAt("2024-01-02") as any;
			const hourly: any = { ...body.hourly };
			for (const key of Object.keys(hourly)) {
				hourly[key] = hourly[key].filter((_: unknown, i: number) => i !== 5);
			}
			return { json: { ...body, hourly } };
		};
		const parsed = await fetchAirQuality(SHANGHAI, "2024-01-02");
		assert(parsed.times.length === 23, `missing hour accepted (${parsed.times.length})`);
		// All-null samples are no-data, not invalid.
		requests.handler = async () => {
			const body = airAt("2024-01-02") as any;
			const hourly: any = { ...body.hourly };
			for (const key of Object.keys(hourly)) {
				if (key !== "time") hourly[key] = hourly.time.map(() => null);
			}
			return { json: { ...body, hourly } };
		};
		await assertRejects(fetchAirQuality(SHANGHAI, "2024-01-02"), "no-data", "all-null AQI");
	});

	await check("geocoding validates integer provider id, coordinates and timezone", async () => {
		const { requests } = setupRequests();
		const city = { id: 1796236, name: "上海", latitude: 31.2, longitude: 121.5, timezone: "Asia/Shanghai" };
		requests.handler = async () => ({ json: { results: [city] } });
		const [candidate] = await geocodeCity("上海");
		assert(candidate.id === 1796236, "id preserved");
		for (const bad of [
			{ results: {} },
			{ results: [{ ...city, id: undefined }] },
			{ results: [{ ...city, id: "1796236" }] },
			{ results: [{ ...city, id: 1.5 }] },
			{ results: [{ ...city, longitude: -181 }] },
			{ results: [{ ...city, timezone: "Bad/Timezone" }] },
		]) {
			requests.handler = async () => ({ json: bad });
			await assertRejects(geocodeCity("上海"), "invalid-response", "bad geocoding");
		}
		// Missing timezone => unavailable candidate, not structural failure.
		requests.handler = async () => ({ json: { results: [{ ...city, timezone: undefined }] } });
		assert((await geocodeCity("上海")).length === 0, "missing timezone candidate dropped");
	});
}

/* ------------------------------------------------------------------ */
/* Group 3: device timezone / DST policy                              */
/* ------------------------------------------------------------------ */

async function groupTimezone(): Promise<void> {
	await check("device TZ does not affect archive routing; location TZ does", async () => {
		// Device TZ is America/Los_Angeles (process env). Shanghai local date is 2024-01-03.
		const { requests } = setupRequests(Date.UTC(2024, 0, 2, 20));
		requests.handler = async (url) => ({ json: weatherAt(startDateOf(url)) });
		await fetchWeather(SHANGHAI, "2023-12-29"); // today-5 => forecast
		await fetchWeather(SHANGHAI, "2023-12-28"); // today-6 => archive
		assert(new URL(requests.calls[0]).hostname === "api.open-meteo.com", "today-5 uses forecast");
		assert(new URL(requests.calls[1]).hostname === "archive-api.open-meteo.com", "today-6 uses archive");
	});

	await check("23h/25h DST days are refused before any network request", async () => {
		const { requests } = setupRequests(Date.UTC(2024, 2, 10, 16));
		const ny = { name: "纽约", lat: 40.7, lon: -74, timezone: "America/New_York" };
		await assertRejects(fetchWeather(ny, "2024-03-10"), "unsupported-local-time", "23h day");
		await assertRejects(fetchAirQuality(ny, "2024-03-10"), "unsupported-local-time", "23h day AQI");
		assert(requests.calls.length === 0, "no network for 23h day");

		const { requests: requests2 } = setupRequests(Date.UTC(2026, 10, 1, 16));
		const havana = { name: "哈瓦那", lat: 23.11, lon: -82.37, timezone: "America/Havana" };
		await assertRejects(fetchWeather(havana, "2026-11-01"), "unsupported-local-time", "25h day");
		assert(requests2.calls.length === 0, "no network for 25h day");

		// Adjacent 24h day is still verifiable.
		requests2.handler = async (url) => ({
			json: url.includes("air-quality")
				? airAt("2026-10-31", "America/Havana", -14_400)
				: weatherAt("2026-10-31", "America/Havana", -14_400),
		});
		assert((await fetchWeather(havana, "2026-10-31")).tmax === 10, "adjacent 24h day accepted");
	});

	await check("location date wins over device/UTC date at the +14 boundary", async () => {
		const kiritimati = { name: "Kiritimati", lat: 1.87, lon: -157.4, timezone: "Pacific/Kiritimati" };
		const { requests } = setupRequests(Date.UTC(2024, 0, 2, 20)); // local 2024-01-03
		requests.handler = async (url) => ({ json: weatherAt(startDateOf(url), "Pacific/Kiritimati", 50_400) });
		assert((await fetchWeather(kiritimati, "2024-01-17")).tmax === 10, "local +14 accepted");
		await assertRejects(fetchWeather(kiritimati, "2024-01-18"), "date-out-of-range", "local +15 rejected");
		const url = new URL(requests.calls[0]);
		assert(url.searchParams.get("timezone") === "Pacific/Kiritimati", "timezone param from location");
	});
}

/* ------------------------------------------------------------------ */
/* Group 4: queue concurrency / timeout / retry / cache / cancel       */
/* ------------------------------------------------------------------ */

async function groupQueue(): Promise<void> {
	await check("queue never exceeds maxConcurrency (2) across five jobs", async () => {
		const clock = new FakeClock(0);
		installWindow(clock);
		const queue = new RequestQueue({ maxConcurrency: 2, maxAttempts: 1, cacheTtlMs: 0 });
		const gates = Array.from({ length: 5 }, () => deferred<string>());
		let active = 0;
		let peak = 0;
		const runs = gates.map((gate, i) =>
			queue.run(`k${i}`, () => {
				active++;
				peak = Math.max(peak, active);
				return {
					result: gate.promise.then((v) => {
						active--;
						return v;
					}),
					settled: Promise.resolve(),
				};
			}),
		);
		await tick();
		assert(peak === 2, `peak ${peak}`);
		for (let i = 0; i < gates.length; i++) {
			gates[i].resolve(String(i));
			await tick();
		}
		assert(peak === 2, `final peak ${peak}`);
		assert((await Promise.all(runs)).length === 5, "all resolved");
	});

	await check("timed-out request keeps its slot until the late response settles", async () => {
		const { clock, requests } = setupRequests();
		configureRequestQueue({ maxConcurrency: 1, maxAttempts: 3 });
		const late = deferred<any>();
		requests.handler = (url) =>
			url.includes("start_date=2024-01-02")
				? late.promise
				: Promise.resolve({ json: weatherAt("2024-01-03") });
		const first = fetchWeather(SHANGHAI, "2024-01-02").then(
			(v) => ({ ok: true as const, v }),
			(e) => ({ ok: false as const, e }),
		);
		await tick();
		assert(requests.calls.length === 1, "first dispatched");
		await advance(clock, 15_000);
		const timedOut = await first;
		assert(!timedOut.ok && timedOut.e instanceof OpenMeteoError && timedOut.e.kind === "timeout", "timeout error");
		assert(timedOut.ok === false && timedOut.e.attempts === 1, "timeout not retried");
		const second = fetchWeather(SHANGHAI, "2024-01-03");
		await tick();
		assert(requests.calls.length === 1, "late call still holds the only slot");
		late.resolve({ json: weatherAt("2024-01-02") });
		await tick();
		assert(requests.calls.length === 2, "second dispatched after late settle");
		assert((await second).tmax === 10, "second succeeds");
	});

	await check("identical in-flight requests are deduplicated", async () => {
		const { requests } = setupRequests();
		requests.handler = async () => ({ json: weatherAt("2024-01-02") });
		const [a, b] = await Promise.all([
			fetchWeather(SHANGHAI, "2024-01-02"),
			fetchWeather(SHANGHAI, "2024-01-02"),
		]);
		assert(a.tmax === 10 && b.tmax === 10, "same value");
		assert(requests.calls.length === 1, `one call (${requests.calls.length})`);
	});

	await check("successful responses cache for TTL and LRU-evict at capacity", async () => {
		const clock = new FakeClock(0);
		installWindow(clock);
		const queue = new RequestQueue({ maxConcurrency: 1, cacheTtlMs: 1_000, cacheMaxEntries: 2 });
		const calls = new Map<string, number>();
		const factory = (key: string) => () => {
			calls.set(key, (calls.get(key) ?? 0) + 1);
			return ok(`${key}:${calls.get(key)}`);
		};
		assert((await queue.run("a", factory("a"))) === "a:1", "a first");
		assert((await queue.run("b", factory("b"))) === "b:1", "b first");
		assert((await queue.run("a", factory("a"))) === "a:1", "a cached");
		assert((await queue.run("c", factory("c"))) === "c:1", "c inserted");
		assert((await queue.run("a", factory("a"))) === "a:1", "a survives LRU");
		assert((await queue.run("b", factory("b"))) === "b:2", "b was evicted");
		clock.advance(1_000);
		await tick();
		assert((await queue.run("a", factory("a"))) === "a:2", "a expired at TTL");
	});

	await check("failed responses are never cached", async () => {
		const queue = new RequestQueue({ maxConcurrency: 1, cacheTtlMs: 10_000, maxAttempts: 1 });
		let calls = 0;
		await assertQueueRejects(queue.run("k", () => {
			calls++;
			return failed(new Error("boom"));
		}), "boom", "first failure");
		assert((await queue.run("k", () => {
			calls++;
			return ok(7);
		})) === 7, "second succeeds");
		assert(calls === 2, `two calls (${calls})`);
	});

	await check("abort cancels only the logical waiter; in-flight slot survives", async () => {
		const clock = new FakeClock(0);
		installWindow(clock);
		const queue = new RequestQueue({ maxConcurrency: 1, maxAttempts: 1 });
		const gate = deferred<number>();
		let calls = 0;
		const controller = new AbortController();
		const first = queue.run("first", () => {
			calls++;
			return { result: gate.promise, settled: gate.promise.then(() => undefined, () => undefined) };
		}, { signal: controller.signal });
		await tick();
		controller.abort();
		await assertQueueRejects(first, /逻辑/, "cancel message");
		const second = queue.run("second", () => {
			calls++;
			return ok(9);
		});
		await tick();
		assert(calls === 1, "slot still held");
		gate.resolve(1);
		await tick();
		assert(calls === 2, "next job dispatched");
		assert((await second) === 9, "second result");
	});
}

async function assertQueueRejects(
	promise: Promise<unknown>,
	pattern: string | RegExp,
	label: string,
): Promise<void> {
	try {
		await promise;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const matched =
			typeof pattern === "string" ? message.includes(pattern) : pattern.test(message);
		if (!matched) {
			throw new Error(`${label}: message ${message} did not match ${String(pattern)}`);
		}
		return;
	}
	throw new Error(`${label}: expected rejection`);
}

/* ------------------------------------------------------------------ */
/* Group 5: city identity / alias / background / legacy cache          */
/* ------------------------------------------------------------------ */

const BEIJING = {
	id: 1816670,
	name: "朝阳",
	lat: 39.9219,
	lon: 116.4436,
	timezone: "Asia/Shanghai",
	admin1: "北京市",
	country: "中国",
};
const CHANGCHUN = {
	id: 2038180,
	name: "朝阳",
	lat: 43.8333,
	lon: 125.2884,
	timezone: "Asia/Shanghai",
	admin1: "吉林省",
	country: "中国",
};

function makeLocation(c: typeof BEIJING): any {
	return {
		name: c.name,
		lat: c.lat,
		lon: c.lon,
		timezone: c.timezone,
		provider: CITY_PROVIDER,
		providerId: c.id,
		admin1: c.admin1,
		country: c.country,
	};
}

function fillHarness(frontmatter: Record<string, unknown>, settings: PluginSettings) {
	installWindow(new FakeClock(new Date(2024, 0, 2, 12, 0, 0)));
	const requests = new TestRequests();
	requests.install();
	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", frontmatter);
	const cacheCalls = { value: 0 };
	const deps = {
		app: vault.createApp(file),
		settings,
		cacheLocation: async (_name: string, location: any) => {
			cacheCalls.value++;
			return location;
		},
		getSettingsVersion: () => 1,
	};
	return { requests, vault, file, deps, cacheCalls };
}

async function groupCity(): Promise<void> {
	await check("same-name cities keep distinct provider identities and aliases re-point", async () => {
		const vault = new SyntheticVault();
		const plugin: any = new DiaryWeatherPlugin(vault.createApp(), {} as never);
		const saved = { value: null as any };
		(plugin as any).loadData = async () => null;
		(plugin as any).saveData = async (data: unknown) => {
			saved.value = structuredClone(data);
		};
		await plugin.onload();
		const modal: any = new CitySearchModal(
			plugin.app,
			plugin,
			{ setAsDefault: false },
		);
		await modal.choose(BEIJING);
		await modal.choose(CHANGCHUN);
		const records = Object.values(plugin.settings.cityRecords) as any[];
		assert(records.length === 2, `two records (${records.length})`);
		const ids = records.map((r) => r.providerId).sort();
		assert(ids[0] === 1816670 && ids[1] === 2038180, `ids ${ids}`);
		const aliasKey = plugin.settings.cityAliases["朝阳"];
		assert(plugin.settings.cityRecords[aliasKey].providerId === 2038180, "alias points to latest");
		const oldKey = cityIdentityKey(makeLocation(BEIJING));
		assert(plugin.settings.cityRecords[oldKey].providerId === 1816670, "old record preserved");
		assert(resolveCachedCity(plugin.settings, "朝阳")?.lat === 43.8333, "resolve latest");
	});

	await check("background fill skips multi-candidate geocoding with zero cache/network/writes", async () => {
		const settings = {
			...DEFAULT_SETTINGS,
			savedLocations: {},
			cityRecords: {},
			cityAliases: {},
			cityCacheVersion: 1,
		} as PluginSettings;
		const h = fillHarness({ 日期: "2024-01-01", 地点: "朝阳" }, settings);
		h.requests.handler = async (url) =>
			url.includes("geocoding")
				? { json: { results: [BEIJING, CHANGCHUN] } }
				: { json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url)) };
		const result = await fillNote(h.deps as any, h.file, false);
		assert(result.status === "skipped", `status ${result.status}`);
		assert(result.updated.length === 0, "no writes");
		assert(h.cacheCalls.value === 0, "no cache");
		assert(h.requests.weatherCalls().length === 0 && h.requests.airCalls().length === 0, "no data requests");
		assert(JSON.stringify(h.vault.frontmatter(h.file.path)) === JSON.stringify({ 日期: "2024-01-01", 地点: "朝阳" }), "frontmatter untouched");
	});

	await check("single background candidate caches provider identity and then reuses it", async () => {
		const settings = {
			...DEFAULT_SETTINGS,
			savedLocations: {},
			cityRecords: {},
			cityAliases: {},
			cityCacheVersion: 1,
		} as PluginSettings;
		const h = fillHarness({ 日期: "2024-01-01", 地点: "上海" }, settings);
		h.requests.handler = async (url) => {
			if (url.includes("geocoding")) {
				return {
					json: {
						results: [{ id: 1796236, name: "上海", latitude: 31.2222, longitude: 121.4581, timezone: "Asia/Shanghai", admin1: "上海市", country: "中国" }],
					},
				};
			}
			return { json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url)) };
		};
		const result = await fillNote(h.deps as any, h.file, false);
		assert(result.status === "success", `status ${result.status}`);
		assert(h.cacheCalls.value === 1, "cached once");
	});

	await check("legacy migration is idempotent, writes a backup and keeps old keys readable", () => {
		const legacy = {
			...DEFAULT_SETTINGS,
			savedLocations: { 上海: { ...SHANGHAI } },
		} as PluginSettings;
		const first = planCityMigration(legacy);
		assert(first.applied && first.next.cityCacheVersion === 1, "first migration applied");
		assert(first.next.cityCacheBackup?.savedLocations["上海"].lat === 31.22222, "backup snapshot");
		const applied = { ...legacy, ...first.next } as PluginSettings;
		const second = planCityMigration(applied);
		assert(!second.applied, "second plan is a no-op");
		assert(resolveCachedCity(applied, "上海")?.lat === 31.22222, "old key readable");
		const rolled = rollbackCityCache(applied);
		assert(rolled && rolled.cityCacheVersion === 0 && rolled.cityCacheBackup === null, "rollback works");
	});

	await check("migration conflict keeps the existing mapping", () => {
		const existing = {
			provider: CITY_PROVIDER,
			providerId: 999,
			name: "上海",
			lat: 30,
			lon: 120,
			timezone: "Asia/Shanghai",
		};
		const key = cityIdentityKey(existing);
		const legacy = {
			...DEFAULT_SETTINGS,
			savedLocations: { 上海: { ...SHANGHAI } },
			cityRecords: { [key]: existing },
			cityAliases: { 上海: key },
		} as PluginSettings;
		const plan = planCityMigration(legacy);
		assert(plan.next.cityAliases["上海"] === key, "alias preserved");
		assert(plan.conflicts.some((c) => c.includes("上海")), "conflict reported");
	});

	await check("legacy cache without provider id validates and fills offline", async () => {
		const settings = {
			...DEFAULT_SETTINGS,
			savedLocations: { 上海: { ...SHANGHAI } },
			cityCacheVersion: 1,
		} as PluginSettings;
		assert(validateSettings(settings).length === 0, "legacy settings valid");
		const h = fillHarness({ 日期: "2024-01-01", 地点: "上海" }, settings);
		h.requests.handler = async (url) => ({
			json: url.includes("air-quality") ? airAt(startDateOf(url)) : weatherAt(startDateOf(url)),
		});
		const result = await fillNote(h.deps as any, h.file, false);
		assert(result.status === "success", `status ${result.status}`);
		assert(h.requests.geoCalls().length === 0, "no geocoding for legacy cache");
	});
}

/* ------------------------------------------------------------------ */
/* Group 6: HTTPS allow-list and log privacy                          */
/* ------------------------------------------------------------------ */

async function groupPrivacy(): Promise<void> {
	await check("all requests target the four fixed HTTPS hosts only", async () => {
		const { requests } = setupRequests(Date.UTC(2024, 0, 2, 2));
		requests.handler = async (url) => ({
			json: url.includes("geocoding")
				? { results: [{ id: 1, name: "上海", latitude: 31.2, longitude: 121.5, timezone: "Asia/Shanghai" }] }
				: url.includes("air-quality")
					? airAt(startDateOf(url))
					: weatherAt(startDateOf(url)),
		});
		await geocodeCity("上海");
		await fetchWeather(SHANGHAI, "2024-01-02");
		await fetchAirQuality(SHANGHAI, "2024-01-02");
		const allowed = new Set([
			"geocoding-api.open-meteo.com",
			"api.open-meteo.com",
			"archive-api.open-meteo.com",
			"air-quality-api.open-meteo.com",
		]);
		for (const raw of requests.calls) {
			const url = new URL(raw);
			assert(url.protocol === "https:", `https only: ${url.protocol}`);
			assert(allowed.has(url.hostname), `allowed host: ${url.hostname}`);
		}
	});

	await check("errors do not leak coordinates, URLs or provider body", async () => {
		const { requests } = setupRequests();
		const lat = 12.345678;
		const lon = 98.765432;
		const city = { name: "SECRET_CITY", lat, lon, timezone: "Asia/Shanghai" };
		const bodies: string[] = [];
		requests.handler = async () => {
			throw new Error("https://api.open-meteo.com/v1/forecast?latitude=12.345678&longitude=98.765432");
		};
		try {
			await fetchWeather(city, "2024-01-02");
		} catch (error) {
			assert(error instanceof OpenMeteoError, "network error kind");
			bodies.push(error.message);
		}
		requests.handler = async () => ({ status: 500, json: { reason: "PRIVATE_BODY" } });
		try {
			await fetchWeather(city, "2024-01-02");
		} catch (error) {
			bodies.push((error as Error).message);
		}
		requests.handler = async () => ({
			json: { ...(weatherAt("2024-01-02") as object), latitude: 91, reason: "PRIVATE_BODY" },
		});
		try {
			await fetchWeather(city, "2024-01-02");
		} catch (error) {
			bodies.push((error as Error).message);
		}
		for (const message of bodies) {
			assert(!message.includes("12.345678") && !message.includes("98.765432"), `coordinate leak: ${message}`);
			assert(!message.includes("SECRET_CITY"), `city leak: ${message}`);
			assert(!message.includes("open-meteo.com"), `URL leak: ${message}`);
			assert(!message.includes("PRIVATE_BODY"), `body leak: ${message}`);
		}
	});
}

/* ------------------------------------------------------------------ */
/* Group 7: Phase 0-2 regression spot checks                           */
/* ------------------------------------------------------------------ */

function aqiPayload(dateISO: string, pm25: number): any {
	const times = Array.from({ length: 24 }, (_, h) => `${dateISO}T${String(h).padStart(2, "0")}:00`);
	const zeros = times.map(() => 0);
	return {
		times,
		series: {
			pm2_5: times.map(() => pm25),
			pm10: zeros,
			sulphur_dioxide: zeros,
			nitrogen_dioxide: zeros,
			carbon_monoxide: zeros,
			ozone: zeros,
		},
		units: {
			pm2_5: "μg/m³",
			pm10: "μg/m³",
			sulphur_dioxide: "μg/m³",
			nitrogen_dioxide: "μg/m³",
			carbon_monoxide: "mg/m³",
			ozone: "μg/m³",
		},
	};
}

async function groupRegression(): Promise<void> {
	await check("AQI standard switch and PM2.5 75 boundary are unchanged", () => {
		assert(standardForDate("2026-02-28") === "HJ 633-2012", "2026-02-28 old");
		assert(standardForDate("2026-03-01") === "HJ 633-2026", "2026-03-01 new");
		const neu = computeDailyAqi(aqiPayload("2026-03-01", 75), "2026-03-01");
		const old = computeDailyAqi(aqiPayload("2024-01-02", 75), "2024-01-02");
		assert(neu.value === 114, `new AQI ${neu.value}`);
		assert(old.value === 100, `old AQI ${old.value}`);
	});

	await check("settings validation still rejects dangerous/duplicate keys", () => {
		const forbidden = validateSettings({ ...DEFAULT_SETTINGS, dateKey: "__proto__" });
		assert(forbidden.some((i) => i.field === "dateKey"), "dangerous key rejected");
		const duplicate = validateSettings({ ...DEFAULT_SETTINGS, weatherKey: DEFAULT_SETTINGS.dateKey });
		assert(duplicate.some((i) => i.field === "weatherKey" || i.field === "dateKey"), "duplicate key rejected");
	});
}

/* ------------------------------------------------------------------ */
/* Group 8: deferred-migration observation (previous QA's OBS)        */
/* ------------------------------------------------------------------ */

async function createPlugin(
	loaded: unknown,
	saveImpl?: (data: unknown) => Promise<void>,
): Promise<{ plugin: any; saved: { value: any }; vault: SyntheticVault }> {
	const vault = new SyntheticVault();
	const plugin: any = new DiaryWeatherPlugin(vault.createApp(), {} as never);
	const saved = { value: null as any };
	plugin.loadData = async () => structuredClone(loaded);
	plugin.saveData = async (data: unknown) => {
		saved.value = structuredClone(data);
		if (saveImpl) {
			await saveImpl(data);
		}
	};
	await plugin.onload();
	return { plugin, saved, vault };
}

async function groupDeferredMigration(): Promise<void> {
	// Contrast: fixing the invalid setting and reloading DOES migrate.
	await check("fix + reload still migrates (normal deferred path)", async () => {
		const raw = {
			dateKey: "",
			savedLocations: { 上海: { ...SHANGHAI } },
		};
		const { plugin, saved } = await createPlugin(raw);
		assert(saved.value === null, "migration deferred while settings invalid");
		assert(plugin.settings.cityCacheVersion === 0, "version stays 0");
		plugin.settings.dateKey = "日期";
		assert((await plugin.saveSettings()) === true, "settings fixed and saved");
		const persisted = saved.value;
		const second = await createPlugin(persisted);
		assert(second.plugin.settings.cityCacheVersion === 1, "reload migrates");
		assert(second.plugin.settings.cityCacheBackup !== null, "reload writes backup");
		assert("上海" in second.plugin.settings.cityAliases, "legacy alias migrated on reload");
	});

	// Observation: fixing then selecting a city in the same session skips migration.
	const raw = {
		dateKey: "",
		savedLocations: { 上海: { ...SHANGHAI } },
	};
	const { plugin, saved } = await createPlugin(raw);
	plugin.settings.dateKey = "日期";
	assert((await plugin.saveSettings()) === true, "settings fixed");
	assert((await plugin.saveCityChoice(makeLocation(BEIJING), false)) === true, "city selected");
	const persisted = saved.value;
	const version = persisted.cityCacheVersion;
	const backup = persisted.cityCacheBackup;
	const aliasKeys = Object.keys(persisted.cityAliases ?? {});
	const oldReadable = resolveCachedCity(persisted, "上海") !== undefined;
	const reloaded = await createPlugin(persisted);
	const rollbackAfterReload = await reloaded.plugin.rollbackCityCacheMigration();
	observe(
		"deferred migration bypassed by same-session city selection",
		`version=${version} backup=${backup === null ? "null" : "present"} cityAliases=${JSON.stringify(aliasKeys)} 上海-readable=${oldReadable} reload-writes=${reloaded.saved.value === null} rollback=${rollbackAfterReload}`,
	);
	assert(version === 1, "version was forced to 1");
	assert(backup === null, "no backup snapshot");
	assert(!aliasKeys.includes("上海"), "legacy alias not migrated");
	assert(oldReadable, "old key still readable (no data loss)");
	assert(reloaded.saved.value === null, "reload performs no migration write");
	assert(rollbackAfterReload === false, "rollback unavailable after reload");
}

/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
	console.log(`# G3 independent reproduction; TZ=${process.env.TZ ?? "(unset)"}`);
	console.log(`# node ${process.version}`);
	await groupDateRanges();
	await groupHttpValidation();
	await groupTimezone();
	await groupQueue();
	await groupCity();
	await groupPrivacy();
	await groupRegression();
	await groupDeferredMigration();
	console.log(`SUMMARY pass=${pass} fail=${fail} observations=${observations.length}`);
	if (failures.length > 0) {
		console.log("FAILURES:");
		for (const failure of failures) console.log(`  - ${failure}`);
	}
	if (observations.length > 0) {
		console.log("OBSERVATIONS:");
		for (const observation of observations) console.log(`  - ${observation}`);
	}
	process.exitCode = fail === 0 ? 0 : 1;
}

void main();
