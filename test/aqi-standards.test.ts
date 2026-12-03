import { test } from "node:test";
import * as assert from "node:assert/strict";
import { computeDailyAqi } from "../src/core/aqi";
import type { AirQualityData, PollutantKey } from "../src/types";

/**
 * Tests written against the target Phase 1 contract. The local view type is
 * deliberate: these tests must fail against the legacy implementation before
 * the new result shape exists.
 */
interface PollutantView {
	concentration: number | null;
	iaqi: number | null;
	status: string;
	validHours: number;
	validWindows?: number;
	reason?: string;
}

interface AqiView {
	value: number | null;
	standard: string;
	category: string | null;
	primaryPollutants: string[];
	missing: string[];
	perPollutant: Record<string, PollutantView>;
	coverage: {
		expectedHours: number;
		o3ValidWindows: number;
		o3ExpectedWindows: number;
	};
	quality: Record<string, unknown>;
	source: string;
	notes: string[];
}

const UNITS: Record<string, string> = {
	pm2_5: "µg/m³",
	pm10: "µg/m³",
	sulphur_dioxide: "µg/m³",
	nitrogen_dioxide: "µg/m³",
	carbon_monoxide: "mg/m³",
	ozone: "µg/m³",
};

function hourTimes(dateISO: string, count = 24): string[] {
	return Array.from(
		{ length: count },
		(_, hour) => `${dateISO}T${String(hour).padStart(2, "0")}:00`,
	);
}

function fill(value: number, count = 24): number[] {
	return Array.from({ length: count }, () => value);
}

function firstValid(validHours: number, value: number): Array<number | null> {
	return Array.from({ length: 24 }, (_, hour) =>
		hour < validHours ? value : null,
	);
}

function resultFor(
	dateISO: string,
	seriesOverrides: Partial<Record<PollutantKey, ReadonlyArray<number | null> | null>> = {},
	unitOverrides: Record<string, string> = {},
	customTimes?: string[],
): AqiView {
	const times = customTimes ?? hourTimes(dateISO);
	const zeros = fill(0, times.length);
	const series = {
		pm2_5: zeros,
		pm10: zeros,
		sulphur_dioxide: zeros,
		nitrogen_dioxide: zeros,
		carbon_monoxide: zeros,
		ozone: zeros,
		...seriesOverrides,
	};
	const data: AirQualityData = {
		times,
		series,
		units: { ...UNITS, ...unitOverrides },
	};
	return computeDailyAqi(data, dateISO) as unknown as AqiView;
}

test("2026-03-01 selects HJ 633-2026 and its PM2.5/PM10 breakpoints", () => {
	const result = resultFor("2026-03-01", {
		pm2_5: fill(60),
		pm10: fill(120),
	});

	assert.equal(result.standard, "HJ 633-2026");
	assert.equal(result.perPollutant["PM2.5"].iaqi, 100);
	assert.equal(result.perPollutant["PM10"].iaqi, 100);
	assert.equal(result.value, 100);
	assert.equal(result.category, "良");
	assert.deepEqual(result.primaryPollutants, ["PM2.5", "PM10"]);
	assert.equal(result.coverage.expectedHours, 24);
	assert.equal(result.coverage.o3ExpectedWindows, 17);
	assert.equal(result.source, "open-meteo-cams-model");
	assert.equal(result.quality["providerSampleType"], "instantaneous-model");
});

test("PM2.5 75 maps to IAQI 114 under HJ 633-2026", () => {
	const result = resultFor("2026-03-01", { pm2_5: fill(75) });

	assert.equal(result.perPollutant["PM2.5"].iaqi, 114);
	assert.equal(result.value, 114);
});

test("breakpoint boundaries are inclusive and rounded up", () => {
	const low = resultFor("2026-03-01", { pm2_5: fill(59) });
	const at = resultFor("2026-03-01", { pm2_5: fill(60) });
	const high = resultFor("2026-03-01", { pm2_5: fill(61) });
	assert.deepEqual(
		[low, at, high].map((result) => result.perPollutant["PM2.5"].iaqi),
		[98, 100, 101],
	);

	const pm10Low = resultFor("2026-03-01", { pm10: fill(119) });
	const pm10At = resultFor("2026-03-01", { pm10: fill(120) });
	const pm10High = resultFor("2026-03-01", { pm10: fill(121) });
	assert.deepEqual(
		[pm10Low, pm10At, pm10High].map(
			(result) => result.perPollutant["PM10"].iaqi,
		),
		[100, 100, 101],
	);
});

