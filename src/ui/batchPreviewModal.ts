import { Modal } from "obsidian";
import type { App } from "obsidian";
import { computeBatchEstimateSummary } from "../core/batchPlanner";
import type { BatchPlan, BatchPlanRow } from "../core/batchPlanner";
import type { TaskToken } from "../core/taskLifecycle";

export const BATCH_PREVIEW_PAGE_SIZE = 25;

export type BatchPreviewFilter = "all" | "eligible" | "excluded";

export interface BatchPreviewModalOptions {
	plan: BatchPlan;
	token: TaskToken;
	onConfirm: (selectedRowIds: number[]) => void | Promise<void>;
	onCancel?: () => void;
	onClose?: () => void;
	pageSize?: number;
}

const EXCLUSION_LABELS: Record<string, string> = {
	"non-date-filename": "文件名非日期格式",
	"already-filled": "已有天气与 AQI",
	"missing-location": "缺少地点且无默认城市",
	"date-out-of-range": "日期超出可用范围",
	"provenance-conflict": "来源命名空间冲突/不可用",
	"unresolved-template": "存在未解析模板占位符",
	"invalid-date": "日期属性无效",
	"invalid-location": "地点属性无效",
	"invalid-city-timezone": "缓存城市时区无效",
	"unsafe-frontmatter": "元数据超出安全限制或含不支持值",
	"file-busy": "笔记正在处理中",
};

/**
 * 批量补全只读预览弹窗：
 * - 零网络、零写入；仅在用户确认当前选中计划后触发执行；
 * - 分页只构造当前页 DOM 节点，绝不在 1000+ 笔记时生成上千隐藏行；
 * - 全部不可信文件名、路径、城市名与原因均使用纯文本节点渲染，不输出哈希/世代/坐标/URL。
 */
export class BatchPreviewModal extends Modal {
	readonly options: BatchPreviewModalOptions;
	private readonly selectedIds = new Set<number>();
	private readonly pageSize: number;

	private filter: BatchPreviewFilter = "all";
	private page = 0;
	private confirmed = false;
	private cancelled = false;
	private closed = false;
	private unsubscribeCancel?: () => void;

	private summaryEl: HTMLElement | null = null;
	private estimateEl: HTMLElement | null = null;
	private rowsEl: HTMLElement | null = null;
	private paginationEl: HTMLElement | null = null;
	private confirmBtnEl: HTMLButtonElement | null = null;

	constructor(app: App, options: BatchPreviewModalOptions) {
		super(app);
		this.options = options;
		this.pageSize = Math.max(
			1,
			Math.min(50, Math.floor(options.pageSize ?? BATCH_PREVIEW_PAGE_SIZE)),
		);
		for (const row of options.plan.rows) {
			if (row.eligible) {
				this.selectedIds.add(row.rowId);
			}
		}
	}

	getSelectedRowIds(): number[] {
		return Array.from(this.selectedIds).sort((a, b) => a - b);
	}

	getCurrentPage(): number {
		return this.page;
	}

	getFilter(): BatchPreviewFilter {
		return this.filter;
	}

	setFilter(filter: BatchPreviewFilter): void {
		this.filter = filter;
		this.page = 0;
		this.renderDynamicSections();
	}

	setPage(nextPage: number): void {
		const totalPages = this.getTotalPages();
		this.page = Math.max(0, Math.min(totalPages - 1, Math.floor(nextPage)));
		this.renderDynamicSections();
	}

	toggleRowSelection(rowId: number, selected?: boolean): boolean {
		const row = this.options.plan.rows.find((item) => item.rowId === rowId);
		if (!row || !row.eligible) {
			return false;
		}
		const target = selected ?? !this.selectedIds.has(rowId);
		if (target) {
			this.selectedIds.add(rowId);
		} else {
			this.selectedIds.delete(rowId);
		}
		this.renderDynamicSections();
		return true;
	}

	selectAllEligible(): void {
		for (const row of this.options.plan.rows) {
			if (row.eligible) {
				this.selectedIds.add(row.rowId);
			}
		}
		this.renderDynamicSections();
	}

	clearSelection(): void {
		this.selectedIds.clear();
		this.renderDynamicSections();
	}

	triggerConfirm(): void {
		if (
			this.confirmed ||
			this.cancelled ||
			this.closed ||
			this.options.token.isCancelled() ||
			this.selectedIds.size === 0
		) {
			return;
		}
		this.confirmed = true;
		if (this.confirmBtnEl) {
			this.confirmBtnEl.disabled = true;
		}
		const selected = this.getSelectedRowIds();
		this.close();
		void this.options.onConfirm(selected);
	}

	triggerCancel(): void {
		if (this.confirmed || this.cancelled) {
			this.close();
			return;
		}
		this.cancelled = true;
		if (!this.options.token.isCancelled()) {
			this.options.onCancel?.();
		}
		this.close();
	}

