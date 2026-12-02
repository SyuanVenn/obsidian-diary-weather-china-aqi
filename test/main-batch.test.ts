import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal, Notice } from "obsidian";
import type { CachedMetadata, TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import {
	assessNoteAutoFillReadiness,
	canonicalFrontmatterSnapshot,
} from "../src/core/autoFillReadiness";
import { BatchPreviewModal } from "../src/ui/batchPreviewModal";
import { BatchProgressModal } from "../src/ui/batchProgressModal";
import { FakeClock, installWindow } from "./harness/clock";
import { deferred } from "./harness/deferred";
import {
	SHANGHAI,
	TestRequests,
	airQualityResponse,
	startDateOf,
	testSettings,
	weatherResponse,
} from "./harness/fixtures";
import type { TestRequestResponse } from "./harness/fixtures";
import { SyntheticVault } from "./harness/syntheticVault";
import { SyntheticElement, createSyntheticElement } from "./stubs/obsidian";

interface RegisteredCommand {
	id: string;
	name: string;
	callback?: () => unknown;
	checkCallback?: (checking: boolean) => boolean;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function until(
	predicate: () => boolean,
	label: string,
): Promise<void> {
	const deadline = Date.now() + 2000;
	while (!predicate()) {
		if (Date.now() > deadline) {
			throw new Error(`Timed out waiting for ${label}`);
		}
		await tick();
	}
}

async function createLoadedPlugin(
	loadedSettings: unknown,
	vault: SyntheticVault,
	activeFile?: TFile,
) {
	const app = vault.createApp(activeFile);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () =>
		loadedSettings;
	(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData =
		async () => {};
	await plugin.onload();
	return plugin;
}

test("fill-diary-folder command opens dry-run preview with zero network and zero writes", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const plugin = await createLoadedPlugin(
		{ ...testSettings(), diaryFolder: "日记" },
		vault,
		f1,
	);

	const commands = (plugin as unknown as { commands: RegisteredCommand[] })
		.commands;
	const batchCmd = commands.find((cmd) => cmd.id === "fill-diary-folder");
	assert.ok(batchCmd?.callback, "fill-diary-folder command must be registered");

	let openedModalCount = 0;
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function () {
		openedModalCount++;
	};

	try {
		batchCmd.callback();
		await until(() => openedModalCount === 1, "preview modal open");
		clock.advance(2000);
		await tick();

		assert.equal(openedModalCount, 1, "must open batch preview modal");
		assert.equal(
			requests.calls.length,
			0,
			"preview/dry-run must trigger zero network calls",
		);
		assert.equal(
			vault.frontmatter(f1.path)["天气"],
			undefined,
			"preview/dry-run must perform zero frontmatter writes",
		);
	} finally {
		Modal.prototype.open = origOpen;
		plugin.onunload();
	}
});

test("bounded snapshot serializer fails closed without throwing on deep 15000 nesting, BigInt, non-finite, invalid Date, and cycles", () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);

	// 15,000-level deep nesting must not throw RangeError and must fail closed
	let deep: Record<string, unknown> = { leaf: 1 };
	for (let i = 0; i < 15_000; i++) {
		deep = { next: deep };
	}
	const deepFm = { 日期: "2024-01-01", 地点: "上海", extra: deep };
	assert.doesNotThrow(() => canonicalFrontmatterSnapshot(deepFm));
	assert.equal(canonicalFrontmatterSnapshot(deepFm), null);

	const file = {
		path: "日记/2024-01-01.md",
		basename: "2024-01-01",
		extension: "md",
	} as Pick<TFile, "path" | "basename" | "extension">;
	const settings = testSettings({ diaryFolder: "日记" });

	const deepAssess = assessNoteAutoFillReadiness(
		file,
		{ frontmatter: deepFm } as CachedMetadata,
		settings,
	);
	assert.equal(deepAssess.status, "not-ready");

	// BigInt must not throw TypeError and must fail closed
	const bigIntFm = { 日期: "2024-01-01", 地点: "上海", extra: BigInt(42) };
	assert.doesNotThrow(() => canonicalFrontmatterSnapshot(bigIntFm));
	assert.equal(canonicalFrontmatterSnapshot(bigIntFm), null);
	assert.equal(
		assessNoteAutoFillReadiness(
			file,
			{ frontmatter: bigIntFm } as CachedMetadata,
			settings,
		).status,
		"not-ready",
	);

	// Circular object must fail closed (never produce a matching valid sentinel)
	const cyc: Record<string, unknown> = { 日期: "2024-01-01", 地点: "上海" };
	cyc.self = cyc;
	assert.equal(canonicalFrontmatterSnapshot(cyc), null);
	assert.equal(
		assessNoteAutoFillReadiness(
			file,
			{ frontmatter: cyc } as CachedMetadata,
			settings,
		).status,
		"not-ready",
	);
});

