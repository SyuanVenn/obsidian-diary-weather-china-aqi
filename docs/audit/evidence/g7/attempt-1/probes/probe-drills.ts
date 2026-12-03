/**
 * G7 independent synthetic-Vault drills.
 *
 * Everything runs against the reviewed source through the repository's
 * representative Obsidian mock (SyntheticVault + stubs/obsidian). The mock is
 * NOT evidence of real Obsidian byte-level YAML/UI/device behaviour.
 *
 * Scenarios: config migration (success/failure/idempotence/unknown keys/backup),
 * old-note preservation, explicit adoption, provenance ownership, mid-flight
 * user edits, file identity/config/date/location conflicts, cancellation before/
 * during/after commit, unload during flight, archive update + conditional
 * rollback + suppression, provenance forward-version/foreign/collision guards,
 * city-cache rollback, custom property names/templates, network boundary and
 * geocoding ambiguity.
 */
import type { TFile } from "obsidian";
import DiaryWeatherPlugin from "/tmp/diary-g7-qa/src/main";
import { fillNote } from "/tmp/diary-g7-qa/src/core/noteProcessor";
import { autoUpdateWeatherNote } from "/tmp/diary-g7-qa/src/core/noteProcessor";
import {
  readProvenance,
  ownershipOf,
  isFieldProvenance,
} from "/tmp/diary-g7-qa/src/core/provenance";
import {
  previewProvenanceRollback,
  rollbackProvenanceFields,
  previewLegacyAdoption,
  adoptLegacyFields,
} from "/tmp/diary-g7-qa/src/core/provenanceActions";
import { createTaskToken } from "/tmp/diary-g7-qa/src/core/taskLifecycle";
import { renderTemplate } from "/tmp/diary-g7-qa/src/core/noteProcessor";
import { FakeClock, installWindow } from "/tmp/diary-g7-qa/test/harness/clock";
import { SyntheticVault } from "/tmp/diary-g7-qa/test/harness/syntheticVault";
import {
  TestRequests,
  testSettings,
  weatherResponse,
  airQualityResponse,
  startDateOf,
} from "/tmp/diary-g7-qa/test/harness/fixtures";
import type { TestRequestResponse } from "/tmp/diary-g7-qa/test/harness/fixtures";
import { writeFileSync, mkdirSync } from "node:fs";
const SNAP = "/tmp/diary-g7-evidence/snapshots";
mkdirSync(SNAP, { recursive: true });
function snap(name: string, value: unknown) {
  writeFileSync(`${SNAP}/${name}.json`, JSON.stringify(value, null, 2));
}

interface Check {
  scenario: string;
  name: string;
  ok: boolean;
  actual?: unknown;
  expected?: unknown;
}
const checks: Check[] = [];
function check(scenario: string, name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  checks.push({ scenario, name, ok, actual, expected });
  console.log(`${ok ? "PASS" : "FAIL"} [${scenario}] ${name}${ok ? "" : ` actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`}`);
}
const tick = () => new Promise<void>((r) => setImmediate(r));
async function flush(n = 4) {
  for (let i = 0; i < n; i++) await tick();
}
async function waitFor(pred: () => boolean, tries = 100): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (pred()) return true;
    await tick();
  }
  return pred();
}
function gate() {
  let release!: () => void;
  const p = new Promise<void>((r) => {
    release = r;
  });
  return { p, release };
}

function settingsCurrent(overrides: Record<string, unknown> = {}) {
  return testSettings({
    settingsSchemaVersion: 1,
    cityCacheVersion: 1,
    ...overrides,
  }) as any;
}

async function loadPlugin(
  data: unknown,
  vault: SyntheticVault,
  opts: { failSave?: boolean } = {},
) {
  const app = vault.createApp();
  const plugin = new DiaryWeatherPlugin(app as never, {} as never);
  const writes: any[] = [];
  let saveAttempts = 0;
  (plugin as any).loadData = async () =>
    data === null || data === undefined ? null : structuredClone(data);
  (plugin as any).saveData = async (d: unknown) => {
    saveAttempts++;
    if (opts.failSave) throw new Error("simulated disk failure");
    writes.push(structuredClone(d));
  };
  await plugin.onload();
  return { plugin, app, writes, saveAttempts: () => saveAttempts };
}

