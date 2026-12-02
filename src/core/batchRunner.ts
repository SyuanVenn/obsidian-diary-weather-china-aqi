import type { App, TFile } from "obsidian";
import type { PluginSettings } from "../settings";
import type { CityLocation } from "../types";
import {
	revalidateBatchRowFrontmatter,
	revalidateBatchRowPrecondition,
	validateBatchCityResolution,
} from "./batchPlanner";
import type { BatchPlan, BatchPlanRow } from "./batchPlanner";
import { fillNote, toErrorMessage } from "./noteProcessor";
import type { BatchNoteGuard, FillResult } from "./noteProcessor";
import { TaskLifecycleManager, isCancelledError } from "./taskLifecycle";
import type { TaskToken } from "./taskLifecycle";

export const DEFAULT_BATCH_DELAY_MS = 500;
export const DEFAULT_BATCH_CONCURRENCY = 1;
export const MAX_BATCH_CONCURRENCY = 2;

export interface BatchResult {
	status: "completed" | "cancelled" | "aborted";
	total: number;
	processed: number;
	success: number;
	partial: number;
	failed: number;
	conflict: number;
	skipped: number;
	unchanged: number;
	cancelled: number;
	notStarted: number;
	committedFiles: number;
	committedFields: number;
}

export interface BatchProgressSnapshot {
	status: "running" | "cancelling" | "completed" | "cancelled" | "aborted";
	total: number;
	processed: number;
	notStarted: number;
	success: number;
	partial: number;
	failed: number;
	conflict: number;
	skipped: number;
	unchanged: number;
	cancelled: number;
	committedFiles: number;
	committedFields: number;
	currentPath?: string;
}

export interface BatchRunnerDeps {
	app: App;
	lifecycle: TaskLifecycleManager;
	getSettings: () => PluginSettings;
	getSettingsVersion: () => number;
	cacheLocation: (
		name: string,
		location: CityLocation,
		configVersion: number,
		token?: TaskToken,
	) => Promise<CityLocation | null>;
}

export interface BatchRunOptions {
	plan: BatchPlan;
	selectedRows: readonly BatchPlanRow[];
	batchToken: TaskToken;
	concurrency?: number;
	delayMs?: number;
	onProgress?: (snapshot: BatchProgressSnapshot) => void;
}

function clampConcurrency(value: number | undefined): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return DEFAULT_BATCH_CONCURRENCY;
	}
	return Math.min(MAX_BATCH_CONCURRENCY, Math.max(1, Math.floor(value)));
}

function clampDelayMs(value: number | undefined): number {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
		return DEFAULT_BATCH_DELAY_MS;
	}
	return Math.floor(value);
}

export function emptyBatchResult(
	status: BatchResult["status"],
	total = 0,
	notStarted = 0,
): BatchResult {
	return {
		status,
		total,
		processed: 0,
		success: 0,
		partial: 0,
		failed: 0,
		conflict: 0,
		skipped: 0,
		unchanged: 0,
		cancelled: 0,
		notStarted,
		committedFiles: 0,
		committedFields: 0,
	};
}

/**
 * 有界批量执行器：
 * - 使用固定小规模工作池（默认串行 1，最多 2），绝不对 1000 篇笔记同时 Promise.all；
 * - 每篇笔记独立生命周期子令牌 + TFile 对象锁 + 独立 processFrontMatter 事务；
 * - 每篇执行前与提交回调内均依据预览冻结计划快照同步复验，防止配置/文件/缓存漂移；
 * - 取消立即停止后续排队与睡眠，并如实保留已完成写入与统计计数。
 */
