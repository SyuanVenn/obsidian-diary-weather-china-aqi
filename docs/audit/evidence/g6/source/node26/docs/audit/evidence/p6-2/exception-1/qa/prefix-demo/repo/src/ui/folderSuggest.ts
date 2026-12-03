import { AbstractInputSuggest, TFolder } from "obsidian";
import type { App } from "obsidian";

/**
 * 为文本输入框提供 vault 文件夹路径补全。
 * 只展示目录，隐藏 .obsidian、.trash 等点开头目录。
 */
export class FolderSuggest extends AbstractInputSuggest<TFolder> {
	private readonly onChoose: (folder: TFolder) => void;

	constructor(app: App, inputEl: HTMLInputElement, onChoose: (folder: TFolder) => void) {
		super(app, inputEl);
		this.limit = 100;
		this.onChoose = onChoose;
	}

	protected getSuggestions(query: string): TFolder[] {
		const needle = query.trim().toLowerCase();
		const folders: TFolder[] = [];

		for (const file of this.app.vault.getAllLoadedFiles()) {
			if (!(file instanceof TFolder) || file.isRoot()) {
				continue;
			}
			if (file.path.split("/").some((part) => part.startsWith("."))) {
				continue;
			}
			if (needle && !file.path.toLowerCase().includes(needle)) {
				continue;
			}
			folders.push(file);
		}

		folders.sort((a, b) => {
			const aStarts = needle.length > 0 && a.path.toLowerCase().startsWith(needle);
			const bStarts = needle.length > 0 && b.path.toLowerCase().startsWith(needle);
			if (aStarts !== bStarts) {
				return aStarts ? -1 : 1;
			}
			return a.path.localeCompare(b.path, "zh");
		});

		return folders;
	}

	renderSuggestion(folder: TFolder, el: HTMLElement): void {
		el.setText(folder.path);
	}

	selectSuggestion(folder: TFolder): void {
		this.setValue(folder.path);
		this.onChoose(folder);
		this.close();
	}
}