test("zero concentrations stay valid and produce AQI 0, not NA", () => {
	const result = resultFor("2026-03-01");

	assert.equal(result.value, 0);
	assert.equal(result.category, "优");
	assert.deepEqual(result.primaryPollutants, []);
	assert.equal(result.perPollutant["PM2.5"].iaqi, 0);
	assert.equal(result.perPollutant.O3.iaqi, 0);
	assert.equal(result.coverage.o3ValidWindows, 17);
});

const NEW_BREAKPOINTS: Array<{
	key: PollutantKey;
	label: string;
	bp: number[];
	levels: number[];
}> = [
	{
		key: "pm2_5",
		label: "PM2.5",
		bp: [0, 35, 60, 115, 150, 250, 350, 500],
		levels: [0, 50, 100, 150, 200, 300, 400, 500],
	},
	{
		key: "pm10",
		label: "PM10",
		bp: [0, 50, 120, 250, 350, 420, 500, 600],
		levels: [0, 50, 100, 150, 200, 300, 400, 500],
	},
	{
		key: "sulphur_dioxide",
		label: "SO2",
		bp: [0, 50, 150, 475, 800, 1600, 2100, 2620],
		levels: [0, 50, 100, 150, 200, 300, 400, 500],
	},
	{
		key: "nitrogen_dioxide",
		label: "NO2",
		bp: [0, 40, 80, 180, 280, 565, 750, 940],
		levels: [0, 50, 100, 150, 200, 300, 400, 500],
	},
	{
		key: "carbon_monoxide",
		label: "CO",
		bp: [0, 2, 4, 14, 24, 36, 48, 60],
		levels: [0, 50, 100, 150, 200, 300, 400, 500],
	},
	{
		key: "ozone",
		label: "O3",
		bp: [0, 100, 160, 215, 265, 800],
		levels: [0, 50, 100, 150, 200, 300],
	},
];

const LEGACY_BREAKPOINTS = NEW_BREAKPOINTS.map((entry) => {
	if (entry.key === "pm2_5") {
		return { ...entry, bp: [0, 35, 75, 115, 150, 250, 350, 500] };
	}
	if (entry.key === "pm10") {
		return { ...entry, bp: [0, 50, 150, 250, 350, 420, 500, 600] };
	}
	return entry;
});

LEGACY_BREAKPOINTS.push({
	key: "ozone",
	label: "O3-1h",
	bp: [0, 160, 200, 300, 400, 800, 1000, 1200],
	levels: [0, 50, 100, 150, 200, 300, 400, 500],
});

function assertBreakpoints(
	dateISO: string,
	expectedStandard: string,
	table: typeof NEW_BREAKPOINTS,
): void {
	for (const entry of table) {
		for (let index = 0; index < entry.bp.length; index++) {
			const series = {
				[entry.key]: fill(entry.bp[index]),
			} as Partial<Record<PollutantKey, ReadonlyArray<number | null>>>;
			const result = resultFor(dateISO, series);
			assert.equal(result.standard, expectedStandard);
			assert.equal(
				result.perPollutant[entry.label].iaqi,
				entry.levels[index],
				`${expectedStandard} ${entry.label} at ${entry.bp[index]}`,
			);
		}
	}
}

test("all HJ 633-2026 breakpoints map to the table IAQI levels", () => {
	assertBreakpoints("2026-03-01", "HJ 633-2026", NEW_BREAKPOINTS);
});

test("all HJ 633-2012 breakpoints map to the legacy IAQI levels", () => {
	assertBreakpoints("2026-02-28", "HJ 633-2012", LEGACY_BREAKPOINTS);
});

function expectedIaqi(
	concentration: number,
	bp: readonly number[],
	levels: readonly number[],
): number {
	if (concentration <= bp[0]) {
		return levels[0];
	}
	for (let i = 1; i < bp.length; i++) {
		if (concentration <= bp[i]) {
			const value =
				((levels[i] - levels[i - 1]) / (bp[i] - bp[i - 1])) *
					(concentration - bp[i - 1]) +
				levels[i - 1];
			return Math.ceil(value - 1e-9);
		}
	}
	return levels[levels.length - 1];
}

