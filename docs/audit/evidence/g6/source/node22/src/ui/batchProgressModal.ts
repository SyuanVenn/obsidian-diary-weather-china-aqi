import { Modal } from "obsidian";
import type { App } from "obsidian";
import type { BatchProgressSnapshot } from "../core/batchRunner";
import type { TaskToken } from "../core/taskLifecycle";

export interface BatchProgressModalOptions {
	total: number;
	token: TaskToken;
	onClose?: () => void;
}

/**
 * 批量执行实时进度与取消弹窗：
 * - 使用固定数量的 DOM 节点原地更新文本，1000 篇笔记下节点数保持 O(1)；
 * - 取消按钮仅取消本批次拥有的 batchToken（及其子令牌），不误杀无关手动任务；
 * - 插件卸载时由生命周期清理自动关闭并阻断后续更新。
 */
export class BatchProgressModal extends Modal {
	readonly options: BatchProgressModalOptions;

	private closed = false;
	private finished = false;
	private unsubscribeCancel?: () => void;

	private statusEl: HTMLElement | null = null;
	private countEl: HTMLElement | null = null;
	private currentEl: HTMLElement | null = null;
	private breakdownEl: HTMLElement | null = null;
	private committedEl: HTMLElement | null = null;
	private cancelBtnEl: HTMLButtonElement | null = null;
	private closeBtnEl: HTMLButtonElement | null = null;

	private latestSnapshot: BatchProgressSnapshot;

	constructor(app: App, options: BatchProgressModalOptions) {
		super(app);
		this.options = options;
		this.latestSnapshot = {
			status: "running",
			total: options.total,
			processed: 0,
			notStarted: options.total,
			success: 0,
			partial: 0,
			failed: 0,
			conflict: 0,
			skipped: 0,
			unchanged: 0,
			cancelled: 0,
			committedFiles: 0,
			committedFields: 0,
		};
	}

	triggerCancel(): void {
		if (this.finished || this.closed || this.options.token.isCancelled()) {
			return;
		}
		if (this.cancelBtnEl) {
			this.cancelBtnEl.disabled = true;
		}
		this.options.token.cancel("user-cancelled");
		this.updateProgress({
			...this.latestSnapshot,
			status: "cancelling",
		});
	}

	updateProgress(snapshot: BatchProgressSnapshot): void {
		this.latestSnapshot = snapshot;
		this.finished =
			snapshot.status === "completed" ||
			snapshot.status === "cancelled" ||
			snapshot.status === "aborted";
		this.renderSnapshot();
	}

	onOpen(): void {
		this.closed = false;
		this.unsubscribeCancel?.();
		this.unsubscribeCancel = this.options.token.onCancel(() => {
			if (!this.finished) {
				this.latestSnapshot = {
					...this.latestSnapshot,
					status: "cancelling",
				};
				this.renderSnapshot();
			}
		});

		const { contentEl } = this;
		if (!contentEl) {
			return;
		}
		contentEl.empty();

		contentEl.createEl("h2", { text: "批量补全进度" });
		this.statusEl = contentEl.createDiv({
			cls: "diary-weather-batch-progress-status",
		});
		this.countEl = contentEl.createDiv({
			cls: "diary-weather-batch-progress-count",
		});
		this.currentEl = contentEl.createDiv({
			cls: "diary-weather-batch-progress-current",
		});
		this.breakdownEl = contentEl.createDiv({
			cls: "diary-weather-batch-progress-breakdown",
		});
		this.committedEl = contentEl.createDiv({
			cls: "diary-weather-batch-progress-committed",
		});
		contentEl.createDiv({
			cls: "diary-weather-batch-progress-note",
			text: "注：已提交写入的笔记不会回滚；取消后仅立即停止后续请求与等待。",
		});

		const actions = contentEl.createDiv({ cls: "diary-weather-batch-actions" });
		const cancelBtn = actions.createEl("button", { text: "取消批量补全" });
		this.cancelBtnEl = cancelBtn;
		cancelBtn.addEventListener("click", () => this.triggerCancel());

		const closeBtn = actions.createEl("button", {
			text: "关闭",
			cls: "mod-cta",
		});
		this.closeBtnEl = closeBtn;
		closeBtn.addEventListener("click", () => this.close());

		this.renderSnapshot();
	}

	onClose(): void {
		this.closed = true;
		this.unsubscribeCancel?.();
		this.unsubscribeCancel = undefined;
		this.options.onClose?.();
		this.statusEl = null;
		this.countEl = null;
		this.currentEl = null;
		this.breakdownEl = null;
		this.committedEl = null;
		this.cancelBtnEl = null;
		this.closeBtnEl = null;
		this.contentEl?.empty();
	}

	private renderSnapshot(): void {
		if (this.closed) {
			return;
		}
		const s = this.latestSnapshot;
		const statusLabel =
			s.status === "completed"
				? "状态：批量补全已完成"
				: s.status === "cancelled"
					? "状态：批量补全已取消"
					: s.status === "aborted"
						? "状态：批量补全已中止"
						: s.status === "cancelling"
							? "状态：正在取消（等待当前安全边界收尾）…"
							: "状态：正在执行批量补全…";

		this.statusEl?.setText(statusLabel);
		this.countEl?.setText(
			`进度：${s.processed} / ${s.total}（未开始：${s.notStarted}）`,
		);
		this.currentEl?.setText(
			s.currentPath ? `当前笔记：${s.currentPath}` : "当前笔记：—",
		);
		this.breakdownEl?.setText(
			`成功 ${s.success} | 部分 ${s.partial} | 失败 ${s.failed} | 冲突 ${s.conflict} | 跳过 ${s.skipped} | 无需更新 ${s.unchanged} | 已取消 ${s.cancelled}`,
		);
		this.committedEl?.setText(
			`已实际提交：${s.committedFiles} 篇笔记，共 ${s.committedFields} 个字段`,
		);

		if (this.cancelBtnEl) {
			this.cancelBtnEl.disabled =
				this.finished ||
				s.status === "cancelling" ||
				this.options.token.isCancelled();
		}
		if (this.closeBtnEl) {
			this.closeBtnEl.disabled = !this.finished;
		}
	}
}
