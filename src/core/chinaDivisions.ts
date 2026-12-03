import type { CityLocation } from "../types";
import { CITY_PROVIDER } from "../types";
import data from "../data/chinaDivisions.json";

type DivisionLevel = 1 | 2 | 3;

/**
 * Compact row emitted by scripts/build-china-divisions.mjs:
 * [geonameId, parentId, level, name, fullName, aliases, lat, lon, timezone, population]
 * timezone is null when it is Asia/Shanghai.
 */
type DivisionRow = [
	number,
	number | null,
	DivisionLevel,
	string,
	string,
	string,
	number,
	number,
	string | null,
	number,
];

interface DivisionData {
	version: number;
	source: string;
	sourceUrl: string;
	sourceFile: string;
	sourceSha256: string;
	generatedAt: string;
	counts: { provinces: number; cities: number; counties: number };
	entries: DivisionRow[];
}

export interface ChinaDivision {
	id: number;
	parentId: number | null;
	level: DivisionLevel;
	name: string;
	fullName: string;
	aliases: readonly string[];
	lat: number;
	lon: number;
	timezone: string;
	population: number;
}

const source = data as unknown as DivisionData;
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

const divisions: ChinaDivision[] = source.entries.map((row) => ({
	id: row[0],
	parentId: row[1],
	level: row[2],
	name: row[3],
	fullName: row[4],
	aliases: row[5].split("|").filter(Boolean),
	lat: row[6],
	lon: row[7],
	timezone: row[8] ?? "Asia/Shanghai",
	population: row[9],
}));

const collator = new Intl.Collator("zh-Hans-CN");
const byId = new Map<number, ChinaDivision>(
	divisions.map((division) => [division.id, division]),
);
const byParent = new Map<number | null, ChinaDivision[]>();
for (const division of divisions) {
	const list = byParent.get(division.parentId) ?? [];
	list.push(division);
	byParent.set(division.parentId, list);
}
for (const list of byParent.values()) {
	list.sort(
		(left, right) =>
			collator.compare(left.name, right.name) ||
			collator.compare(left.fullName, right.fullName) ||
			left.id - right.id,
	);
}

const provinces = (byParent.get(null) ?? []).slice();

export const CHINA_DIVISION_META = {
	version: source.version,
	source: source.source,
	sourceUrl: source.sourceUrl,
	sourceSha256: source.sourceSha256,
	generatedAt: source.generatedAt,
	counts: source.counts,
} as const;

export function getProvinces(): readonly ChinaDivision[] {
	return provinces;
}

export function getCities(provinceId: number): readonly ChinaDivision[] {
	return byParent.get(provinceId) ?? [];
}

export function getCounties(cityId: number): readonly ChinaDivision[] {
	return byParent.get(cityId) ?? [];
}

export function getDivision(id: number): ChinaDivision | undefined {
	return byId.get(id);
}

/** Nearest ancestor at the requested level, including the division itself. */
export function divisionAncestor(
	division: ChinaDivision,
	level: DivisionLevel,
): ChinaDivision | undefined {
	let current: ChinaDivision | undefined = division;
	while (current) {
		if (current.level === level) {
			return current;
		}
		current =
			current.parentId === null ? undefined : byId.get(current.parentId);
	}
	return undefined;
}

/** Full path such as 吉林省 / 松原市 / 扶余县; duplicate municipality levels collapse. */
export function divisionPath(
	division: ChinaDivision,
	separator = " / ",
): string {
	const parts: string[] = [];
	let current: ChinaDivision | undefined = division;
	let previous = "";
	while (current) {
		const label = current.fullName || current.name;
		if (label !== previous) {
			parts.unshift(label);
		}
		previous = label;
		current =
			current.parentId === null ? undefined : byId.get(current.parentId);
	}
	return parts.join(separator);
}

/** Short path such as 吉林 / 松原 / 扶余; duplicate municipality levels collapse. */
export function divisionShortPath(
	division: ChinaDivision,
	separator = " / ",
): string {
	const parts: string[] = [];
	let current: ChinaDivision | undefined = division;
	let previousKey = "";
	while (current) {
		const label = current.name;
		const key = normalizeSearchText(label);
		if (key !== previousKey) {
			parts.unshift(label);
		}
		previousKey = key;
		current =
			current.parentId === null ? undefined : byId.get(current.parentId);
	}
	return parts.join(separator);
}

/** Strip whitespace and one administrative suffix so 扶余/扶余市/扶余县 compare equal. */
function normalizeSearchText(value: string): string {
	const text = value
		.normalize("NFKC")
		.trim()
		.toLowerCase()
		.replace(/\s+/g, "");
	for (const suffix of SUFFIXES) {
		if (text.endsWith(suffix) && text.length > suffix.length) {
			return text.slice(0, -suffix.length);
		}
	}
	return text;
}

/**
 * Local search over province/city/county names. Province-level rows are not
 * selectable locations, so they are excluded; their names still appear in
 * paths. Exact matches rank above prefix/contains matches.
 */
export function searchDivisions(
	query: string,
	limit = 20,
): readonly ChinaDivision[] {
	const normalizedQuery = normalizeSearchText(query);
	if (!normalizedQuery) {
		return [];
	}
	const hits: Array<{ division: ChinaDivision; tier: number }> = [];
	for (const division of divisions) {
		if (division.level === 1) {
			continue;
		}
		let tier = Number.POSITIVE_INFINITY;
		for (const candidate of [
			division.name,
			division.fullName,
			...division.aliases,
		]) {
			const normalized = normalizeSearchText(candidate);
			if (!normalized) {
				continue;
			}
			if (normalized === normalizedQuery) {
				tier = 0;
				break;
			}
			if (normalized.startsWith(normalizedQuery)) {
				tier = Math.min(tier, 1);
			} else if (normalized.includes(normalizedQuery)) {
				tier = Math.min(tier, 2);
			}
		}
		if (tier !== Number.POSITIVE_INFINITY) {
			hits.push({ division, tier });
		}
	}
	hits.sort(
		(left, right) =>
			left.tier - right.tier ||
			right.division.population - left.division.population ||
			left.division.level - right.division.level ||
			collator.compare(left.division.name, right.division.name) ||
			left.division.id - right.division.id,
	);
	return hits.slice(0, limit).map((hit) => hit.division);
}

/** Build a cacheable location; coordinates use the matched city/county seat when available. */
export function divisionToCityLocation(
	division: ChinaDivision,
): CityLocation {
	const province = divisionAncestor(division, 1);
	return {
		name: division.name,
		lat: division.lat,
		lon: division.lon,
		timezone: division.timezone,
		provider: CITY_PROVIDER,
		providerId: division.id,
		...(province ? { admin1: province.fullName } : {}),
		country: "中国",
	};
}