function installRequests(handler: (url: string) => Promise<TestRequestResponse>) {
  const requests = new TestRequests();
  requests.install();
  requests.handler = handler;
  return requests;
}

function standardHandler(opts: {
  weather?: { code?: number; tmax?: number; tmin?: number };
  aqi?: number;
} = {}) {
  return async (url: string): Promise<TestRequestResponse> => {
    const date = startDateOf(url);
    if (url.includes("geocoding")) return { json: { results: [] } };
    if (url.includes("air-quality")) {
      return { json: airQualityResponse(date, opts.aqi ?? 35) };
    }
    return { json: weatherResponse(date, opts.weather ?? {}) };
  };
}

const NEW = "2026-03-02";

async function scenarioMigrationSuccess() {
  const S = "S1-migration";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile(
    "日记/2026-03-02.md",
    { 日期: "2026-03-02", 地点: "上海", 心情: "平静" },
    "正文保持不变\n第二行\n",
  );
  const before = { fm: vault.frontmatter(note.path), content: vault.content(note.path) };
  const data = {
    ...testSettings(),
    settingsSchemaVersion: 0,
    cityCacheVersion: 0,
    customTop: { keep: [1, 2] },
    customStr: "保留我",
  };
  snap("s1-upgrade-before", { note: before, data });
  const { plugin, writes } = await loadPlugin(data, vault);
  snap("s1-upgrade-after", {
    note: { frontmatter: vault.frontmatter(note.path), content: vault.content(note.path) },
    saved: writes[0],
  });
  check(S, "migration wrote data.json once", writes.length, 1);
  const saved = writes[0];
  check(S, "settingsSchemaVersion -> 1", saved.settingsSchemaVersion, 1);
  check(S, "cityCacheVersion -> 1", saved.cityCacheVersion, 1);
  check(S, "unknown top object preserved", saved.customTop, { keep: [1, 2] });
  check(S, "unknown scalar preserved", saved.customStr, "保留我");
  check(S, "backup keeps original version 0", saved.cityCacheBackup.cityCacheVersion, 0);
  check(S, "backup keeps savedLocations", saved.cityCacheBackup.savedLocations, {
    上海: { name: "上海", lat: 31.22222, lon: 121.45806, timezone: "Asia/Shanghai" },
  });
  check(S, "alias points at record", Object.keys(saved.cityAliases), ["上海"]);
  const key = saved.cityAliases["上海"];
  check(S, "record provider legacy-cache", saved.cityRecords[key].provider, "legacy-cache");
  check(S, "note frontmatter untouched", vault.frontmatter(note.path), before.fm);
  check(S, "note content untouched", vault.content(note.path), before.content);
  check(S, "settings live migrated", (plugin as any).settings.settingsSchemaVersion, 1);

  // idempotence: reload the migrated data -> no second write
  const vault2 = new SyntheticVault();
  const second = await loadPlugin(saved, vault2);
  check(S, "second load does not rewrite", second.writes.length, 0);
  check(S, "second load keeps unknown keys", (second.plugin as any).settings.customTop, { keep: [1, 2] });
  return { plugin, vault, note };
}

async function scenarioMigrationFailure() {
  const S = "S2-migration-failure";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  const requests = installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" }, "x");
  const data = { ...testSettings(), settingsSchemaVersion: 0, cityCacheVersion: 0 };
  const { plugin, saveAttempts } = await loadPlugin(data, vault, { failSave: true });
  check(S, "save attempted once", saveAttempts(), 1);
  check(S, "live schema remains 0", (plugin as any).settings.settingsSchemaVersion, 0);
  check(S, "live cache remains 0", (plugin as any).settings.cityCacheVersion, 0);
  check(S, "migration failure surfaced", (plugin as any).settingsIssues.some((i: any) => String(i.message).includes("迁移失败")), true);
  const status = await (plugin as any).runFill(note, false, true);
  check(S, "fill refused while migration failed", status, "failed");
  check(S, "no field written", vault.frontmatter(note.path), { 日期: "2026-03-02", 地点: "上海" });
  check(S, "no network request", requests.calls.length, 0);
}

