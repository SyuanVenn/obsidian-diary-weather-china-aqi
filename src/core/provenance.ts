import type { CityRecord } from "../types";
import {
	CURRENT_PROVENANCE_SCHEMA,
	PROVENANCE_WRITER,
	PROVENANCE_WRITER_VERSION,
} from "../types";
import type {
	AdoptedMatch,
	FieldProvenance,
	ProvenanceCoverage,
	ProvenanceLocation,
	ProvenanceNamespace,
	ProvenanceOrigin,
	ProvenancePending,
	ProvenanceSource,
	ProvenanceState,
} from "../types";
import { cityIdentityKey } from "./cityCache";
import { sha256Hex, sha256HexPure } from "./provenanceHash";

export const WEATHER_COVERAGE_FIELDS = [
	"weather_code",
	"temperature_2m_max",
	"temperature_2m_min",
] as const;

const PROVENANCE_KNOWN_KEYS = new Set([
	"schemaVersion",
	"writer",
	"writerVersion",
	"weather",
	"aqi",
]);

const FIELD_KNOWN_KEYS = new Set([
	"fieldKey",
	"value",
	"valueSha256",
	"date",
	"location",
	"source",
	"standard",
	"fetchedAt",
	"state",
	"stateBasis",
	"coverage",
	"templateSha256",
	"template",
	"provenanceOrigin",
	"adoptedAt",
	"matchedAgainst",
	"pending",
	"previous",
	"rollbackSuppressedAt",
]);

const STATES = new Set<ProvenanceState>([
	"forecast",
	"provisional",
	"historical-model",
]);

export type HashText = (text: string) => Promise<string>;

export type ProvenanceRead =
	| { kind: "absent"; namespace: null }
	| { kind: "plugin"; namespace: ProvenanceNamespace }
	| {
			kind: "foreign" | "invalid" | "newer" | "collision";
			reason: string;
	  };

export type Ownership =
	| { kind: "plugin"; record: FieldProvenance }
	| {
			kind: "user";
			reason:
				| "no-provenance"
				| "value-mismatch"
				| "invalid-provenance"
				| "foreign-writer"
				| "newer-schema"
				| "field-key-mismatch";
	  }
	| { kind: "none" };

export function isPlainObject(
	value: unknown,
): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function hasOwn(target: object, key: string): boolean {
	return Object.prototype.hasOwnProperty.call(target, key);
}

/** 安全写入自有属性，避免 "__proto__" 等名字触发原型 setter。 */
function setEntry<T>(target: Record<string, T>, key: string, value: T): void {
	Object.defineProperty(target, key, {
		value,
		enumerable: true,
		configurable: true,
		writable: true,
	});
}

function cloneObject(value: Record<string, unknown>): Record<string, unknown> {
	const copy: Record<string, unknown> = {};
	for (const [key, entry] of Object.entries(value)) {
		setEntry(copy, key, entry);
	}
	return copy;
}

/** 字段必须是字符串时返回原字符串（不 trim）；否则 null。 */
export function rawString(value: unknown): string | null {
	return typeof value === "string" ? value : null;
}

function isBlankRaw(value: unknown): boolean {
	if (value === undefined || value === null) {
		return true;
	}
	return typeof value === "string" && value.trim().length === 0;
}

