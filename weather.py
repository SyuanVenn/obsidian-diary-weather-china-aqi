#!/usr/bin/env python3
"""Fill diary weather and China AQI (HJ 633-2012) from Open-Meteo.

Only fills empty 地点/天气/AQI fields by default; --force overwrites 天气/AQI.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import statistics
import tempfile
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
VAULT = next(
    (p for p in SCRIPT_DIR.parents if (p / ".obsidian").is_dir()),
    SCRIPT_DIR.parents[2],
)
DIARY_DIR = VAULT / "20_Areas" / "日记"
CONFIG_PATH = SCRIPT_DIR / "locations.json"

WEATHER_CODES = {
    0: "晴", 1: "大部晴", 2: "多云", 3: "阴",
    45: "雾", 48: "雾凇",
    51: "小毛毛雨", 53: "毛毛雨", 55: "大毛毛雨",
    56: "冻毛毛雨", 57: "强冻毛毛雨",
    61: "小雨", 63: "中雨", 65: "大雨",
    66: "冻雨", 67: "强冻雨",
    71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
    80: "小阵雨", 81: "中阵雨", 82: "大阵雨",
    85: "小阵雪", 86: "大阵雪",
    95: "雷雨", 96: "雷雨伴小冰雹", 99: "雷雨伴大冰雹",
}

IAQI_LEVELS = [0, 50, 100, 150, 200, 300, 400, 500]
POLLUTANTS = {
    "pm2_5": {
        "label": "PM2.5",
        "bp": [0, 35, 75, 115, 150, 250, 350, 500],
        "levels": IAQI_LEVELS,
        "avg": "24h",
    },
    "pm10": {
        "label": "PM10",
        "bp": [0, 50, 150, 250, 350, 420, 500, 600],
        "levels": IAQI_LEVELS,
        "avg": "24h",
    },
    "sulphur_dioxide": {
        "label": "SO2",
        "bp": [0, 50, 150, 475, 800, 1600, 2100, 2620],
        "levels": IAQI_LEVELS,
        "avg": "24h",
    },
    "nitrogen_dioxide": {
        "label": "NO2",
        "bp": [0, 40, 80, 180, 280, 565, 750, 940],
        "levels": IAQI_LEVELS,
        "avg": "24h",
    },
    "carbon_monoxide": {
        "label": "CO",
        "bp": [0, 2, 4, 14, 24, 36, 48, 60],
        "levels": IAQI_LEVELS,
        "avg": "24h",
    },
    "ozone": {
        "label": "O3",
        "bp": [0, 100, 160, 215, 265, 800],
        "levels": [0, 50, 100, 150, 200, 300],
        "avg": "8h",
    },
}

AQI_CATEGORIES = [
    (50, "优"),
    (100, "良"),
    (150, "轻度污染"),
    (200, "中度污染"),
    (300, "重度污染"),
    (float("inf"), "严重污染"),
]

KEY_RE = re.compile(r"^([^\s:#][^:]*):(.*)$")
DESIRED_KEYS = ["日期", "地点", "天气", "AQI", "心情"]


def http_json(url: str, params: dict) -> dict:
    query = urllib.parse.urlencode(params)
    req = urllib.request.Request(
        f"{url}?{query}", headers={"User-Agent": "obsidian-weather/1.0"}
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.load(resp)


def fetch_weather(loc: dict, day: date) -> str:
    if day < date.today() - timedelta(days=5):
        url = "https://archive-api.open-meteo.com/v1/archive"
    else:
        url = "https://api.open-meteo.com/v1/forecast"
    data = http_json(
        url,
        {
            "latitude": loc["lat"],
            "longitude": loc["lon"],
            "daily": "weather_code,temperature_2m_max,temperature_2m_min",
            "timezone": loc.get("tz", "Asia/Shanghai"),
            "start_date": day.isoformat(),
            "end_date": day.isoformat(),
        },
    )
    daily = data.get("daily") or {}
    times = daily.get("time") or []
    if day.isoformat() not in times:
        raise ValueError("weather: no data for this date")
    i = times.index(day.isoformat())
    code = (daily.get("weather_code") or [None])[i]
    tmax = (daily.get("temperature_2m_max") or [None])[i]
    tmin = (daily.get("temperature_2m_min") or [None])[i]
    if code is None or tmax is None or tmin is None:
        raise ValueError("weather: incomplete data")
    label = WEATHER_CODES.get(int(code), f"天气码{int(code)}")
    return f"{label}（{round(tmin)}~{round(tmax)}℃）"


def calc_iaqi(conc: float, bps: list, levels: list) -> int:
    if conc <= bps[0]:
        return levels[0]
    for i in range(1, len(bps)):
        if conc <= bps[i]:
            lo_bp, hi_bp = bps[i - 1], bps[i]
            lo_i, hi_i = levels[i - 1], levels[i]
            value = (hi_i - lo_i) / (hi_bp - lo_bp) * (conc - lo_bp) + lo_i
            return int(math.floor(value + 0.5 + 1e-9))
    return levels[-1]


def fetch_aqi(loc: dict, day: date) -> tuple[str, str]:
    data = http_json(
        "https://air-quality-api.open-meteo.com/v1/air-quality",
        {
            "latitude": loc["lat"],
            "longitude": loc["lon"],
            "hourly": ",".join(POLLUTANTS),
            "timezone": loc.get("tz", "Asia/Shanghai"),
            "start_date": day.isoformat(),
            "end_date": day.isoformat(),
        },
    )
    hourly = data.get("hourly") or {}
    units = data.get("hourly_units") or {}
    times = hourly.get("time") or []
    idx = [i for i, t in enumerate(times) if t[:10] == day.isoformat()]
    if not idx:
        raise ValueError("aqi: no data for this date")

    iaqis = {}
    details = {}
    for name, cfg in POLLUTANTS.items():
        series = hourly.get(name) or []
        vals = [series[i] for i in idx if i < len(series) and series[i] is not None]
        if name == "carbon_monoxide":
            unit = (units.get(name) or "").replace("μ", "µ")
            if "µg" in unit and "mg" not in unit:
                vals = [v / 1000.0 for v in vals]
        if cfg["avg"] == "24h":
            if len(vals) < 18:
                continue
            conc = statistics.mean(vals)
        else:
            if len(vals) < 8:
                continue
            conc = max(
                statistics.mean(vals[i : i + 8]) for i in range(len(vals) - 7)
            )
        iaqi = calc_iaqi(conc, cfg["bp"], cfg["levels"])
        iaqis[cfg["label"]] = iaqi
        details[cfg["label"]] = (conc, iaqi)

    if not iaqis:
        raise ValueError("aqi: no usable pollutant data")

    aqi = max(iaqis.values())
    category = next(label for limit, label in AQI_CATEGORIES if aqi <= limit)
    primary = [name for name, value in iaqis.items() if value == aqi] if aqi > 50 else []
    detail = ", ".join(
        f"{name}={conc:.1f}->{iaqi}" for name, (conc, iaqi) in details.items()
    )
    extra = f"；主污染物 {'/'.join(primary)}" if primary else ""
    return f"{aqi}（{category}）", f"{detail}{extra}"


def load_note(path: Path):
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        raise ValueError("笔记没有 frontmatter")
    end = next((i for i in range(1, len(lines)) if lines[i].strip() == "---"), None)
    if end is None:
        raise ValueError("frontmatter 没有闭合")
    return text, lines[1:end], lines[end + 1 :]


def field_index(fm: list, key: str):
    for i, line in enumerate(fm):
        m = KEY_RE.match(line)
        if m and m.group(1).strip() == key:
            return i
    return None


def field_value(fm: list, key: str):
    i = field_index(fm, key)
    if i is None:
        return None
    return KEY_RE.match(fm[i]).group(2).strip()


def unquote(value: str) -> str:
    if value and len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
        return value[1:-1]
    return value


def set_field(fm: list, key: str, value: str, force: bool):
    i = field_index(fm, key)
    old = unquote(field_value(fm, key) or "") if i is not None else None
    if i is not None:
        if old and not force:
            return False, old
        new_line = f"{key}: {value}" if value else f"{key}:"
        if fm[i] == new_line:
            return False, old
        fm[i] = new_line
        return True, old
    pos = None
    if key in DESIRED_KEYS:
        k = DESIRED_KEYS.index(key)
        for prev in reversed(DESIRED_KEYS[:k]):
            j = field_index(fm, prev)
            if j is not None:
                pos = j + 1
                break
        if pos is None:
            for nxt in DESIRED_KEYS[k + 1 :]:
                j = field_index(fm, nxt)
                if j is not None:
                    pos = j
                    break
    if pos is None:
        pos = len(fm)
    fm.insert(pos, f"{key}: {value}" if value else f"{key}:")
    return True, None


def atomic_write(path: Path, text: str) -> None:
    st = path.stat()
    fd, tmp = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        os.chmod(tmp, st.st_mode)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description="填充日记的天气和 AQI")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--date", help="YYYY-MM-DD，默认今天")
    group.add_argument("--latest", action="store_true", help="处理最近一篇日记")
    parser.add_argument("--city", help="笔记没有 地点 时使用")
    parser.add_argument("--dry-run", action="store_true", help="只打印，不写入")
    parser.add_argument("--force", action="store_true", help="覆盖已有 天气/AQI")
    args = parser.parse_args()

    try:
        config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"读取 {CONFIG_PATH} 失败: {exc}")
        return 2

    if args.latest:
        notes = sorted(
            p for p in DIARY_DIR.glob("*.md")
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", p.stem)
        )
        if not notes:
            print("没有找到日记")
            return 1
        day = date.fromisoformat(notes[-1].stem)
    elif args.date:
        try:
            day = date.fromisoformat(args.date)
        except ValueError:
            print("--date 需要 YYYY-MM-DD")
            return 2
    else:
        day = date.today()

    note_path = DIARY_DIR / f"{day.isoformat()}.md"
    if not note_path.exists():
        print(f"未找到日记: {note_path}")
        return 1

    try:
        text, fm, body = load_note(note_path)
    except (OSError, ValueError) as exc:
        print(f"读取笔记失败: {exc}")
        return 2

    existing_loc = unquote(field_value(fm, "地点") or "")
    loc_name = existing_loc or args.city or config.get("默认", "")
    if not loc_name:
        print("没有地点：请在笔记写 地点，或用 --city，或配置 默认")
        return 2
    if existing_loc and args.city and existing_loc != args.city:
        print(f"注意：笔记地点是 {existing_loc}，忽略 --city {args.city}")
    city = (config.get("城市") or {}).get(loc_name)
    if not city:
        print(f"地点 '{loc_name}' 不在 {CONFIG_PATH.name}，请手动添加坐标")
        return 2

    changed = False
    loc_added = not existing_loc
    if loc_added:
        changed, _ = set_field(fm, "地点", loc_name, force=False)

    problems = []
    weather_old = unquote(field_value(fm, "天气") or "")
    if weather_old and not args.force:
        weather_status = f"{weather_old} [保留]"
    else:
        try:
            weather = fetch_weather(city, day)
            did, _ = set_field(fm, "天气", weather, force=args.force)
            changed = changed or did
            weather_status = f"{weather} [写入]"
        except Exception as exc:
            problems.append(f"天气: {exc}")
            weather_status = f"[失败] {exc}"

    aqi_old = unquote(field_value(fm, "AQI") or "")
    if aqi_old and not args.force:
        aqi_status = f"{aqi_old} [保留]"
    else:
        try:
            aqi, detail = fetch_aqi(city, day)
            did, _ = set_field(fm, "AQI", aqi, force=args.force)
            changed = changed or did
            aqi_status = f"{aqi} [写入]  {detail}"
        except Exception as exc:
            problems.append(f"AQI: {exc}")
            aqi_status = f"[失败] {exc}"

    print(f"{'[dry-run] ' if args.dry_run else ''}{day.isoformat()} {loc_name}")
    print(f"  地点  {loc_name}" + (" [写入]" if loc_added else " [保留]"))
    print(f"  天气  {weather_status}")
    print(f"  AQI   {aqi_status}")

    if args.dry_run:
        print("  未写入")
    elif changed:
        body_text = "\n".join(body)
        if body and text.endswith("\n"):
            body_text += "\n"
        new_text = "---\n" + "\n".join(fm) + "\n---\n" + body_text
        try:
            atomic_write(note_path, new_text)
            print("  已写入")
        except OSError as exc:
            print(f"  写入失败: {exc}")
            return 3
    else:
        print("  无需更新")

    if problems:
        print("  错误: " + "；".join(problems))
        return 3
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
