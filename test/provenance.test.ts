import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
	aqiState,
	buildFieldProvenance,
	canonicalProvenanceJson,
	cityIdentityDigest,
	isFieldProvenance,
	isPlainObject,
	isWeatherArchiveEligible,
	matchesOwnedValue,
	mergeProvenanceNamespace,
	normalizeDateOnly,
	normalizeIsoTimestamp,
	ownershipOf,
	planRollback,
	provenanceOriginIsTrusted,
	readProvenance,
	stripForPrevious,
	weatherState,
	withPending,
} from "../src/core/provenance";
import { sha256Hex, sha256HexPure } from "../src/core/provenanceHash";
import { cityIdentityKey } from "../src/core/cityCache";
import type {
	CityRecord,
	FieldProvenance,
	ProvenanceLocation,
	ProvenanceNamespace,
} from "../src/types";

const IDENTITY = "a".repeat(64);
const TEMPLATE_SHA = "b".repeat(64);

function shanghaiRecord(): CityRecord {
	return {
		provider: "open-meteo-geocoding",
		providerId: 1796236,
		name: "上海",
		lat: 31.22222,
		lon: 121.45806,
		timezone: "Asia/Shanghai",
		admin1: "上海市",
		country: "中国",
	};
}

function sampleLocation(
	overrides: Partial<ProvenanceLocation> = {},
): ProvenanceLocation {
	return {
		alias: "上海",
		resolvedFrom: "note",
		name: "上海",
		provider: "open-meteo-geocoding",
		providerId: 1796236,
		admin1: "上海市",
		country: "中国",
		timezone: "Asia/Shanghai",
		identity: IDENTITY,
		...overrides,
	};
}

function sampleRecord(
	overrides: Partial<FieldProvenance> = {},
): FieldProvenance {
	const value = overrides.value ?? "晴（1~10℃）";
	return {
		fieldKey: "天气",
		value,
		valueSha256: sha256HexPure(value),
		date: "2024-01-01",
		location: sampleLocation(),
		source: {
			provider: "open-meteo",
			endpoint: "forecast",
			dataset: "weather",
			model: null,
			sampleType: "daily-model",
			measurement: "model",
		},
		standard: null,
		fetchedAt: "2024-01-02T04:00:00.000Z",
		state: "provisional",
		stateBasis: "endpoint+plugin-policy",
		coverage: {
			kind: "weather-daily",
			expectedDays: 1,
			validDays: 1,
			fields: [
				"weather_code",
				"temperature_2m_max",
				"temperature_2m_min",
			],
		},
		templateSha256: TEMPLATE_SHA,
		provenanceOrigin: "observed",
		...overrides,
	};
}

function sampleAqiRecord(
	overrides: Partial<FieldProvenance> = {},
): FieldProvenance {
	const value = overrides.value ?? "50（优）";
	return {
		fieldKey: "AQI",
		value,
		valueSha256: sha256HexPure(value),
		date: "2024-01-01",
		location: sampleLocation(),
		source: {
			provider: "open-meteo",
			endpoint: "air-quality",
			dataset: "cams",
			model: null,
			sampleType: "instantaneous-model",
			measurement: "model",
		},
		standard: "HJ 633-2012",
		fetchedAt: "2024-01-02T04:00:00.000Z",
		state: "provisional",
		stateBasis: "plugin-policy",
		coverage: {
			kind: "aqi-daily",
			expectedHours: 24,
			o3ValidWindows: 17,
			o3ExpectedWindows: 17,
			missing: [],
			perPollutant: {
				"PM2.5": { validHours: 24, expectedHours: 24, status: "valid" },
			},
		},
		templateSha256: TEMPLATE_SHA,
		provenanceOrigin: "observed",
		...overrides,
	};
}

function namespace(
	record: FieldProvenance,
	extra: Record<string, unknown> = {},
): ProvenanceNamespace {
	return {
		schemaVersion: 1,
		writer: "diary-weather-china-aqi",
		writerVersion: "0.1.0",
		weather: record,
		...extra,
	};
}