async function scenarioInvalidConfig() {
  const S = "S3-invalid-config";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  const requests = installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" }, "x");
  const data = { ...testSettings(), settingsSchemaVersion: 1, cityCacheVersion: 1, aqiKey: "天气" };
  const { plugin, writes, saveAttempts } = await loadPlugin(data, vault);
  check(S, "invalid config is not rewritten", saveAttempts(), 0);
  check(S, "duplicate key reported", (plugin as any).settingsIssues.some((i: any) => String(i.message).includes("重复")), true);
  const status = await (plugin as any).runFill(note, false, true);
  check(S, "fill refused", status, "failed");
  check(S, "note untouched", vault.frontmatter(note.path), { 日期: "2026-03-02", 地点: "上海" });
  check(S, "no request", requests.calls.length, 0);
}

async function scenarioFillOwnershipTemplate() {
  const S = "S4-fill-provenance";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  const requests = installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" }, "正文");
  const { plugin } = await loadPlugin(
    settingsCurrent({
      provenanceEnabled: true,
      weatherTemplate: "{{condition}}/{{tmin}}~{{tmax}}摄氏度",
      aqiTemplate: "AQI={{aqi}}|{{category}}|{{primary}}",
    }),
    vault,
  );
  const status = await (plugin as any).runFill(note, false, true);
  const fm = vault.frontmatter(note.path);
  snap("s4-fill-after", { frontmatter: fm, content: vault.content(note.path) });
  check(S, "status success", status, "success");
  check(S, "weather custom template", fm["天气"], "晴/1~10摄氏度");
  check(S, "aqi custom template", fm["AQI"], "AQI=50|优|无");
  check(S, "content untouched", vault.content(note.path), "正文");
  const read = readProvenance(fm, "diary_weather_meta");
  check(S, "namespace is plugin", read.kind, "plugin");
  const ns: any = (read as any).namespace;
  check(S, "writer", ns.writer, "diary-weather-china-aqi");
  check(S, "schemaVersion", ns.schemaVersion, 1);
  check(S, "weather record valid", isFieldProvenance(ns.weather), true);
  check(S, "aqi record valid", isFieldProvenance(ns.aqi), true);
  check(S, "weather value snapshot", ns.weather.value, "晴/1~10摄氏度");
  check(S, "aqi value snapshot", ns.aqi.value, "AQI=50|优|无");
  check(S, "weather ownership plugin", ownershipOf(ns.weather, fm["天气"], "天气").kind, "plugin");
  check(S, "aqi ownership plugin", ownershipOf(ns.aqi, fm["AQI"], "AQI").kind, "plugin");
  check(S, "no plaintext coords in namespace JSON", JSON.stringify(ns).includes("31.22222"), false);
  check(S, "no O3-1h leakage in 2026 coverage", JSON.stringify(ns.aqi.coverage).includes("O3-1h"), false);
  // network boundary
  const hosts = [...new Set(requests.calls.map((u) => new URL(u).origin))];
  check(S, "only open-meteo hosts", hosts.every((h) => h.endsWith(".open-meteo.com") || h === "https://api.open-meteo.com"), true);
  const weatherUrl = new URL(requests.weatherCalls()[0]);
  check(S, "weather fixed path", weatherUrl.pathname, "/v1/forecast");
  check(S, "weather sends date", weatherUrl.searchParams.get("start_date"), NEW);
  check(S, "weather sends timezone only as IANA", weatherUrl.searchParams.get("timezone"), "Asia/Shanghai");
  check(S, "weather does not send note text", requests.calls.some((u) => u.includes("正文")), false);
  const aqiUrl = new URL(requests.airCalls()[0]);
  check(S, "aqi fixed path", aqiUrl.pathname, "/v1/air-quality");
  check(S, "aqi hourly list", aqiUrl.searchParams.get("hourly"), "pm2_5,pm10,sulphur_dioxide,nitrogen_dioxide,carbon_monoxide,ozone");
  return { plugin, vault, note };
}

