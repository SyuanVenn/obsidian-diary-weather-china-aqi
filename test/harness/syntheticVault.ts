import type { App, TFile } from "obsidian";
import { TFile as SyntheticTFile } from "../stubs/obsidian";

export interface SyntheticRecord {
	readonly file: TFile;
	frontmatter: Record<string, unknown>;
	content: string;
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

	createFile(
		path: string,
		frontmatter: Record<string, unknown> = {},
		content = "",
	): TFile {
		const file = new SyntheticTFile(path) as unknown as TFile;
		this.records.set(path, {
			file,
			frontmatter: { ...frontmatter },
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
		return { ...this.record(path).frontmatter };
	}

	setFrontmatter(path: string, frontmatter: Record<string, unknown>): void {
		this.record(path).frontmatter = { ...frontmatter };
	}

	content(path: string): string {
		return this.record(path).content;
	}

	deleteFile(path: string): boolean {
		return this.records.delete(path);
	}

	renameFile(oldPath: string, newPath: string): TFile {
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
		return record.file;
	}

	getFileCache(file: TFile): { frontmatter: Record<string, unknown> } | null {
		const record = this.records.get(file.path);
		if (!record) {
			return null;
		}
		return { frontmatter: { ...record.frontmatter } };
	}

	async processFrontMatter(
		file: TFile,
		mutate: (frontmatter: Record<string, unknown>) => void,
	): Promise<void> {
		const record = this.record(file.path);
		const next = { ...record.frontmatter };
		mutate(next);
		record.frontmatter = next;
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
		listener: (file: TFile) => void,
	): { event: string; listener: (file: TFile) => void; off: () => void } {
		if (event === "create") {
			this.createListeners.push(listener);
		}
		const ref = {
			event,
			listener,
			off: () => this.offref(ref),
		};
		return ref;
	}

	offref(ref: { event?: string; listener?: (file: TFile) => void }): void {
		if (ref.event === "create" && ref.listener) {
			const idx = this.createListeners.indexOf(ref.listener);
			if (idx >= 0) {
				this.createListeners.splice(idx, 1);
			}
		}
	}

	listenerCount(event = "create"): number {
		return event === "create" ? this.createListeners.length : 0;
	}

	emitCreate(file: TFile): void {
		for (const listener of [...this.createListeners]) {
			listener(file);
		}
	}

	createApp(activeFile?: TFile): App {
		const app = {
			vault: {
				on: (event: string, listener: (file: TFile) => void) =>
					this.on(event, listener),
				offref: (ref: { event?: string; listener?: (file: TFile) => void }) =>
					this.offref(ref),
				getMarkdownFiles: () => this.getMarkdownFiles(),
				getAbstractFileByPath: (path: string) =>
					this.getAbstractFileByPath(path),
			},
			metadataCache: {
				getFileCache: (file: TFile) => this.getFileCache(file),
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