function isValidIdentity(value: unknown): value is string {
	return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function isCoverage(value: unknown): value is ProvenanceCoverage {
	if (!isPlainObject(value)) {
		return false;
	}
	if (value.kind === "weather-daily") {
		return (
			value.expectedDays === 1 &&
			value.validDays === 1 &&
			Array.isArray(value.fields) &&
			value.fields.every((field) => typeof field === "string")
		);
	}
	if (value.kind === "aqi-daily") {
		return (
			typeof value.expectedHours === "number" &&
			typeof value.o3ValidWindows === "number" &&
			typeof value.o3ExpectedWindows === "number" &&
			Array.isArray(value.missing) &&
			value.missing.every((entry) => typeof entry === "string") &&
			isPlainObject(value.perPollutant)
		);
	}
	return false;
}

function isSource(value: unknown): value is ProvenanceSource {
	if (!isPlainObject(value)) {
		return false;
	}
	return (
		value.provider === "open-meteo" &&
		(value.endpoint === "forecast" ||
			value.endpoint === "archive" ||
			value.endpoint === "air-quality") &&
		(value.dataset === "weather" || value.dataset === "cams") &&
		value.model === null &&
		(value.sampleType === "daily-model" ||
			value.sampleType === "instantaneous-model") &&
		value.measurement === "model"
	);
}

function isLocation(value: unknown): value is ProvenanceLocation {
	if (!isPlainObject(value)) {
		return false;
	}
	return (
		typeof value.alias === "string" &&
		(value.resolvedFrom === "note" || value.resolvedFrom === "default") &&
		typeof value.name === "string" &&
		typeof value.provider === "string" &&
		typeof value.providerId === "number" &&
		Number.isInteger(value.providerId) &&
		typeof value.timezone === "string" &&
		isValidIdentity(value.identity) &&
		(value.admin1 === undefined || typeof value.admin1 === "string") &&
		(value.country === undefined || typeof value.country === "string")
	);
}

/** 只校验持久化记录的结构；unknown 键允许保留。 */
export function isFieldProvenance(
	value: unknown,
): value is FieldProvenance {
	if (!isPlainObject(value)) {
		return false;
	}
	return (
		typeof value.fieldKey === "string" &&
		value.fieldKey.length > 0 &&
		typeof value.value === "string" &&
		normalizeDateOnly(value.date) !== null &&
		isLocation(value.location) &&
		isSource(value.source) &&
		(value.standard === null || typeof value.standard === "string") &&
		normalizeIsoTimestamp(value.fetchedAt) !== null &&
		typeof value.state === "string" &&
		STATES.has(value.state as ProvenanceState) &&
		(value.stateBasis === "plugin-policy" ||
			value.stateBasis === "endpoint+plugin-policy") &&
		isCoverage(value.coverage) &&
		isValidIdentity(value.templateSha256) &&
		(value.provenanceOrigin === "observed" ||
			value.provenanceOrigin === "adopted-match")
	);
}

/** 缺失 provenanceOrigin 或未知值一律不可信。 */
export function provenanceOriginIsTrusted(record: FieldProvenance): boolean {
	if (record.provenanceOrigin === "observed") {
		return true;
	}
	if (record.provenanceOrigin !== "adopted-match") {
		return false;
	}
	return (
		normalizeIsoTimestamp(record.adoptedAt) !== null &&
		isAdoptedMatch(record.matchedAgainst)
	);
}

function isAdoptedMatch(value: unknown): value is AdoptedMatch {
	if (!isPlainObject(value)) {
		return false;
	}
	return (
		(value.endpoint === "forecast" ||
			value.endpoint === "archive" ||
			value.endpoint === "air-quality") &&
		normalizeIsoTimestamp(value.fetchedAt) !== null &&
		normalizeDateOnly(value.date) !== null &&
		isValidIdentity(value.identity) &&
		typeof value.value === "string"
	);
}

/**
 * 已知字段的结构有效性必须与“保留未知键”分开判断：`weather: {}` 只是普通
 * 对象，但不是可用记录，按 D4 视为损坏命名空间并阻断整篇写入，绝不静默
 * 用新数据覆盖。
 */
function validNamespaceShape(
	value: Record<string, unknown>,
): boolean {
	return (
		(value.weather === undefined || isFieldProvenance(value.weather)) &&
		(value.aqi === undefined || isFieldProvenance(value.aqi))
	);
}

export function readProvenance(
	frontmatter: Record<string, unknown>,
	key: string,
): ProvenanceRead {
	const present = hasOwn(frontmatter, key);
	const raw = present ? frontmatter[key] : undefined;
	if (!present || raw === undefined || raw === null) {
		return { kind: "absent", namespace: null };
	}
	if (typeof raw === "string" && raw.trim().length === 0) {
		return { kind: "absent", namespace: null };
	}
	if (!isPlainObject(raw)) {
		return {
			kind: "collision",
			reason: "来源属性不是对象，视为用户数据，不覆盖",
		};
	}
	if (raw.writer !== PROVENANCE_WRITER) {
		return {
			kind: "foreign",
			reason: "来源属性不属于本插件，不覆盖",
		};
	}
	const version = raw.schemaVersion;
	if (typeof version !== "number" || !Number.isInteger(version)) {
		return { kind: "invalid", reason: "来源属性的 schemaVersion 非法" };
	}
	if (version > CURRENT_PROVENANCE_SCHEMA) {
		return {
			kind: "newer",
			reason: "来源属性来自更高版本，不降级覆盖",
		};
	}
	if (version < CURRENT_PROVENANCE_SCHEMA) {
		return {
			kind: "invalid",
			reason: "来源属性版本较旧，需要显式迁移",
		};
	}
	if (!validNamespaceShape(raw)) {
		return { kind: "invalid", reason: "来源属性结构损坏" };
	}

	const namespace = cloneObject(raw) as ProvenanceNamespace;
	for (const field of ["weather", "aqi"] as const) {
		const entry = raw[field];
		if (isPlainObject(entry)) {
			namespace[field] = cloneObject(entry) as unknown as FieldProvenance;
		}
	}
	return { kind: "plugin", namespace };
}

/** 接受 YAML 反序列化出的 Date 或字符串；返回 UTC ISO 字符串。 */
export function normalizeIsoTimestamp(value: unknown): string | null {
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? null : value.toISOString();
	}
	if (typeof value !== "string") {
		return null;
	}
	const text = value.trim();
	return text.length > 0 ? text : null;
}