async function scenarioMidflightUserEdit() {
  const S = "S5-useredit";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  const g = gate();
  const requests = installRequests(async (url) => {
    const date = startDateOf(url);
    await g.p;
    if (url.includes("air-quality")) return { json: airQualityResponse(date, 35) };
    return { json: weatherResponse(date, { code: 0 }) };
  });
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海", 天气: "旧天气" });
  const { plugin } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
  const pending = (plugin as any).runFill(note, true, true);
  await waitFor(() => requests.calls.length >= 1);
  const beforeMidflight = vault.frontmatter(note.path);
  vault.setFrontmatter(note.path, { 日期: "2026-03-02", 地点: "上海", 天气: "用户请求期间手改" });
  g.release();
  const status = await pending;
  const fm = vault.frontmatter(note.path);
  snap("s5-useredit-midflight", {
    before: beforeMidflight,
    afterUserEditAndResponse: fm,
    status,
  });
  check(S, "force does not overwrite mid-flight user edit", fm["天气"], "用户请求期间手改");
  check(S, "partial result reported", status, "partial");
  check(S, "AQI still written independently", typeof fm["AQI"], "string");
  const ns: any = (readProvenance(fm, "diary_weather_meta") as any).namespace;
  check(S, "no weather provenance for user value", ns.weather, undefined);
  check(S, "aqi provenance written", isFieldProvenance(ns.aqi), true);
}

async function scenarioIdentities() {
  const S = "S6-identity";
  // delete during request
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    vault.deleteFile(note.path);
    g.release();
    check(S, "deleted file -> conflict", await pending, "conflict");
  }
  // rename during request
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    vault.renameFile(note.path, "日记/2026-03-02-renamed.md");
    g.release();
    check(S, "renamed file -> conflict", await pending, "conflict");
    check(S, "renamed file not written", vault.frontmatter("日记/2026-03-02-renamed.md"), { 日期: "2026-03-02", 地点: "上海" });
  }
  // date changed during request
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    vault.setFrontmatter(note.path, { 日期: "2026-03-03", 地点: "上海" });
    g.release();
    check(S, "date change -> conflict", await pending, "conflict");
    check(S, "date change preserves user value", vault.frontmatter(note.path)["日期"], "2026-03-03");
    check(S, "weather not written", vault.frontmatter(note.path)["天气"], undefined);
  }
  // location changed during request
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    vault.setFrontmatter(note.path, { 日期: "2026-03-02", 地点: "北京" });
    g.release();
    check(S, "location change -> conflict", await pending, "conflict");
    check(S, "location change preserved", vault.frontmatter(note.path)["地点"], "北京");
  }
  // config version change during request
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    await (plugin as any).saveSettings();
    g.release();
    check(S, "config change -> conflict", await pending, "conflict");
    check(S, "config change no write", vault.frontmatter(note.path)["天气"], undefined);
  }
  // provenance namespace changed during request (sync-like)
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", {
      日期: "2026-03-02",
      地点: "上海",
      diary_weather_meta: { schemaVersion: 1, writer: "diary-weather-china-aqi", syncMarker: 1 },
    });
    const { plugin } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    vault.setFrontmatter(note.path, {
      日期: "2026-03-02",
      地点: "上海",
      diary_weather_meta: { schemaVersion: 1, writer: "diary-weather-china-aqi", syncMarker: 2 },
    });
    g.release();
    check(S, "namespace sync change -> conflict", await pending, "conflict");
    check(S, "namespace sync change preserved", (vault.frontmatter(note.path)["diary_weather_meta"] as any).syncMarker, 2);
  }
}

async function scenarioCancellation() {
  const S = "S7-cancel";
  // before: detached token already cancelled
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const requests = installRequests(standardHandler());
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" }, "body");
    const { plugin, app } = await loadPlugin(settingsCurrent(), vault);
    const token = createTaskToken("fill");
    token.cancel("user-cancelled");
    const result = await fillNote(
      {
        app,
        settings: (plugin as any).settings,
        cacheLocation: async () => null,
        getSettingsVersion: () => (plugin as any).getSettingsVersion(),
        token,
      },
      note,
      false,
    );
    check(S, "cancel before -> cancelled", result.status, "cancelled");
    check(S, "cancel before -> no request", requests.calls.length, 0);
    check(S, "cancel before -> no write", vault.frontmatter(note.path), { 日期: "2026-03-02", 地点: "上海" });
  }
  // during: cancel while weather request pending
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    const cancelled = (plugin as any).cancelActiveTasks("user-cancelled");
    check(S, "cancel during reports active task", cancelled >= 1, true);
    g.release();
    check(S, "cancel during -> cancelled", await pending, "cancelled");
    check(S, "cancel during -> no write", vault.frontmatter(note.path)["天气"], undefined);
  }
  // after: cancel after a completed commit cannot undo it
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    installRequests(standardHandler());
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    check(S, "fill completes", await (plugin as any).runFill(note, false, true), "success");
    const written = vault.frontmatter(note.path)["天气"];
    check(S, "cancel after commit finds no active task", (plugin as any).cancelActiveTasks("user-cancelled"), 0);
    check(S, "completed write retained", vault.frontmatter(note.path)["天气"], written);
  }
  // unload while request pending
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const g = gate();
    const requests = installRequests(async (url) => {
      await g.p;
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent(), vault);
    const pending = (plugin as any).runFill(note, false, true);
    await waitFor(() => requests.calls.length >= 1);
    plugin.onunload();
    g.release();
    check(S, "unload during -> cancelled", await pending, "cancelled");
    check(S, "unload during -> no write", vault.frontmatter(note.path)["天气"], undefined);
    check(S, "unload detaches listeners", vault.listenerCount("create"), 0);
  }
}

