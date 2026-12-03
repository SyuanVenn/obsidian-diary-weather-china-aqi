import type { TFile } from "obsidian";
import type { RequestSignal } from "../api/requestQueue";

export type TaskKind =
	| "fill"
	| "force-fill"
	| "archive-update"
	| "auto-fill"
	| "batch"
	| "batch-plan"
	| "batch-preview"
	| "adopt-preview"
	| "adopt-confirm"
	| "rollback-preview"
	| "rollback-confirm"
	| "remove-preview"
	| "remove-confirm"
	| "migrate";

export class TaskCancelledError extends Error {
	readonly kind = "cancelled" as const;
	readonly reason?: string;

	constructor(message = "任务已取消", reason?: string) {
		super(message);
		this.name = "TaskCancelledError";
		this.reason = reason;
	}
}

export function isCancelledError(error: unknown): boolean {
	if (error instanceof TaskCancelledError) {
		return true;
	}
	return (
		error instanceof Error &&
		(error as { kind?: unknown }).kind === "cancelled"
	);
}

/**
 * 统一读取当前毫秒时间戳：测试中优先读取 FakeClock 替换的 window.moment，
 * 生产环境回退到 Date.now()。
 */
export function currentEpochNowMs(): number {
	if (typeof window !== "undefined" && typeof window.moment === "function") {
		return window.moment().valueOf();
	}
	return Date.now();
}

function scheduleTimer(fn: () => void, ms: number): unknown {
	if (typeof window !== "undefined" && typeof window.setTimeout === "function") {
		return window.setTimeout(fn, ms);
	}
	return setTimeout(fn, ms);
}

function cancelTimer(handle: unknown): void {
	if (typeof window !== "undefined" && typeof window.clearTimeout === "function") {
		window.clearTimeout(handle as number);
		return;
	}
	clearTimeout(handle as ReturnType<typeof setTimeout>);
}

/**
 * 可组合的任务生命周期与取消令牌：
 * - 绑定到创建时的插件 generation；generation 失效或插件卸载后立刻视为已取消；
 * - 实现 RequestSignal，可直接透传到 RequestQueue / Open-Meteo；
 * - 拥有任务内定时器与子令牌，取消或销毁时立即清理，不泄漏回调。
 */
export class TaskToken implements RequestSignal {
	readonly id: number;
	readonly generation: number;
	readonly kind: TaskKind;
	readonly label?: string;

	private _cancelled: boolean;
	private _disposed = false;
	private _cancelReason?: string;
	private readonly abortListeners = new Set<() => void>();
	private readonly ownedTimers = new Set<unknown>();
	private readonly children = new Set<TaskToken>();
	private readonly isCurrentGen: (gen: number) => boolean;
	private readonly nextId: () => number;
	private readonly onDisposeCb?: () => void;

	constructor(options: {
		id: number;
		generation: number;
		kind: TaskKind;
		label?: string;
		cancelled?: boolean;
		reason?: string;
		isCurrentGeneration: (gen: number) => boolean;
		nextId: () => number;
		onDispose?: () => void;
	}) {
		this.id = options.id;
		this.generation = options.generation;
		this.kind = options.kind;
		this.label = options.label;
		this._cancelled = options.cancelled === true;
		this._cancelReason = options.reason;
		this.isCurrentGen = options.isCurrentGeneration;
		this.nextId = options.nextId;
		this.onDisposeCb = options.onDispose;
	}

	get aborted(): boolean {
		return this._cancelled || !this.isCurrentGen(this.generation);
	}

	get reason(): string | undefined {
		if (this._cancelReason !== undefined) {
			return this._cancelReason;
		}
		return !this.isCurrentGen(this.generation)
			? "generation-invalidated"
			: undefined;
	}

	isCancelled(): boolean {
		return this.aborted;
	}

	isStale(): boolean {
		return !this.isCurrentGen(this.generation);
	}

	throwIfCancelled(): void {
		if (this.aborted) {
			const message =
				this.reason === "plugin-unloaded"
					? "插件已卸载，任务已取消"
					: "任务已取消";
			throw new TaskCancelledError(message, this.reason);
		}
	}

	addEventListener(type: "abort", listener: () => void): void {
		if (type === "abort") {
			this.abortListeners.add(listener);
		}
	}