/** 接受 Date 或 YYYY-MM-DD / ISO 字符串；返回 YYYY-MM-DD。 */
export function normalizeDateOnly(value: unknown): string | null {
	if (value instanceof Date) {
		return Number.isNaN(value.getTime())
			? null
			: value.toISOString().slice(0, 10);
	}
	if (typeof value !== "string") {
		return null;
	}
	const text = value.trim();
	const match = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(text);
	return match ? match[1] : null;
}

export function matchesOwnedValue(
	record: FieldProvenance,
	currentRaw: unknown,
): boolean {
	const text = rawString(currentRaw);
	if (text === null || text !== record.value) {
		return false;
	}
	if (typeof record.valueSha256 === "string") {
		return sha256HexPure(text) === record.valueSha256;
	}
	return true;
}

export function ownershipOf(
	record: FieldProvenance | undefined,
	currentRaw: unknown,
	fieldKey: string,
): Ownership {
	if (record === undefined) {
		return isBlankRaw(currentRaw)
			? { kind: "none" }
			: { kind: "user", reason: "no-provenance" };
	}
	if (!isFieldProvenance(record)) {
		return { kind: "user", reason: "invalid-provenance" };
	}
	if (record.fieldKey !== fieldKey) {
		return { kind: "user", reason: "field-key-mismatch" };
	}
	if (!matchesOwnedValue(record, currentRaw)) {
		return { kind: "user", reason: "value-mismatch" };
	}
	return { kind: "plugin", record };
}

export interface BuildLocationInput {
	alias: string;
	resolvedFrom: "note" | "default";
	record: CityRecord;
	hash?: HashText;
}

/**
 * 身份摘要 = SHA-256(canonical(cityIdentityKey(record) + timezone))。
 * cityIdentityKey 本身不含时区，因此这里显式拼入；不写原始坐标。
 */
export async function cityIdentityDigest(
	identityKey: string,
	timezone: string,
	hash: HashText = sha256Hex,
): Promise<string> {
	return hash(JSON.stringify([identityKey, timezone]));
}

