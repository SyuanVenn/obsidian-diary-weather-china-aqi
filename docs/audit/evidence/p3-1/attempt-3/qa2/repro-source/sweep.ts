import { fetchWeather } from "/tmp/diary-p31-qa2.PVSztd/src/api/openMeteo";
import { FakeClock, installWindow } from "/tmp/diary-p31-qa2.PVSztd/test/harness/clock";
import { TestRequests } from "/tmp/diary-p31-qa2.PVSztd/test/harness/fixtures";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const zones = [
  "America/Santiago","America/Havana","America/New_York","America/Sao_Paulo",
  "Europe/London","Europe/Berlin","Australia/Sydney","Australia/Adelaide",
  "Pacific/Apia","Pacific/Kiritimati","Asia/Jerusalem","Africa/Casablanca",
  "America/Asuncion","Australia/Lord_Howe","Pacific/Chatham","Asia/Kathmandu",
  "America/St_Johns","America/Godthab","Asia/Tehran","Europe/Moscow",
];

function fmt(zone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
}
function wall(f: Intl.DateTimeFormat, t: number): number {
  const p = new Map(f.formatToParts(t).map(({ type, value }) => [type, value]));
  return Date.parse(`${p.get("year")}-${p.get("month")}-${p.get("day")}T${p.get("hour")}:${p.get("minute")}:${p.get("second")}Z`);
}
function off(f: Intl.DateTimeFormat, t: number): number {
  const s = Math.floor(t / 1000);
  return wall(f, s * 1000) / 1000 - s;
}
function isoDate(stamp: number) { return new Date(stamp).toISOString().slice(0, 10); }
function dateStamp(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const t = Date.parse(`${date}T00:00:00Z`);
  return new Date(t).toISOString().slice(0, 10) === date ? t : NaN;
}

// Find all offset transitions in [from, to) at 12h resolution, refine to the second.
function transitions(f: Intl.DateTimeFormat, from: number, to: number): number[] {
  const res: number[] = [];
  let prev = off(f, from);
  for (let t = from + 12 * HOUR; t <= to; t += 12 * HOUR) {
    const cur = off(f, t);
    if (cur !== prev) {
      let lo = t - 12 * HOUR, hi = t; // off(lo)==prev, off(hi)==cur
      while (hi - lo > 1000) {
        const mid = lo + Math.floor((hi - lo) / 2000) * 1000;
        if (mid <= lo) break;
        if (off(f, mid) === prev) lo = mid; else hi = mid;
      }
      res.push(hi);
      prev = cur;
    }
  }
  return res;
}

interface Oracle { accept: boolean; why: string; start?: number; offset?: number }
function oracle(f: Intl.DateTimeFormat, trs: number[], date: string): Oracle {
  const day = dateStamp(date);
  const next = day + DAY;
  const winA = day - 20 * HOUR, winB = day + 40 * HOUR;
  const points = [winA, ...trs.filter((t) => t > winA && t < winB), winB];
  let measure = 0;
  let start: number | undefined;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    const o = off(f, a) * 1000;
    const lo = Math.max(a, day - o);
    const hi = Math.min(b, next - o);
    if (lo < hi) {
      measure += hi - lo;
      if (start === undefined || lo < start) start = lo;
    }
  }
  if (measure !== DAY) return { accept: false, why: `measure=${measure / HOUR}h` };
  if (start === undefined) return { accept: false, why: "no-start" };
  if (wall(f, start) !== day) return { accept: false, why: "start-not-midnight" };
  const offset = off(f, start);
  if (!Number.isFinite(offset) || offset % 3600 !== 0) return { accept: false, why: `fractional-offset=${offset}s` };
  for (let t = start; t < start + DAY; t += HOUR) {
    if (off(f, t) !== offset) return { accept: false, why: `offset-change-at-${(t - start) / HOUR}h` };
  }
  return { accept: true, why: "24h-constant", start, offset };
}

function weatherResp(date: string, offsetSeconds: number, zone: string) {
  return {
    latitude: 0, longitude: 0, timezone: zone, utc_offset_seconds: offsetSeconds,
    daily_units: { time: "iso8601", weather_code: "wmo code", temperature_2m_max: "°C", temperature_2m_min: "°C" },
    daily: { time: [date], weather_code: [1], temperature_2m_max: [12], temperature_2m_min: [4] },
  };
}

async function main() {
  const from = Date.UTC(2013, 0, 1), to = Date.UTC(2031, 0, 1);
  let cases = 0, mismatches = 0, accepts = 0, rejects = 0;
  const mismatchLines: string[] = [];
  for (const zone of zones) {
    const f = fmt(zone);
    const trs = transitions(f, from - 2 * DAY, to + 2 * DAY);
    const dates = new Set<string>();
    for (const t of trs) {
      for (const probe of [t - 1000, t, t + 1000]) {
        const s = wall(f, probe);
        for (const delta of [-DAY, 0, DAY]) dates.add(isoDate(s + delta));
      }
    }
    for (const date of dates) {
      const day = dateStamp(date);
      if (!(day >= from && day < to)) continue;
      cases++;
      const o = oracle(f, trs, date);
      const requests = new TestRequests();
      const clock = new FakeClock(day + 2 * DAY); // date is in range for fetchWeather
      installWindow(clock);
      requests.install();
      const responseOffset = Number.isFinite(o.offset) ? o.offset : 0;
      requests.handler = async () => ({ json: weatherResp(date, responseOffset, zone) });
      let accepted = false, kind = "", errMsg = "";
      try {
        await fetchWeather({ name: zone, lat: 0, lon: 0, timezone: zone }, date);
        accepted = true;
      } catch (e) {
        const err = e as { kind?: string; message?: string };
        kind = err.kind ?? err.constructor?.name ?? "unknown";
        errMsg = err.message ?? String(e);
      }
      const calls = requests.calls.length;
      if (accepted) accepts++; else rejects++;
      const ok = accepted === o.accept && (o.accept || (kind === "unsupported-local-time" && calls === 0));
      if (!ok) {
        mismatches++;
        if (mismatchLines.length < 60) {
          mismatchLines.push(`${zone} ${date}: oracle=${o.accept ? "ACCEPT" : "REJECT"}(${o.why}) prod=${accepted ? "ACCEPT" : `REJECT(kind=${kind},calls=${calls},msg=${errMsg})`}`);
        }
      }
    }
  }
  console.log(`zones=${zones.length} cases=${cases} prod-accept=${accepts} prod-reject=${rejects} mismatches=${mismatches}`);
  for (const line of mismatchLines) console.log("MISMATCH " + line);
  await import("node:fs/promises").then((fs) => fs.writeFile(
    "/tmp/diary-p31-qa2-evidence/sweep.txt",
    [`zones=${zones.length} cases=${cases} prod-accept=${accepts} prod-reject=${rejects} mismatches=${mismatches}`, ...mismatchLines].join("\n") + "\n",
  ));
}
main().catch((e) => { console.error(e); process.exit(1); });
