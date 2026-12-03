#!/usr/bin/env node
/*
 * Generate the bundled China administrative-division index from a GeoNames
 * CN dump. Only ADM1/ADM2/ADM3 records are used: province, prefecture and
 * county level. Township/village records are intentionally excluded.
 *
 * Usage:
 *   unzip -p CN.zip CN.txt > /tmp/CN.txt
 *   node scripts/build-china-divisions.mjs /tmp/CN.txt
 *
 * Source: https://download.geonames.org/export/dump/CN.zip (CC BY 4.0).
 * The raw dump is never committed; only the generated index is.
 */
import { createHash } from "node:crypto";
import { createReadStream, mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import chineseS2T from "chinese-s2t";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const OUTPUT = resolve(ROOT, "src/data/chinaDivisions.json");
const SOURCE_URL = "https://download.geonames.org/export/dump/CN.zip";
// Require the whole name to be Han (plus the middle dot), so mixed Japanese
// (e.g. 内モンゴル自治区) or Latin strings never become Chinese display names.
const CHINESE_NAME = /^[㐀-䶿一-鿿豈-﫿·]+$/u;
/**
 * GeoNames added a number of English-only ADM3 records. Most duplicate an
 * existing Chinese record (or are historical/town/zone records), so they are
 * skipped; the remaining current county-level units get a Chinese name here.
 */
const MANUAL_CHINESE_NAMES = new Map([
	[1279969, "索县"],
	[7870611, "沙依巴克区"],
	[1529450, "和硕县"],
	[1529474, "和静县"],
	[12746458, "西陵区"],
	[1806069, "椒江区"],
	[11205514, "安州区"],
	[12746883, "彭泽县"],
	[12746904, "张家港市"],
	[12908661, "富拉尔基区"],
]);
const SKIPPED_LATIN_IDS = new Set([
	// Duplicates of existing Chinese records.
	12746797, 11154474, 11288134, 10301949, 8617184, 8617187, 8617227,
	7576176, 7576180,
	// Historical prefecture records or non-county-level places.
	1788532, 1796133, 12746798, 12746897, 12746895,
]);
const SUFFIXES = [
	"特别行政区",
	"自治区",
	"自治州",
	"自治县",
	"自治旗",
	"地区",
	"林区",
	"特区",
	"新区",
	"省",
	"市",
	"区",
	"县",
	"旗",
	"盟",
	"州",
];

function compareText(left, right) {
	return left < right ? -1 : left > right ? 1 : 0;
}

function splitAlternateNames(value) {
	return value
		.split(",")
		.map((name) => name.normalize("NFKC").trim())
		.filter(Boolean);
}

function chineseNames(value) {
	return [...new Set(splitAlternateNames(value).filter((name) => CHINESE_NAME.test(name)))];
}

function simplifiedNames(names) {
	return [
		...new Set(
			names
				.map((name) => chineseS2T.t2s(name))
				.filter((name) => CHINESE_NAME.test(name)),
		),
	];
}

/** Normalize a name for alias matching and seat matching. */
function normalizeName(value) {
	let text = value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, "");
	for (const suffix of SUFFIXES) {
		if (text.endsWith(suffix) && text.length > suffix.length) {
			return text.slice(0, -suffix.length);
		}
	}
	return text;
}

/**
 * Pick a short display name and a full name. Display names use simplified
 * Chinese; traditional aliases stay searchable. Short names are the shortest
 * multi-character simplified alias; full names prefer an administrative suffix.
 */
