/** G7 independent adversarial probes: timeout, bounded/cyclic snapshots, value types. */
import DiaryWeatherPlugin from "/tmp/diary-g7-qa/src/main";
import { FakeClock, installWindow } from "/tmp/diary-g7-qa/test/harness/clock";
import { SyntheticVault } from "/tmp/diary-g7-qa/test/harness/syntheticVault";
import {
  TestRequests, testSettings, weatherResponse, airQualityResponse, startDateOf,
} from "/tmp/diary-g7-qa/test/harness/fixtures";
import type { TestRequestResponse } from "/tmp/diary-g7-qa/test/harness/fixtures";
import { createBoundedValueSnapshot } from "/tmp/diary-g7-qa/src/core/boundedSnapshot";
import { writeFileSync } from "node:fs";

const checks: any[] = [];
function check(s: string, n: string, a: unknown, e: unknown) {
  const ok = JSON.stringify(a) === JSON.stringify(e);
  checks.push({ scenario: s, name: n, ok, actual: a, expected: e });
  console.log(`${ok ? "PASS" : "FAIL"} [${s}] ${n}${ok ? "" : ` actual=${JSON.stringify(a)} expected=${JSON.stringify(e)}`}`);
}
const tick = () => new Promise<void>((r) => setImmediate(r));
async function waitFor(p: () => boolean, tries = 100) {
  for (let i = 0; i < tries; i++) { if (p()) return true; await tick(); }
  return p();
}
function settingsCurrent(o: any = {}) { return testSettings({ settingsSchemaVersion: 1, cityCacheVersion: 1, ...o }) as any; }
async function loadPlugin(data: unknown, vault: SyntheticVault) {
  const app = vault.createApp();
  const plugin = new DiaryWeatherPlugin(app as never, {} as never);
  (plugin as any).loadData = async () => structuredClone(data);
  (plugin as any).saveData = async () => {};
  await plugin.onload();
  return { plugin, app };
}
function install(fn: (u: string) => Promise<TestRequestResponse>) {
  const r = new TestRequests(); r.install(); r.handler = fn; return r;
}

async function timeoutScenario() {
  const S = "A1-timeout";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  let weatherStarted = false;
  const requests = install(async (url) => {
    if (url.includes("air-quality")) {
      const date = startDateOf(url);
      return { json: airQualityResponse(date, 35) };
    }
    weatherStarted = true;
    return new Promise<TestRequestResponse>(() => {
      /* never settles: simulates a hung transport */
    });
  });
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
  const { plugin } = await loadPlugin(settingsCurrent(), vault);
  const pending = (plugin as any).runFill(note, false, true);
  await waitFor(() => weatherStarted);
  clock.advance(15_001);
  const status = await pending;
  const fm = vault.frontmatter(note.path);
  check(S, "hung weather times out but AQI still writes", status, "partial");
  check(S, "weather not written on timeout", fm["天气"], undefined);
  check(S, "AQI written independently", typeof fm["AQI"], "string");
  check(S, "no NaN/0 weather placeholder", JSON.stringify(fm).includes("NaN"), false);
}

async function boundedSnapshotScenario() {
  const S = "A2-bounded";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  const requests = install(async (url) => {
    const date = startDateOf(url);
    return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
  });
  // depth 1000 > 64: safe conflict, no request, no crash
  {
    const vault = new SyntheticVault();
    let deep: any = { end: 1 };
    for (let i = 0; i < 1000; i++) deep = { next: deep };
    const note = vault.createFile("日记/2026-03-02.md", {
      日期: "2026-03-02",
      地点: "上海",
      diary_weather_meta: { schemaVersion: 1, writer: "diary-weather-china-aqi", deep },
    });
    const { plugin } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
    const status = await (plugin as any).runFill(note, false, true);
    check(S, "deep namespace -> conflict (no crash)", status, "conflict");
    check(S, "deep namespace untouched", (vault.frontmatter(note.path)["diary_weather_meta"] as any).deep !== undefined, true);
    check(S, "deep namespace no request", requests.calls.length, 0);
  }
  // cycle -> safe failure
  {
    const vault = new SyntheticVault();
    const cyc: any = { schemaVersion: 1, writer: "diary-weather-china-aqi" };
    cyc.self = cyc;
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海", diary_weather_meta: cyc });
    const { plugin } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
    const status = await (plugin as any).runFill(note, false, true);
    check(S, "cyclic namespace -> conflict", status, "conflict");
  }
  // direct helper limits
  const deep2: any = { x: 1 };
  let v: any = deep2;
  for (let i = 0; i < 100; i++) { v.child = { child: {} }; v = v.child.child; }
  const snap = createBoundedValueSnapshot((() => { let o: any = { e: 1 }; for (let i = 0; i < 100; i++) o = { n: o }; return o; })());
  check(S, "bounded helper rejects depth 100", snap.ok, false);
}

async function valueTypeScenario() {
  const S = "A3-value-types";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  const requests = install(async (url) => {
    const date = startDateOf(url);
    return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
  });
  const vault = new SyntheticVault();
  const complex = { nested: [1, 2, { a: true }] };
  const note = vault.createFile("日记/2026-03-02.md", {
    日期: "2026-03-02", 地点: "上海", 天气: complex, AQI: false, 心情: 0,
  });
  const { plugin } = await loadPlugin(settingsCurrent(), vault);
  const status = await (plugin as any).runFill(note, false, true);
  const fm = vault.frontmatter(note.path);
  check(S, "complex/false values -> unchanged", status, "unchanged");
  check(S, "complex object preserved", fm["天气"], complex);
  check(S, "false preserved", fm["AQI"], false);
  check(S, "0 preserved", fm["心情"], 0);
  check(S, "no network when nothing fetchable", requests.calls.length, 0);
  // force still must not coerce complex values
  const forced = await (plugin as any).runFill(note, true, true);
  check(S, "force does not coerce complex values", vault.frontmatter(note.path)["天气"], complex);
  check(S, "force does not overwrite false", vault.frontmatter(note.path)["AQI"], false);
  check(S, "force status unchanged", forced, "unchanged");
}

async function main() {
  await timeoutScenario();
  await boundedSnapshotScenario();
  await valueTypeScenario();
  const failures = checks.filter((c) => !c.ok);
  writeFileSync("/tmp/diary-g7-evidence/probes/out-adversarial.json", JSON.stringify({ totals: { checks: checks.length, failures: failures.length }, failures, checks }, null, 2));
  console.log(`\nTOTAL ${checks.length} checks, failures=${failures.length}`);
  process.exitCode = failures.length ? 1 : 0;
}
main().catch((e) => { console.error("CRASH", e); process.exitCode = 2; });