async function scenarioArchiveRollback() {
  const S = "S8-archive-rollback";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  const requests = installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
  const { plugin, app } = await loadPlugin(
    settingsCurrent({ provenanceEnabled: true, autoUpdateWeatherArchive: true }),
    vault,
  );
  check(S, "initial fill", await (plugin as any).runFill(note, false, true), "success");
  const oldWeather = vault.frontmatter(note.path)["天气"];
  snap("s8-01-forecast", { frontmatter: vault.frontmatter(note.path) });
  const initialNs: any = (readProvenance(vault.frontmatter(note.path), "diary_weather_meta") as any).namespace;
  check(S, "initial state provisional", initialNs.weather.state, "provisional");
  check(S, "initial endpoint forecast", initialNs.weather.source.endpoint, "forecast");

  // 10 days later: archive update
  clock.advance(10 * 86_400_000);
  requests.handler = standardHandler({ weather: { code: 61, tmax: 5, tmin: -2 }, aqi: 80 });
  const deps = {
    app,
    settings: (plugin as any).settings,
    cacheLocation: async () => null,
    getSettingsVersion: () => (plugin as any).getSettingsVersion(),
  };
  const updated = await autoUpdateWeatherNote(deps, note);
  const fm1 = vault.frontmatter(note.path);
  const ns1: any = (readProvenance(fm1, "diary_weather_meta") as any).namespace;
  snap("s8-02-archive-updated", { frontmatter: fm1, status: updated.status });
  check(S, "archive update applied", updated.status, "updated");
  check(S, "weather value changed", fm1["天气"] !== oldWeather, true);
  check(S, "state historical-model", ns1.weather.state, "historical-model");
  check(S, "endpoint archive", ns1.weather.source.endpoint, "archive");
  check(S, "previous keeps old value", ns1.weather.previous.value, oldWeather);
  check(S, "previous endpoint forecast", ns1.weather.previous.source.endpoint, "forecast");
  check(S, "previous has no nested previous", ns1.weather.previous.previous, undefined);

  // conditional rollback while current value still matches
  const preview = previewProvenanceRollback(deps as any, note);
  check(S, "rollback preview ready", preview.status, "ready");
  const applied = await rollbackProvenanceFields(deps as any, note, (preview as any).preview, { weather: true });
  const fm2 = vault.frontmatter(note.path);
  const ns2: any = (readProvenance(fm2, "diary_weather_meta") as any).namespace;
  snap("s8-03-rolled-back", { frontmatter: fm2, status: applied.status });
  check(S, "rollback applied", applied.status, "applied");
  check(S, "previous value restored", fm2["天气"], oldWeather);
  check(S, "rollback suppression recorded", typeof ns2.weather.rollbackSuppressedAt, "string");
  check(S, "no previous after rollback", ns2.weather.previous, undefined);

  const again = await autoUpdateWeatherNote(deps, note);
  check(S, "auto update suppressed after rollback", again.status, "skipped");
  check(S, "suppression reason", again.reason, "回滚后已抑制自动更新");

  // user edit after rollback: rollback must refuse, auto update must skip
  vault.setFrontmatter(note.path, { ...vault.frontmatter(note.path), 天气: "用户手改", });
  const afterEditPreview = previewProvenanceRollback(deps as any, note);
  check(S, "rollback preview after user edit is not ready", afterEditPreview.status !== "ready", true);
  const afterEditAuto = await autoUpdateWeatherNote(deps, note);
  snap("s8-04-user-edited", { frontmatter: vault.frontmatter(note.path), autoStatus: afterEditAuto.status, previewStatus: afterEditPreview.status });
  check(S, "auto update skips user-edited value", afterEditAuto.status, "skipped");
  check(S, "user value preserved", vault.frontmatter(note.path)["天气"], "用户手改");
}