function assertBoundaryAround(
	dateISO: string,
	expectedStandard: string,
	table: typeof NEW_BREAKPOINTS,
): void {
	for (const entry of table) {
		for (let index = 1; index < entry.bp.length - 1; index++) {
			const step = entry.key === "carbon_monoxide" ? 0.1 : 1;
			for (const concentration of [
				entry.bp[index] - step,
				entry.bp[index] + step,
			]) {
				const series = {
					[entry.key]: fill(concentration),
				} as Partial<Record<PollutantKey, ReadonlyArray<number | null>>>;
				const result = resultFor(dateISO, series);
				assert.equal(result.standard, expectedStandard);
				assert.equal(
					result.perPollutant[entry.label].iaqi,
					expectedIaqi(concentration, entry.bp, entry.levels),
					`${expectedStandard} ${entry.label} around ${entry.bp[index]}`,
				);
			}
		}
	}
}

test("all interior breakpoints have correct below/above values", () => {
	assertBoundaryAround("2026-03-01", "HJ 633-2026", NEW_BREAKPOINTS);
	assertBoundaryAround("2026-02-28", "HJ 633-2012", LEGACY_BREAKPOINTS);
});

test("positive lower-edge and upper-edge concentrations use the expected IAQI", () => {
	for (const [dateISO, table] of [
		["2026-03-01", NEW_BREAKPOINTS],
		["2026-02-28", LEGACY_BREAKPOINTS],
	] as const) {
		for (const { key, label, bp, levels } of table) {
			const step = key === "carbon_monoxide" ? 0.1 : 1;
			const upper = bp[bp.length - 1];
			const level = levels[levels.length - 1];
			const firstPositive = resultFor(dateISO, { [key]: fill(step) });
			const beforeUpper = resultFor(dateISO, { [key]: fill(upper - step) });
			const aboveUpper = resultFor(dateISO, { [key]: fill(upper + step) });

			assert.equal(
				firstPositive.perPollutant[label].iaqi,
				Math.ceil((step * levels[1]) / bp[1]),
				`first positive ${label} concentration on ${dateISO}`,
			);
			assert.equal(
				beforeUpper.perPollutant[label].iaqi,
				expectedIaqi(upper - step, bp, levels),
				`last interval of ${label} on ${dateISO}`,
			);
			// Legacy 8h ozone uses the 1h index above 800. Otherwise the
			// plugin preserves its capped result outside the table range.
			const expectedAbove = dateISO === "2026-02-28" && label === "O3" ? null : level;
			assert.equal(
				aboveUpper.perPollutant[label].iaqi,
				expectedAbove,
				`above the upper breakpoint of ${label} on ${dateISO}`,
			);
		}
	}
});

test("2026-02-28 still selects HJ 633-2012 and keeps legacy breakpoints", () => {
	const result = resultFor("2026-02-28", {
		pm2_5: fill(60),
	});

	assert.equal(result.standard, "HJ 633-2012");
	assert.equal(result.perPollutant["PM2.5"].iaqi, 82);
	assert.equal(result.value, 82);
	assert.equal(result.category, "良");
});

test("legacy IAQI is rounded up, not to nearest", () => {
	const result = resultFor("2026-02-28", {
		pm2_5: fill(100),
	});

	// 100 is between legacy breakpoints 75/115: 100 + 50/40 × 25 = 131.25 → 132.
	assert.equal(result.perPollutant["PM2.5"].iaqi, 132);
	assert.equal(result.value, 132);
});

test("new IAQI is rounded up (PM10 121 -> 101)", () => {
	const result = resultFor("2026-03-01", {
		pm10: fill(121),
	});

	assert.equal(result.perPollutant["PM10"].iaqi, 101);
	assert.equal(result.value, 101);
	assert.equal(result.category, "轻度污染");
});

test("new daily concentrations use GB/T 8170 round-half-even", () => {
	const halfDown = resultFor("2026-03-01", {
		pm2_5: [...fill(60, 12), ...fill(61, 12)],
	});
	// Mean 60.5 → 60 (even) → IAQI 100.
	assert.equal(halfDown.perPollutant["PM2.5"].concentration, 60);
	assert.equal(halfDown.perPollutant["PM2.5"].iaqi, 100);

	const halfUp = resultFor("2026-03-01", {
		pm2_5: [...fill(61, 12), ...fill(62, 12)],
	});
	// Mean 61.5 → 62 (even) → IAQI 102.
	assert.equal(halfUp.perPollutant["PM2.5"].concentration, 62);
	assert.equal(halfUp.perPollutant["PM2.5"].iaqi, 102);
});