export async function buildProvenanceLocation(
	input: BuildLocationInput,
): Promise<ProvenanceLocation> {
	const identity = await cityIdentityDigest(
		cityIdentityKey(input.record),
		input.record.timezone,
		input.hash,
	);
	return {
		alias: input.alias,
		resolvedFrom: input.resolvedFrom,
		name: input.record.name,
		provider: input.record.provider,
		providerId: input.record.providerId,
		...(input.record.admin1 !== undefined
			? { admin1: input.record.admin1 }
			: {}),
		...(input.record.country !== undefined
			? { country: input.record.country }
			: {}),
		timezone: input.record.timezone,
		identity,
	};
}

export interface BuildFieldProvenanceInput {
	fieldKey: string;
	value: string;
	date: string;
	location: ProvenanceLocation;
	source: ProvenanceSource;
	standard: string | null;
	fetchedAt: string;
	state: ProvenanceState;
	stateBasis: "plugin-policy" | "endpoint+plugin-policy";
	coverage: ProvenanceCoverage;
	template: string;
	provenanceOrigin?: ProvenanceOrigin;
	adoptedAt?: string;
	matchedAgainst?: AdoptedMatch;
	hash?: HashText;
}

export async function buildFieldProvenance(
	input: BuildFieldProvenanceInput,
): Promise<FieldProvenance> {
	const hash = input.hash ?? sha256Hex;
	const [valueSha256, templateSha256] = await Promise.all([
		hash(input.value),
		hash(input.template),
	]);
	return {
		fieldKey: input.fieldKey,
		value: input.value,
		valueSha256,
		date: input.date,
		location: input.location,
		source: input.source,
		standard: input.standard,
		fetchedAt: input.fetchedAt,
		state: input.state,
		stateBasis: input.stateBasis,
		coverage: input.coverage,
		templateSha256,
		provenanceOrigin: input.provenanceOrigin ?? "observed",
		...(input.adoptedAt !== undefined
			? { adoptedAt: input.adoptedAt }
			: {}),
		...(input.matchedAgainst !== undefined
			? { matchedAgainst: input.matchedAgainst }
			: {}),
	};
}

function mergeRecord(
	existing: unknown,
	record: FieldProvenance,
): FieldProvenance {
	const result: Record<string, unknown> = {};
	if (isPlainObject(existing)) {
		for (const [key, value] of Object.entries(existing)) {
			if (!FIELD_KNOWN_KEYS.has(key)) {
				setEntry(result, key, value);
			}
		}
	}
	for (const [key, value] of Object.entries(record)) {
		if (value !== undefined) {
			setEntry(result, key, value);
		}
	}
	return result as unknown as FieldProvenance;
}

/**
 * 以现有命名空间为基合并更新；保留未知顶层键与字段记录的未知子键。
 * 只覆盖本次显式更新的字段。
 */
export function mergeProvenanceNamespace(
	existing: ProvenanceNamespace | null,
	updates: { weather?: FieldProvenance; aqi?: FieldProvenance },
): ProvenanceNamespace {
	const result: Record<string, unknown> = {};
	if (existing) {
		for (const [key, value] of Object.entries(existing)) {
			if (!PROVENANCE_KNOWN_KEYS.has(key)) {
				setEntry(result, key, value);
			}
		}
	}
	setEntry(result, "schemaVersion", CURRENT_PROVENANCE_SCHEMA);
	setEntry(result, "writer", PROVENANCE_WRITER);
	setEntry(result, "writerVersion", PROVENANCE_WRITER_VERSION);

	for (const field of ["weather", "aqi"] as const) {
		const update = updates[field];
		if (update !== undefined) {
			setEntry(result, field, mergeRecord(existing?.[field], update));
		} else if (existing && existing[field] !== undefined) {
			setEntry(result, field, existing[field]);
		}
	}
	return result as unknown as ProvenanceNamespace;
}