	onOpen(): void {
		if (this.options.token.isCancelled()) {
			this.closed = true;
			this.close();
			return;
		}
		this.closed = false;
		this.unsubscribeCancel?.();
		this.unsubscribeCancel = this.options.token.onCancel(() => {
			this.cancelled = true;
			this.closed = true;
			this.close();
		});

		const { contentEl } = this;
		if (!contentEl) {
			return;
		}
		contentEl.empty();

		const { plan } = this.options;
		contentEl.createEl("h2", { text: "批量补全预览（只读预检）" });

		contentEl.createDiv({
			cls: "diary-weather-batch-meta",
			text: `目标目录：${plan.config.diaryFolder}（共扫描 ${plan.summary.totalInFolder} 篇 Markdown 笔记；默认非强制模式，保留已有与非文本字段）`,
		});

		this.summaryEl = contentEl.createDiv({ cls: "diary-weather-batch-summary" });
		this.estimateEl = contentEl.createDiv({ cls: "diary-weather-batch-estimate" });

		const controls = contentEl.createDiv({ cls: "diary-weather-batch-controls" });
		const filterGroup = controls.createDiv({ cls: "diary-weather-batch-filters" });
		this.createControlButton(filterGroup, `全部 (${plan.rows.length})`, () =>
			this.setFilter("all"),
		);
		this.createControlButton(
			filterGroup,
			`可补全 (${plan.summary.eligibleCount})`,
			() => this.setFilter("eligible"),
		);
		this.createControlButton(
			filterGroup,
			`跳过与冲突 (${plan.summary.skippedCount + plan.summary.conflictCount})`,
			() => this.setFilter("excluded"),
		);

		const selectGroup = controls.createDiv({ cls: "diary-weather-batch-select-actions" });
		this.createControlButton(selectGroup, "全选可补全", () =>
			this.selectAllEligible(),
		);
		this.createControlButton(selectGroup, "清空选择", () =>
			this.clearSelection(),
		);

		this.rowsEl = contentEl.createDiv({ cls: "diary-weather-batch-rows" });
		this.paginationEl = contentEl.createDiv({
			cls: "diary-weather-batch-pagination",
		});

		const actions = contentEl.createDiv({ cls: "diary-weather-batch-actions" });
		const cancelBtn = actions.createEl("button", { text: "取消" });
		cancelBtn.addEventListener("click", () => this.triggerCancel());

		const confirmBtn = actions.createEl("button", {
			text: "确认执行批量补全",
			cls: "mod-cta",
		});
		this.confirmBtnEl = confirmBtn;
		confirmBtn.addEventListener("click", () => this.triggerConfirm());

		this.renderDynamicSections();
	}

	onClose(): void {
		this.closed = true;
		this.unsubscribeCancel?.();
		this.unsubscribeCancel = undefined;
		if (!this.confirmed && !this.cancelled) {
			this.cancelled = true;
			if (!this.options.token.isCancelled()) {
				this.options.onCancel?.();
			}
		}
		this.options.onClose?.();
		this.summaryEl = null;
		this.estimateEl = null;
		this.rowsEl = null;
		this.paginationEl = null;
		this.confirmBtnEl = null;
		this.contentEl?.empty();
	}

	private getFilteredRows(): BatchPlanRow[] {
		const { rows } = this.options.plan;
		if (this.filter === "eligible") {
			return rows.filter((row) => row.eligible);
		}
		if (this.filter === "excluded") {
			return rows.filter((row) => !row.eligible);
		}
		return rows;
	}

	private getTotalPages(filteredLength = this.getFilteredRows().length): number {
		return Math.max(1, Math.ceil(filteredLength / this.pageSize));
	}

	private createControlButton(
		parent: HTMLElement,
		text: string,
		onClick: () => void,
	): HTMLButtonElement {
		const btn = parent.createEl("button", { text });
		btn.addEventListener("click", onClick);
		return btn;
	}