export async function runBatchPlan(
	deps: BatchRunnerDeps,
	options: BatchRunOptions,
): Promise<BatchResult> {
	const { plan, selectedRows, batchToken, onProgress } = options;
	const total = selectedRows.length;
	const concurrency = clampConcurrency(options.concurrency);
	const delayMs = clampDelayMs(options.delayMs);

	if (total === 0) {
		return emptyBatchResult("completed", 0, 0);
	}
	if (
		batchToken.isCancelled() ||
		!deps.lifecycle.isGenerationCurrent(plan.generation)
	) {
		return emptyBatchResult("cancelled", total, total);
	}

	let processed = 0;
	let success = 0;
	let partial = 0;
	let failed = 0;
	let conflict = 0;
	let skipped = 0;
	let unchanged = 0;
	let cancelled = 0;
	let committedFiles = 0;
	let committedFields = 0;
	let wasCancelled = false;
	let nextIndex = 0;

	const batchResolvedCities = new Map<string, string>();

	const emitProgress = (
		status: BatchProgressSnapshot["status"],
		currentPath?: string,
	): void => {
		if (!onProgress) {
			return;
		}
		onProgress({
			status,
			total,
			processed,
			notStarted: Math.max(0, total - processed),
			success,
			partial,
			failed,
			conflict,
			skipped,
			unchanged,
			cancelled,
			committedFiles,
			committedFields,
			...(currentPath ? { currentPath } : {}),
		});
	};

	const unsubscribeCancel = batchToken.onCancel(() => {
		wasCancelled = true;
		emitProgress("cancelling");
	});

	emitProgress("running");

	const executeSingleRow = async (row: BatchPlanRow): Promise<void> => {
		if (
			batchToken.isCancelled() ||
			!deps.lifecycle.isGenerationCurrent(batchToken.generation)
		) {
			wasCancelled = true;
			return;
		}

		const precondition = row.precondition;
		if (!row.eligible || !precondition) {
			skipped += 1;
			processed += 1;
			emitProgress("running", row.path);
			return;
		}

		emitProgress("running", row.path);

		const rowToken = batchToken.createChild("fill", row.path);
		if (rowToken.isCancelled()) {
			rowToken.dispose();
			wasCancelled = true;
			return;
		}

		const file: TFile = precondition.file;
		if (!deps.lifecycle.tryAcquireFileLock(file, rowToken)) {
			rowToken.dispose();
			skipped += 1;
			processed += 1;
			emitProgress("running", row.path);
			return;
		}

		try {
			const validatePre = (
				hasFrontmatter = false,
				frontmatterOverride?: unknown,
			): string | null => {
				if (rowToken.isCancelled()) {
					return "任务已取消，未写入";
				}
				if (!deps.lifecycle.isGenerationCurrent(plan.generation)) {
					return "预览已过期（插件已重载或配置世代已切换），未写入";
				}
				return revalidateBatchRowPrecondition({
					app: deps.app,
					settings: deps.getSettings(),
					settingsVersion: deps.getSettingsVersion(),
					config: plan.config,
					precondition,
					batchResolvedCities,
					...(hasFrontmatter
						? { hasFrontmatter: true, frontmatter: frontmatterOverride }
						: {}),
				});
			};

			const initialErr = validatePre(false);
			if (rowToken.isCancelled()) {
				wasCancelled = true;
				cancelled += 1;
				processed += 1;
				return;
			}
			if (initialErr !== null) {
				conflict += 1;
				processed += 1;
				return;
			}

			const allowedWriteKeys = new Set<string>(precondition.allowedWriteKeys);
			const batchGuard: BatchNoteGuard = {
				allowedWriteKeys,
				validatePreRequest: (...args: unknown[]) =>
					args.length > 0 ? validatePre(true, args[0]) : validatePre(false),
				validateFrontmatter: (fm) => {
					if (rowToken.isCancelled()) {
						return "任务已取消，未写入";
					}
					if (!deps.lifecycle.isGenerationCurrent(plan.generation)) {
						return "预览已过期（插件已重载或配置世代已切换），未写入";
					}
					return revalidateBatchRowFrontmatter(fm, plan.config, precondition);
				},
				validateCityResolution: (alias, record) => {
					if (rowToken.isCancelled()) {
						return "任务已取消，未写入";
					}
					if (!deps.lifecycle.isGenerationCurrent(plan.generation)) {
						return "预览已过期（插件已重载或配置世代已切换），未写入";
					}
					return validateBatchCityResolution(
						precondition,
						alias,
						record,
						batchResolvedCities,
					);
				},
				validateInTransaction: (fm) => {
					const preErr = validatePre(false);
					if (preErr !== null) {
						return preErr;
					}
					return revalidateBatchRowFrontmatter(fm, plan.config, precondition);
				},
			};

			const result: FillResult = await fillNote(
				{
					app: deps.app,
					settings: deps.getSettings(),
					cacheLocation: (name, location, version, cacheToken) =>
						deps.cacheLocation(name, location, version, cacheToken ?? rowToken),
					getSettingsVersion: deps.getSettingsVersion,
					token: rowToken,
					batchGuard,
				},
				file,
				false,
			);

			if (result.updated.length > 0) {
				committedFiles += 1;
				committedFields += result.updated.length;
			}

			if (result.status === "success") {
				success += 1;
			} else if (result.status === "partial") {
				partial += 1;
			} else if (result.status === "failed") {
				failed += 1;
			} else if (result.status === "conflict") {
				conflict += 1;
			} else if (result.status === "busy" || result.status === "skipped") {
				skipped += 1;
			} else if (result.status === "unchanged") {
				unchanged += 1;
			} else if (result.status === "cancelled") {
				cancelled += 1;
				wasCancelled = true;
			}

			if (deps.lifecycle.isGenerationCurrent(rowToken.generation)) {
				for (const notice of result.notices) {
					console.warn(`[Diary Weather] ${row.path}: ${notice}`);
				}
			}
			processed += 1;
		} catch (error) {
			if (isCancelledError(error) || rowToken.isCancelled()) {
				cancelled += 1;
				wasCancelled = true;
			} else {
				failed += 1;
				if (deps.lifecycle.isGenerationCurrent(rowToken.generation)) {
					console.error(
						`[Diary Weather] ${row.path}: ${toErrorMessage(error)}`,
					);
				}
			}
			processed += 1;
		} finally {
			deps.lifecycle.releaseFileLock(file, rowToken);
			rowToken.dispose();
		}

		emitProgress(
			batchToken.isCancelled() ? "cancelling" : "running",
			row.path,
		);
	};

	const runWorker = async (): Promise<void> => {
		for (;;) {
			if (
				batchToken.isCancelled() ||
				!deps.lifecycle.isGenerationCurrent(plan.generation)
			) {
				wasCancelled = true;
				break;
			}
			const index = nextIndex;
			if (index >= total) {
				break;
			}
			nextIndex += 1;

			await executeSingleRow(selectedRows[index]);

			if (
				batchToken.isCancelled() ||
				!deps.lifecycle.isGenerationCurrent(plan.generation)
			) {
				wasCancelled = true;
				break;
			}

			if (nextIndex < total && delayMs > 0) {
				try {
					await batchToken.sleep(delayMs);
				} catch (error) {
					if (isCancelledError(error) || batchToken.isCancelled()) {
						wasCancelled = true;
						break;
					}
					throw error;
				}
			}
		}
	};

	try {
		if (concurrency === 1) {
			await runWorker();
		} else {
			const workers: Array<Promise<void>> = [];
			for (let w = 0; w < concurrency; w++) {
				workers.push(runWorker());
			}
			await Promise.all(workers);
		}
	} finally {
		unsubscribeCancel();
		batchResolvedCities.clear();
	}

	const notStarted = Math.max(0, total - processed);
	const finalStatus: BatchResult["status"] =
		wasCancelled ||
		batchToken.isCancelled() ||
		cancelled > 0 ||
		notStarted > 0
			? "cancelled"
			: "completed";

	emitProgress(finalStatus === "cancelled" ? "cancelled" : "completed");

	return {
		status: finalStatus,
		total,
		processed,
		success,
		partial,
		failed,
		conflict,
		skipped,
		unchanged,
		cancelled,
		notStarted,
		committedFiles,
		committedFields,
	};
}