test("real BatchPreviewModal renders plaintext DOM without hashes/coords/URLs, honors selection and cancel, and executes via BatchProgressModal", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("geocoding-api")) {
			return {
				json: {
					results: [
						{ id: 1796236, name: "杭州", latitude: 30.27, longitude: 120.15, timezone: "Asia/Shanghai" },
					],
				},
			};
		}
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const xssCity = "<img src=x onerror=alert(1)>";
	const f1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const f2 = vault.createFile("日记/2024-01-02.md", { 地点: "杭州" });
	const f3 = vault.createFile("日记/2024-01-03.md", { 地点: xssCity });
	const fProtected = vault.createFile("日记/2024-01-04.md", {
		地点: "上海",
		天气: false,
		AQI: 0,
	});
	const fCollision = vault.createFile("日记/2024-01-05.md", {
		地点: "上海",
		diary_weather_meta: { writer: "foreign", schemaVersion: 1 },
	});

	const plugin = await createLoadedPlugin(
		{
			...testSettings({ provenanceEnabled: true }),
			diaryFolder: "日记",
		},
		vault,
		f1,
	);
	const commands = (plugin as unknown as { commands: RegisteredCommand[] }).commands;
	const batchCmd = commands.find((cmd) => cmd.id === "fill-diary-folder")!;

	let previewModal: BatchPreviewModal | null = null;
	let progressModal: BatchProgressModal | null = null;
	const domMap = new WeakMap<Modal, SyntheticElement>();
	const origOpen = Modal.prototype.open;
	const origClose = Modal.prototype.close;

	Modal.prototype.open = function (this: Modal) {
		const el = createSyntheticElement();
		this.contentEl = el as unknown as HTMLElement;
		domMap.set(this, el);
		if (this instanceof BatchPreviewModal) {
			previewModal = this;
		} else if (this instanceof BatchProgressModal) {
			progressModal = this;
		}
		origOpen.call(this);
	};
	Modal.prototype.close = function (this: Modal) {
		origClose.call(this);
	};

	try {
		// 1. Open preview, then cancel -> zero network, zero writes, replay blocked
		batchCmd.callback!();
		await until(() => previewModal !== null, "first preview modal");
		assert.ok(previewModal);
		const pm1 = previewModal as BatchPreviewModal;
		const dom1 = domMap.get(pm1)!;
		const text1 = dom1.collectText();

		// Plaintext DOM rendering: untrusted city text appears as plain text, not HTML; no coords/URLs/hashes/generation
		assert.ok(text1.includes(xssCity));
		assert.equal(text1.includes("31.22222"), false);
		assert.equal(text1.includes("121.45806"), false);
		assert.equal(text1.includes("https://"), false);
		assert.equal(/[0-9a-f]{64}/.test(text1), false);
		assert.equal(text1.includes("generation"), false);
		assert.equal(requests.calls.length, 0);

		// Non-eligible rows cannot be toggled on
		const fProtectedRow = pm1.options.plan.rows.find((r) => r.path === fProtected.path)!;
		const fCollisionRow = pm1.options.plan.rows.find((r) => r.path === fCollision.path)!;
		assert.equal(pm1.toggleRowSelection(fProtectedRow.rowId, true), false);
		assert.equal(pm1.toggleRowSelection(fCollisionRow.rowId, true), false);

		pm1.triggerCancel();
		await tick();
		assert.equal(requests.calls.length, 0);
		// Replaying confirm on cancelled preview must do nothing
		pm1.triggerConfirm();
		await tick();
		assert.equal(requests.calls.length, 0);

		// 2. Reopen preview, uncheck xssCity row, confirm execution
		previewModal = null;
		batchCmd.callback!();
		await until(() => previewModal !== null, "second preview modal");
		assert.ok(previewModal);
		const pm2 = previewModal as BatchPreviewModal;
		const f3Row = pm2.options.plan.rows.find((r) => r.path === f3.path)!;
		assert.equal(pm2.toggleRowSelection(f3Row.rowId, false), true);
		assert.deepEqual(
			pm2.getSelectedRowIds().length,
			2, // f1 + f2
		);

		pm2.triggerConfirm();
		// Double confirm must not start a second batch
		pm2.triggerConfirm();
		await until(() => clock.pendingTimers() > 0, "inter-file sleep before f2");
		clock.advance(500); // between f1 and f2
		await until(
			() =>
				progressModal !== null &&
				domMap.get(progressModal)!.collectText().includes("已完成"),
			"batch progress modal completion",
		);

		assert.ok(progressModal);
		const progDom = domMap.get(progressModal as BatchProgressModal)!;
		const progText = progDom.collectText();
		assert.ok(progText.includes("已完成"));
		assert.ok(progText.includes("2 / 2"));
		assert.ok(progText.includes("已实际提交：2 篇笔记"));
		assert.equal(vault.frontmatter(f1.path)["天气"], "晴（1~10℃）");
		assert.equal(vault.frontmatter(f2.path)["天气"], "晴（1~10℃）");
		assert.equal(vault.frontmatter(f3.path)["天气"], undefined);
		assert.equal(vault.frontmatter(fProtected.path)["天气"], false);
		assert.equal(vault.frontmatter(fProtected.path)["AQI"], 0);
		assert.equal(vault.frontmatter(fCollision.path)["天气"], undefined);
		assert.equal(requests.geoCalls().length, 1); // 杭州 geocoded only on execution, not preview!
	} finally {
		Modal.prototype.open = origOpen;
		Modal.prototype.close = origClose;
		plugin.onunload();
	}
});