test("pure SHA-256 matches NIST vectors and the WebCrypto implementation", async () => {
	const vectors: Array<[string, string]> = [
		["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
		["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
		[
			"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
			"248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
		],
	];
	for (const [input, expected] of vectors) {
		assert.equal(sha256HexPure(input), expected, `pure vector ${input}`);
		assert.equal(await sha256Hex(input), expected, `entry vector ${input}`);
	}

	const tricky = [
		"中文模板：{{condition}}（{{tmin}}~{{tmax}}℃）",
		"𠮷野家 emoji 😀",
		"x".repeat(10_000),
	];
	for (const input of tricky) {
		const native = await sha256Hex(input);
		assert.equal(native, sha256HexPure(input));
		assert.match(native, /^[0-9a-f]{64}$/);
	}
});

test("SHA-256 falls back to the pure implementation without WebCrypto", async () => {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
	const original = globalThis.crypto;
	Object.defineProperty(globalThis, "crypto", {
		value: undefined,
		configurable: true,
		writable: true,
	});
	try {
		assert.equal(
			await sha256Hex("abc"),
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
		);
	} finally {
		if (descriptor) {
			Object.defineProperty(globalThis, "crypto", descriptor);
		} else {
			Object.defineProperty(globalThis, "crypto", {
				value: original,
				configurable: true,
				writable: true,
			});
		}
	}
});

test("city identity digest includes timezone and never exposes coordinates", async () => {
	const record = shanghaiRecord();
	const key = cityIdentityKey(record);
	const shanghai = await cityIdentityDigest(key, "Asia/Shanghai");
	const seoul = await cityIdentityDigest(key, "Asia/Seoul");
	assert.match(shanghai, /^[0-9a-f]{64}$/);
	assert.notEqual(shanghai, seoul);
	assert.ok(!shanghai.includes("31.22222"));
	assert.ok(!shanghai.includes("%7C"));
});

test("readProvenance classifies absent, plugin, foreign, invalid, newer and collision", () => {
	assert.equal(readProvenance({}, "meta").kind, "absent");
	assert.equal(readProvenance({ meta: null }, "meta").kind, "absent");
	assert.equal(readProvenance({ meta: "   " }, "meta").kind, "absent");

	const plugin = readProvenance(
		{ meta: namespace(sampleRecord()) },
		"meta",
	);
	assert.equal(plugin.kind, "plugin");

	for (const value of ["user", 1, true, [1, 2]]) {
		assert.equal(
			readProvenance({ meta: value }, "meta").kind,
			"collision",
		);
	}

	assert.equal(
		readProvenance({ meta: { schemaVersion: 1 } }, "meta").kind,
		"foreign",
	);
	assert.equal(
		readProvenance(
			{ meta: { ...namespace(sampleRecord()), writer: "other" } },
			"meta",
		).kind,
		"foreign",
	);
	assert.equal(
		readProvenance(
			{ meta: { ...namespace(sampleRecord()), schemaVersion: 0 } },
			"meta",
		).kind,
		"invalid",
	);
	assert.equal(
		readProvenance(
			{ meta: { ...namespace(sampleRecord()), schemaVersion: 1.5 } },
			"meta",
		).kind,
		"invalid",
	);
	assert.equal(
		readProvenance(
			{
				meta: {
					schemaVersion: 1,
					writer: "diary-weather-china-aqi",
					weather: "broken",
				},
			},
			"meta",
		).kind,
		"invalid",
	);
	// writer/schemaVersion 合法但记录缺少必需字段：仍是损坏命名空间。
	for (const damaged of [
		{ weather: {} },
		{ aqi: {} },
		{ weather: { fieldKey: "天气", value: "晴" } },
		{ weather: sampleRecord(), aqi: { value: "50（优）" } },
	]) {
		assert.equal(
			readProvenance(
				{
					meta: {
						schemaVersion: 1,
						writer: "diary-weather-china-aqi",
						...damaged,
					},
				},
				"meta",
			).kind,
			"invalid",
			JSON.stringify(damaged),
		);
	}
	// 有效记录里的未知键仍然允许保留。
	assert.equal(
		readProvenance(
			{
				meta: {
					schemaVersion: 1,
					writer: "diary-weather-china-aqi",
					weather: { ...sampleRecord(), futureRecord: true },
					futureTop: 1,
				},
			},
			"meta",
		).kind,
		"plugin",
	);
	assert.equal(
		readProvenance(
			{ meta: { ...namespace(sampleRecord()), schemaVersion: 2 } },
			"meta",
		).kind,
		"newer",
	);
});

test("timestamp and date parsers fail closed on garbage", () => {
	for (const bad of [
		"not-a-timestamp",
		"2024-01-01",
		"2024-01-01Tgarbage",
		"2024-01-01T25:00:00Z",
		"2024-13-01T00:00:00Z",
	]) {
		assert.equal(normalizeIsoTimestamp(bad), null, bad);
	}
	for (const bad of [
		"2024-01-01Tgarbage",
		"2024-02-30",
		"2024-13-01",
		"01-01-2024",
		"2024-1-1",
	]) {
		assert.equal(normalizeDateOnly(bad), null, bad);
	}
	assert.equal(
		normalizeIsoTimestamp("2024-01-02T04:00:00Z"),
		"2024-01-02T04:00:00.000Z",
	);
	assert.equal(normalizeDateOnly("2024-01-01T12:00:00.000Z"), "2024-01-01");
});

test("readProvenance rejects malformed known fields and incoherent records", () => {
	const base = sampleRecord() as unknown as Record<string, unknown>;
	const patches: Array<Record<string, unknown>> = [
		{ fetchedAt: "not-a-timestamp" },
		{ fetchedAt: "2024-01-01" },
		{ valueSha256: 123 },
		{ valueSha256: "f".repeat(64) },
		{ pending: "not-an-object" },
		{
			pending: {
				since: "2024-01-02T04:00:00.000Z",
				lastAttemptAt: "garbage",
				reasonKind: "http",
			},
		},
		{ previous: 7 },
		{ previous: { ...base, previous: stripForPrevious(sampleRecord()) } },
		{
			previous: {
				...base,
				pending: {
					since: "2024-01-02T04:00:00.000Z",
					lastAttemptAt: "2024-01-02T04:00:00.000Z",
					reasonKind: "http",
				},
			},
		},
		{ template: 7 },
		{ adoptedAt: 123 },
		{ rollbackSuppressedAt: "not-a-timestamp" },
		{
			provenanceOrigin: "adopted-match",
			adoptedAt: 123,
			matchedAgainst: "not-an-object",
		},
		{
			provenanceOrigin: "adopted-match",
			adoptedAt: "2024-01-02T04:00:00.000Z",
			matchedAgainst: {
				endpoint: "forecast",
				fetchedAt: "not-a-timestamp",
				date: "2024-01-01",
				identity: IDENTITY,
				value: "晴（1~10℃）",
			},
		},
		{ standard: "not-an-aqi-standard" },
		{ standard: "HJ 633-2012" },
		{ stateBasis: "plugin-policy" },
		{
			source: {
				provider: "open-meteo",
				endpoint: "forecast",
				dataset: "cams",
				model: null,
				sampleType: "instantaneous-model",
				measurement: "model",
			},
		},
		{
			source: {
				provider: "open-meteo",
				endpoint: "air-quality",
				dataset: "weather",
				model: null,
				sampleType: "daily-model",
				measurement: "model",
			},
		},
		{
			coverage: {
				kind: "aqi-daily",
				expectedHours: 24,
				o3ValidWindows: 17,
				o3ExpectedWindows: 17,
				missing: [],
				perPollutant: {},
			},
		},
		{
			coverage: {
				kind: "weather-daily",
				expectedDays: 1,
				validDays: 1,
				fields: ["weather_code"],
			},
		},
		{
			coverage: {
				kind: "weather-daily",
				expectedDays: 2,
				validDays: 1,
				fields: [
					"weather_code",
					"temperature_2m_max",
					"temperature_2m_min",
				],
			},
		},
		{ date: "2024-01-01Tgarbage" },
		{ date: "2024-02-30" },
		{ state: "manual" },
		{ provenanceOrigin: undefined },
	];
	for (const patch of patches) {
		const record = { ...base, ...patch };
		assert.equal(
			readProvenance(
				{
					meta: namespace(record as unknown as FieldProvenance),
				},
				"meta",
			).kind,
			"invalid",
			JSON.stringify(patch),
		);
	}
});

test("strict validation accepts coherent AQI records and one-layer previous", () => {
	const aqi = sampleAqiRecord();
	assert.equal(isFieldProvenance(aqi), true);
	assert.equal(
		readProvenance(
			{ meta: { schemaVersion: 1, writer: "diary-weather-china-aqi", aqi } },
			"meta",
		).kind,
		"plugin",
	);

	const previous = stripForPrevious(sampleRecord());
	assert.equal(
		isFieldProvenance(sampleRecord({ previous })),
		true,
	);
});

test("ownership requires exact value, matching field key and a trusted origin", () => {
	const record = sampleRecord();
	assert.equal(ownershipOf(record, record.value, "天气").kind, "plugin");
	assert.equal(
		ownershipOf(record, ` ${record.value}`, "天气").kind,
		"user",
	);
	assert.equal(
		ownershipOf(record, record.value, "新天气").kind,
		"user",
	);
	assert.equal(ownershipOf(undefined, "手写", "天气").kind, "user");
	assert.equal(ownershipOf(undefined, "  ", "天气").kind, "none");

	const missingOrigin = { ...record } as Record<string, unknown>;
	delete missingOrigin.provenanceOrigin;
	assert.equal(
		ownershipOf(
			missingOrigin as unknown as FieldProvenance,
			record.value,
			"天气",
		).kind,
		"user",
	);
	assert.equal(provenanceOriginIsTrusted(record), true);

	const adoptedWithoutMarkers = sampleRecord({
		provenanceOrigin: "adopted-match",
	});
	assert.equal(provenanceOriginIsTrusted(adoptedWithoutMarkers), false);
	assert.equal(
		provenanceOriginIsTrusted(
			sampleRecord({
				provenanceOrigin: "adopted-match",
				adoptedAt: "2024-01-02T04:00:00.000Z",
				matchedAgainst: {
					endpoint: "forecast",
					fetchedAt: "2024-01-02T04:00:00.000Z",
					date: "2024-01-01",
					identity: IDENTITY,
					value: record.value,
				},
			}),
		),
		true,
	);
});

test("adopted-match without markers is valid but cannot authorize ownership or rollback", () => {
	const untrusted = sampleRecord({ provenanceOrigin: "adopted-match" });
	assert.equal(isFieldProvenance(untrusted), true);
	assert.equal(provenanceOriginIsTrusted(untrusted), false);
	assert.equal(ownershipOf(untrusted, untrusted.value, "天气").kind, "user");

	const untrustedCurrent = sampleRecord({
		provenanceOrigin: "adopted-match",
		previous: stripForPrevious(sampleRecord()),
	});
	assert.equal(
		planRollback(
			untrustedCurrent,
			untrustedCurrent.value,
			"2024-01-09T00:00:00.000Z",
		),
		null,
	);

	const trusted = sampleRecord({
		provenanceOrigin: "adopted-match",
		adoptedAt: "2024-01-02T04:00:00.000Z",
		matchedAgainst: {
			endpoint: "forecast",
			fetchedAt: "2024-01-02T04:00:00.000Z",
			date: "2024-01-01",
			identity: IDENTITY,
			value: "晴（1~10℃）",
		},
	});
	assert.equal(ownershipOf(trusted, trusted.value, "天气").kind, "plugin");
	const trustedCurrent = sampleRecord({
		...trusted,
		previous: stripForPrevious(sampleRecord()),
	});
	assert.ok(
		planRollback(
			trustedCurrent,
			trustedCurrent.value,
			"2024-01-09T00:00:00.000Z",
		),
	);
});

test("a whitespace-only edit is never treated as plugin-owned", () => {
	const record = sampleRecord({ value: "晴（1~10℃）" });
	assert.equal(matchesOwnedValue(record, "晴（1~10℃）"), true);
	assert.equal(matchesOwnedValue(record, "晴（1~10℃） "), false);
	assert.equal(matchesOwnedValue(record, "\t晴（1~10℃）"), false);
});

test("merge preserves unknown namespace and record keys while overwriting known ones", () => {
	const existing = namespace(sampleRecord(), {
		futureTop: { keep: true },
	});
	existing.weather = {
		...sampleRecord(),
		futureRecord: "keep-me",
	} as FieldProvenance;
	existing.aqi = sampleRecord({
		fieldKey: "AQI",
		value: "50（优）",
		standard: "HJ 633-2012",
		source: {
			provider: "open-meteo",
			endpoint: "air-quality",
			dataset: "cams",
			model: null,
			sampleType: "instantaneous-model",
			measurement: "model",
		},
	});

	const nextWeather = sampleRecord({ state: "historical-model", value: "晴（2~9℃）" });
	const merged = mergeProvenanceNamespace(existing, { weather: nextWeather });

	assert.deepEqual(merged.futureTop, { keep: true });
	const weather = merged.weather as Record<string, unknown>;
	assert.equal(weather.futureRecord, "keep-me");
	assert.equal(weather.value, "晴（2~9℃）");
	assert.equal(weather.state, "historical-model");
	assert.equal(merged.aqi?.fieldKey, "AQI");

	const again = mergeProvenanceNamespace(merged, { weather: nextWeather });
	assert.equal(
		canonicalProvenanceJson(again),
		canonicalProvenanceJson(merged),
	);
});

test("weather and AQI states use the location-local day boundary", () => {
	assert.equal(weatherState("2024-01-03", "2024-01-02", "forecast"), "forecast");
	assert.equal(weatherState("2024-01-02", "2024-01-02", "forecast"), "provisional");
	assert.equal(weatherState("2023-12-28", "2024-01-02", "forecast"), "provisional");
	assert.equal(weatherState("2023-12-27", "2024-01-02", "archive"), "historical-model");
	assert.equal(isWeatherArchiveEligible("2023-12-28", "2024-01-02"), false);
	assert.equal(isWeatherArchiveEligible("2023-12-27", "2024-01-02"), true);

	assert.equal(aqiState("2024-01-03", "2024-01-02"), "forecast");
	assert.equal(aqiState("2024-01-02", "2024-01-02"), "provisional");
	assert.equal(aqiState("2024-01-01", "2024-01-02"), "historical-model");
});

test("Date and ISO round-trips normalize without losing ownership", async () => {
	assert.equal(normalizeDateOnly(new Date("2024-01-01T00:00:00Z")), "2024-01-01");
	assert.equal(normalizeDateOnly("2024-01-01T12:00:00.000Z"), "2024-01-01");
	assert.equal(normalizeIsoTimestamp(new Date("2024-01-02T04:00:00.000Z")), "2024-01-02T04:00:00.000Z");
	assert.equal(normalizeIsoTimestamp("2024-01-02T04:00:00.000Z"), "2024-01-02T04:00:00.000Z");

	const record = sampleRecord({
		date: new Date("2024-01-01T00:00:00Z") as unknown as string,
		fetchedAt: new Date("2024-01-02T04:00:00Z") as unknown as string,
	});
	assert.equal(isFieldProvenance(record), true);
	assert.equal(ownershipOf(record, record.value, "天气").kind, "plugin");
	assert.equal(normalizeDateOnly(record.date), "2024-01-01");
	const built = await buildFieldProvenance({
		fieldKey: "天气",
		value: "晴（1~10℃）",
		date: "2024-01-01",
		location: sampleLocation(),
		source: record.source,
		standard: null,
		fetchedAt: "2024-01-02T04:00:00.000Z",
		state: "provisional",
		stateBasis: "endpoint+plugin-policy",
		coverage: record.coverage,
		template: "{{condition}}",
	});
	assert.match(built.valueSha256 ?? "", /^[0-9a-f]{64}$/);
	assert.match(built.templateSha256, /^[0-9a-f]{64}$/);
});

test("one-layer previous and rollback suppression are pure and value-guarded", () => {
	const previous = sampleRecord({ value: "晴（1~10℃）", state: "provisional" });
	const current = sampleRecord({
		value: "晴（2~9℃）",
		// 归档状态必须来自归档端点，否则严格校验会失败关闭。
		source: { ...sampleRecord().source, endpoint: "archive" },
		state: "historical-model",
		previous: stripForPrevious(previous),
	});
	const stripped = stripForPrevious(current);
	assert.equal("previous" in stripped, false);
	assert.equal("pending" in stripped, false);

	const rolledBack = planRollback(
		current,
		current.value,
		"2024-01-09T00:00:00.000Z",
	);
	assert.ok(rolledBack);
	assert.equal(rolledBack.record.value, previous.value);
	assert.equal(rolledBack.record.state, previous.state);
	assert.equal(
		rolledBack.record.rollbackSuppressedAt,
		"2024-01-09T00:00:00.000Z",
	);

	assert.equal(
		planRollback(current, "用户改过", "2024-01-09T00:00:00.000Z"),
		null,
	);
	assert.equal(
		planRollback(
			sampleRecord({ value: "晴（2~9℃）" }),
			"晴（2~9℃）",
			"2024-01-09T00:00:00.000Z",
		),
		null,
	);

	const withFailure = withPending(current, {
		since: "2024-01-09T00:00:00.000Z",
		lastAttemptAt: "2024-01-10T00:00:00.000Z",
		reasonKind: "http",
	});
	assert.equal(withFailure.pending?.reasonKind, "http");
	assert.equal(withFailure.previous?.value, previous.value);
});

test("NB1: weather endpoint/state and adoption markers must be semantically coherent", () => {
	const base = sampleRecord();
	const archiveEndpoint = {
		...base.source,
		endpoint: "archive" as const,
	};
	const archiveProvisional = sampleRecord({
		source: archiveEndpoint,
		state: "provisional",
	});
	assert.equal(
		isFieldProvenance(archiveProvisional),
		false,
		"archive endpoint cannot carry a provisional state",
	);

	const forecastHistorical = sampleRecord({
		source: { ...base.source, endpoint: "forecast" },
		state: "historical-model",
	});
	assert.equal(
		isFieldProvenance(forecastHistorical),
		false,
		"forecast endpoint cannot carry a historical-model state",
	);

	const coherentArchive = sampleRecord({
		source: archiveEndpoint,
		state: "historical-model",
	});
	assert.equal(isFieldProvenance(coherentArchive), true);

	const observedWithMarkers = sampleRecord({
		provenanceOrigin: "observed",
		adoptedAt: "2024-01-02T04:00:00.000Z",
		matchedAgainst: {
			endpoint: "forecast",
			fetchedAt: base.fetchedAt,
			date: base.date,
			identity: base.location.identity,
			value: base.value,
		},
	});
	assert.equal(
		isFieldProvenance(observedWithMarkers),
		false,
		"observed records must not retain adoption markers",
	);

	const markerMismatches: Array<Record<string, unknown>> = [
		{ value: "完全不同" },
		{ date: "2024-02-01" },
		{ identity: "b".repeat(64) },
		{ endpoint: "archive" },
		{ fetchedAt: "2024-03-01T00:00:00.000Z" },
	];
	for (const patch of markerMismatches) {
		const mismatched = sampleRecord({
			provenanceOrigin: "adopted-match",
			adoptedAt: "2024-01-02T04:00:00.000Z",
			matchedAgainst: {
				endpoint: "forecast",
				fetchedAt: base.fetchedAt,
				date: base.date,
				identity: base.location.identity,
				value: base.value,
				...patch,
			},
		});
		assert.equal(
			isFieldProvenance(mismatched),
			false,
			`matchedAgainst must agree with its own record: ${JSON.stringify(patch)}`,
		);
	}

	const coherentAdoption = sampleRecord({
		provenanceOrigin: "adopted-match",
		adoptedAt: "2024-01-02T04:00:00.000Z",
		matchedAgainst: {
			endpoint: "forecast",
			fetchedAt: base.fetchedAt,
			date: base.date,
			identity: base.location.identity,
			value: base.value,
		},
	});
	assert.equal(isFieldProvenance(coherentAdoption), true);
	assert.equal(provenanceOriginIsTrusted(coherentAdoption), true);

	// Missing adoption markers stay untrusted, never fabricated.
	const missingMarkers = sampleRecord({ provenanceOrigin: "adopted-match" });
	assert.equal(isFieldProvenance(missingMarkers), true);
	assert.equal(provenanceOriginIsTrusted(missingMarkers), false);
});

test("NB1: an AQI adoption marker must match its own air-quality record", () => {
	const base = sampleAqiRecord();
	const coherent = sampleAqiRecord({
		provenanceOrigin: "adopted-match",
		adoptedAt: "2024-01-02T04:00:00.000Z",
		matchedAgainst: {
			endpoint: "air-quality",
			fetchedAt: base.fetchedAt,
			date: base.date,
			identity: base.location.identity,
			value: base.value,
		},
	});
	assert.equal(isFieldProvenance(coherent), true);
	const mismatched = sampleAqiRecord({
		provenanceOrigin: "adopted-match",
		adoptedAt: "2024-01-02T04:00:00.000Z",
		matchedAgainst: {
			endpoint: "forecast",
			fetchedAt: base.fetchedAt,
			date: base.date,
			identity: base.location.identity,
			value: base.value,
		},
	});
	assert.equal(isFieldProvenance(mismatched), false);
});

test("canonical JSON is order-insensitive and safe for dangerous keys", () => {
	const first = {
		zeta: 1,
		alpha: { b: 2, a: 1 },
		__proto__x: "safe",
	};
	const second = {
		alpha: { a: 1, b: 2 },
		zeta: 1,
		__proto__x: "safe",
	};
	assert.equal(
		canonicalProvenanceJson(first),
		canonicalProvenanceJson(second),
	);
	assert.equal(isPlainObject(first), true);
});