	private renderDynamicSections(): void {
		const { plan } = this.options;
		const estimate = computeBatchEstimateSummary(plan.rows, this.selectedIds);
		const filtered = this.getFilteredRows();
		const totalPages = this.getTotalPages(filtered.length);
		if (this.page >= totalPages) {
			this.page = totalPages - 1;
		}

		if (this.summaryEl) {
			this.summaryEl.empty();
			const exclusionSummary = Object.entries(plan.summary.exclusionCounts)
				.map(([code, count]) => `${EXCLUSION_LABELS[code] ?? code} ${count}`)
				.join("；");
			this.summaryEl.createDiv({
				text: `可补全：${plan.summary.eligibleCount} 篇；已选中：${estimate.totalSelected} 篇；跳过：${plan.summary.skippedCount} 篇；冲突：${plan.summary.conflictCount} 篇`,
			});
			if (exclusionSummary) {
				this.summaryEl.createDiv({
					cls: "diary-weather-batch-exclusions",
					text: `排除分布：${exclusionSummary}`,
				});
			}
			const sideEffects: string[] = [];
			if (estimate.willCompleteLocationRows > 0) {
				sideEffects.push(
					`其中 ${estimate.willCompleteLocationRows} 篇空白地点将补全为默认城市「${plan.config.defaultCity}」`,
				);
			}
			if (plan.config.provenanceEnabled) {
				sideEffects.push(
					`来源记录已开启：写入时将在「${plan.config.provenanceKey}」记录字段来源`,
				);
			} else {
				sideEffects.push("来源记录未开启：不修改已有来源元数据");
			}
			this.summaryEl.createDiv({
				cls: "diary-weather-batch-side-effects",
				text: sideEffects.join("；"),
			});
		}

		if (this.estimateEl) {
			this.estimateEl.empty();
			this.estimateEl.createDiv({
				text: `估算请求数：约 ${estimate.total} 次（地理编码 ~${estimate.geocoding}，天气 ~${estimate.weather}，AQI ~${estimate.aqi}${estimate.uncertainRows > 0 ? `；含 ${estimate.uncertainRows} 篇未缓存城市` : ""}）`,
			});
			this.estimateEl.createDiv({
				cls: "diary-weather-batch-disclaimer",
				text: estimate.disclaimer,
			});
		}

		if (this.rowsEl) {
			this.rowsEl.empty();
			if (filtered.length === 0) {
				this.rowsEl.createDiv({
					cls: "diary-weather-batch-empty",
					text: "当前筛选条件下没有笔记。",
				});
			} else {
				const start = this.page * this.pageSize;
				const end = Math.min(filtered.length, start + this.pageSize);
				const pageRows = filtered.slice(start, end);
				for (const row of pageRows) {
					this.renderRow(this.rowsEl, row);
				}
			}
		}

		if (this.paginationEl) {
			this.paginationEl.empty();
			const prevBtn = this.createControlButton(
				this.paginationEl,
				"上一页",
				() => this.setPage(this.page - 1),
			);
			prevBtn.disabled = this.page <= 0;

			this.paginationEl.createSpan({
				cls: "diary-weather-batch-page-info",
				text: ` 第 ${this.page + 1} / ${totalPages} 页（显示 ${filtered.length === 0 ? 0 : this.page * this.pageSize + 1}-${Math.min(filtered.length, (this.page + 1) * this.pageSize)} / ${filtered.length}） `,
			});

			const nextBtn = this.createControlButton(
				this.paginationEl,
				"下一页",
				() => this.setPage(this.page + 1),
			);
			nextBtn.disabled = this.page >= totalPages - 1;
		}

		if (this.confirmBtnEl) {
			this.confirmBtnEl.disabled =
				this.confirmed || this.closed || this.selectedIds.size === 0;
		}
	}

	private renderRow(container: HTMLElement, row: BatchPlanRow): void {
		const rowEl = container.createDiv({
			cls: `diary-weather-batch-row diary-weather-batch-row-${row.disposition}`,
		});

		const header = rowEl.createDiv({ cls: "diary-weather-batch-row-header" });
		const checkbox = header.createEl("input", { type: "checkbox" });
		checkbox.checked = row.eligible && this.selectedIds.has(row.rowId);
		checkbox.disabled = !row.eligible;
		if (row.eligible) {
			checkbox.addEventListener("change", () => {
				this.toggleRowSelection(row.rowId, checkbox.checked);
			});
		}

		header.createSpan({
			cls: "diary-weather-batch-row-path",
			text: row.path,
		});

		const dateLabel = row.dateISO
			? `${row.dateISO}（${row.dateSource === "frontmatter" ? "属性" : "文件名"}）`
			: "日期未知";
		const locLabel = row.locationName
			? `${row.locationName}（${
					row.cityStatus === "cached" ? "已缓存" : "需查询地理编码"
				}${row.locationSource === "default" ? "·默认补全" : ""}）`
			: "无地点";
		const fieldsLabel =
			row.intendedFields.length > 0
				? row.intendedFields.join("、") +
					(row.willWriteProvenance ? " + 来源" : "")
				: "无写入";
		const reqLabel = row.eligible
			? `估算请求 ~${row.estimatedRequests.total}（地${row.estimatedRequests.geocoding}/天${row.estimatedRequests.weather}/空${row.estimatedRequests.aqi}）`
			: "0 请求";

		rowEl.createDiv({
			cls: "diary-weather-batch-row-details",
			text: `${dateLabel} | ${locLabel} | 拟写：${fieldsLabel} | ${reqLabel}`,
		});
		rowEl.createDiv({
			cls: "diary-weather-batch-row-reason",
			text: `状态：${row.reasonText}`,
		});
	}
}
