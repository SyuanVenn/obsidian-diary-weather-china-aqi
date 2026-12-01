import { test } from "node:test";
import * as assert from "node:assert/strict";
import { fetchAirQuality, fetchWeather, geocodeCity } from "../src/api/openMeteo";
import { FakeClock, installWindow } from "./harness/clock";
import { SHANGHAI, TestRequests } from "./harness/fixtures";

const DATE = "2024-01-02";

function weather(date = DATE, offset = 28_800, timezone = "Asia/Shanghai") {
	return {
		latitude: 31.25,
		longitude: 121.5,
		timezone,
		utc_offset_seconds: offset,
		daily_units: {
			time: "iso8601",
			weather_code: "wmo code",
			temperature_2m_max: "°C",
			temperature_2m_min: "°C",
		},
		daily: {
			time: [date],
			weather_code: [1],
			temperature_2m_max: [12],
			temperature_2m_min: [4],
		},
	};
}

function hourly(times: string[] = [`${DATE}T00:00`, `${DATE}T01:00`]) {
	return {
		latitude: 31.25,
		longitude: 121.5,
		timezone: "Asia/Shanghai",
		utc_offset_seconds: 28_800,
		hourly_units: { time: "iso8601", pm2_5: "μg/m³" },
		hourly: { time: times, pm2_5: [0, null] },
	};
}

function airQualityFor(date: string, offset: number, timezone: string) {
	const times = Array.from(
		{ length: 24 },
		(_, hour) => `${date}T${String(hour).padStart(2, "0")}:00`,
	);
	return {
		latitude: 31.25,
		longitude: 121.5,
		timezone,
		utc_offset_seconds: offset,
		hourly_units: { time: "iso8601", pm2_5: "μg/m³" },
		hourly: { time: times, pm2_5: times.map(() => 10) },
	};
}

function mock(body: unknown, at = Date.UTC(2024, 0, 2, 2)): TestRequests {
	installWindow(new FakeClock(at));
	const requests = new TestRequests();
	requests.install();
	requests.handler = async () => ({ json: body });
	return requests;
}

test("weather and air quality enforce separate date ranges before requesting data", async () => {
	const requests = mock(weather("2024-01-09"));
	assert.equal((await fetchWeather(SHANGHAI, "2024-01-09")).tmax, 12);
	await assert.rejects(fetchAirQuality(SHANGHAI, "2024-01-09"), { kind: "date-out-of-range" });
	await assert.rejects(fetchWeather(SHANGHAI, "2024-01-18"), { kind: "date-out-of-range" });
	await assert.rejects(fetchWeather(SHANGHAI, "1939-12-31"), { kind: "date-out-of-range" });
	await assert.rejects(fetchAirQuality(SHANGHAI, "2012-12-31"), { kind: "date-out-of-range" });
	assert.equal(requests.calls.length, 1);
});

test("weather archive selection follows the current calendar date at the location", async () => {
	// December 28 is five days before January 2 UTC and six before January 3 in Shanghai.
	const date = "2023-12-28";
	const requests = mock(weather(date), Date.UTC(2024, 0, 2, 20));
	await fetchWeather(SHANGHAI, date);
	assert.equal(new URL(requests.calls[0]).hostname, "archive-api.open-meteo.com");
});

test("forecast dates must also fit the provider's UTC gateway window", async () => {
	const requests = mock(weather("2024-01-17"), Date.UTC(2024, 0, 2, 20));
	assert.equal((await fetchWeather(SHANGHAI, "2024-01-17")).tmax, 12);
	await assert.rejects(fetchWeather(SHANGHAI, "2024-01-18"), { kind: "date-out-of-range" });
	assert.equal(requests.calls.length, 1);
});

