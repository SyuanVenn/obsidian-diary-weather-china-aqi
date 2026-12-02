import { Modal } from "obsidian";
import type { App } from "obsidian";
import type { TaskToken } from "../core/taskLifecycle";

export interface ProvenancePreviewChoice {
	key: string;
	label: string;
	description?: string;
	checked: boolean;
	disabled?: boolean;
}

export interface ProvenancePreviewOptions {
	title: string;
	lines: string[];
	choices: ProvenancePreviewChoice[];
	confirmLabel: string;
	onConfirm: (selected: string[]) => void | Promise<void>;
	onCancel?: () => void;
	onClose?: () => void;
	token?: TaskToken;
}

/**
 * 只读预览 + 逐字段选择 + 确认。取消时不调用 onConfirm，因此不会产生任何写入。
 * 实际写入由调用方在确认回调中重新校验并提交；绑定 TaskToken 后，任务取消或插件
 * 卸载会关闭弹窗并阻断过期确认回调。
 */
export class ProvenancePreviewModal extends Modal {
	private readonly options: ProvenancePreviewOptions;
	private readonly selected = new Set<string>();
	private closed = false;
	private unsubscribeCancel?: () => void;

	constructor(app: App, options: ProvenancePreviewOptions) {
		super(app);
		this.options = options;
		for (const choice of options.choices) {
			if (choice.checked && !choice.disabled) {
				this.selected.add(choice.key);
			}
		}
	}

	onOpen(): void {
		if (this.options.token?.isCancelled()) {
			this.closed = true;
			this.close();
			return;
		}
		this.closed = false;
		this.unsubscribeCancel?.();
		this.unsubscribeCancel = this.options.token?.onCancel(() => {
			this.closed = true;
			this.close();
		});

		const { contentEl } = this;
		if (!contentEl) {
			return;
		}
		contentEl.empty();
		contentEl.createEl("h2", { text: this.options.title });
		for (const line of this.options.lines) {
			contentEl.createEl("p", { text: line });
		}

		for (const choice of this.options.choices) {
			const row = contentEl.createDiv({
				cls: "diary-weather-provenance-choice",
			});
			const checkbox = row.createEl("input", { type: "checkbox" });
			checkbox.checked = this.selected.has(choice.key);
			checkbox.disabled = choice.disabled === true;
			checkbox.addEventListener("change", () => {
				if (checkbox.checked) {
					this.selected.add(choice.key);
				} else {
					this.selected.delete(choice.key);
				}
			});
			const label = row.createEl("label", {
				text: choice.label,
				attr: { for: checkbox.id },
			});
			if (choice.disabled) {
				label.createEl("span", {
					text: "（不可用）",
					cls: "diary-weather-provenance-disabled",
				});
			}
			if (choice.description) {
				row.createEl("div", {
					text: choice.description,
					cls: "diary-weather-provenance-choice-desc",
				});
			}
		}

		const actions = contentEl.createDiv({
			cls: "diary-weather-provenance-actions",
		});
		actions
			.createEl("button", { text: "取消" })
			.addEventListener("click", () => {
				if (!this.closed && !this.options.token?.isCancelled()) {
					this.options.onCancel?.();
				}
				this.close();
			});
		actions
			.createEl("button", {
				text: this.options.confirmLabel,
				cls: "mod-cta",
			})
			.addEventListener("click", () => {
				if (this.closed || this.options.token?.isCancelled()) {
					this.close();
					return;
				}
				void Promise.resolve(
					this.options.onConfirm(Array.from(this.selected)),
				).finally(() => this.close());
			});
	}

	onClose(): void {
		this.closed = true;
		this.unsubscribeCancel?.();
		this.unsubscribeCancel = undefined;
		this.options.onClose?.();
		this.contentEl?.empty();
	}
}