/** 稳定序列化：对象键排序，Date 规范化为 ISO；用于幂等/同步比较。 */
export function canonicalProvenanceJson(value: unknown): string {
	if (value instanceof Date) {
		return JSON.stringify(
			Number.isNaN(value.getTime()) ? null : value.toISOString(),
		);
	}
	if (Array.isArray(value)) {
		return `[${value.map((entry) => canonicalProvenanceJson(entry)).join(",")}]`;
	}
	if (isPlainObject(value)) {
		const keys = Object.keys(value).sort();
		return `{${keys
			.map(
				(key) =>
					`${JSON.stringify(key)}:${canonicalProvenanceJson(value[key])}`,
			)
			.join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
}

/** 复制记录并写入 pending；成功归档后由新记录取代（不含 pending）。 */
export function withPending(
	record: FieldProvenance,
	pending: ProvenancePending,
): FieldProvenance {
	const copy: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(record)) {
		if (key !== "pending") {
			setEntry(copy, key, value);
		}
	}
	setEntry(copy, "pending", pending);
	return copy as unknown as FieldProvenance;
}

/** 一层 previous 不含 previous/pending/回滚抑制标记。 */
export function stripForPrevious(
	record: FieldProvenance,
): Omit<FieldProvenance, "previous" | "pending"> {
	const copy: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(record)) {
		if (
			key === "previous" ||
			key === "pending" ||
			key === "rollbackSuppressedAt"
		) {
			continue;
		}
		setEntry(copy, key, value);
	}
	return copy as unknown as Omit<FieldProvenance, "previous" | "pending">;
}

/**
 * 纯函数：当前值仍匹配新记录且存在一层 previous 时，恢复旧记录并写入
 * rollbackSuppressedAt，避免下一次自动更新立刻覆盖回滚结果。
 * 不执行任何 IO；P4.3 的命令/UI 负责调用与提交。
 */
export function planRollback(
	record: FieldProvenance | undefined,
	currentRaw: unknown,
	suppressedAt: string,
): { record: FieldProvenance } | null {
	if (record === undefined || !isFieldProvenance(record)) {
		return null;
	}
	if (!matchesOwnedValue(record, currentRaw)) {
		return null;
	}
	const previous = record.previous;
	if (!isFieldProvenance(previous)) {
		return null;
	}
	return {
		record: {
			...previous,
			rollbackSuppressedAt: suppressedAt,
		} as FieldProvenance,
	};
}

const DAY_MS = 86_400_000;

function dateDay(dateISO: string): number {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
		throw new Error(`日期格式无效：${dateISO}`);
	}
	const timestamp = Date.parse(`${dateISO}T00:00:00Z`);
	if (
		!Number.isFinite(timestamp) ||
		new Date(timestamp).toISOString().slice(0, 10) !== dateISO
	) {
		throw new Error(`日期无效：${dateISO}`);
	}
	return timestamp;
}

/** 天气状态由实际路由 + 地点当地日界决定。 */
export function weatherState(
	targetDate: string,
	localToday: string,
	endpoint: "forecast" | "archive",
): ProvenanceState {
	const target = dateDay(targetDate);
	const today = dateDay(localToday);
	if (target > today) {
		return "forecast";
	}
	return endpoint === "archive" ? "historical-model" : "provisional";
}

export function aqiState(
	targetDate: string,
	localToday: string,
): ProvenanceState {
	const target = dateDay(targetDate);
	const today = dateDay(localToday);
	if (target > today) {
		return "forecast";
	}
	return target === today ? "provisional" : "historical-model";
}

/** 天气归档资格：目标日期 <= 地点当地今天 - 6 天（与现有路由一致）。 */
export function isWeatherArchiveEligible(
	targetDate: string,
	localToday: string,
): boolean {
	return dateDay(targetDate) <= dateDay(localToday) - 6 * DAY_MS;
}