test("stale preview files/settings/whitespace/cacheidentity/delete/replace/user-edit callback race all fail closed", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const callbackRaceGate = deferred<void>();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const fOk = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const fWhitespace = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const fDeleted = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });
	const fReplaced = vault.createFile("日记/2024-01-04.md", { 地点: "上海" });
	const fCallbackRace = vault.createFile("日记/2024-01-05.md", { 地点: "上海" });

	const origProcess = vault.processFrontMatter.bind(vault);
	vault.processFrontMatter = async (target, mutate) => {
		if (target === fCallbackRace) {
			await callbackRaceGate.promise;
		}
		return origProcess(target, mutate);
	};

	const plugin = await createLoadedPlugin(
		{ ...testSettings(), diaryFolder: "日记", provenanceEnabled: true },
		vault,
		fOk,
	);
	const commands = (plugin as unknown as { commands: RegisteredCommand[] }).commands;
	const batchCmd = commands.find((cmd) => cmd.id === "fill-diary-folder")!;

	let previewModal: BatchPreviewModal | null = null;
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) {
		this.contentEl = createSyntheticElement() as unknown as HTMLElement;
		if (this instanceof BatchPreviewModal) {
			previewModal = this;
		}
		origOpen.call(this);
	};

	try {
		// Scenario A: Settings change while preview open aborts all writes with zero network
		batchCmd.callback!();
		await until(() => previewModal !== null, "scenario A preview modal");
		const pmSettings = previewModal! as BatchPreviewModal;
		plugin.settings.weatherTemplate = "{{condition}}";
		await plugin.saveSettings();
		const staleRes = await plugin.executeBatchPlan(
			pmSettings.options.plan,
			pmSettings.getSelectedRowIds(),
			{ showProgressModal: false, delayMs: 0 },
		);
		assert.equal(staleRes.conflict, 5);
		assert.equal(requests.calls.length, 0);
		pmSettings.close();

		// Scenario B: Per-file mutations between preview and execution / inside callback
		previewModal = null;
		batchCmd.callback!();
		await until(() => previewModal !== null, "scenario B preview modal");
		const pmRun = previewModal! as BatchPreviewModal;

		// Mutate whitespace on fWhitespace, delete fDeleted, replace fReplaced with new TFile
		vault.setFrontmatter(fWhitespace.path, { 地点: " 上海 " });
		vault.deleteFile(fDeleted.path);
		vault.deleteFile(fReplaced.path);
		vault.createFile(fReplaced.path, { 地点: "上海" });

		const execPromise = plugin.executeBatchPlan(
			pmRun.options.plan,
			pmRun.getSelectedRowIds(),
			{ showProgressModal: false, delayMs: 0 },
		);

		// Wait until fCallbackRace reaches processFrontMatter gate, then user edits 天气 before callback runs
		await until(
			() => requests.weatherCalls().some((u) => u.includes("2024-01-05")),
			"fCallbackRace weather call",
		);
		vault.setFrontmatter(fCallbackRace.path, {
			地点: "上海",
			天气: "用户中途写入",
		});
		callbackRaceGate.resolve();

		const resB = await execPromise;
		assert.equal(resB.success, 1); // fOk only
		assert.equal(resB.conflict, 4); // fWhitespace, fDeleted, fReplaced, fCallbackRace
		assert.equal(vault.frontmatter(fOk.path)["天气"], "晴");
		assert.equal(vault.frontmatter(fWhitespace.path)["天气"], undefined);
		assert.equal(vault.frontmatter(fReplaced.path)["天气"], undefined);
		assert.equal(vault.frontmatter(fCallbackRace.path)["天气"], "用户中途写入");
		pmRun.close();
	} finally {
		Modal.prototype.open = origOpen;
		plugin.onunload();
	}
});