test("fractional offset labels cannot verify the provider's whole-hour read window", async () => {
	const requests = mock({}, Date.UTC(2024, 0, 2, 8));
	const city = { name: "加德满都", lat: 27.7, lon: 85.3, timezone: "Asia/Kathmandu" };
	await assert.rejects(fetchWeather(city, DATE), { kind: "unsupported-local-time" });
	await assert.rejects(fetchAirQuality(city, DATE), { kind: "unsupported-local-time" });
	assert.equal(requests.calls.length, 0);
});

test("a DST transition cannot be mistaken for a fixed 24-hour local day", async () => {
	const date = "2024-03-10";
	const requests = mock(weather(date, -14_400, "America/New_York"), Date.UTC(2024, 2, 10, 16));
	const city = { name: "纽约", lat: 40.7, lon: -74, timezone: "America/New_York" };
	await assert.rejects(fetchWeather(city, date), { kind: "unsupported-local-time" });
	await assert.rejects(fetchAirQuality(city, date), { kind: "unsupported-local-time" });
	assert.equal(requests.calls.length, 0);
});

test("a 25-hour day with a repeated midnight cannot be read as fixed 24 hours", async () => {
	const city = { name: "哈瓦那", lat: 23.11, lon: -82.37, timezone: "America/Havana" };
	const requests = mock({}, Date.UTC(2026, 10, 1, 16));
	requests.handler = async (url) => ({
		json: url.includes("air-quality")
			? airQualityFor("2026-11-01", -18_000, "America/Havana")
			: weather("2026-11-01", -18_000, "America/Havana"),
	});
	await assert.rejects(fetchWeather(city, "2026-11-01"), { kind: "unsupported-local-time" });
	await assert.rejects(fetchAirQuality(city, "2026-11-01"), { kind: "unsupported-local-time" });
	assert.equal(requests.calls.length, 0);
});

test("a 25-hour day with a repeated final hour cannot be read as fixed 24 hours", async () => {
	const city = { name: "圣地亚哥", lat: -33.45, lon: -70.67, timezone: "America/Santiago" };
	const requests = mock({}, Date.UTC(2026, 3, 4, 12));
	requests.handler = async (url) => ({
		json: url.includes("air-quality")
			? airQualityFor("2026-04-04", -10_800, "America/Santiago")
			: weather("2026-04-04", -10_800, "America/Santiago"),
	});
	await assert.rejects(fetchWeather(city, "2026-04-04"), { kind: "unsupported-local-time" });
	await assert.rejects(fetchAirQuality(city, "2026-04-04"), { kind: "unsupported-local-time" });
	assert.equal(requests.calls.length, 0);
});

test("24-hour days next to a 25-hour transition still validate their local boundary", async () => {
	const requests = mock(
		weather("2026-10-31", -14_400, "America/Havana"),
		Date.UTC(2026, 10, 1, 16),
	);
	const havana = { name: "哈瓦那", lat: 23.11, lon: -82.37, timezone: "America/Havana" };
	const santiago = { name: "圣地亚哥", lat: -33.45, lon: -70.67, timezone: "America/Santiago" };

	assert.equal((await fetchWeather(havana, "2026-10-31")).tmax, 12);
	requests.handler = async () => ({ json: weather("2026-11-02", -18_000, "America/Havana") });
	assert.equal((await fetchWeather(havana, "2026-11-02")).tmax, 12);
	requests.handler = async () => ({ json: weather("2026-04-03", -10_800, "America/Santiago") });
	assert.equal((await fetchWeather(santiago, "2026-04-03")).tmax, 12);
	requests.handler = async () => ({ json: weather("2026-04-05", -14_400, "America/Santiago") });
	assert.equal((await fetchWeather(santiago, "2026-04-05")).tmax, 12);
	assert.equal(requests.calls.length, 4);
});

