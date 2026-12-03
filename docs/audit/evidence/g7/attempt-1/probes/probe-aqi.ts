/**
 * G7 independent AQI probe.
 *
 * Expected values are computed here from the HJ 633 breakpoint tables
 * (taken from the task contract / public standards), with an INDEPENDENT
 * interpolation implementation. They are NOT obtained by calling the
 * production calcIaqi/computeDailyAqi helpers.
 */
import { computeDailyAqi, calcIaqi, roundHalfEven, standardForDate } from "/tmp/diary-g7-qa/src/core/aqi";
import type { AirQualityData, PollutantKey } from "/tmp/diary-g7-qa/src/types";

const KEYS: PollutantKey[] = [
  "pm2_5", "pm10", "sulphur_dioxide", "nitrogen_dioxide", "carbon_monoxide", "ozone",
];

const UNITS: Record<string, string> = {
  pm2_5: "µg/m³", pm10: "µg/m³", sulphur_dioxide: "µg/m³",
  nitrogen_dioxide: "µg/m³", carbon_monoxide: "mg/m³", ozone: "µg/m³",
};

const BP2026: Record<string, number[]> = {
  pm2_5: [0, 35, 60, 115, 150, 250, 350, 500],
  pm10: [0, 50, 120, 250, 350, 420, 500, 600],
  sulphur_dioxide: [0, 50, 150, 475, 800, 1600, 2100, 2620],
  nitrogen_dioxide: [0, 40, 80, 180, 280, 565, 750, 940],
  carbon_monoxide: [0, 2, 4, 14, 24, 36, 48, 60],
  ozone: [0, 100, 160, 215, 265, 800],
};
const BP2012: Record<string, number[]> = {
  ...BP2026,
  pm2_5: [0, 35, 75, 115, 150, 250, 350, 500],
  pm10: [0, 50, 150, 250, 350, 420, 500, 600],
};
const LEVELS = [0, 50, 100, 150, 200, 300, 400, 500];
const LEVELS_O3 = [0, 50, 100, 150, 200, 300];

/** Independent piecewise-linear IAQI (ceiling). */
function expectedIaqi(c: number, bp: number[], levels: number[]): number {
  if (c <= bp[0]) return levels[0];
  for (let i = 1; i < bp.length; i++) {
    if (c <= bp[i]) {
      return Math.ceil(((levels[i] - levels[i - 1]) / (bp[i] - bp[i - 1])) * (c - bp[i - 1]) + levels[i - 1]);
    }
  }
  return levels[levels.length - 1];
}

function timesFor(date: string, hours = 24): string[] {
  return Array.from({ length: hours }, (_, h) => `${date}T${String(h).padStart(2, "0")}:00`);
}

function series(values: Record<string, Array<number | null>>, length: number) {
  const out: Record<string, Array<number | null>> = {};
  for (const key of KEYS) out[key] = values[key] ?? Array.from({ length }, () => 0);
  return out;
}

function data(
  date: string,
  values: Record<string, Array<number | null>>,
  opts: { times?: string[]; units?: Record<string, string>; seriesLength?: number } = {},
): AirQualityData {
  const times = opts.times ?? timesFor(date);
  const length = opts.seriesLength ?? times.length;
  return {
    times,
    series: series(values, length),
    units: { ...UNITS, ...(opts.units ?? {}) },
  };
}

let failures = 0;
const results: Array<Record<string, unknown>> = [];
function check(name: string, actual: unknown, expected: unknown, extra: Record<string, unknown> = {}) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  results.push({ name, ok, actual, expected, ...extra });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
}

function aqiOf(date: string, values: Record<string, Array<number | null>>, opts = {}) {
  return computeDailyAqi(data(date, values, opts), date);
}

const D26 = "2026-03-01";
const D12 = "2026-02-28";

// --- date/standard boundaries ---
check("standard 2015-12-31 unsupported", standardForDate("2015-12-31"), "unsupported");
check("standard 2016-01-01 old", standardForDate("2016-01-01"), "HJ 633-2012");
check("standard 2026-02-28 old", standardForDate("2026-02-28"), "HJ 633-2012");
check("standard 2026-03-01 new", standardForDate("2026-03-01"), "HJ 633-2026");

