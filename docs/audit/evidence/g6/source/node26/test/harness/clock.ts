import moment from "moment";

interface FakeTimer {
	id: number;
	at: number;
	fn: () => void;
}

export interface WindowLike {
	moment: typeof moment;
	setTimeout: (fn: () => void, ms?: number) => number;
	clearTimeout: (id: number) => void;
}

/**
 * Deterministic clock for dates and timers.
 * `moment()` without arguments returns the fixed fake "now".
 */
export class FakeClock {
	private current: number;
	private nextId = 1;
	private readonly timers = new Map<number, FakeTimer>();
	readonly moment: typeof moment;

	constructor(start: Date | number) {
		this.current = typeof start === "number" ? start : start.getTime();

		const clock = this;
		this.moment = new Proxy(moment, {
			apply(target, thisArg, argArray: unknown[]) {
				if (argArray.length === 0) {
					return Reflect.apply(target, thisArg, [clock.current]);
				}
				return Reflect.apply(target, thisArg, argArray);
			},
		}) as typeof moment;
	}

	now(): number {
		return this.current;
	}

	setTimeout(fn: () => void, delay = 0): number {
		const id = this.nextId++;
		this.timers.set(id, {
			id,
			at: this.current + Math.max(0, delay),
			fn,
		});
		return id;
	}

	clearTimeout(id: number): void {
		this.timers.delete(id);
	}

	pendingTimers(): number {
		return this.timers.size;
	}

	/** Run due timers in chronological order, then move the clock forward. */
	advance(ms: number): void {
		const target = this.current + ms;

		for (;;) {
			let next: FakeTimer | undefined;
			for (const timer of this.timers.values()) {
				if (timer.at > target) {
					continue;
				}
				if (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id)) {
					next = timer;
				}
			}
			if (!next) {
				break;
			}
			this.timers.delete(next.id);
			this.current = next.at;
			next.fn();
		}

		this.current = target;
	}
}

export function installWindow(clock: FakeClock): void {
	(globalThis as unknown as { window: WindowLike }).window = {
		moment: clock.moment,
		setTimeout: (fn, ms) => clock.setTimeout(fn, ms),
		clearTimeout: (id) => clock.clearTimeout(id),
	};
}
