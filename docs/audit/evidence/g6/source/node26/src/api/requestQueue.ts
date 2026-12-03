/**
 * 全局请求队列：有限并发、按配额暂停、有限重试/退避、熔断、去重与有界缓存。
 *
 * 底层 Obsidian 的 requestUrl 不支持 AbortController，因此取消只针对逻辑等待者；
 * 网络请求本身会继续，并在真正结束前继续占用并发槽位。
 */

export interface Scheduler {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
	now(): number;
}

export interface RequestSignal {
	readonly aborted: boolean;
	addEventListener?(type: "abort", listener: () => void): void;
	removeEventListener?(type: "abort", listener: () => void): void;
}

export interface Attempt<T> {
	result: Promise<T>;
	/** 底层网络请求真正结束的时间点；超时后仍可能悬而未决。 */
	settled?: Promise<void>;
	/** 仅清理逻辑超时定时器；不得释放并发槽位或伪造物理请求中止。 */
	cancelTimeout?: () => void;
}

export interface RetryDecision {
	retry: boolean;
	/** 原始 HTTP Retry-After；429 时优先于指数退避。 */
	retryAfter?: string;
	countCircuit?: boolean;
	/** 429 会按 Retry-After 暂停整个队列。 */
	pauseQuota?: boolean;
}

export interface RequestQueueOptions {
	/** 同时进行的网络请求上限，默认 2。 */
	maxConcurrency?: number;
	/** 总尝试次数（含首次），默认 4。 */
	maxAttempts?: number;
	baseBackoffMs?: number;
	maxBackoffMs?: number;
	jitterRatio?: number;
	/** Retry-After 的采纳上限，默认 5 分钟。 */
	maxRetryAfterMs?: number;
	/** 成功响应的缓存时间；0 表示禁用缓存。 */
	cacheTtlMs?: number;
	cacheMaxEntries?: number;
	/** 连续传输失败多少次后熔断；0 表示禁用。 */
	circuitFailureThreshold?: number;
	circuitCooldownMs?: number;
	/** 两次派发之间的最小间隔，用于按配额限速；0 表示不额外限速。 */
	minIntervalMs?: number;
	random?: () => number;
	scheduler?: Scheduler;
}

/** 队列内部的重试记录，便于诊断；不包含 URL 或正文等私密信息。 */
export interface RequestQueueStats {
	dispatches: number;
	retries: number;
	failures: number;
	circuitOpens: number;
}

export interface RequestRunOptions {
	signal?: RequestSignal;
	classify?: (error: unknown) => RetryDecision;
	annotateFailure?: (error: unknown, attempts: number) => void;
	cacheable?: boolean;
}

export type RequestQueueErrorKind = "cancelled" | "circuit-open";

export class RequestQueueError extends Error {
	readonly kind: RequestQueueErrorKind;
	readonly cause?: unknown;

	constructor(kind: RequestQueueErrorKind, message: string, cause?: unknown) {
		super(message);
		this.name = "RequestQueueError";
		this.kind = kind;
		this.cause = cause;
	}
}

const CANCELLED_MESSAGE = "请求已取消（仅取消逻辑任务，底层网络请求无法中止）";

const HTTP_DATE = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;

/** 解析 Retry-After 的两种协议格式：delta 秒与 HTTP 日期。 */
export function parseRetryAfter(value: string | undefined, now: number): number | undefined {
	if (typeof value !== "string") {
		return undefined;
	}
	const trimmed = value.trim();
	if (/^\d+$/.test(trimmed)) {
		return Number(trimmed) * 1000;
	}
	if (!HTTP_DATE.test(trimmed)) {
		return undefined;
	}
	const timestamp = Date.parse(trimmed);
	return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : undefined;
}

function defaultScheduler(): Scheduler {
	return {
		setTimeout(fn, ms) {
			if (typeof window !== "undefined" && typeof window.setTimeout === "function") {
				return window.setTimeout(fn, ms);
			}
			return setTimeout(fn, ms);
		},
		clearTimeout(handle) {
			if (typeof window !== "undefined" && typeof window.clearTimeout === "function") {
				window.clearTimeout(handle as number);
				return;
			}
			clearTimeout(handle as ReturnType<typeof setTimeout>);
		},
		now() {
			// 测试使用 FakeClock 替换 window.moment；生产环境为真实时间。
			if (typeof window !== "undefined" && window.moment) {
				return window.moment().valueOf();
			}
			return Date.now();
		},
	};
}