// --- per-pollutant boundary arithmetic (direct independent expectation) ---
check("2026 PM2.5 35 -> 50", expectedIaqi(35, BP2026.pm2_5, LEVELS), 50);
check("2026 PM2.5 60 -> 100", expectedIaqi(60, BP2026.pm2_5, LEVELS), 100);
check("2026 PM2.5 75 -> 114", expectedIaqi(75, BP2026.pm2_5, LEVELS), 114);
check("2026 PM2.5 115 -> 150", expectedIaqi(115, BP2026.pm2_5, LEVELS), 150);
check("2026 PM2.5 501 -> cap 500", expectedIaqi(501, BP2026.pm2_5, LEVELS), 500);
check("2026 PM10 120 -> 100", expectedIaqi(120, BP2026.pm10, LEVELS), 100);
check("2026 SO2 475 -> 150", expectedIaqi(475, BP2026.sulphur_dioxide, LEVELS), 150);
check("2026 NO2 80 -> 100", expectedIaqi(80, BP2026.nitrogen_dioxide, LEVELS), 100);
check("2026 CO 2 -> 50", expectedIaqi(2, BP2026.carbon_monoxide, LEVELS), 50);
check("2026 O3 160 -> 100", expectedIaqi(160, BP2026.ozone, LEVELS_O3), 100);
check("2026 O3 800 -> 300 cap", expectedIaqi(800, BP2026.ozone, LEVELS_O3), 300);
check("2026 O3 1000 -> still cap 300", expectedIaqi(1000, BP2026.ozone, LEVELS_O3), 300);

// production helper cross-check (only helper-level, not fixture derivation)
check("calcIaqi PM2.5 75", calcIaqi(75, BP2026.pm2_5, LEVELS), 114);
check("calcIaqi CO 2", calcIaqi(2, BP2026.carbon_monoxide, LEVELS), 50);
check("calcIaqi O3 265", calcIaqi(265, BP2026.ozone, LEVELS_O3), 200);
check("roundHalfEven 34.5", roundHalfEven(34.5, 0), 34);
check("roundHalfEven 35.5", roundHalfEven(35.5, 0), 36);
check("roundHalfEven CO 2.25", roundHalfEven(2.25, 1), 2.2);
check("roundHalfEven CO 2.35", roundHalfEven(2.35, 1), 2.4);

// --- full-day cases ---
const zero = aqiOf(D26, {});
check("all zero: value 0", zero.value, 0);
check("all zero: category 优", zero.category, "优");
check("all zero: six indicators", Object.keys(zero.perPollutant).length, 6);
check("all zero: no O3-1h in 2026", "O3-1h" in zero.perPollutant, false);

const pm35 = aqiOf(D26, { pm2_5: timesFor(D26).map(() => 35) });
check("PM2.5 35: AQI 50", pm35.value, 50);
check("PM2.5 35: PM2.5 IAQI 50", pm35.perPollutant["PM2.5"].iaqi, 50);
check("PM2.5 35: no primary at 50", pm35.primaryPollutants, []);

const pm60 = aqiOf(D26, { pm2_5: timesFor(D26).map(() => 60) });
check("PM2.5 60: AQI 100", pm60.value, 100);
check("PM2.5 60: category 良", pm60.category, "良");
check("PM2.5 60: primary PM2.5", pm60.primaryPollutants, ["PM2.5"]);

const pm75 = aqiOf(D26, { pm2_5: timesFor(D26).map(() => 75) });
check("2026 PM2.5 75: IAQI 114", pm75.perPollutant["PM2.5"].iaqi, 114);
check("2026 PM2.5 75: concentration rounded 75", pm75.perPollutant["PM2.5"].concentration, 75);

const pm75old = aqiOf(D12, { pm2_5: timesFor(D12).map(() => 75) });
check("2012 PM2.5 75: IAQI 100", pm75old.perPollutant["PM2.5"].iaqi, 100);
check("2012 includes O3-1h", "O3-1h" in pm75old.perPollutant, true);

const co2 = aqiOf(D26, { carbon_monoxide: timesFor(D26).map(() => 2) });
check("CO 2 mg/m3: IAQI 50", co2.perPollutant["CO"].iaqi, 50);
check("CO 2 mg/m3: AQI 50", co2.value, 50);

const co2000 = aqiOf(D26, { carbon_monoxide: timesFor(D26).map(() => 2000) }, { units: { carbon_monoxide: "µg/m³" } });
check("CO 2000 ug/m3 -> 2 mg/m3 IAQI 50", co2000.perPollutant["CO"].iaqi, 50);
check("CO 2000 ug/m3 concentration 2", co2000.perPollutant["CO"].concentration, 2);

const coBadUnit = aqiOf(D26, { carbon_monoxide: timesFor(D26).map(() => 2) }, { units: { carbon_monoxide: "ppm" } });
check("CO unknown unit missing", coBadUnit.perPollutant["CO"].status, "missing");
check("CO unknown unit recorded", coBadUnit.quality.unitIssues.length, 1);

