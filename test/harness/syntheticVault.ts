import type { App, CachedMetadata, EventRef, TFile } from "obsidian";
import { TFile as SyntheticTFile } from "../stubs/obsidian";

export interface SyntheticRecord {
	readonly file: TFile;
	frontmatter: Record<string, unknown> | undefined;
	content: string;
	cacheOverride?: CachedMetadata | null;
}

interface SyntheticEventRef extends EventRef {
	event: string;
	listener: (...args: unknown[]) => unknown;
	off: () => void;
}

/**
 * In-memory vault. It never touches the real filesystem or a real Vault.
 * Files are typed as Obsidian's TFile for compile-time compatibility but are
 * runtime instances of the test stub, so `instanceof TFile` still works in
 * the aliased test bundle.
 */
export class SyntheticVault {
	private readonly records = new Map<string, SyntheticRecord>();
	private readonly createListeners: Array<(file: TFile) => void> = [];
	private readonly deleteListeners: Array<(file: TFile) => void> = [];
	private readonly renameListeners: Array<(file: TFile, oldPath: string) => void> = [];
	private readonly metadataChangedListeners: Array<
		(file: TFile, data: string, cache: CachedMetadata) => void
	> = [];
	private readonly metadataDeletedListeners: Array<
		(file: TFile, prevCache: CachedMetadata | null) => void
	> = [];
	emitChangedOnProcessFrontMatter = false;

	createFile(
		path: string,
		frontmatter: Record<string, unknown> | undefined = {},
		content = "",
	): TFile {
		const file = new SyntheticTFile(path) as unknown as TFile;
		this.records.set(path, {
			file,
			frontmatter: frontmatter === undefined ? undefined : { ...frontmatter },
			content,
		});
		return file;
	}

	record(path: string): SyntheticRecord {
		const record = this.records.get(path);
		if (!record) {
			throw new Error(`Synthetic file not found: ${path}`);
		}
		return record;
	}

	frontmatter(path: string): Record<string, unknown> {
		return { ...(this.record(path).frontmatter ?? {}) };
	}

	setFrontmatter(
		path: string,
		frontmatter: Record<string, unknown> | undefined,
	): void {
		const rec = this.record(path);
		rec.frontmatter = frontmatter === undefined ? undefined : { ...frontmatter };
		delete rec.cacheOverride;
	}

	setContent(path: string, content: string): void {
		this.record(path).content = content;
	}

	setFileCacheOverride(
		path: string,
		cache: CachedMetadata | null | undefined,
	): void {
		const rec = this.record(path);
		if (cache === undefined) {
			delete rec.cacheOverride;
		} else {
			rec.cacheOverride = cache;
		}
	}

	content(path: string): string {
		return this.record(path).content;
	}

	deleteFile(path: string, emit = false): boolean {
		const existing = this.records.get(path);
		const deleted = this.records.delete(path);
		if (deleted && emit && existing) {
			this.emitDelete(existing.file);
			this.emitMetadataDeleted(
				existing.file,
				existing.frontmatter !== undefined
					? ({ frontmatter: { ...existing.frontmatter } } as CachedMetadata)
					: null,
			);
		}
		return deleted;
	}

	renameFile(oldPath: string, newPath: string, emit = false): TFile {
		const record = this.record(oldPath);
		this.records.delete(oldPath);
		const file = record.file as unknown as {
			path: string;
			name: string;
			basename: string;
			extension: string;
		};
		const name = newPath.split("/").pop() ?? newPath;
		const dot = name.lastIndexOf(".");
		file.path = newPath;
		file.name = name;
		file.basename = dot > 0 ? name.slice(0, dot) : name;
		file.extension = dot > 0 ? name.slice(dot + 1) : "";
		this.records.set(newPath, record);
		if (emit) {
			this.emitRename(record.file, oldPath);
		}
		return record.file;
	}

	getFileCache(file: TFile): CachedMetadata | null {
		const record = this.records.get(file.path);
		if (!record) {
			return null;
		}
		if ("cacheOverride" in record) {
			return record.cacheOverride ?? null;
		}
		if (record.frontmatter === undefined) {
			return {} as CachedMetadata;
		}
		return { frontmatter: { ...record.frontmatter } } as CachedMetadata;
	}

	async processFrontMatter(
		file: TFile,
		mutate: (frontmatter: Record<string, unknown>) => void,
	): Promise<void> {
		const record = this.record(file.path);
		const next = { ...(record.frontmatter ?? {}) };
		mutate(next);
		record.frontmatter = next;
		delete record.cacheOverride;
		if (this.emitChangedOnProcessFrontMatter) {
			this.emitMetadataChanged(file);
		}
	}

	getMarkdownFiles(): TFile[] {
		return Array.from(this.records.values())
			.map((record) => record.file)
			.filter((file) => file.extension === "md");
	}

	getAbstractFileByPath(path: string): TFile | null {
		return this.records.get(path)?.file ?? null;
	}

	on(
		event: string,
		listener: (...args: any[]) => unknown,
	): SyntheticEventRef {
		if (event === "create") {
			this.createListeners.push(listener as (file: TFile) => void);
		} else if (event === "delete") {
			this.deleteListeners.push(listener as (file: TFile) => void);
		} else if (event === "rename") {
			this.renameListeners.push(
				listener as (file: TFile, oldPath: string) => void,
			);
		}
		const ref: SyntheticEventRef = {
			event,
			listener,
			off: () => this.offref(ref),
		};
		return ref;
	}