async function scenarioProvenanceGuards() {
  const S = "S9-guards";
  // newer schema refuses overwrite
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const requests = installRequests(standardHandler());
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", {
      日期: "2026-03-02",
      地点: "上海",
      diary_weather_meta: { schemaVersion: 2, writer: "diary-weather-china-aqi", future: "keep" },
    });
    const { plugin } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
    check(S, "newer namespace -> conflict", await (plugin as any).runFill(note, false, true), "conflict");
    check(S, "newer namespace untouched", vault.frontmatter(note.path)["diary_weather_meta"], { schemaVersion: 2, writer: "diary-weather-china-aqi", future: "keep" });
    check(S, "newer namespace no weather write", vault.frontmatter(note.path)["天气"], undefined);
    check(S, "no request on provenance refusal", requests.calls.length, 0);
  }
  // foreign writer refuses
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    installRequests(standardHandler());
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", {
      日期: "2026-03-02",
      地点: "上海",
      diary_weather_meta: { schemaVersion: 1, writer: "someone-else", weather: {} },
    });
    const { plugin } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
    check(S, "foreign writer -> conflict", await (plugin as any).runFill(note, false, true), "conflict");
    check(S, "foreign namespace untouched", (vault.frontmatter(note.path)["diary_weather_meta"] as any).writer, "someone-else");
  }
  // unknown keys preserved across a forced refresh
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const requests = installRequests(standardHandler());
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
    await (plugin as any).runFill(note, false, true);
    const fm0 = vault.frontmatter(note.path);
    const ns0: any = structuredClone((readProvenance(fm0, "diary_weather_meta") as any).namespace);
    ns0.customTop = { keep: true };
    ns0.weather.customSub = "keep-sub";
    vault.setFrontmatter(note.path, { ...fm0, diary_weather_meta: ns0 });
    requests.handler = standardHandler({ weather: { code: 61, tmax: 5, tmin: -2 } });
    const status = await (plugin as any).runFill(note, true, true);
    const ns1: any = (readProvenance(vault.frontmatter(note.path), "diary_weather_meta") as any).namespace;
    check(S, "force refresh success", status, "success");
    check(S, "unknown namespace key preserved", ns1.customTop, { keep: true });
    check(S, "unknown field subkey preserved", ns1.weather.customSub, "keep-sub");
    check(S, "weather value refreshed", vault.frontmatter(note.path)["天气"], "小雨（-2~5℃）");
  }
  // explicit legacy adoption (simulated user authorization)
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    installRequests(standardHandler());
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", {
      日期: "2026-03-02",
      地点: "上海",
      天气: "晴（1~10℃）",
      AQI: "50（优）",
    });
    const { plugin, app } = await loadPlugin(settingsCurrent({ provenanceEnabled: true }), vault);
    const deps = {
      app,
      settings: (plugin as any).settings,
      cacheLocation: async () => null,
      getSettingsVersion: () => (plugin as any).getSettingsVersion(),
    };
    const preview = await previewLegacyAdoption(deps as any, note);
    check(S, "adoption preview ready", preview.status, "ready");
    const before = vault.frontmatter(note.path);
    snap("s9-adoption-before", { frontmatter: before });
    const adopted = await adoptLegacyFields(deps as any, note, (preview as any).preview, { weather: true, aqi: true });
    const fm = vault.frontmatter(note.path);
    snap("s9-adoption-after", { frontmatter: fm, status: adopted.status });
    const ns: any = (readProvenance(fm, "diary_weather_meta") as any).namespace;
    check(S, "adoption applied", adopted.status, "adopted");
    check(S, "adoption changes no field values", [fm["天气"], fm["AQI"]], [before["天气"], before["AQI"]]);
    check(S, "adoption origin", ns.weather.provenanceOrigin, "adopted-match");
    check(S, "adoption match value", ns.weather.matchedAgainst.value, "晴（1~10℃）");
    check(S, "adoption trusted ownership", ownershipOf(ns.weather, fm["天气"], "天气").kind, "plugin");
  }
}