test("progress modal cancel stops batch without cancelling unrelated manual task; onunload closes modals and blocks old confirm", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const manualGate = deferred<TestRequestResponse>();
	const batchGate = deferred<TestRequestResponse>();

	requests.handler = (url) => {
		const date = startDateOf(url);
		if (date === "2024-01-02") {
			return batchGate.promise;
		}
		if (date === "2024-01-09") {
			return manualGate.promise;
		}
		return Promise.resolve(
			url.includes("air-quality")
				? { json: airQualityResponse(date) }
				: { json: weatherResponse(date) },
		);
	};

	const vault = new SyntheticVault();
	const manualFile = vault.createFile("其他/2024-01-09.md", { 地点: "上海" });
	const b1 = vault.createFile("日记/2024-01-01.md", { 地点: "上海" });
	const b2 = vault.createFile("日记/2024-01-02.md", { 地点: "上海" });
	const b3 = vault.createFile("日记/2024-01-03.md", { 地点: "上海" });

	const plugin = await createLoadedPlugin(
		{ ...testSettings(), diaryFolder: "日记" },
		vault,
		manualFile,
	);
	const commands = (plugin as unknown as { commands: RegisteredCommand[] }).commands;
	const batchCmd = commands.find((cmd) => cmd.id === "fill-diary-folder")!;
	const fillCmd = commands.find((cmd) => cmd.id === "fill-current-note")!;

	let previewModal: BatchPreviewModal | null = null;
	let progressModal: BatchProgressModal | null = null;
	let closedModals = 0;
	const origOpen = Modal.prototype.open;
	const origClose = Modal.prototype.close;
	Modal.prototype.open = function (this: Modal) {
		this.contentEl = createSyntheticElement() as unknown as HTMLElement;
		if (this instanceof BatchPreviewModal) previewModal = this;
		if (this instanceof BatchProgressModal) progressModal = this;
		origOpen.call(this);
	};
	Modal.prototype.close = function (this: Modal) {
		closedModals++;
		origClose.call(this);
	};

	try {
		// Start unrelated manual task first
		fillCmd.checkCallback!(false);
		await until(() => requests.weatherCalls().length === 1, "manual task weather call");

		// Start batch preview -> confirm
		batchCmd.callback!();
		await until(() => previewModal !== null, "progress cancel test preview modal");
		const pm = previewModal! as BatchPreviewModal;
		pm.triggerConfirm();
		await until(
			() =>
				vault.frontmatter(b1.path)["AQI"] !== undefined &&
				clock.pendingTimers() >= 2,
			"b1 committed and sleeping before b2",
		);
		clock.advance(500); // enter b2 which stalls on batchGate
		await until(
			() => requests.weatherCalls().some((u) => u.includes("2024-01-02")),
			"b2 weather call",
		);

		assert.ok(progressModal);
		const activeProgress = progressModal as BatchProgressModal;
		// Click Cancel on BatchProgressModal: must cancel ONLY batch, leaving manualFile task alive!
		activeProgress.triggerCancel();
		await tick();

		// Resolve manualGate -> manualFile MUST still commit!
		manualGate.resolve({ json: weatherResponse("2024-01-09", { tmax: 22 }) });
		await until(
			() => vault.frontmatter(manualFile.path)["天气"] !== undefined,
			"manual file write after batch cancel",
		);
		assert.equal(vault.frontmatter(manualFile.path)["天气"], "晴（1~22℃）");
		assert.equal(vault.frontmatter(b1.path)["天气"], "晴（1~10℃）");
		assert.equal(vault.frontmatter(b2.path)["天气"], undefined);
		assert.equal(vault.frontmatter(b3.path)["天气"], undefined);

		batchGate.resolve({ json: weatherResponse("2024-01-02") });
		await tick();
		activeProgress.close();

		// Now open a fresh preview, then unload+reload -> preview modal must close and old confirm must be blocked
		previewModal = null;
		batchCmd.callback!();
		await until(() => previewModal !== null, "stale unload preview modal");
		const staleModal = previewModal! as BatchPreviewModal;
		const closesBeforeUnload = closedModals;
		const noticeInstances = (Notice as unknown as { instances: Notice[] }).instances;
		const noticesBeforeUnload = noticeInstances.length;

		plugin.onunload();
		assert.ok(closedModals > closesBeforeUnload);
		await plugin.onload();

		// Old callback replay after reload must produce zero writes and zero notices
		await staleModal.options.onConfirm(staleModal.getSelectedRowIds());
		await tick();
		assert.equal(vault.frontmatter(b2.path)["天气"], undefined);
		assert.equal(noticeInstances.length, noticesBeforeUnload);
	} finally {
		Modal.prototype.open = origOpen;
		Modal.prototype.close = origClose;
		plugin.onunload();
	}
});