	removeEventListener(type: "abort", listener: () => void): void {
		if (type === "abort") {
			this.abortListeners.delete(listener);
		}
	}

	onCancel(listener: () => void): () => void {
		this.abortListeners.add(listener);
		return () => {
			this.abortListeners.delete(listener);
		};
	}

	cancel(reason = "user-cancelled"): void {
		const firstCancel = !this._cancelled;
		if (firstCancel) {
			this._cancelled = true;
			this._cancelReason = reason;
		}

		for (const timer of this.ownedTimers) {
			cancelTimer(timer);
		}
		this.ownedTimers.clear();

		for (const child of Array.from(this.children)) {
			child.cancel(reason);
		}

		if (firstCancel) {
			const listeners = Array.from(this.abortListeners);
			this.abortListeners.clear();
			for (const listener of listeners) {
				try {
					listener();
				} catch {
					// 取消通知互不阻塞，确保所有等待者与子任务都被清理。
				}
			}
		}

		this.dispose();
	}

	dispose(): void {
		if (this._disposed) {
			return;
		}
		this._disposed = true;
		for (const timer of this.ownedTimers) {
			cancelTimer(timer);
		}
		this.ownedTimers.clear();
		this.abortListeners.clear();
		this.children.clear();
		this.onDisposeCb?.();
	}

	createChild(kind: TaskKind = this.kind, label?: string): TaskToken {
		const cancelled = this.aborted;
		const child = new TaskToken({
			id: this.nextId(),
			generation: this.generation,
			kind,
			label: label ?? this.label,
			cancelled,
			reason: cancelled ? this.reason : undefined,
			isCurrentGeneration: this.isCurrentGen,
			nextId: this.nextId,
			onDispose: () => {
				this.children.delete(child);
			},
		});
		if (!cancelled && !this._disposed) {
			this.children.add(child);
		}
		return child;
	}

	sleep(ms: number): Promise<void> {
		if (this.aborted) {
			return Promise.reject(
				new TaskCancelledError(
					this.reason === "plugin-unloaded"
						? "插件已卸载，任务已取消"
						: "任务已取消",
					this.reason,
				),
			);
		}
		return new Promise<void>((resolve, reject) => {
			let settled = false;
			let unsubscribe: () => void = () => {};
			const timer = scheduleTimer(() => {
				if (settled) {
					return;
				}
				settled = true;
				this.ownedTimers.delete(timer);
				unsubscribe();
				if (this.aborted) {
					reject(new TaskCancelledError("任务已取消", this.reason));
				} else {
					resolve();
				}
			}, Math.max(0, ms));

			this.ownedTimers.add(timer);
			unsubscribe = this.onCancel(() => {
				if (settled) {
					return;
				}
				settled = true;
				cancelTimer(timer);
				this.ownedTimers.delete(timer);
				reject(new TaskCancelledError("任务已取消", this.reason));
			});
		});
	}

	/**
	 * 注册受令牌管理的单次定时器：取消或销毁令牌时自动清除，防止泄漏。
	 * 返回可幂等调用的取消函数。
	 */
	scheduleTimeout(fn: () => void, ms: number): () => void {
		if (this.aborted || this._disposed) {
			return () => {};
		}
		let done = false;
		const timer = scheduleTimer(() => {
			if (done) {
				return;
			}
			done = true;
			this.ownedTimers.delete(timer);
			if (!this.aborted && !this._disposed) {
				fn();
			}
		}, Math.max(0, ms));
		this.ownedTimers.add(timer);
		return () => {
			if (done) {
				return;
			}
			done = true;
			cancelTimer(timer);
			this.ownedTimers.delete(timer);
		};
	}
}

/**
 * 独立于插件实例创建的任务令牌，便于单测直接驱动取消语义。
 */
export function createTaskToken(
	kind: TaskKind = "fill",
	label?: string,
): TaskToken {
	let seq = 1;
	return new TaskToken({
		id: seq++,
		generation: 1,
		kind,
		label,
		isCurrentGeneration: (gen) => gen === 1,
		nextId: () => seq++,
	});
}

/**
 * 插件级任务生命周期管理器：
 * - 维护单调递增的 generation；
 * - unload 时先使 generation 失效，再取消全部活动任务/定时器/注册清理器；
 * - 维护基于 TFile 对象身份与令牌所有权的文件锁，旧世代 finally 绝不解锁新世代。
 */
