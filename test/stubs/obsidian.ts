/**
 * Minimal runtime stand-ins for the Obsidian API.
 *
 * TypeScript still resolves the real `obsidian` package; esbuild aliases
 * `obsidian` to this file only when building the offline test bundle.
 */

export interface TestRequestHandler {
	(options: { url: string }): Promise<{ json: unknown }>;
}

export async function requestUrl(options: { url: string }): Promise<{ json: unknown }> {
	const handler = (globalThis as unknown as { __requestUrl?: TestRequestHandler })
		.__requestUrl;
	if (!handler) {
		throw new Error("Test requestUrl handler is not installed");
	}
	return handler(options);
}

export class TFile {
	path: string;
	name: string;
	basename: string;
	extension: string;

	constructor(path: string) {
		this.path = path;
		this.name = path.split("/").pop() ?? path;
		const dot = this.name.lastIndexOf(".");
		this.basename = dot > 0 ? this.name.slice(0, dot) : this.name;
		this.extension = dot > 0 ? this.name.slice(dot + 1) : "";
	}
}

export class TFolder {
	path: string;

	constructor(path: string) {
		this.path = path;
	}

	isRoot(): boolean {
		return this.path === "/" || this.path === "";
	}
}

export class Notice {
	static instances: Notice[] = [];

	message: string | DocumentFragment;
	duration?: number;
	hidden = false;

	constructor(message: string | DocumentFragment, duration?: number) {
		this.message = message;
		this.duration = duration;
		Notice.instances.push(this);
	}

	setMessage(message: string | DocumentFragment): this {
		this.message = message;
		return this;
	}

	hide(): void {
		this.hidden = true;
	}
}

export class Plugin {
	app: unknown;
	manifest: unknown;
	/** 测试用：记录已注册命令，便于验证新入口实际接线。 */
	commands: Array<Record<string, unknown>> = [];
	private readonly _events: Array<{ off?: () => void }> = [];
	private readonly _cleanups: Array<() => void> = [];

	constructor(app?: unknown, manifest?: unknown) {
		this.app = app;
		this.manifest = manifest;
	}

	addSettingTab(): void {}
	addCommand(command: Record<string, unknown>): void {
		this.commands.push(command);
	}
	registerEvent(eventRef: unknown): void {
		if (eventRef && typeof eventRef === "object") {
			this._events.push(eventRef as { off?: () => void });
		}
	}
	register(cb: () => void): void {
		this._cleanups.push(cb);
	}

	onunload(): void {}

	unload(): void {
		this.onunload();
		for (const cb of this._cleanups.splice(0)) {
			cb();
		}
		for (const ref of this._events.splice(0)) {
			ref.off?.();
		}
	}

	async loadData(): Promise<unknown> {
		return null;
	}

	async saveData(): Promise<void> {}
}

export class PluginSettingTab {
	app: unknown;
	plugin: unknown;

	constructor(app?: unknown, plugin?: unknown) {
		this.app = app;
		this.plugin = plugin;
	}
}

export class Setting {
	setName(): this {
		return this;
	}

	setDesc(): this {
		return this;
	}

	addText(): this {
		return this;
	}

	addButton(): this {
		return this;
	}

	addToggle(): this {
		return this;
	}

	addSlider(): this {
		return this;
	}

	addExtraButton(): this {
		return this;
	}
}

export class Modal {
	app: unknown;
	contentEl: HTMLElement | null = null;
	private _opened = false;

	constructor(app?: unknown) {
		this.app = app;
	}

	open(): void {
		this._opened = true;
		this.onOpen();
	}
	onOpen(): void {}
	onClose(): void {}
	close(): void {
		if (this._opened) {
			this._opened = false;
			this.onClose();
		}
	}
}

export class AbstractInputSuggest<T> {
	app: unknown;
	limit = 100;

	constructor(app?: unknown) {
		this.app = app;
	}

	setValue(): void {}
	close(): void {}
}

export function normalizePath(path: string): string {
	if (path === "/") {
		return "/";
	}
	return path
		.replace(/\\/g, "/")
		.replace(/\/+/g, "/")
		.replace(/^\/+/, "")
		.replace(/\/+$/, "");
}
