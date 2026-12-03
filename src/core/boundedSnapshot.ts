import { sha256HexPure } from "./provenanceHash";

/**
 * 共享有界快照序列化常量：
 * - 最大嵌套深度：64 层，足够覆盖合法 Frontmatter/配置，同时对超深嵌套快速阻断；
 * - 最大遍历节点数：4096 个节点，限制宽对象/稀疏数组引起的 CPU 与内存开销；
 * - 最大输出长度：262,144 个 UTF-16 码元（JS `string.length`，ASCII 下约 256 KiB），限制巨型文本/对象序列化体积。
 */
export const SNAPSHOT_MAX_DEPTH = 64;
export const SNAPSHOT_MAX_NODES = 4096;
export const SNAPSHOT_MAX_CHARS = 262_144;

export type BoundedSnapshotStatus =
	| "ok"
	| "not-plain-object"
	| "depth-limit"
	| "node-limit"
	| "size-limit"
	| "cycle"
	| "unsupported-value";

export interface BoundedSnapshotOptions {
	maxDepth?: number;
	maxNodes?: number;
	maxChars?: number;
}

export interface BoundedSnapshotResult {
	ok: boolean;
	status: BoundedSnapshotStatus;
	canonical: string | null;
	reason?: string;
	nodesVisited: number;
	maxDepthObserved: number;
}

export interface BoundedDigestResult {
	ok: boolean;
	status: BoundedSnapshotStatus;
	digest: string | null;
	reason?: string;
	nodesVisited: number;
	maxDepthObserved: number;
}

export interface BoundedFrontmatterFieldsResult extends BoundedSnapshotResult {
	topLevelCanonicals: ReadonlyMap<string, string> | null;
}

export interface BoundedCapturedValueResult extends BoundedSnapshotResult {
	value: unknown;
	digest: string | null;
}

export interface VerifiedFieldRead {
	ok: boolean;
	present: boolean;
	value: unknown;
	canonical: string | null;
	digest: string | null;
}

type Frame =
	| {
			kind: "value";
			value: unknown;
			depth: number;
			assign?: (cloned: unknown) => void;
	  }
	| { kind: "array-sep" }
	| { kind: "array-end"; obj: object }
	| { kind: "object-key"; key: string }
	| { kind: "top-key-start"; key: string }
	| { kind: "top-key-end"; key: string }
	| { kind: "object-sep" }
	| { kind: "object-end"; obj: object };

interface InternalSnapshotResult extends BoundedSnapshotResult {
	topLevelCanonicals: Map<string, string> | null;
	detachedValue: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function clampPositiveInt(value: number | undefined, fallback: number): number {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
		return fallback;
	}
	return Math.floor(value);
}

/**
 * 迭代式有界规范化序列化器：
 * - 使用显式帧栈代替递归，15,000 层嵌套也不会触发 RangeError；
 * - 对循环引用、BigInt、Symbol、Function、非有限数（NaN/Infinity/-Infinity）、
 *   无效 Date、非普通对象及超出深度/节点/字符预算的值一律快速失败（fail-closed）；
 * - 对正常合法值输出与既有规范形式完全一致的字符串；
 * - 绝不返回冒充有效快照的常量哨兵，也不抛出未捕获异常。
 */