function pickNames(chinese, latin, ascii) {
	const simplified = simplifiedNames(chinese);
	const pool = simplified.length > 0 ? simplified : chinese;
	const multi = pool.filter((name) => [...name].length >= 2);
	const shortPool = multi.length > 0 ? multi : pool;
	const short =
		[...shortPool].sort((a, b) => a.length - b.length || compareText(a, b))[0] ??
		latin;
	const fullCandidates = pool.filter((name) =>
		SUFFIXES.some((suffix) => name.endsWith(suffix)),
	);
	const fullName =
		[...fullCandidates].sort(
			(a, b) => b.length - a.length || compareText(a, b),
		)[0] ?? short;
	const aliases = [
		...new Set(
			[
				...chinese,
				...simplified,
				latin,
				ascii !== latin ? ascii : "",
			].filter(Boolean),
		),
	].sort(compareText);
	return { name: short, fullName, aliases: aliases.slice(0, 12) };
}

function parseRecord(line) {
	const fields = line.split("\t");
	if (fields.length < 19) {
		return null;
	}
	const record = {
		id: Number(fields[0]),
		name: fields[1],
		ascii: fields[2],
		alternateNames: fields[3],
		lat: Number(fields[4]),
		lon: Number(fields[5]),
		featureClass: fields[6],
		featureCode: fields[7],
		country: fields[8],
		admin1: fields[10],
		admin2: fields[11],
		admin3: fields[12],
		population: Number(fields[14] || 0),
		timezone: fields[17],
	};
	return Number.isInteger(record.id) && record.id > 0 ? record : null;
}

async function sha256File(path) {
	const hash = createHash("sha256");
	await new Promise((resolvePromise, reject) => {
		createReadStream(path)
			.on("data", (chunk) => hash.update(chunk))
			.on("end", resolvePromise)
			.on("error", reject);
	});
	return hash.digest("hex");
}