interface ResolvedOptions {
	maxConcurrency: number;
	maxAttempts: number;
	baseBackoffMs: number;
	maxBackoffMs: number;
	jitterRatio: number;
	maxRetryAfterMs: number;
	cacheTtlMs: number;
	cacheMaxEntries: number;
	circuitFailureThreshold: number;
	circuitCooldownMs: number;
	minIntervalMs: number;
	random: () => number;
	scheduler: Scheduler;
}

function integerAtLeast(value: number | undefined, fallback: number, minimum: number): number {
	return typeof value === "number" && Number.isFinite(value)
		? Math.max(minimum, Math.floor(value))
		: fallback;
}

function numberAtLeast(value: number | undefined, fallback: number, minimum: number): number {
	return typeof value === "number" && Number.isFinite(value)
		? Math.max(minimum, value)
		: fallback;
}

function resolveOptions(partial: Partial<RequestQueueOptions>, base?: ResolvedOptions): ResolvedOptions {
	const fallback = base ?? {
		maxConcurrency: 2,
		maxAttempts: 4,
		baseBackoffMs: 500,
		maxBackoffMs: 8_000,
		jitterRatio: 0.25,
		maxRetryAfterMs: 300_000,
		cacheTtlMs: 300_000,
		cacheMaxEntries: 64,
		circuitFailureThreshold: 5,
		circuitCooldownMs: 30_000,
		minIntervalMs: 0,
		random: Math.random,
		scheduler: defaultScheduler(),
	};
	const read = <K extends keyof ResolvedOptions>(key: K): ResolvedOptions[K] =>
		(partial[key] as ResolvedOptions[K] | undefined) ?? fallback[key];

	return {
		maxConcurrency: integerAtLeast(partial.maxConcurrency, fallback.maxConcurrency, 1),
		maxAttempts: integerAtLeast(partial.maxAttempts, fallback.maxAttempts, 1),
		baseBackoffMs: numberAtLeast(partial.baseBackoffMs, fallback.baseBackoffMs, 0),
		maxBackoffMs: numberAtLeast(partial.maxBackoffMs, fallback.maxBackoffMs, 0),
		jitterRatio:
			partial.jitterRatio === undefined
				? fallback.jitterRatio
				: Math.min(1, Math.max(0, partial.jitterRatio)),
		maxRetryAfterMs: numberAtLeast(
			partial.maxRetryAfterMs,
			fallback.maxRetryAfterMs,
			0,
		),
		cacheTtlMs: numberAtLeast(partial.cacheTtlMs, fallback.cacheTtlMs, 0),
		cacheMaxEntries: integerAtLeast(
			partial.cacheMaxEntries,
			fallback.cacheMaxEntries,
			1,
		),
		circuitFailureThreshold: integerAtLeast(
			partial.circuitFailureThreshold,
			fallback.circuitFailureThreshold,
			0,
		),
		circuitCooldownMs: numberAtLeast(
			partial.circuitCooldownMs,
			fallback.circuitCooldownMs,
			0,
		),
		minIntervalMs: numberAtLeast(partial.minIntervalMs, fallback.minIntervalMs, 0),
		random: read("random"),
		scheduler: read("scheduler"),
	};
}

interface Waiter {
	resolve: (value: unknown) => void;
	reject: (error: unknown) => void;
	signal?: RequestSignal;
	onAbort?: () => void;
	settled: boolean;
}

interface Job {
	key: string;
	epoch: number;
	createAttempt: () => Attempt<unknown>;
	classify: (error: unknown) => RetryDecision;
	annotateFailure?: (error: unknown, attempts: number) => void;
	waiters: Waiter[];
	attempts: number;
	readyAt: number;
	done: boolean;
	active: boolean;
	halfOpenProbe: boolean;
	cacheable: boolean;
	cancelTimeout?: () => void;
}