function runBoundedSnapshot(
	root: unknown,
	options: BoundedSnapshotOptions,
	mode: { collectTopLevel: boolean; cloneValue: boolean },
): InternalSnapshotResult {
	const maxDepth = clampPositiveInt(options.maxDepth, SNAPSHOT_MAX_DEPTH);
	const maxNodes = clampPositiveInt(options.maxNodes, SNAPSHOT_MAX_NODES);
	const maxChars = clampPositiveInt(options.maxChars, SNAPSHOT_MAX_CHARS);

	const parts: string[] = [];
	let charCount = 0;
	let nodesVisited = 0;
	let maxDepthObserved = 0;
	let detachedValue: unknown = undefined;
	const topLevelCanonicals = mode.collectTopLevel
		? new Map<string, string>()
		: null;
	let pendingTopKeyStart = 0;
	const ancestors = new Set<object>();
	const stack: Frame[] = [
		{
			kind: "value",
			value: root,
			depth: 0,
			...(mode.cloneValue
				? {
						assign: (cloned: unknown) => {
							detachedValue = cloned;
						},
				  }
				: {}),
		},
	];

	const fail = (
		status: Exclude<BoundedSnapshotStatus, "ok">,
		reason: string,
	): InternalSnapshotResult => {
		ancestors.clear();
		topLevelCanonicals?.clear();
		detachedValue = undefined;
		return {
			ok: false,
			status,
			canonical: null,
			reason,
			nodesVisited,
			maxDepthObserved,
			topLevelCanonicals: null,
			detachedValue: undefined,
		};
	};

	const append = (chunk: string): boolean => {
		charCount += chunk.length;
		if (charCount > maxChars) {
			return false;
		}
		parts.push(chunk);
		return true;
	};

	try {
		while (stack.length > 0) {
			const frame = stack.pop()!;
			if (frame.kind === "array-sep" || frame.kind === "object-sep") {
				if (!append(",")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				continue;
			}
			if (frame.kind === "array-end") {
				ancestors.delete(frame.obj);
				if (!append("]")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				continue;
			}
			if (frame.kind === "object-end") {
				ancestors.delete(frame.obj);
				if (!append("}")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				continue;
			}
			if (frame.kind === "object-key") {
				if (charCount + frame.key.length + 3 > maxChars) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				const keyText = `${JSON.stringify(frame.key)}:`;
				if (!append(keyText)) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				continue;
			}
			if (frame.kind === "top-key-start") {
				pendingTopKeyStart = parts.length;
				continue;
			}
			if (frame.kind === "top-key-end") {
				topLevelCanonicals?.set(
					frame.key,
					parts.slice(pendingTopKeyStart).join(""),
				);
				continue;
			}

			const { value, depth, assign } = frame;
			nodesVisited += 1;
			if (nodesVisited > maxNodes) {
				return fail("node-limit", "快照遍历节点数超出预算");
			}
			if (depth > maxDepthObserved) {
				maxDepthObserved = depth;
			}
			if (depth > maxDepth) {
				return fail("depth-limit", "快照嵌套深度超出限制");
			}

			if (value === undefined) {
				if (!append("__undefined__")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				assign?.(undefined);
				continue;
			}
			if (value === null) {
				if (!append("null")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				assign?.(null);
				continue;
			}
			const valueType = typeof value;
			if (valueType === "boolean") {
				if (!append(value ? "true" : "false")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				assign?.(Boolean(value));
				continue;
			}
			if (valueType === "string") {
				if (charCount + (value as string).length + 2 > maxChars) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				const encoded = JSON.stringify(value);
				if (encoded === undefined || !append(encoded)) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				assign?.(value as string);
				continue;
			}
			if (valueType === "number") {
				if (!Number.isFinite(value as number)) {
					return fail("unsupported-value", "快照包含非有限数值（NaN/Infinity）");
				}
				const normalized = Object.is(value, -0) ? 0 : (value as number);
				if (!append(JSON.stringify(normalized))) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				assign?.(normalized);
				continue;
			}
			if (
				valueType === "bigint" ||
				valueType === "symbol" ||
				valueType === "function"
			) {
				return fail("unsupported-value", `快照包含不支持的值类型：${valueType}`);
			}

			if (value instanceof Date) {
				const ts = value.getTime();
				if (!Number.isFinite(ts)) {
					return fail("unsupported-value", "快照包含无效 Date 对象");
				}
				if (!append(JSON.stringify(value.toISOString()))) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				assign?.(new Date(ts));
				continue;
			}

			if (valueType === "object") {
				const obj = value as object;
				if (ancestors.has(obj)) {
					return fail("cycle", "快照包含循环引用");
				}

				if (Array.isArray(obj)) {
					if (obj.length === 0) {
						if (!append("[]")) {
							return fail("size-limit", "快照序列化输出超出最大字符预算");
						}
						assign?.([]);
						continue;
					}
					if (depth >= maxDepth) {
						return fail("depth-limit", "快照嵌套深度超出限制");
					}
					if (nodesVisited + obj.length > maxNodes) {
						return fail("node-limit", "快照数组长度超出节点预算");
					}
					if (charCount + obj.length * 2 + 1 > maxChars) {
						return fail("size-limit", "快照序列化输出超出最大字符预算");
					}
					if (!append("[")) {
						return fail("size-limit", "快照序列化输出超出最大字符预算");
					}
					const clonedArr = mode.cloneValue ? new Array<unknown>(obj.length) : null;
					assign?.(clonedArr);
					ancestors.add(obj);
					stack.push({ kind: "array-end", obj });
					for (let i = obj.length - 1; i >= 0; i--) {
						const elemAssign = clonedArr
							? (cloned: unknown) => {
									clonedArr[i] = cloned;
							  }
							: undefined;
						if (!Object.prototype.hasOwnProperty.call(obj, i)) {
							stack.push({
								kind: "value",
								value: undefined,
								depth: depth + 1,
								assign: elemAssign,
							});
						} else {
							stack.push({
								kind: "value",
								value: obj[i],
								depth: depth + 1,
								assign: elemAssign,
							});
						}
						if (i > 0) {
							stack.push({ kind: "array-sep" });
						}
					}
					continue;
				}

				if (isPlainObject(obj)) {
					const remainingNodes = maxNodes - nodesVisited;
					const keys: string[] = [];
					let minObjectChars = 1;
					for (const key in obj) {
						if (!Object.prototype.hasOwnProperty.call(obj, key)) {
							continue;
						}
						if (depth >= maxDepth) {
							return fail("depth-limit", "快照嵌套深度超出限制");
						}
						if (keys.length >= remainingNodes) {
							return fail("node-limit", "快照对象键数超出节点预算");
						}
						minObjectChars += key.length + 5;
						if (charCount + minObjectChars > maxChars) {
							return fail("size-limit", "快照序列化输出超出最大字符预算");
						}
						keys.push(key);
					}
					if (keys.length === 0) {
						if (!append("{}")) {
							return fail("size-limit", "快照序列化输出超出最大字符预算");
						}
						assign?.({});
						continue;
					}
					keys.sort();
					if (!append("{")) {
						return fail("size-limit", "快照序列化输出超出最大字符预算");
					}
					const clonedObj: Record<string, unknown> | null = mode.cloneValue
						? {}
						: null;
					assign?.(clonedObj);
					const recordTopKeys = mode.collectTopLevel && depth === 0;
					ancestors.add(obj);
					stack.push({ kind: "object-end", obj });
					for (let i = keys.length - 1; i >= 0; i--) {
						const key = keys[i];
						if (recordTopKeys) {
							stack.push({ kind: "top-key-end", key });
						}
						stack.push({
							kind: "value",
							value: obj[key],
							depth: depth + 1,
							assign: clonedObj
								? (cloned: unknown) => {
										Object.defineProperty(clonedObj, key, {
											value: cloned,
											enumerable: true,
											configurable: true,
											writable: true,
										});
								  }
								: undefined,
						});
						if (recordTopKeys) {
							stack.push({ kind: "top-key-start", key });
						}
						stack.push({ kind: "object-key", key });
						if (i > 0) {
							stack.push({ kind: "object-sep" });
						}
					}
					continue;
				}

				return fail("unsupported-value", "快照包含非普通对象或不支持的内置类型");
			}

			return fail("unsupported-value", "快照包含未知不支持值");
		}

		return {
			ok: true,
			status: "ok",
			canonical: parts.join(""),
			nodesVisited,
			maxDepthObserved,
			topLevelCanonicals,
			detachedValue,
		};
	} catch {
		return fail("unsupported-value", "快照读取值时发生异常");
	} finally {
		ancestors.clear();
	}
}

/**
 * 迭代式有界规范化序列化器：
 * - 使用显式帧栈代替递归，15,000 层嵌套也不会触发 RangeError；
 * - 对循环引用、BigInt、Symbol、Function、非有限数（NaN/Infinity/-Infinity）、
 *   无效 Date、非普通对象及超出深度/节点/字符预算的值一律快速失败（fail-closed）；
 * - 对正常合法值输出与既有规范形式完全一致的字符串；
 * - 绝不返回冒充有效快照的常量哨兵，也不抛出未捕获异常。
 */
export function createBoundedValueSnapshot(
	root: unknown,
	options: BoundedSnapshotOptions = {},
): BoundedSnapshotResult {
	const res = runBoundedSnapshot(root, options, {
		collectTopLevel: false,
		cloneValue: false,
	});
	return {
		ok: res.ok,
		status: res.status,
		canonical: res.canonical,
		...(res.reason !== undefined ? { reason: res.reason } : {}),
		nodesVisited: res.nodesVisited,
		maxDepthObserved: res.maxDepthObserved,
	};
}

/**
 * 仅接受普通 Frontmatter 对象并生成有界规范化快照。
 * 非普通对象、循环引用、超限或不支持的值一律返回 ok=false，绝不抛错或返回假匹配哨兵。
 */
export function createBoundedFrontmatterSnapshot(
	frontmatter: unknown,
	options: BoundedSnapshotOptions = {},
): BoundedSnapshotResult {
	try {
		if (!isPlainObject(frontmatter)) {
			return {
				ok: false,
				status: "not-plain-object",
				canonical: null,
				reason: "Frontmatter 不是普通对象",
				nodesVisited: 0,
				maxDepthObserved: 0,
			};
		}
	} catch {
		return {
			ok: false,
			status: "unsupported-value",
			canonical: null,
			reason: "读取 Frontmatter 对象时发生异常",
			nodesVisited: 0,
			maxDepthObserved: 0,
		};
	}
	return createBoundedValueSnapshot(frontmatter, options);
}

/**
 * 在验证普通 Frontmatter 对象时同步记录各顶层键的规范快照，
 * 以便调用方在后续提取字段时检测重读变化或抛出异常并消除可变引用间隙。
 */
export function createBoundedFrontmatterSnapshotWithFields(
	frontmatter: unknown,
	options: BoundedSnapshotOptions = {},
): BoundedFrontmatterFieldsResult {
	try {
		if (!isPlainObject(frontmatter)) {
			return {
				ok: false,
				status: "not-plain-object",
				canonical: null,
				reason: "Frontmatter 不是普通对象",
				nodesVisited: 0,
				maxDepthObserved: 0,
				topLevelCanonicals: null,
			};
		}
	} catch {
		return {
			ok: false,
			status: "unsupported-value",
			canonical: null,
			reason: "读取 Frontmatter 对象时发生异常",
			nodesVisited: 0,
			maxDepthObserved: 0,
			topLevelCanonicals: null,
		};
	}
	const res = runBoundedSnapshot(frontmatter, options, {
		collectTopLevel: true,
		cloneValue: false,
	});
	return {
		ok: res.ok,
		status: res.status,
		canonical: res.canonical,
		...(res.reason !== undefined ? { reason: res.reason } : {}),
		nodesVisited: res.nodesVisited,
		maxDepthObserved: res.maxDepthObserved,
		topLevelCanonicals: res.topLevelCanonicals,
	};
}

/**
 * 有界验证单个值并生成脱离原对象引用的纯 JS 副本与 SHA-256 摘要。
 */
export function captureBoundedValue(
	value: unknown,
	options: BoundedSnapshotOptions = {},
): BoundedCapturedValueResult {
	const res = runBoundedSnapshot(value, options, {
		collectTopLevel: false,
		cloneValue: true,
	});
	if (!res.ok || res.canonical === null) {
		return {
			ok: false,
			status: res.status,
			canonical: null,
			...(res.reason !== undefined ? { reason: res.reason } : {}),
			nodesVisited: res.nodesVisited,
			maxDepthObserved: res.maxDepthObserved,
			value: undefined,
			digest: null,
		};
	}
	return {
		ok: true,
		status: "ok",
		canonical: res.canonical,
		nodesVisited: res.nodesVisited,
		maxDepthObserved: res.maxDepthObserved,
		value: res.detachedValue,
		digest: sha256HexPure(res.canonical),
	};
}

/**
 * 安全读取单个 Frontmatter 字段：捕获 getter/Proxy 异常、比对顶层规范快照，
 * 并返回脱离原始对象引用的纯 JS 副本与摘要，失败时一律 fail-closed。
 */
export function readVerifiedFrontmatterField(
	frontmatter: Record<string, unknown>,
	key: string,
	topLevelCanonicals: ReadonlyMap<string, string>,
	options: BoundedSnapshotOptions = {},
): VerifiedFieldRead {
	try {
		const present = Object.prototype.hasOwnProperty.call(frontmatter, key);
		if (present !== topLevelCanonicals.has(key)) {
			return {
				ok: false,
				present: false,
				value: undefined,
				canonical: null,
				digest: null,
			};
		}
		const raw = present ? frontmatter[key] : undefined;
		const captured = captureBoundedValue(raw, options);
		if (
			!captured.ok ||
			captured.canonical === null ||
			captured.digest === null
		) {
			return {
				ok: false,
				present: false,
				value: undefined,
				canonical: null,
				digest: null,
			};
		}
		if (present && topLevelCanonicals.get(key) !== captured.canonical) {
			return {
				ok: false,
				present: false,
				value: undefined,
				canonical: null,
				digest: null,
			};
		}
		return {
			ok: true,
			present,
			value: captured.value,
			canonical: captured.canonical,
			digest: captured.digest,
		};
	} catch {
		return {
			ok: false,
			present: false,
			value: undefined,
			canonical: null,
			digest: null,
		};
	}
}

/**
 * 为单个字段或对象计算固定长度 SHA-256 摘要（O(1) 体积），用于批量计划与重验。
 */
export function boundedValueDigest(
	value: unknown,
	options: BoundedSnapshotOptions = {},
): BoundedDigestResult {
	const snap = createBoundedValueSnapshot(value, options);
	if (!snap.ok || snap.canonical === null) {
		return {
			ok: false,
			status: snap.status,
			digest: null,
			reason: snap.reason,
			nodesVisited: snap.nodesVisited,
			maxDepthObserved: snap.maxDepthObserved,
		};
	}
	return {
		ok: true,
		status: "ok",
		digest: sha256HexPure(snap.canonical),
		nodesVisited: snap.nodesVisited,
		maxDepthObserved: snap.maxDepthObserved,
	};
}