test("concentrations on either side of a decimal tie keep their rounding direction", () => {
	const below = resultFor("2026-03-01", { pm2_5: fill(61.4999999995) });
	const above = resultFor("2026-03-01", { pm2_5: fill(60.5000000005) });
	assert.equal(below.perPollutant["PM2.5"].concentration, 61);
	assert.equal(above.perPollutant["PM2.5"].concentration, 61);
	assert.equal(above.value, 101);
});

test("new CO is rounded to one decimal before interpolation", () => {
	const up = resultFor("2026-03-01", {
		carbon_monoxide: fill(0.35),
	});
	assert.equal(up.perPollutant.CO.concentration, 0.4);
	assert.equal(up.perPollutant.CO.iaqi, 10);

	const even = resultFor("2026-03-01", {
		carbon_monoxide: fill(0.25),
	});
	assert.equal(even.perPollutant.CO.concentration, 0.2);
	assert.equal(even.perPollutant.CO.iaqi, 5);
});

test("daily pollutants require 20 valid hours", () => {
	const nineteen = resultFor("2026-03-01", {
		pm2_5: firstValid(19, 60),
		pm10: fill(121),
	});
	assert.equal(nineteen.perPollutant["PM2.5"].status, "missing");
	assert.equal(nineteen.perPollutant["PM2.5"].iaqi, null);
	assert.equal(nineteen.perPollutant["PM2.5"].validHours, 19);
	// Available maximum is 101 (>100): a partial result is allowed.
	assert.equal(nineteen.value, 101);
	assert.deepEqual(nineteen.missing, ["PM2.5"]);

	const twenty = resultFor("2026-03-01", {
		pm2_5: firstValid(20, 60),
	});
	assert.equal(twenty.perPollutant["PM2.5"].status, "valid");
	assert.equal(twenty.perPollutant["PM2.5"].iaqi, 100);
	assert.equal(twenty.value, 100);
});

test("missing pollutant at <=100 makes AQI unavailable", () => {
	const result = resultFor("2026-03-01", {
		pm2_5: firstValid(19, 60),
		pm10: fill(120),
	});

	assert.equal(result.perPollutant["PM2.5"].status, "missing");
	assert.equal(result.perPollutant["PM10"].iaqi, 100);
	assert.equal(result.value, null);
	assert.equal(result.category, null);
	assert.deepEqual(result.missing, ["PM2.5"]);
	assert.ok(result.notes.some((note) => note.includes("不可用")));
});

test("all pollutants missing is AQI NA, not zero", () => {
	const result = resultFor("2026-03-01", {
		pm2_5: null,
		pm10: null,
		sulphur_dioxide: null,
		nitrogen_dioxide: null,
		carbon_monoxide: null,
		ozone: null,
	});

	assert.equal(result.value, null);
	assert.equal(result.category, null);
	assert.equal(result.missing.length, 6);
	assert.ok(result.notes.some((note) => note.includes("所有污染物")));
});

test("O3 needs 14 valid windows unless the exception applies", () => {
	const thirteen = resultFor("2026-03-01", {
		ozone: firstValid(18, 100),
	});
	assert.equal(thirteen.perPollutant.O3.status, "missing");
	assert.equal(thirteen.perPollutant.O3.validWindows, 13);
	assert.equal(thirteen.coverage.o3ValidWindows, 13);
	assert.equal(thirteen.value, null);

	const fourteen = resultFor("2026-03-01", {
		ozone: firstValid(19, 100),
	});
	assert.equal(fourteen.perPollutant.O3.status, "valid");
	assert.equal(fourteen.perPollutant.O3.validWindows, 14);
	assert.equal(fourteen.perPollutant.O3.iaqi, 50);
	assert.equal(fourteen.value, 50);

	const exception = resultFor("2026-03-01", {
		ozone: firstValid(18, 200),
	});
	assert.equal(exception.perPollutant.O3.status, "valid");
	assert.equal(exception.perPollutant.O3.validWindows, 13);
	assert.equal(exception.perPollutant.O3.iaqi, 137);
	assert.equal(exception.value, 137);
	assert.ok(exception.notes.some((note) => note.includes("例外")));
});