export class TaskLifecycleManager {
	private loaded = false;
	private generationCounter = 0;
	private activeGeneration = 0;
	private taskCounter = 0;
	private readonly activeTasks = new Set<TaskToken>();
	private readonly fileLocks = new Map<TFile, TaskToken>();
	private readonly unloadHooks = new Set<() => void>();

	get generation(): number {
		return this.activeGeneration;
	}

	isLoaded(): boolean {
		return this.loaded && this.activeGeneration > 0;
	}

	isGenerationCurrent(generation: number): boolean {
		return (
			this.loaded &&
			generation > 0 &&
			generation === this.activeGeneration
		);
	}

	startGeneration(): number {
		if (this.loaded || this.activeTasks.size > 0 || this.unloadHooks.size > 0) {
			this.invalidateAndUnload();
		}
		this.generationCounter += 1;
		this.activeGeneration = this.generationCounter;
		this.loaded = true;
		return this.activeGeneration;
	}

	/**
	 * 卸载清理：严格先失效 generation，再清理所有归属资源；完全幂等。
	 */
	invalidateAndUnload(): void {
		this.loaded = false;
		this.activeGeneration = 0;
		this.fileLocks.clear();

		const tasks = Array.from(this.activeTasks);
		this.activeTasks.clear();
		for (const task of tasks) {
			task.cancel("plugin-unloaded");
		}

		const hooks = Array.from(this.unloadHooks);
		this.unloadHooks.clear();
		for (const hook of hooks) {
			try {
				hook();
			} catch {
				// 卸载清理必须尽力完成全部资源释放。
			}
		}
	}

	registerCleanup(hook: () => void): () => void {
		if (!this.isLoaded()) {
			try {
				hook();
			} catch {
				// ignore
			}
			return () => {};
		}
		this.unloadHooks.add(hook);
		return () => {
			this.unloadHooks.delete(hook);
		};
	}

	createTask(kind: TaskKind, label?: string): TaskToken {
		const id = ++this.taskCounter;
		if (!this.isLoaded()) {
			return new TaskToken({
				id,
				generation: 0,
				kind,
				label,
				cancelled: true,
				reason: "plugin-unloaded",
				isCurrentGeneration: (gen) => this.isGenerationCurrent(gen),
				nextId: () => ++this.taskCounter,
			});
		}
		const token = new TaskToken({
			id,
			generation: this.activeGeneration,
			kind,
			label,
			isCurrentGeneration: (gen) => this.isGenerationCurrent(gen),
			nextId: () => ++this.taskCounter,
			onDispose: () => {
				this.activeTasks.delete(token);
			},
		});
		this.activeTasks.add(token);
		return token;
	}

	cancelAll(reason = "user-cancelled"): number {
		const tasks = Array.from(this.activeTasks);
		let count = 0;
		for (const task of tasks) {
			if (!task.isCancelled()) {
				count++;
			}
			task.cancel(reason);
		}
		return count;
	}

	cancelTask(taskId: number, reason = "user-cancelled"): boolean {
		for (const task of this.activeTasks) {
			if (task.id === taskId) {
				task.cancel(reason);
				return true;
			}
		}
		return false;
	}

	activeTaskCount(): number {
		return this.activeTasks.size;
	}

	getActiveTasks(): ReadonlyArray<{
		id: number;
		kind: TaskKind;
		generation: number;
		label?: string;
	}> {
		return Array.from(this.activeTasks, (task) => ({
			id: task.id,
			kind: task.kind,
			generation: task.generation,
			...(task.label !== undefined ? { label: task.label } : {}),
		}));
	}

	tryAcquireFileLock(file: TFile, token: TaskToken): boolean {
		if (token.isCancelled()) {
			return false;
		}
		const holder = this.fileLocks.get(file);
		if (holder && this.isGenerationCurrent(holder.generation)) {
			return false;
		}
		this.fileLocks.set(file, token);
		return true;
	}

	releaseFileLock(file: TFile, token: TaskToken): void {
		if (this.fileLocks.get(file) === token) {
			this.fileLocks.delete(file);
		}
	}

	hasFileLock(file: TFile): boolean {
		const holder = this.fileLocks.get(file);
		return Boolean(holder && this.isGenerationCurrent(holder.generation));
	}
}