// O3 daily max 8h at table values
for (const [level, expected] of [[100, 50], [160, 100], [215, 150], [265, 200], [800, 300]] as const) {
  const r = aqiOf(D26, { ozone: timesFor(D26).map(() => level) });
  check(`O3 all ${level}: IAQI ${expected}`, r.perPollutant["O3"].iaqi, expected);
  check(`O3 all ${level}: 17 windows`, r.perPollutant["O3"].validWindows, 17);
  check(`O3 all ${level}: no exception note`, r.notes.some((n) => n.includes("例外")), false);
}

// 19 valid PM2.5 hours -> missing; max available <=100 -> AQI NA
const pm19 = timesFor(D26).map((_t, i) => (i < 19 ? 35 : null));
const r19 = aqiOf(D26, { pm2_5: pm19 });
check("19h PM2.5 missing", r19.perPollutant["PM2.5"].status, "missing");
check("19h PM2.5 value NA", r19.value, null);
check("19h PM2.5 missing listed", r19.missing, ["PM2.5"]);

// 20 valid hours -> valid
const pm20 = timesFor(D26).map((_t, i) => (i < 20 ? 35 : null));
check("20h PM2.5 valid", aqiOf(D26, { pm2_5: pm20 }).perPollutant["PM2.5"].status, "valid");

// missing + max IAQI exactly 100 -> NA ; 101 -> partial value
const pm19hi = timesFor(D26).map((_t, i) => (i < 19 ? 150 : null));
const no2_80 = timesFor(D26).map(() => 80);
const at100 = aqiOf(D26, { pm2_5: pm19hi, nitrogen_dioxide: no2_80 });
check("missing + max 100 -> AQI NA", at100.value, null);
check("missing + max 100 note", at100.notes.some((n) => n.includes("≤100")), true);
const no2_81 = timesFor(D26).map(() => 81);
const at101 = aqiOf(D26, { pm2_5: pm19hi, nitrogen_dioxide: no2_81 });
check("missing + max 101 -> AQI 101 partial", at101.value, 101);
check("missing + max 101 missing list", at101.missing, ["PM2.5"]);

// negative / NaN / Infinity / zero
const negative = timesFor(D26).map(() => -5);
const neg = aqiOf(D26, { pm2_5: negative });
check("negative PM2.5 missing", neg.perPollutant["PM2.5"].status, "missing");
check("negative counted", neg.quality.negativeValues, 24);
const nanSeries = timesFor(D26).map((_t, i) => (i % 2 === 0 ? Number.NaN : 35));
const nan = aqiOf(D26, { pm2_5: nanSeries });
check("NaN excluded", nan.perPollutant["PM2.5"].validHours, 12);
check("NaN counted invalid", nan.quality.invalidValues, 12);
const inf = aqiOf(D26, { pm2_5: timesFor(D26).map(() => Number.POSITIVE_INFINITY) });
check("Infinity excluded", inf.perPollutant["PM2.5"].status, "missing");
const zeroValid = aqiOf(D26, { pm2_5: timesFor(D26).map(() => 0) });
check("0 is valid", zeroValid.perPollutant["PM2.5"].validHours, 24);
check("0 IAQI 0", zeroValid.perPollutant["PM2.5"].iaqi, 0);

// duplicates / out-of-order / cross-day / invalid timestamp / length mismatch
const dupTimes = [...timesFor(D26).slice(0, 1), ...timesFor(D26)];
const dupSeries = timesFor(D26).map(() => 35);
dupSeries.unshift(60); // duplicate hour 0, first value 60
const dup = computeDailyAqi({ times: dupTimes, series: series({ pm2_5: dupSeries }, dupTimes.length), units: UNITS }, D26);
check("duplicate hour counted", dup.quality.duplicateHours, 1);
check("duplicate uses first index: mean 36", dup.perPollutant["PM2.5"].concentration, 36);

const revTimes = [...timesFor(D26)].reverse();
const rev = computeDailyAqi({ times: revTimes, series: series({ pm2_5: revTimes.map(() => 35) }, revTimes.length), units: UNITS }, D26);
check("out-of-order detected", rev.quality.outOfOrder, true);
check("out-of-order still valid", rev.perPollutant["PM2.5"].validHours, 24);

const crossTimes = [...timesFor(D26), `${D26.slice(0, 8)}02T00:00`];
const cross = computeDailyAqi({ times: crossTimes, series: series({ pm2_5: crossTimes.map((_t, i) => (i === 24 ? 500 : 35)) }, crossTimes.length), units: UNITS }, D26);
check("cross-day counted", cross.quality.crossDayValues, 1);
check("cross-day ignored", cross.perPollutant["PM2.5"].concentration, 35);

