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

type Frame =
	| { kind: "value"; value: unknown; depth: number }
	| { kind: "array-sep" }
	| { kind: "array-end"; obj: object }
	| { kind: "object-key"; key: string }
	| { kind: "object-sep" }
	| { kind: "object-end"; obj: object };

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype = Object.getPrototypeOf(value);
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
export function createBoundedValueSnapshot(
	root: unknown,
	options: BoundedSnapshotOptions = {},
): BoundedSnapshotResult {
	const maxDepth = clampPositiveInt(options.maxDepth, SNAPSHOT_MAX_DEPTH);
	const maxNodes = clampPositiveInt(options.maxNodes, SNAPSHOT_MAX_NODES);
	const maxChars = clampPositiveInt(options.maxChars, SNAPSHOT_MAX_CHARS);

	const parts: string[] = [];
	let charCount = 0;
	let nodesVisited = 0;
	let maxDepthObserved = 0;
	const ancestors = new Set<object>();
	const stack: Frame[] = [{ kind: "value", value: root, depth: 0 }];

	const fail = (
		status: Exclude<BoundedSnapshotStatus, "ok">,
		reason: string,
	): BoundedSnapshotResult => {
		ancestors.clear();
		return {
			ok: false,
			status,
			canonical: null,
			reason,
			nodesVisited,
			maxDepthObserved,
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

			const { value, depth } = frame;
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
				continue;
			}
			if (value === null) {
				if (!append("null")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
				continue;
			}
			const valueType = typeof value;
			if (valueType === "boolean") {
				if (!append(value ? "true" : "false")) {
					return fail("size-limit", "快照序列化输出超出最大字符预算");
				}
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
					ancestors.add(obj);
					stack.push({ kind: "array-end", obj });
					for (let i = obj.length - 1; i >= 0; i--) {
						if (!Object.prototype.hasOwnProperty.call(obj, i)) {
							stack.push({ kind: "value", value: undefined, depth: depth + 1 });
						} else {
							stack.push({ kind: "value", value: obj[i], depth: depth + 1 });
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
						continue;
					}
					keys.sort();
					if (!append("{")) {
						return fail("size-limit", "快照序列化输出超出最大字符预算");
					}
					ancestors.add(obj);
					stack.push({ kind: "object-end", obj });
					for (let i = keys.length - 1; i >= 0; i--) {
						const key = keys[i];
						stack.push({
							kind: "value",
							value: obj[key],
							depth: depth + 1,
						});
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
		};
	} catch {
		return fail("unsupported-value", "快照读取值时发生异常");
	} finally {
		ancestors.clear();
	}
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