interface CacheEntry {
	value: unknown;
	expiresAt: number;
}

type CircuitState = "closed" | "open" | "half-open";

export class RequestQueue {
	private options: ResolvedOptions;
	private stateEpoch = 0;
	private readonly cache = new Map<string, CacheEntry>();
	private readonly inFlight = new Map<string, Job>();
	private readonly waiting: Job[] = [];
	private active = 0;
	private consecutiveFailures = 0;
	private circuit: CircuitState = "closed";
	private openUntil = 0;
	private halfOpenActive = 0;
	private quotaPauseUntil = 0;
	private nextDispatchAt = 0;
	private pumping = false;
	private pumpTimer: unknown;
	private pumpTimerAt: number | undefined;
	private readonly stats: RequestQueueStats = {
		dispatches: 0,
		retries: 0,
		failures: 0,
		circuitOpens: 0,
	};

	constructor(options: Partial<RequestQueueOptions> = {}) {
		this.options = resolveOptions(options);
	}

	configure(options: Partial<RequestQueueOptions>): void {
		this.options = resolveOptions(options, this.options);
	}

	/** 仅清空响应缓存（如插件卸载/重载时），保留进行中的物理槽位与限额状态。 */
	clearCache(): void {
		this.cache.clear();
	}

	/** 清空缓存、排队任务与熔断状态，但保留配置。 */
	resetState(): void {
		this.stateEpoch++;
		if (this.pumpTimer !== undefined) {
			this.options.scheduler.clearTimeout(this.pumpTimer);
			this.pumpTimer = undefined;
		}
		this.pumpTimerAt = undefined;
		const staleJobs = new Set<Job>([
			...this.waiting,
			...this.inFlight.values(),
		]);
		for (const job of staleJobs) {
			job.done = true;
			job.cancelTimeout?.();
			job.cancelTimeout = undefined;
			const waiters = job.waiters.splice(0);
			for (const waiter of waiters) {
				if (waiter.settled) {
					continue;
				}
				waiter.settled = true;
				this.removeAbortListener(waiter);
				waiter.reject(new RequestQueueError("cancelled", CANCELLED_MESSAGE));
			}
		}
		this.cache.clear();
		this.waiting.length = 0;
		this.inFlight.clear();
		this.active = 0;
		this.consecutiveFailures = 0;
		this.circuit = "closed";
		this.openUntil = 0;
		this.halfOpenActive = 0;
		this.quotaPauseUntil = 0;
		this.nextDispatchAt = 0;
		this.stats.dispatches = 0;
		this.stats.retries = 0;
		this.stats.failures = 0;
		this.stats.circuitOpens = 0;
	}

	getStats(): Readonly<RequestQueueStats> {
		return { ...this.stats };
	}

	/** 恢复默认配置并清空状态。 */
	reset(): void {
		this.options = resolveOptions({});
		this.resetState();
	}

	run<T>(
		key: string,
		createAttempt: () => Attempt<T>,
		options: RequestRunOptions = {},
	): Promise<T> {
		const signal = options.signal;
		if (signal?.aborted) {
			return Promise.reject(new RequestQueueError("cancelled", CANCELLED_MESSAGE));
		}

		const cached = this.readCache(key);
		if (cached.hit) {
			return Promise.resolve(cached.value as T);
		}

		if (this.circuit === "open") {
			if (this.options.scheduler.now() < this.openUntil) {
				return Promise.reject(
					new RequestQueueError("circuit-open", "请求队列已熔断，暂时拒绝新请求"),
				);
			}
			this.circuit = "half-open";
			this.halfOpenActive = 0;
		}

		let job = this.inFlight.get(key);
		if (!job) {
			job = {
				key,
				epoch: this.stateEpoch,
				createAttempt: createAttempt as () => Attempt<unknown>,
				classify: options.classify ?? (() => ({ retry: false })),
				annotateFailure: options.annotateFailure,
				waiters: [],
				attempts: 0,
				readyAt: this.options.scheduler.now(),
				done: false,
				active: false,
				halfOpenProbe: false,
				cacheable: options.cacheable !== false,
			};
			this.inFlight.set(key, job);
			this.waiting.push(job);
		}

		const target = job;
		const promise = new Promise<T>((resolve, reject) => {
			const waiter: Waiter = {
				resolve: resolve as (value: unknown) => void,
				reject,
				signal,
				settled: false,
			};
			if (signal?.addEventListener) {
				waiter.onAbort = () => this.abortWaiter(target, waiter);
				signal.addEventListener("abort", waiter.onAbort);
			}
			target.waiters.push(waiter);
		});

		this.pump();
		return promise;
	}