const badTimes = [...timesFor(D26).slice(0, 23), `${D26}T24:00`];
const bad = computeDailyAqi({ times: badTimes, series: series({ pm2_5: badTimes.map(() => 35) }, badTimes.length), units: UNITS }, D26);
check("invalid timestamp counted", bad.quality.invalidTimestamps, 1);
check("invalid timestamp hour missing", bad.perPollutant["PM2.5"].validHours, 23);
check("invalid timestamp: 23 valid still valid", bad.perPollutant["PM2.5"].status, "valid");

const short = computeDailyAqi({ times: timesFor(D26), series: series({ pm2_5: timesFor(D26).slice(0, 23).map(() => 35) }, 23), units: UNITS }, D26);
check("length mismatch detected", short.quality.lengthMismatch, true);

// O3 window counts: 13 valid windows, max <=160 -> missing
const o3_13 = timesFor(D26).map((_t, i) => (i < 18 ? 100 : null));
const r13 = aqiOf(D26, { ozone: o3_13 as Array<number | null> });
check("O3 13 windows missing", r13.perPollutant["O3"].status, "missing");
check("O3 13 windows count", r13.perPollutant["O3"].validWindows, 13);
// 14 valid windows -> valid
const o3_14 = timesFor(D26).map((_t, i) => (i < 19 ? 100 : null));
const r14 = aqiOf(D26, { ozone: o3_14 as Array<number | null> });
check("O3 14 windows valid", r14.perPollutant["O3"].status, "valid");
check("O3 14 windows count", r14.perPollutant["O3"].validWindows, 14);
// exception: 1 window, max > 160 -> accepted with note
const o3_exc = timesFor(D26).map((_t, i) => (i < 6 ? 200 : null));
const rexc = aqiOf(D26, { ozone: o3_exc as Array<number | null> });
check("O3 exception accepted IAQI 137", rexc.perPollutant["O3"].iaqi, 137);
check("O3 exception note", rexc.notes.some((n) => n.includes("例外")), true);
// 1 window but max <=160 -> missing
const o3_noexc = timesFor(D26).map((_t, i) => (i < 6 ? 100 : null));
check("O3 1 window <=160 missing", aqiOf(D26, { ozone: o3_noexc as Array<number | null> }).perPollutant["O3"].status, "missing");

// 2012 O3 1h table (only in old dates)
const o3one = timesFor(D12).map(() => 160);
const oldO3 = aqiOf(D12, { ozone: o3one });
check("2012 O3-1h 160 -> 50", oldO3.perPollutant["O3-1h"].iaqi, 50);
const o3one1000 = timesFor(D12).map(() => 1000);
check("2012 O3-1h 1000 -> 400", aqiOf(D12, { ozone: o3one1000 }).perPollutant["O3-1h"].iaqi, 400);
const o3one1200 = timesFor(D12).map(() => 1200);
check("2012 O3-1h 1200 -> 500", aqiOf(D12, { ozone: o3one1200 }).perPollutant["O3-1h"].iaqi, 500);

// 2012 8h > 800 -> O3-8h not used, note
const o3old900 = timesFor(D12).map(() => 900);
const old900 = aqiOf(D12, { ozone: o3old900 });
check("2012 8h >800 missing", old900.perPollutant["O3"].status, "missing");
check("2012 8h >800 note", old900.notes.some((n) => n.includes("1 小时")), true);

// primary tie
const tie = aqiOf(D26, { pm2_5: timesFor(D26).map(() => 60), pm10: timesFor(D26).map(() => 120) });
check("tie primary PM2.5+PM10", tie.primaryPollutants, ["PM2.5", "PM10"]);
check("tie value 100", tie.value, 100);

// 2026 concentration rounding half-even applied before interpolation
const half = aqiOf(D26, { pm2_5: timesFor(D26).map((_t, i) => (i % 2 === 0 ? 34 : 35)) });
check("mean 34.5 rounds to 34", half.perPollutant["PM2.5"].concentration, 34);
check("mean 34.5 IAQI 49", half.perPollutant["PM2.5"].iaqi, 49);

// unsupported date
const early = aqiOf("2015-12-31", {});
check("unsupported value null", early.value, null);
check("unsupported standard", early.standard, "unsupported");
check("unsupported missing 6", early.missing.length, 6);

// fixed output file
import { writeFileSync } from "node:fs";
writeFileSync("/tmp/diary-g7-evidence/probes/out-aqi.json", JSON.stringify({ failures, results }, null, 2));
console.log(`\nTOTAL ${results.length} checks, failures=${failures}`);
process.exitCode = failures === 0 ? 0 : 1;