test("24-hour days before a skipped local midnight still validate their boundary", async () => {
	const santiago = { name: "圣地亚哥", lat: -33.45, lon: -70.67, timezone: "America/Santiago" };
	const havana = { name: "哈瓦那", lat: 23.11, lon: -82.37, timezone: "America/Havana" };

	// 2026-09-06 的当地零点被春季调时跳过，但 2026-09-05 仍是完整的 24 小时日。
	const santiagoRequests = mock({}, Date.UTC(2026, 8, 5, 16));
	santiagoRequests.handler = async (url) => ({
		json: url.includes("air-quality")
			? airQualityFor("2026-09-05", -14_400, "America/Santiago")
			: weather("2026-09-05", -14_400, "America/Santiago"),
	});
	assert.equal((await fetchWeather(santiago, "2026-09-05")).tmax, 12);
	assert.equal((await fetchAirQuality(santiago, "2026-09-05")).series.pm2_5?.[0], 10);

	// 2026-03-08 的当地零点被跳过，2026-03-07 同样保持 24 小时。
	const havanaRequests = mock({}, Date.UTC(2026, 2, 7, 16));
	havanaRequests.handler = async (url) => ({
		json: url.includes("air-quality")
			? airQualityFor("2026-03-07", -18_000, "America/Havana")
			: weather("2026-03-07", -18_000, "America/Havana"),
	});
	assert.equal((await fetchWeather(havana, "2026-03-07")).tmax, 12);
	assert.equal((await fetchAirQuality(havana, "2026-03-07")).series.pm2_5?.[0], 10);
	assert.equal(santiagoRequests.calls.length, 2);
	assert.equal(havanaRequests.calls.length, 2);
});

test("a 24-hour day before a skipped calendar date still validates its boundary", async () => {
	// 萨摩亚在 2011-12-30 跳过了一整天；2011-12-29 本身仍是完整的 24 小时日。
	const apia = { name: "阿皮亚", lat: -13.83, lon: -171.77, timezone: "Pacific/Apia" };
	const requests = mock(
		weather("2011-12-29", -36_000, "Pacific/Apia"),
		Date.UTC(2011, 11, 29, 16),
	);
	assert.equal((await fetchWeather(apia, "2011-12-29")).tmax, 12);
	assert.equal(requests.calls.length, 1);
});

test("a local date skipped by a date-line shift has no verifiable boundary", async () => {
	const apia = { name: "阿皮亚", lat: -13.83, lon: -171.77, timezone: "Pacific/Apia" };
	const requests = mock({}, Date.UTC(2011, 11, 29, 16));
	await assert.rejects(fetchWeather(apia, "2011-12-30"), { kind: "unsupported-local-time" });
	assert.equal(requests.calls.length, 0);
});

test("a fixed response offset for the wrong season cannot label the target day", async () => {
	const date = "2024-01-02";
	const requests = mock(weather(date, -14_400, "America/New_York"), Date.UTC(2024, 6, 2, 16));
	const city = { name: "纽约", lat: 40.7, lon: -74, timezone: "America/New_York" };
	await assert.rejects(fetchWeather(city, date), { kind: "unsupported-local-time" });
	assert.equal(requests.calls.length, 1);
	requests.handler = async () => ({ json: weather(date, -18_000, "America/New_York") });
	assert.equal((await fetchWeather(city, date)).tmax, 12);
});

test("non-2xx HTTP status survives without exposing provider content", async () => {
	const requests = mock(null);
	requests.handler = async () => ({
		status: 429,
		headers: { "ReTrY-AfTeR": "60" },
		json: { error: true, reason: "private city and coordinates" },
	});
	await assert.rejects(fetchWeather(SHANGHAI, DATE), {
		kind: "http",
		status: 429,
		retryAfter: "60",
		message: "请求失败（HTTP 429）",
	});
});