	private abortWaiter(job: Job, waiter: Waiter): void {
		if (waiter.settled) {
			return;
		}
		waiter.settled = true;
		this.removeAbortListener(waiter);
		const index = job.waiters.indexOf(waiter);
		if (index >= 0) {
			job.waiters.splice(index, 1);
		}
		waiter.reject(new RequestQueueError("cancelled", CANCELLED_MESSAGE));
		if (job.waiters.length === 0) {
			this.cancelJob(job);
		}
	}

	private cancelJob(job: Job): void {
		if (job.done) {
			return;
		}
		job.done = true;
		job.cancelTimeout?.();
		job.cancelTimeout = undefined;
		if (this.inFlight.get(job.key) === job) {
			this.inFlight.delete(job.key);
		}
		if (!job.active) {
			const index = this.waiting.indexOf(job);
			if (index >= 0) {
				this.waiting.splice(index, 1);
			}
			this.pump();
		}
	}

	private pump(): void {
		if (this.pumping) {
			return;
		}
		this.pumping = true;
		try {
			for (;;) {
				const now = this.now();
				this.pruneCancelled();

				if (this.circuit === "open") {
					if (now < this.openUntil) {
						this.schedulePumpAt(this.openUntil);
						return;
					}
					this.circuit = "half-open";
					this.halfOpenActive = 0;
				}
				if (this.circuit === "half-open" && this.halfOpenActive > 0) {
					return;
				}

				const limit =
					this.circuit === "half-open"
						? 1
						: Math.max(1, this.options.maxConcurrency);
				if (this.active >= limit) {
					return;
				}
				if (now < this.quotaPauseUntil) {
					this.schedulePumpAt(this.quotaPauseUntil);
					return;
				}
				if (this.nextDispatchAt > now) {
					this.schedulePumpAt(this.nextDispatchAt);
					return;
				}

				const index = this.waiting.findIndex((job) => job.readyAt <= now);
				if (index < 0) {
					let earliest: number | undefined;
					for (const job of this.waiting) {
						if (earliest === undefined || job.readyAt < earliest) {
							earliest = job.readyAt;
						}
					}
					if (earliest !== undefined) {
						this.schedulePumpAt(earliest);
					} else if (this.pumpTimer !== undefined) {
						this.options.scheduler.clearTimeout(this.pumpTimer);
						this.pumpTimer = undefined;
						this.pumpTimerAt = undefined;
					}
					return;
				}

				const [job] = this.waiting.splice(index, 1);
				this.startJob(job);
			}
		} finally {
			this.pumping = false;
		}
	}

	private startJob(job: Job): void {
		job.active = true;
		job.halfOpenProbe = this.circuit === "half-open";
		this.stats.dispatches++;
		this.active++;
		if (job.halfOpenProbe) {
			this.halfOpenActive++;
		}
		if (this.options.minIntervalMs > 0) {
			this.nextDispatchAt = this.now() + this.options.minIntervalMs;
		}
		void this.executeAttempt(job);
	}

	private async executeAttempt(job: Job): Promise<void> {
		job.attempts++;
		let attempt: Attempt<unknown>;
		try {
			attempt = job.createAttempt();
		} catch (error) {
			await this.handleFailure(job, error, Promise.resolve());
			return;
		}
		job.cancelTimeout = attempt.cancelTimeout;
		if (job.done) {
			job.cancelTimeout?.();
			job.cancelTimeout = undefined;
		}
		const settled = attempt.settled ?? attempt.result.then(() => undefined, () => undefined);
		let value: unknown;
		try {
			value = await attempt.result;
		} catch (error) {
			job.cancelTimeout = undefined;
			await this.handleFailure(job, error, settled);
			return;
		}
		job.cancelTimeout = undefined;
		await settled;
		this.finishSuccess(job, value);
	}