async function scenarioCityRollback() {
  const S = "S10-city-rollback";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" }, "body");
  const data = { ...testSettings(), settingsSchemaVersion: 0, cityCacheVersion: 0 };
  snap("s10-config-before", data);
  const { plugin, writes } = await loadPlugin(data, vault);
  check(S, "migration wrote once", writes.length, 1);
  check(S, "note untouched before rollback", vault.frontmatter(note.path), { 日期: "2026-03-02", 地点: "上海" });
  const ok = await (plugin as any).rollbackCityCacheMigration();
  const last = writes[writes.length - 1];
  snap("s10-config-after-rollback", last);
  check(S, "rollback returns true", ok, true);
  check(S, "rolled back version 0", last.cityCacheVersion, 0);
  check(S, "rolled back aliases empty", last.cityAliases, {});
  check(S, "rolled back records empty", last.cityRecords, {});
  check(S, "rolled back backup null", last.cityCacheBackup, null);
  check(S, "rolled back savedLocations kept", last.savedLocations, {
    上海: { name: "上海", lat: 31.22222, lon: 121.45806, timezone: "Asia/Shanghai" },
  });
  check(S, "note untouched after rollback", vault.frontmatter(note.path), { 日期: "2026-03-02", 地点: "上海" });
  check(S, "second rollback is a no-op", await (plugin as any).rollbackCityCacheMigration(), false);
}

async function scenarioCustomKeys() {
  const S = "S11-custom-keys";
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期2: "2026-03-02", 地点2: "上海" }, "body");
  const { plugin } = await loadPlugin(
    settingsCurrent({
      dateKey: "日期2",
      locationKey: "地点2",
      weatherKey: "天气2",
      aqiKey: "AQI2",
      provenanceKey: "元数据2",
      provenanceEnabled: true,
    }),
    vault,
  );
  const status = await (plugin as any).runFill(note, false, true);
  const fm = vault.frontmatter(note.path);
  check(S, "custom-key fill success", status, "success");
  check(S, "custom weather key", typeof fm["天气2"], "string");
  check(S, "custom aqi key", typeof fm["AQI2"], "string");
  check(S, "custom provenance key", readProvenance(fm, "元数据2").kind, "plugin");
  check(S, "does not write default keys", [fm["天气"], fm["AQI"], fm["diary_weather_meta"]], [undefined, undefined, undefined]);
}

async function scenarioDowngrade() {
  const S = "S12-downgrade";
  // future settings refused, not silently downgraded
  const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
  installWindow(clock);
  installRequests(standardHandler());
  const vault = new SyntheticVault();
  const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
  const { plugin, saveAttempts } = await loadPlugin(
    { ...testSettings(), settingsSchemaVersion: 2, cityCacheVersion: 1 },
    vault,
  );
  check(S, "future settings not saved", saveAttempts(), 0);
  check(S, "future settings issue", (plugin as any).settingsIssues.some((i: any) => String(i.message).includes("更新版本")), true);
  check(S, "future settings fill refused", await (plugin as any).runFill(note, false, true), "failed");
  check(S, "future settings note untouched", vault.frontmatter(note.path), { 日期: "2026-03-02", 地点: "上海" });
}