	offref(ref: { event?: string; listener?: (...args: any[]) => unknown }): void {
		if (!ref.listener) {
			return;
		}
		if (ref.event === "create") {
			const idx = this.createListeners.indexOf(
				ref.listener as (file: TFile) => void,
			);
			if (idx >= 0) {
				this.createListeners.splice(idx, 1);
			}
		} else if (ref.event === "delete") {
			const idx = this.deleteListeners.indexOf(
				ref.listener as (file: TFile) => void,
			);
			if (idx >= 0) {
				this.deleteListeners.splice(idx, 1);
			}
		} else if (ref.event === "rename") {
			const idx = this.renameListeners.indexOf(
				ref.listener as (file: TFile, oldPath: string) => void,
			);
			if (idx >= 0) {
				this.renameListeners.splice(idx, 1);
			}
		}
	}

	onMetadata(
		event: string,
		listener: (...args: any[]) => unknown,
	): SyntheticEventRef {
		if (event === "changed") {
			this.metadataChangedListeners.push(
				listener as (file: TFile, data: string, cache: CachedMetadata) => void,
			);
		} else if (event === "deleted") {
			this.metadataDeletedListeners.push(
				listener as (file: TFile, prevCache: CachedMetadata | null) => void,
			);
		}
		const ref: SyntheticEventRef = {
			event: `metadata:${event}`,
			listener,
			off: () => this.offrefMetadata(ref),
		};
		return ref;
	}

	offrefMetadata(ref: {
		event?: string;
		listener?: (...args: any[]) => unknown;
	}): void {
		if (!ref.listener) {
			return;
		}
		if (ref.event === "metadata:changed" || ref.event === "changed") {
			const idx = this.metadataChangedListeners.indexOf(
				ref.listener as (
					file: TFile,
					data: string,
					cache: CachedMetadata,
				) => void,
			);
			if (idx >= 0) {
				this.metadataChangedListeners.splice(idx, 1);
			}
		} else if (ref.event === "metadata:deleted" || ref.event === "deleted") {
			const idx = this.metadataDeletedListeners.indexOf(
				ref.listener as (
					file: TFile,
					prevCache: CachedMetadata | null,
				) => void,
			);
			if (idx >= 0) {
				this.metadataDeletedListeners.splice(idx, 1);
			}
		}
	}

	listenerCount(event = "create"): number {
		if (event === "create") {
			return this.createListeners.length;
		}
		if (event === "delete") {
			return this.deleteListeners.length;
		}
		if (event === "rename") {
			return this.renameListeners.length;
		}
		return 0;
	}

	metadataListenerCount(event = "changed"): number {
		if (event === "changed") {
			return this.metadataChangedListeners.length;
		}
		if (event === "deleted") {
			return this.metadataDeletedListeners.length;
		}
		return 0;
	}

	emitCreate(file: TFile): void {
		for (const listener of [...this.createListeners]) {
			listener(file);
		}
	}

	emitDelete(file: TFile): void {
		for (const listener of [...this.deleteListeners]) {
			listener(file);
		}
	}

	emitRename(file: TFile, oldPath: string): void {
		for (const listener of [...this.renameListeners]) {
			listener(file, oldPath);
		}
	}

	emitMetadataChanged(
		file: TFile,
		options?: {
			frontmatter?: Record<string, unknown> | undefined;
			noFrontmatter?: boolean;
			content?: string;
			cache?: CachedMetadata;
			updateRecord?: boolean;
		},
	): void {
		const rec = this.records.get(file.path);
		if (rec && options?.updateRecord !== false) {
			if (options?.noFrontmatter) {
				rec.frontmatter = undefined;
				delete rec.cacheOverride;
			} else if (options && "frontmatter" in options) {
				rec.frontmatter =
					options.frontmatter === undefined
						? undefined
						: { ...options.frontmatter };
				delete rec.cacheOverride;
			}
			if (options?.content !== undefined) {
				rec.content = options.content;
			}
		}
		const data = options?.content ?? rec?.content ?? "";
		const cache =
			options?.cache ??
			this.getFileCache(file) ??
			({} as CachedMetadata);
		for (const listener of [...this.metadataChangedListeners]) {
			listener(file, data, cache);
		}
	}

	emitMetadataDeleted(
		file: TFile,
		prevCache: CachedMetadata | null = null,
	): void {
		for (const listener of [...this.metadataDeletedListeners]) {
			listener(file, prevCache);
		}
	}

	createApp(activeFile?: TFile): App {
		const app = {
			vault: {
				on: (event: string, listener: (...args: any[]) => unknown) =>
					this.on(event, listener),
				offref: (ref: { event?: string; listener?: (...args: any[]) => unknown }) =>
					this.offref(ref),
				getMarkdownFiles: () => this.getMarkdownFiles(),
				getAbstractFileByPath: (path: string) =>
					this.getAbstractFileByPath(path),
			},
			metadataCache: {
				getFileCache: (file: TFile) => this.getFileCache(file),
				on: (event: string, listener: (...args: any[]) => unknown) =>
					this.onMetadata(event, listener),
				offref: (ref: { event?: string; listener?: (...args: any[]) => unknown }) =>
					this.offrefMetadata(ref),
			},
			fileManager: {
				processFrontMatter: (
					file: TFile,
					mutate: (frontmatter: Record<string, unknown>) => void,
				) => this.processFrontMatter(file, mutate),
			},
			workspace: {
				getActiveFile: () => activeFile ?? null,
			},
		};

		return app as unknown as App;
	}
}