	private async handleFailure(job: Job, error: unknown, settled: Promise<void>): Promise<void> {
		if (job.epoch !== this.stateEpoch) {
			await settled;
			this.releaseSlot(job);
			return;
		}
		const decision = this.classify(job, error);
		const now = this.now();

		if (decision.pauseQuota) {
			const headerDelay = parseRetryAfter(decision.retryAfter, now);
			if (headerDelay !== undefined) {
				this.quotaPauseUntil = Math.max(
					this.quotaPauseUntil,
					now + Math.min(headerDelay, this.options.maxRetryAfterMs),
				);
			}
		}

		const retryable =
			decision.retry &&
			job.attempts < this.options.maxAttempts &&
			!job.done &&
			job.waiters.length > 0;

		if (!retryable) {
			this.finishFailure(job, error, decision);
			await settled;
			this.releaseSlot(job);
			if (job.epoch === this.stateEpoch) {
				this.pump();
			}
			return;
		}

		const delay = this.retryDelay(decision, job.attempts, now);
		this.stats.retries++;
		await settled;
		this.releaseSlot(job);
		if (job.epoch !== this.stateEpoch) {
			return;
		}
		if (job.done || job.waiters.length === 0) {
			if (this.inFlight.get(job.key) === job) {
				this.inFlight.delete(job.key);
			}
			this.pump();
			return;
		}

		job.active = false;
		job.readyAt = this.now() + delay;
		this.waiting.push(job);
		this.schedulePumpAt(job.readyAt);
		this.pump();
	}

	private finishSuccess(job: Job, value: unknown): void {
		if (job.epoch !== this.stateEpoch || job.done) {
			this.releaseSlot(job);
			if (job.epoch === this.stateEpoch) {
				this.pump();
			}
			return;
		}
		job.done = true;
		if (this.inFlight.get(job.key) === job) {
			this.inFlight.delete(job.key);
		}
		this.consecutiveFailures = 0;
		if (this.circuit === "half-open") {
			this.circuit = "closed";
		}
		if (job.cacheable) {
			this.writeCache(job.key, value);
		}
		const waiters = job.waiters.splice(0);
		for (const waiter of waiters) {
			if (waiter.settled) {
				continue;
			}
			waiter.settled = true;
			this.removeAbortListener(waiter);
			waiter.resolve(value);
		}
		this.releaseSlot(job);
		this.pump();
	}

	private finishFailure(job: Job, error: unknown, decision: RetryDecision): void {
		if (job.done) {
			return;
		}
		job.done = true;
		if (this.inFlight.get(job.key) === job) {
			this.inFlight.delete(job.key);
		}
		this.stats.failures++;
		job.annotateFailure?.(error, job.attempts);
		if (decision.countCircuit) {
			this.recordCircuitFailure();
		}
		const waiters = job.waiters.splice(0);
		for (const waiter of waiters) {
			if (waiter.settled) {
				continue;
			}
			waiter.settled = true;
			this.removeAbortListener(waiter);
			waiter.reject(error);
		}
	}

	private recordCircuitFailure(): void {
		this.consecutiveFailures++;
		const threshold = this.options.circuitFailureThreshold;
		if (this.circuit === "half-open" || (threshold > 0 && this.consecutiveFailures >= threshold)) {
			this.openCircuit();
		}
	}

	private openCircuit(): void {
		this.stats.circuitOpens++;
		this.circuit = "open";
		this.openUntil = this.now() + this.options.circuitCooldownMs;
		this.halfOpenActive = 0;
		this.rejectQueuedForCircuit();
	}

