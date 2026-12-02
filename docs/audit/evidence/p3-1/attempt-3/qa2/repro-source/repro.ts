import { fetchAirQuality, fetchWeather } from "/tmp/diary-p31-qa2.PVSztd/src/api/openMeteo";
import { fillNote } from "/tmp/diary-p31-qa2.PVSztd/src/core/noteProcessor";
import type { FillDeps } from "/tmp/diary-p31-qa2.PVSztd/src/core/noteProcessor";
import { FakeClock, installWindow } from "/tmp/diary-p31-qa2.PVSztd/test/harness/clock";
import { TestRequests, testSettings } from "/tmp/diary-p31-qa2.PVSztd/test/harness/fixtures";
import { SyntheticVault } from "/tmp/diary-p31-qa2.PVSztd/test/harness/syntheticVault";

const NOW = Date.UTC(2026, 11, 2, 4); // 2026-12-02 12:00 CST
const out: string[] = [];
function log(line: string) { out.push(line); console.log(line); }

function install(now = NOW) {
  const clock = new FakeClock(now);
  installWindow(clock);
  const requests = new TestRequests();
  requests.install();
  return requests;
}

function weather(date: string, offset: number, timezone: string) {
  return {
    latitude: 0, longitude: 0, timezone, utc_offset_seconds: offset,
    daily_units: { time: "iso8601", weather_code: "wmo code", temperature_2m_max: "°C", temperature_2m_min: "°C" },
    daily: { time: [date], weather_code: [1], temperature_2m_max: [12], temperature_2m_min: [4] },
  };
}
function air(date: string, offset: number, timezone: string) {
  const times = Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, "0")}:00`);
  return {
    latitude: 0, longitude: 0, timezone, utc_offset_seconds: offset,
    hourly_units: { time: "iso8601", pm2_5: "μg/m³" },
    hourly: { time: times, pm2_5: times.map(() => 10) },
  };
}
function nextHandler(requests: TestRequests, date: string, offset: number, tz: string) {
  requests.handler = async (url: string) => ({
    json: url.includes("air-quality") ? air(date, offset, tz) : weather(date, offset, tz),
  });
}

async function expectAccept(label: string, loc: {name:string;lat:number;lon:number;timezone:string}, date: string, offset: number, airToo: boolean) {
  const requests = install();
  nextHandler(requests, date, offset, loc.timezone);
  try {
    const w = await fetchWeather(loc, date);
    let a = "";
    if (airToo) {
      const aq = await fetchAirQuality(loc, date);
      a = ` aqi pm2_5[0]=${aq.series.pm2_5?.[0]}`;
    }
    log(`EXPECT-ACCEPT ${label} ${date}: OK tmax=${w.tmax}${a} calls=${requests.calls.length}`);
  } catch (e) {
    log(`EXPECT-ACCEPT ${label} ${date}: FAIL ${(e as Error).name}:${(e as Error).message} calls=${requests.calls.length}`);
  }
}
async function expectReject(label: string, loc: {name:string;lat:number;lon:number;timezone:string}, date: string, wantKind: string, wantCalls = 0) {
  const requests = install();
  nextHandler(requests, date, 0, loc.timezone);
  try {
    await fetchWeather(loc, date);
    log(`EXPECT-REJECT ${label} ${date}: FAIL accepted (calls=${requests.calls.length})`);
  } catch (e) {
    const err = e as { kind?: string; message?: string };
    const ok = err.kind === wantKind && requests.calls.length === wantCalls;
    log(`EXPECT-REJECT ${label} ${date}: ${ok ? "OK" : "FAIL"} kind=${err.kind} calls=${requests.calls.length} msg=${err.message}`);
  }
}

const santiago = { name: "Santiago", lat: -33.45, lon: -70.67, timezone: "America/Santiago" };
const havana = { name: "Havana", lat: 23.11, lon: -82.37, timezone: "America/Havana" };
const apia = { name: "Apia", lat: -13.83, lon: -171.77, timezone: "Pacific/Apia" };

async function main() {
  log(`NOW=${new Date(NOW).toISOString()}`);
  await expectAccept("Santiago spring-forward-eve", santiago, "2026-09-05", -14400, true);
  await expectAccept("Havana spring-forward-eve", havana, "2026-03-07", -18000, true);
  await expectAccept("Apia skipped-date-eve (weather only; AQI min is 2013)", apia, "2011-12-29", -36000, false);
  await expectReject("Havana 25h fall-back", havana, "2026-11-01", "unsupported-local-time");
  await expectReject("Santiago 25h fall-back", santiago, "2026-04-04", "unsupported-local-time");
  await expectReject("Apia skipped date", apia, "2011-12-30", "unsupported-local-time");
  // Adjacent normal dates
  await expectAccept("Havana normal after fall-back", havana, "2026-11-02", -18000, true);
  await expectAccept("Havana normal before fall-back", havana, "2026-10-31", -14400, true);
  await expectAccept("Santiago normal after fall-back", santiago, "2026-04-05", -14400, true);
  await expectAccept("Santiago normal before fall-back", santiago, "2026-04-03", -10800, true);
  await expectAccept("Apia day after skipped date", apia, "2011-12-31", 50400, false);
  await expectAccept("Havana normal before spring-forward", havana, "2026-03-06", -18000, true);
  await expectReject("Havana 23h spring-forward day", havana, "2026-03-08", "unsupported-local-time");
  await expectReject("Santiago 23h spring-forward day", santiago, "2026-09-06", "unsupported-local-time");

  // Precheck scenarios
  function setup(pre: Record<string, unknown>, path: string, settings: Record<string, unknown> = {}) {
    const requests = install();
    const vault = new SyntheticVault();
    const file = vault.createFile(path, pre);
    const s = testSettings(settings);
    const deps: FillDeps = {
      app: vault.createApp(file), settings: s,
      cacheLocation: async (_name, location) => location,
      getSettingsVersion: () => 1,
    };
    requests.handler = async () => { throw new Error("unexpected request"); };
    return { requests, vault, file, deps };
  }
  async function precheck(label: string, date: string, setupArg: () => { requests: TestRequests; vault: SyntheticVault; file: any; deps: FillDeps }, force = false) {
    const h = setupArg();
    try {
      const r = await fillNote(h.deps, h.file, force);
      log(`PRECHECK ${label} ${date}: status=${r.status} updated=[${r.updated.join(",")}] notices=[${r.notices.join(" | ")}] calls=${h.requests.calls.length} fm=${JSON.stringify(h.vault.frontmatter(h.file.path))}`);
    } catch (e) {
      log(`PRECHECK ${label} ${date}: THREW ${(e as Error).message} calls=${h.requests.calls.length}`);
    }
  }
  // Far future, unknown uncached city
  await precheck("far-future-unknown-city", "2027-06-01", () => setup({ 日期: "2027-06-01", 地点: "未知城市" }, "2027-06-01.md"));
  // Pre-1940, unknown uncached city
  await precheck("pre-1940-unknown-city", "1939-12-31", () => setup({ 日期: "1939-12-31", 地点: "未知城市" }, "1939-12-31.md"));
  // Blank location + default city
  await precheck("far-future-default-city", "2027-06-01", () => setup({ 日期: "2027-06-01" }, "2027-06-01.md", { defaultCity: "上海" }));
  // Already-filled note, default mode
  await precheck("far-future-already-filled-default-mode", "2027-06-01", () => setup({ 日期: "2027-06-01", 地点: "上海", 天气: "旧天气", AQI: "旧AQI" }, "2027-06-01.md"));
  // Already-filled note, force mode
  await precheck("far-future-already-filled-force", "2027-06-01", () => setup({ 日期: "2027-06-01", 地点: "上海", 天气: "旧天气", AQI: "旧AQI" }, "2027-06-01.md"), true);
  // Boundary dates near the gateway window (now = 2026-12-02 UTC)
  await precheck("gateway-last-day(2026-12-17)-filled", "2026-12-17", () => setup({ 日期: "2026-12-17", 地点: "上海", 天气: "旧天气", AQI: "旧AQI" }, "2026-12-17.md"));
  await precheck("gateway-first-out(2026-12-18)-filled", "2026-12-18", () => setup({ 日期: "2026-12-18", 地点: "上海", 天气: "旧天气", AQI: "旧AQI" }, "2026-12-18.md"));
  await precheck("archive-first-day(1940-01-01)-filled", "1940-01-01", () => setup({ 日期: "1940-01-01", 地点: "上海", 天气: "旧天气", AQI: "旧AQI" }, "1940-01-01.md"));
  await precheck("archive-last-out(1939-12-31)-filled", "1939-12-31", () => setup({ 日期: "1939-12-31", 地点: "上海", 天气: "旧天气", AQI: "旧AQI" }, "1939-12-31.md"));

  await import("node:fs/promises").then((fs) => fs.writeFile("/tmp/diary-p31-qa2-evidence/reproduction.txt", out.join("\n") + "\n"));
}
main().catch((e) => { console.error(e); process.exit(1); });