test("each O3 window needs at least 6 valid hours", () => {
	const result = resultFor("2026-03-01", {
		ozone: Array.from({ length: 24 }, (_, hour) =>
			hour < 3 ? null : 100,
		),
	});

	// Window 0 has only 5 valid hours; windows 1-16 are valid.
	assert.equal(result.coverage.o3ValidWindows, 16);
	assert.equal(result.perPollutant.O3.status, "valid");
	assert.equal(result.perPollutant.O3.iaqi, 50);
});

test("negative and non-finite values are excluded from coverage", () => {
	const pm25 = fill(60);
	pm25[0] = -5;
	pm25[1] = Number.NaN;
	pm25[2] = Number.POSITIVE_INFINITY;
	const result = resultFor("2026-03-01", { pm2_5: pm25 });

	assert.equal(result.perPollutant["PM2.5"].validHours, 21);
	assert.equal(result.perPollutant["PM2.5"].iaqi, 100);
	assert.equal(result.quality["negativeValues"], 1);
	assert.equal(result.quality["invalidValues"], 2);
});

test("timezone-suffixed timestamps are rejected rather than guessed", () => {
	const times = hourTimes("2026-03-01");
	times[0] = "2026-03-01T00:00:00Z";
	const result = resultFor(
		"2026-03-01",
		{ pm2_5: fill(60) },
		{},
		times,
	);

	assert.equal(result.quality["invalidTimestamps"], 1);
	assert.equal(result.perPollutant["PM2.5"].validHours, 23);
	assert.equal(result.perPollutant["PM2.5"].iaqi, 100);
});

test("fractional seconds only count as on the hour when they are all zero", () => {
	const times = hourTimes("2026-03-01");
	const series = { pm2_5: firstValid(20, 60) };
	times[0] = "2026-03-01T00:00:00.000";
	const exact = resultFor("2026-03-01", series, {}, times);
	assert.equal(exact.quality["invalidTimestamps"], 0);
	assert.equal(exact.perPollutant["PM2.5"].validHours, 20);

	times[0] = "2026-03-01T00:00:00.5";
	const offGrid = resultFor("2026-03-01", series, {}, times);
	assert.equal(offGrid.quality["invalidTimestamps"], 1);
	assert.equal(offGrid.perPollutant["PM2.5"].validHours, 19);
	assert.equal(offGrid.perPollutant["PM2.5"].status, "missing");
});

test("duplicate, cross-day, out-of-order, and length-mismatch data are detected", () => {
	const duplicate = resultFor(
		"2026-03-01",
		{ pm2_5: [...fill(60), 999] },
		{},
		[...hourTimes("2026-03-01"), "2026-03-01T00:00"],
	);
	assert.equal(duplicate.quality["duplicateHours"], 1);
	assert.equal(duplicate.perPollutant["PM2.5"].validHours, 24);
	assert.equal(duplicate.perPollutant["PM2.5"].concentration, 60);

	const crossDay = resultFor(
		"2026-03-01",
		{ pm2_5: fill(100, 25) },
		{},
		[...hourTimes("2026-03-01"), "2026-03-02T00:00"],
	);
	assert.equal(crossDay.quality["crossDayValues"], 1);
	assert.equal(crossDay.perPollutant["PM2.5"].validHours, 24);

	const outOfOrder = resultFor(
		"2026-03-01",
		{ pm2_5: fill(60) },
		{},
		[...hourTimes("2026-03-01")].reverse(),
	);
	assert.equal(outOfOrder.quality["outOfOrder"], true);
	assert.equal(outOfOrder.perPollutant["PM2.5"].concentration, 60);

	const shortSeries = resultFor("2026-03-01", {
		pm2_5: fill(60, 23),
	});
	assert.equal(shortSeries.quality["lengthMismatch"], true);
	assert.equal(shortSeries.perPollutant["PM2.5"].validHours, 23);
});

test("CO units are converted or rejected without guessing", () => {
	const microgram = resultFor(
		"2026-03-01",
		{ carbon_monoxide: fill(2000) },
		{ carbon_monoxide: "μg/m³" },
	);
	assert.equal(microgram.perPollutant.CO.concentration, 2);
	assert.equal(microgram.perPollutant.CO.iaqi, 50);

	const unknown = resultFor(
		"2026-03-01",
		{ carbon_monoxide: fill(2) },
		{ carbon_monoxide: "ppm" },
	);
	assert.equal(unknown.perPollutant.CO.status, "missing");
	assert.equal(unknown.value, null);
	assert.deepEqual(unknown.missing, ["CO"]);
	assert.ok(
		(unknown.quality["unitIssues"] as string[]).some((issue) =>
			issue.includes("CO"),
		),
	);
});