	private rejectQueuedForCircuit(): void {
		const queued = this.waiting.splice(0);
		for (const job of queued) {
			if (job.done) {
				continue;
			}
			job.done = true;
			if (this.inFlight.get(job.key) === job) {
				this.inFlight.delete(job.key);
			}
			for (const waiter of job.waiters.splice(0)) {
				if (waiter.settled) {
					continue;
				}
				waiter.settled = true;
				this.removeAbortListener(waiter);
				waiter.reject(
					new RequestQueueError("circuit-open", "请求队列已熔断，暂时拒绝新请求"),
				);
			}
		}
	}

	private releaseSlot(job: Job): void {
		job.active = false;
		if (job.epoch !== this.stateEpoch) {
			job.halfOpenProbe = false;
			return;
		}
		this.active = Math.max(0, this.active - 1);
		if (job.halfOpenProbe) {
			job.halfOpenProbe = false;
			this.halfOpenActive = Math.max(0, this.halfOpenActive - 1);
		}
	}

	private classify(job: Job, error: unknown): RetryDecision {
		try {
			return job.classify(error) ?? { retry: false };
		} catch {
			return { retry: false };
		}
	}

	private retryDelay(decision: RetryDecision, attempt: number, now: number): number {
		const headerDelay = parseRetryAfter(decision.retryAfter, now);
		if (headerDelay !== undefined) {
			return Math.min(headerDelay, this.options.maxRetryAfterMs);
		}
		const exponential = Math.min(
			this.options.baseBackoffMs * 2 ** (attempt - 1),
			this.options.maxBackoffMs,
		);
		const jitter =
			this.options.jitterRatio > 0
				? exponential * this.options.jitterRatio * this.options.random()
				: 0;
		return Math.min(exponential + jitter, this.options.maxBackoffMs);
	}

	private removeAbortListener(waiter: Waiter): void {
		if (waiter.signal?.removeEventListener && waiter.onAbort) {
			waiter.signal.removeEventListener("abort", waiter.onAbort);
		}
		waiter.onAbort = undefined;
	}

	private pruneCancelled(): void {
		for (let index = this.waiting.length - 1; index >= 0; index--) {
			if (this.waiting[index].done) {
				this.waiting.splice(index, 1);
			}
		}
	}

	private readCache(key: string): { hit: true; value: unknown } | { hit: false } {
		const entry = this.cache.get(key);
		if (!entry) {
			return { hit: false };
		}
		if (entry.expiresAt <= this.now()) {
			this.cache.delete(key);
			return { hit: false };
		}
		// Map 的插入顺序即 LRU 顺序：命中时移到末尾。
		this.cache.delete(key);
		this.cache.set(key, entry);
		return { hit: true, value: entry.value };
	}

	private writeCache(key: string, value: unknown): void {
		if (this.options.cacheTtlMs <= 0) {
			return;
		}
		this.cache.delete(key);
		this.cache.set(key, {
			value,
			expiresAt: this.now() + this.options.cacheTtlMs,
		});
		while (this.cache.size > this.options.cacheMaxEntries) {
			const oldest = this.cache.keys().next().value as string | undefined;
			if (oldest === undefined) {
				break;
			}
			this.cache.delete(oldest);
		}
	}

	private schedulePumpAt(at: number): void {
		if (this.pumpTimerAt !== undefined && this.pumpTimerAt <= at) {
			return;
		}
		if (this.pumpTimer !== undefined) {
			this.options.scheduler.clearTimeout(this.pumpTimer);
		}
		this.pumpTimerAt = at;
		this.pumpTimer = this.options.scheduler.setTimeout(() => {
			this.pumpTimer = undefined;
			this.pumpTimerAt = undefined;
			this.pump();
		}, Math.max(0, at - this.now()));
	}

	private now(): number {
		return this.options.scheduler.now();
	}
}

/** 插件所有 Open-Meteo 请求共享的默认队列。 */
export const defaultRequestQueue = new RequestQueue();

export function configureRequestQueue(options: Partial<RequestQueueOptions>): void {
	defaultRequestQueue.configure(options);
}

export function clearRequestQueueCache(): void {
	defaultRequestQueue.clearCache();
}

export function resetRequestQueueState(): void {
	defaultRequestQueue.resetState();
}

export function resetRequestQueue(): void {
	defaultRequestQueue.reset();
}