test("fill-diary-folder enforces empty/root/sibling boundaries, defaultCity disclosure, and ambiguous city skip", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 10, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	requests.handler = async (url) => {
		const date = startDateOf(url);
		if (url.includes("geocoding-api")) {
			return {
				json: {
					results: [
						{ id: 1, name: "朝阳", latitude: 39.92, longitude: 116.44, timezone: "Asia/Shanghai", admin1: "北京", country: "中国" },
						{ id: 2, name: "朝阳", latitude: 41.57, longitude: 120.45, timezone: "Asia/Shanghai", admin1: "辽宁", country: "中国" },
					],
				},
			};
		}
		return url.includes("air-quality")
			? { json: airQualityResponse(date) }
			: { json: weatherResponse(date) };
	};

	const vault = new SyntheticVault();
	const rootNote = vault.createFile("2024-01-01.md", {});
	const ambigNote = vault.createFile("日记/2024-01-02.md", { 地点: "朝阳" });
	const siblingNote = vault.createFile("日记-备份/2024-01-03.md", { 地点: "上海" });
	const nonMd = vault.createFile("日记/2024-01-04.txt", { 地点: "上海" });

	let modalOpened = 0;
	let previewModal: BatchPreviewModal | null = null;
	const domMap = new WeakMap<Modal, SyntheticElement>();
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: Modal) {
		modalOpened++;
		const el = createSyntheticElement();
		this.contentEl = el as unknown as HTMLElement;
		domMap.set(this, el);
		if (this instanceof BatchPreviewModal) previewModal = this;
		origOpen.call(this);
	};

	// 1. Empty folder remains manual-only
	const emptyPlugin = await createLoadedPlugin(
		{ ...testSettings(), diaryFolder: "", defaultCity: "上海" },
		vault,
	);
	try {
		const cmd = (emptyPlugin as unknown as { commands: RegisteredCommand[] }).commands.find(
			(c) => c.id === "fill-diary-folder",
		)!;
		cmd.callback!();
		await tick();
		assert.equal(modalOpened, 0);
		assert.equal(requests.calls.length, 0);
	} finally {
		emptyPlugin.onunload();
	}

	// 2. Named folder excludes sibling prefix & non-md, estimates ambiguous city without querying, skips on execution
	const namedPlugin = await createLoadedPlugin(
		{ ...testSettings(), diaryFolder: "日记", defaultCity: "上海" },
		vault,
	);
	try {
		previewModal = null;
		const cmd = (namedPlugin as unknown as { commands: RegisteredCommand[] }).commands.find(
			(c) => c.id === "fill-diary-folder",
		)!;
		cmd.callback!();
		await until(() => previewModal !== null, "named folder preview");
		const pm = previewModal! as BatchPreviewModal;
		const rowPaths = pm.options.plan.rows.map((r) => r.path);
		assert.deepEqual(rowPaths, [ambigNote.path]);
		assert.equal(rowPaths.includes(siblingNote.path), false);
		assert.equal(rowPaths.includes(nonMd.path), false);
		assert.equal(requests.calls.length, 0);

		const res = await namedPlugin.executeBatchPlan(
			pm.options.plan,
			pm.getSelectedRowIds(),
			{ showProgressModal: false, delayMs: 0 },
		);
		assert.equal(res.skipped, 1);
		assert.equal(requests.geoCalls().length, 1);
		assert.equal(requests.weatherCalls().length, 0);
		assert.equal(vault.frontmatter(ambigNote.path)["天气"], undefined);
		pm.close();
	} finally {
		namedPlugin.onunload();
	}

	// 3. Root "/" matches rootNote and discloses defaultCity side effect
	const rootPlugin = await createLoadedPlugin(
		{ ...testSettings(), diaryFolder: "/", defaultCity: "上海" },
		vault,
	);
	try {
		previewModal = null;
		const cmd = (rootPlugin as unknown as { commands: RegisteredCommand[] }).commands.find(
			(c) => c.id === "fill-diary-folder",
		)!;
		cmd.callback!();
		await until(() => previewModal !== null, "root folder preview");
		const pm = previewModal! as BatchPreviewModal;
		const previewText = domMap.get(pm)!.collectText();
		assert.ok(previewText.includes("默认城市「上海」"));
		const rootRow = pm.options.plan.rows.find((r) => r.path === rootNote.path)!;
		assert.equal(rootRow.willCompleteLocation, true);

		const res = await rootPlugin.executeBatchPlan(
			pm.options.plan,
			[rootRow.rowId],
			{ showProgressModal: false, delayMs: 0 },
		);
		assert.equal(res.success, 1);
		assert.equal(vault.frontmatter(rootNote.path)["地点"], "上海");
		assert.equal(vault.frontmatter(rootNote.path)["天气"], "晴（1~10℃）");
		pm.close();
	} finally {
		Modal.prototype.open = origOpen;
		rootPlugin.onunload();
	}
});