async function scenarioGeocodingAmbiguity() {
  const S = "S13-geocode";
  // zero candidates -> skip, no weather/AQI, no cache write
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const requests = installRequests(async () => ({ json: { results: [] } }));
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "未知城" });
    const { plugin, writes } = await loadPlugin(settingsCurrent(), vault);
    const status = await (plugin as any).runFill(note, false, true);
    check(S, "zero candidates -> skipped", status, "skipped");
    check(S, "only geocoding requested", [requests.geoCalls().length, requests.weatherCalls().length, requests.airCalls().length], [1, 0, 0]);
    check(S, "geocoding sends name", new URL(requests.calls[0]).searchParams.get("name"), "未知城");
    check(S, "no cache write on ambiguity", writes.length, 0);
    check(S, "note untouched", vault.frontmatter(note.path), { 日期: "2026-03-02", 地点: "未知城" });
  }
  // two candidates -> skipped, no auto-pick
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const requests = installRequests(async () => ({
      json: {
        results: [
          { id: 1, name: "同名", latitude: 30, longitude: 120, timezone: "Asia/Shanghai" },
          { id: 2, name: "同名", latitude: 40, longitude: 110, timezone: "Asia/Shanghai" },
        ],
      },
    }));
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "同名" });
    const { plugin, writes } = await loadPlugin(settingsCurrent(), vault);
    const status = await (plugin as any).runFill(note, false, true);
    check(S, "two candidates -> skipped", status, "skipped");
    check(S, "no weather after ambiguity", requests.weatherCalls().length, 0);
    check(S, "no auto cache on ambiguity", writes.length, 0);
  }
  // one candidate -> cached with provider identity, then write
  {
    const clock = new FakeClock(Date.UTC(2026, 2, 2, 4, 0, 0));
    installWindow(clock);
    const requests = installRequests(async (url) => {
      if (url.includes("geocoding")) {
        return {
          json: {
            results: [
              { id: 1796236, name: "上海", latitude: 31.22222, longitude: 121.45806, timezone: "Asia/Shanghai", admin1: "上海市", country: "中国" },
            ],
          },
        };
      }
      const date = startDateOf(url);
      return url.includes("air-quality") ? { json: airQualityResponse(date) } : { json: weatherResponse(date) };
    });
    const vault = new SyntheticVault();
    const note = vault.createFile("日记/2026-03-02.md", { 日期: "2026-03-02", 地点: "上海" });
    const { plugin, writes } = await loadPlugin(settingsCurrent({ savedLocations: {}, cityAliases: {} }), vault);
    const status = await (plugin as any).runFill(note, false, true);
    check(S, "one candidate write success", status, "success");
    check(S, "cache write recorded", writes.length, 1);
    const saved = writes[writes.length - 1];
    const key = saved.cityAliases["上海"];
    check(S, "cached provider id", saved.cityRecords[key].providerId, 1796236);
    check(S, "cached provider", saved.cityRecords[key].provider, "open-meteo-geocoding");
  }
}

function scenarioTemplates() {
  const S = "S14-template";
  check(S, "placeholder spacing", renderTemplate("{{ condition }}", { condition: "晴" }), "晴");
  check(S, "unknown placeholder kept", renderTemplate("{{unknown}}", {}), "{{unknown}}");
  check(S, "chinese literal", renderTemplate("天气：{{condition}}", { condition: "多云" }), "天气：多云");
  check(S, "number values", renderTemplate("{{tmin}}~{{tmax}}", { tmin: -2, tmax: 5 }), "-2~5");
  check(S, "braces in value not re-expanded", renderTemplate("{{x}}", { x: "{{y}}" }), "{{y}}");
}

async function main() {
  const out: Record<string, unknown> = {};
  await scenarioMigrationSuccess();
  await scenarioMigrationFailure();
  await scenarioInvalidConfig();
  const fill = await scenarioFillOwnershipTemplate();
  out.fillSample = { frontmatter: fill.vault.frontmatter(fill.note.path), content: fill.vault.content(fill.note.path) };
  await scenarioMidflightUserEdit();
  await scenarioIdentities();
  await scenarioCancellation();
  await scenarioArchiveRollback();
  await scenarioProvenanceGuards();
  await scenarioCityRollback();
  await scenarioCustomKeys();
  await scenarioDowngrade();
  await scenarioGeocodingAmbiguity();
  scenarioTemplates();

  const failures = checks.filter((c) => !c.ok);
  writeFileSync(
    "/tmp/diary-g7-evidence/probes/out-drills.json",
    JSON.stringify({ totals: { checks: checks.length, failures: failures.length }, failures, checks }, null, 2),
  );
  console.log(`\nTOTAL ${checks.length} checks, failures=${failures.length}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error("PROBE CRASH", error);
  writeFileSync(
    "/tmp/diary-g7-evidence/probes/out-drills-crash.json",
    JSON.stringify({ error: String(error && (error as Error).stack || error), checks }, null, 2),
  );
  process.exitCode = 2;
});
