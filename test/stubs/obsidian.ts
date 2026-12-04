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

export function requireApiVersion(_version: string): boolean {
	return false;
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
	static headings: string[] = [];
	static names: string[] = [];
	private name = "";

	setName(name: string): this {
		this.name = name;
		Setting.names.push(name);
		return this;
	}

	setHeading(): this {
		Setting.headings.push(this.name);
		return this;
	}

	setDesc(): this {
		return this;
	}

	setDisabled(): this {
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

export interface SyntheticDomCreateOptions {
	text?: string;
	cls?: string;
	type?: string;
	attr?: Record<string, string>;
}

export class SyntheticElement {
	readonly tagName: string;
	readonly children: SyntheticElement[] = [];
	readonly listeners = new Map<string, Array<(event?: unknown) => void>>();
	readonly attrs: Record<string, string> = {};
	cls = "";
	type = "";
	id = "";
	checked = false;
	disabled = false;
	text = "";

	constructor(tagName = "div") {
		this.tagName = tagName;
	}

	empty(): void {
		this.children.length = 0;
		this.text = "";
	}

	setText(text: string): this {
		this.children.length = 0;
		this.text = String(text);
		return this;
	}

	createEl(
		tagName: string,
		options?: SyntheticDomCreateOptions | string,
	): SyntheticElement {
		const el = new SyntheticElement(tagName);
		const opts: SyntheticDomCreateOptions =
			typeof options === "string" ? { cls: options } : (options ?? {});
		if (opts.text !== undefined) {
			el.text = String(opts.text);
		}
		if (opts.cls !== undefined) {
			el.cls = opts.cls;
		}
		if (opts.type !== undefined) {
			el.type = opts.type;
		}
		if (opts.attr) {
			Object.assign(el.attrs, opts.attr);
		}
		this.children.push(el);
		return el;
	}

	createDiv(options?: SyntheticDomCreateOptions | string): SyntheticElement {
		return this.createEl("div", options);
	}

	createSpan(options?: SyntheticDomCreateOptions | string): SyntheticElement {
		return this.createEl("span", options);
	}

	addEventListener(type: string, listener: (event?: unknown) => void): void {
		const list = this.listeners.get(type) ?? [];
		list.push(listener);
		this.listeners.set(type, list);
	}

	trigger(type: string, event?: unknown): void {
		for (const listener of this.listeners.get(type) ?? []) {
			listener(event);
		}
	}

	countNodes(): number {
		let total = 1;
		for (const child of this.children) {
			total += child.countNodes();
		}
		return total;
	}

	allElements(): SyntheticElement[] {
		const out: SyntheticElement[] = [this];
		for (const child of this.children) {
			out.push(...child.allElements());
		}
		return out;
	}

	collectText(): string {
		const parts: string[] = [];
		if (this.text) {
			parts.push(this.text);
		}
		for (const child of this.children) {
			const t = child.collectText();
			if (t) {
				parts.push(t);
			}
		}
		return parts.join("\n");
	}
}

export function createSyntheticElement(tagName = "div"): SyntheticElement {
	return new SyntheticElement(tagName);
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