async function main() {
	const inputPath = process.argv[2];
	if (!inputPath) {
		console.error(
			"Usage: node scripts/build-china-divisions.mjs /path/to/CN.txt",
		);
		process.exitCode = 1;
		return;
	}
	const input = resolve(inputPath);

	const adm1 = new Map();
	const adm2 = new Map();
	const adm3 = new Map();
	const seats = new Map();
	const reader = createInterface({
		input: createReadStream(input, { encoding: "utf8" }),
		crlfDelay: Infinity,
	});
	for await (const line of reader) {
		const record = parseRecord(line);
		if (!record) {
			continue;
		}
		if (record.featureCode === "ADM1") {
			adm1.set(record.admin1, record);
		} else if (record.featureCode === "ADM2") {
			adm2.set(`${record.admin1}/${record.admin2}`, record);
		} else if (record.featureCode === "ADM3") {
			adm3.set(
				`${record.admin1}/${record.admin2}/${record.admin3}`,
				record,
			);
		} else if (
			record.featureCode === "PPLA" ||
			record.featureCode === "PPLA2" ||
			record.featureCode === "PPLA3"
		) {
			const key = `${record.admin1}/${record.admin2}`;
			const list = seats.get(key) ?? [];
			list.push(record);
			seats.set(key, list);
		}
	}

	const adm1ById = new Map([...adm1.values()].map((record) => [record.admin1, record.id]));

	/** Use a matching county/city seat as the representative point when possible. */
	function bestSeat(admin2Key, record, chinese) {
		const candidates = seats.get(admin2Key) ?? [];
		if (candidates.length === 0) {
			return null;
		}
		const targets = new Set(chinese.map(normalizeName));
		let best = null;
		let bestScore = 0;
		for (const candidate of candidates) {
			const candidateNames = chineseNames(candidate.alternateNames).map(normalizeName);
			let score = 0;
			if (
				record.admin3 &&
				candidate.admin3 &&
				record.admin3 === candidate.admin3
			) {
				score = 3;
			} else if (candidateNames.some((name) => targets.has(name))) {
				score = 2;
			}
			if (score > bestScore) {
				best = candidate;
				bestScore = score;
			}
		}
		return best;
	}

	const rows = [];
	const seenIds = new Set();
	let skippedMissingParent = 0;
	let withoutChineseName = 0;
	let invalidTimezone = 0;

	function addRow(record, level, parentId) {
		if (seenIds.has(record.id) || SKIPPED_LATIN_IDS.has(record.id)) {
			return;
		}
		const manualName = MANUAL_CHINESE_NAMES.get(record.id);
		const chinese = [
			...(manualName ? [manualName] : []),
			...chineseNames(record.alternateNames),
		];
		const uniqueChinese = [...new Set(chinese)];
		const names = pickNames(uniqueChinese, record.name, record.ascii);
		const seat = bestSeat(
			`${record.admin1}/${record.admin2}`,
			record,
			uniqueChinese,
		);
		const lat = seat ? seat.lat : record.lat;
		const lon = seat ? seat.lon : record.lon;
		if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
			return;
		}
		if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
			return;
		}
		let timezone = record.timezone || "Asia/Shanghai";
		try {
			new Intl.DateTimeFormat("en-US", { timeZone: timezone });
		} catch {
			timezone = "Asia/Shanghai";
			invalidTimezone++;
		}
		if (uniqueChinese.length === 0) {
			withoutChineseName++;
		}
		seenIds.add(record.id);
		rows.push([
			record.id,
			parentId,
			level,
			names.name,
			names.fullName,
			names.aliases.join("|"),
			Math.round(lat * 100000) / 100000,
			Math.round(lon * 100000) / 100000,
			timezone === "Asia/Shanghai" ? null : timezone,
			Number.isFinite(record.population) ? record.population : 0,
		]);
	}

	for (const record of adm1.values()) {
		addRow(record, 1, null);
	}
	for (const [key, record] of adm2) {
		const parentId = adm1ById.get(key.split("/")[0]);
		if (parentId === undefined) {
			skippedMissingParent++;
			continue;
		}
		addRow(record, 2, parentId);
	}
	for (const [key, record] of adm3) {
		const parentKey = key.split("/").slice(0, 2).join("/");
		const parent = adm2.get(parentKey);
		if (!parent) {
			// Province-administered county-level cities usually have an ADM2
			// counterpart; the orphan ADM3 record is a duplicate. Keep the ADM2.
			skippedMissingParent++;
			continue;
		}
		addRow(record, 3, parent.id);
	}

	rows.sort(
		(a, b) =>
			a[2] - b[2] ||
			(a[1] ?? 0) - (b[1] ?? 0) ||
			a[0] - b[0],
	);

	const byId = new Map(rows.map((row) => [row[0], row]));
	for (const row of rows) {
		if (row[2] > 1) {
			const parent = byId.get(row[1]);
			if (!parent || parent[2] !== row[2] - 1) {
				throw new Error(
					`Invalid parent for ${row[0]} ${row[3]}: ${String(row[1])}`,
				);
			}
		}
	}

	const counts = { 1: 0, 2: 0, 3: 0 };
	for (const row of rows) {
		counts[row[2]]++;
	}
	if (counts[1] < 30 || counts[2] < 300 || counts[3] < 2500) {
		throw new Error(
			`Unexpected admin division counts: ${JSON.stringify(counts)}`,
		);
	}

	const payload = {
		version: 1,
		source: "GeoNames CN dump",
		sourceUrl: SOURCE_URL,
		sourceFile: "CN.txt",
		sourceSha256: await sha256File(input),
		generatedAt: new Date().toISOString().slice(0, 10),
		counts: {
			provinces: counts[1],
			cities: counts[2],
			counties: counts[3],
		},
		entries: rows,
	};
	const text = `${JSON.stringify(payload)}\n`;
	mkdirSync(dirname(OUTPUT), { recursive: true });
	writeFileSync(OUTPUT, text);

	console.log(
		JSON.stringify(
			{
				output: OUTPUT,
				bytes: Buffer.byteLength(text),
				counts: payload.counts,
				skippedMissingParent,
				withoutChineseName,
				invalidTimezone,
				sourceSha256: payload.sourceSha256,
			},
			null,
			2,
		),
	);
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