test("supported mass-per-volume aliases retain their scale", () => {
	for (const [unit, concentration] of [
		["mg/m³", 2],
		["MG / M^3", 2],
		["mg/m3", 2],
		["µg/m³", 2000],
		["μg/m3", 2000],
		["ug/m^3", 2000],
	] as const) {
		const result = resultFor(
			"2026-03-01",
			{ carbon_monoxide: fill(concentration), pm2_5: fill(60) },
			{ carbon_monoxide: unit, pm2_5: "μg / m^3" },
		);
		assert.equal(result.perPollutant.CO.concentration, 2, unit);
		assert.equal(result.perPollutant.CO.iaqi, 50, unit);
		assert.equal(result.perPollutant["PM2.5"].iaqi, 100, unit);
		assert.deepEqual(result.quality["unitIssues"], [], unit);
	}
});

test("malformed or dimensionally incorrect pollutant units are rejected", () => {
	for (const unit of ["mg/m²", "xmg/miles", "µg/m³-extra", "µg/m²"]) {
		const result = resultFor(
			"2026-03-01",
			{ carbon_monoxide: fill(10), pm2_5: fill(60) },
			{ carbon_monoxide: unit, pm2_5: unit },
		);
		assert.equal(result.perPollutant.CO.status, "missing", unit);
		assert.equal(result.perPollutant["PM2.5"].status, "missing", unit);
		assert.equal(result.value, null, unit);
		assert.equal((result.quality["unitIssues"] as string[]).length, 2, unit);
	}
});

test("missing CO units exclude CO while other missing units preserve provider defaults", () => {
	const dateISO = "2026-03-01";
	const result = computeDailyAqi(
		{
			times: hourTimes(dateISO),
			series: { carbon_monoxide: fill(10), pm2_5: fill(60) },
			units: {},
		},
		dateISO,
	);
	assert.equal(result.perPollutant.CO.status, "missing");
	assert.equal(result.perPollutant["PM2.5"].iaqi, 100);
	assert.equal(result.value, null);
	assert.match(result.quality.unitIssues.join(), /CO 缺少单位/);
});

test("new O3 above 800 is capped at IAQI 300", () => {
	const result = resultFor("2026-03-01", { ozone: fill(900) });

	assert.equal(result.perPollutant.O3.concentration, 900);
	assert.equal(result.perPollutant.O3.iaqi, 300);
	assert.equal(result.value, 300);
	assert.equal(result.category, "重度污染");
});

test("legacy O3 above 800 falls back to the 1-hour index", () => {
	const result = resultFor("2026-02-28", { ozone: fill(900) });

	assert.equal(result.standard, "HJ 633-2012");
	assert.equal(result.perPollutant.O3.status, "missing");
	assert.equal(result.perPollutant.O3.iaqi, null);
	assert.equal(result.perPollutant["O3-1h"].iaqi, 350);
	assert.equal(result.value, 350);
	assert.ok(result.notes.some((note) => note.includes("1 小时")));
});

test("legacy daily AQI includes both O3 indicators; the new one uses only 8h", () => {
	const ozone = fill(200);
	ozone[0] = 300;

	const legacy = resultFor("2026-02-28", { ozone });
	assert.equal(legacy.perPollutant.O3.iaqi, 148);
	assert.equal(legacy.perPollutant["O3-1h"].iaqi, 150);
	assert.equal(legacy.value, 150);
	assert.deepEqual(legacy.primaryPollutants, ["O3"]);

	const current = resultFor("2026-03-01", { ozone });
	assert.equal(current.perPollutant.O3.iaqi, 148);
	assert.equal(current.perPollutant["O3-1h"], undefined);
	assert.equal(current.value, 148);
	assert.deepEqual(current.primaryPollutants, ["O3"]);
});

test("dates before 2016-01-01 have no applicable standard", () => {
	const result = resultFor("2015-12-31");

	assert.equal(result.standard, "unsupported");
	assert.equal(result.value, null);
	assert.equal(result.category, null);
	assert.equal(result.missing.length, 6);
	assert.ok(result.notes.some((note) => note.includes("2016-01-01")));
});