test("JSON decoding, response objects and upstream envelopes have distinct safe failures", async () => {
	const requests = mock(null);
	await assert.rejects(fetchWeather(SHANGHAI, DATE), { kind: "invalid-response" });
	requests.handler = async () => ({
		get json(): unknown { throw new SyntaxError("private body"); },
	});
	await assert.rejects(fetchWeather(SHANGHAI, DATE), { kind: "invalid-response" });
	requests.handler = async () => ({ json: { ...weather(), error: true, reason: "private query" } });
	await assert.rejects(fetchWeather(SHANGHAI, DATE), { kind: "invalid-response" });
	requests.handler = async () => { throw new Error("private URL"); };
	await assert.rejects(fetchWeather(SHANGHAI, DATE), { kind: "network", message: "无法连接 Open-Meteo" });
});

test("weather distinguishes a missing daily value from malformed dates, arrays and units", async () => {
	const good = weather();
	const requests = mock({ ...good, daily: { ...good.daily, temperature_2m_max: [null] } });
	await assert.rejects(fetchWeather(SHANGHAI, DATE), { kind: "no-data" });
	for (const bad of [
		{ ...good, latitude: 91 },
		{ ...good, daily_units: { ...good.daily_units, temperature_2m_max: "°F" } },
		{ ...good, daily: { ...good.daily, time: ["2024-02-30"] } },
		{ ...good, daily: { ...good.daily, time: ["2024-01-03"] } },
		{ ...good, daily: { ...good.daily, temperature_2m_min: [] } },
		{ ...good, daily: { ...good.daily, weather_code: [1.5] } },
		{ ...good, daily: { ...good.daily, temperature_2m_max: [Infinity] } },
	]) {
		requests.handler = async () => ({ json: bad });
		await assert.rejects(fetchWeather(SHANGHAI, DATE), { kind: "invalid-response" });
	}
});

test("air-quality accepts partial and null samples while rejecting malformed time and units", async () => {
	const good = hourly();
	const requests = mock(good);
	assert.deepEqual((await fetchAirQuality(SHANGHAI, DATE)).series.pm2_5, [0, null]);
	for (const bad of [
		hourly([`${DATE}T00:00`, `${DATE}T00:00`]),
		hourly([`${DATE}T00:00`, `${DATE}T01:00:00.5`]),
		hourly([`${DATE}T01:00`, `${DATE}T00:00`]),
		hourly([`${DATE}T00:00`, "2024-01-03T01:00"]),
		{ ...good, hourly: { ...good.hourly, pm2_5: [0] } },
		{ ...good, hourly: { ...good.hourly, pm2_5: [0, "1"] } },
		{ ...good, hourly_units: { ...good.hourly_units, pm2_5: "μg/m²" } },
	]) {
		requests.handler = async () => ({ json: bad });
		await assert.rejects(fetchAirQuality(SHANGHAI, DATE), { kind: "invalid-response" });
	}
	requests.handler = async () => ({ json: { ...good, hourly: { ...good.hourly, pm2_5: [null, null] } } });
	await assert.rejects(fetchAirQuality(SHANGHAI, DATE), { kind: "no-data" });
});

test("geocoding validates result containers, coordinates and optional place metadata", async () => {
	const requests = mock({});
	assert.deepEqual(await geocodeCity("上海"), []);
	const city = { id: 1796236, name: "上海", latitude: 31.2, longitude: 121.5, timezone: "Asia/Shanghai" };
	requests.handler = async () => ({ json: { results: [city] } });
	const [expected] = await geocodeCity("上海");
	assert.equal(expected.timezone, "Asia/Shanghai");
	assert.equal(expected.id, 1796236);
	for (const bad of [
		{ results: {} },
		{ results: [{ ...city, id: undefined }] },
		{ results: [{ ...city, id: "1796236" }] },
		{ results: [{ ...city, id: 1.5 }] },
		{ results: [{ ...city, longitude: -181 }] },
		{ results: [{ ...city, timezone: "Bad/Timezone" }] },
		{ results: [{ ...city, country: false }] },
	]) {
		requests.handler = async () => ({ json: bad });
		await assert.rejects(geocodeCity("上海"), { kind: "invalid-response" });
	}
});
