import { test } from "node:test";
import * as assert from "node:assert/strict";
import { Modal } from "obsidian";
import type { TFile } from "obsidian";
import DiaryWeatherPlugin from "../src/main";
import { autoUpdateWeatherNote, fillNote } from "../src/core/noteProcessor";
import {
	adoptLegacyFields,
	migrateNoteProvenance,
	previewLegacyAdoption,
	previewProvenanceRemoval,
	previewProvenanceRollback,
	removeProvenanceFields,
	rollbackProvenanceFields,
} from "../src/core/provenanceActions";
import type { ProvenanceActionDeps } from "../src/core/provenanceActions";
import { createTaskToken } from "../src/core/taskLifecycle";
import type { ProvenancePreviewOptions } from "../src/ui/provenancePreviewModal";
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

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function setupPlugin(
	vault: SyntheticVault,
	file: TFile | undefined,
	loadedSettings: Record<string, unknown>,
) {
	const app = vault.createApp(file);
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	(plugin as unknown as { loadData(): Promise<unknown> }).loadData = async () => loadedSettings;
	(plugin as unknown as { saveData(data: unknown): Promise<void> }).saveData = async () => {};
	return plugin;
}

test("old modal confirm callback cannot write after onunload and reload", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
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
	const file = vault.createFile("2024-01-01.md", {
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
		AQI: "50（优）",
	});
	const plugin = setupPlugin(vault, file, {
		...testSettings(),
		provenanceEnabled: true,
		savedLocations: { 上海: { ...SHANGHAI } },
	});
	await plugin.onload();

	let capturedOptions: ProvenancePreviewOptions | undefined;
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function (this: { options?: ProvenancePreviewOptions }) {
		capturedOptions = this.options;
	};

	try {
		const previewStatus = await plugin.runAdoptionPreview(file);
		assert.equal(previewStatus, "previewed");
		assert.ok(capturedOptions);

		// Unload and reload the plugin before the user clicks confirm on the stale modal.
		plugin.onunload();
		await plugin.onload();

		await capturedOptions.onConfirm(["weather", "aqi"]);
		await tick();

		assert.equal(vault.frontmatter(file.path)["diary_weather_meta"], undefined);
	} finally {
		Modal.prototype.open = origOpen;
	}
});

test("runAdoptionPreview cancelled during fetch returns cancelled and never opens modal", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
	installWindow(clock);
	const requests = new TestRequests();
	requests.install();
	const gate = deferred<TestRequestResponse>();
	requests.handler = () => gate.promise;

	const vault = new SyntheticVault();
	const file = vault.createFile("2024-01-01.md", {
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
		AQI: "50（优）",
	});
	const plugin = setupPlugin(vault, file, {
		...testSettings(),
		provenanceEnabled: true,
		savedLocations: { 上海: { ...SHANGHAI } },
	});
	await plugin.onload();

	let modalOpened = false;
	const origOpen = Modal.prototype.open;
	Modal.prototype.open = function () {
		modalOpened = true;
	};
	try {
		const pending = plugin.runAdoptionPreview(file);
		await tick();
		assert.equal(plugin.cancelActiveTasks(), 1);
		assert.equal(await pending, "cancelled");
		assert.equal(modalOpened, false);
	} finally {
		Modal.prototype.open = origOpen;
		gate.resolve({ json: weatherResponse("2024-01-01") });
		await tick();
	}
});

test("cancelActiveTasks closes open ProvenancePreviewModal and blocks confirm callback", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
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
	const file = vault.createFile("2024-01-01.md", {
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
	});
	const plugin = setupPlugin(vault, file, {
		...testSettings(),
		provenanceEnabled: true,
		savedLocations: { 上海: { ...SHANGHAI } },
	});
	await plugin.onload();

	let modalInstance: (Modal & { options?: ProvenancePreviewOptions }) | undefined;
	let closed = false;
	const origOpen = Modal.prototype.open;
	const origClose = Modal.prototype.close;
	Modal.prototype.open = function (this: Modal & { options?: ProvenancePreviewOptions }) {
		modalInstance = this;
		this.onOpen();
	};
	Modal.prototype.close = function (this: Modal) {
		closed = true;
		origClose.call(this);
	};

	try {
		assert.equal(await plugin.runAdoptionPreview(file), "previewed");
		assert.ok(modalInstance?.options);
		assert.equal(plugin.getActiveTaskCount(), 1);

		assert.equal(plugin.cancelActiveTasks(), 1);
		assert.equal(closed, true);
		assert.equal(plugin.getActiveTaskCount(), 0);

		await modalInstance.options.onConfirm(["weather"]);
		await tick();
		assert.equal(vault.frontmatter(file.path)["diary_weather_meta"], undefined);
	} finally {
		Modal.prototype.open = origOpen;
		Modal.prototype.close = origClose;
	}
});

test("adopt, rollback, removal, and migration abort cleanly when cancelled before or inside callback", async () => {
	const clock = new FakeClock(Date.UTC(2024, 0, 2, 12, 0, 0));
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
	const file = vault.createFile("2024-01-01.md", {
		日期: "2024-01-01",
		地点: "上海",
		天气: "晴（1~10℃）",
	});
	const settings = testSettings({
		provenanceEnabled: true,
		savedLocations: { 上海: { ...SHANGHAI } },
	});
	const app = vault.createApp(file);
	const deps: ProvenanceActionDeps = {
		app,
		settings,
		getSettingsVersion: () => 1,
	};

	const previewRes = await previewLegacyAdoption(deps, file);
	assert.equal(previewRes.status, "ready");
	if (previewRes.status !== "ready") return;

	// Cancel during hash inside adoptLegacyFields
	const hashToken = createTaskToken("adopt-confirm");
	const hashGate = deferred<string>();
	const pendingAdopt = adoptLegacyFields(
		{ ...deps, token: hashToken, hash: () => hashGate.promise },
		file,
		previewRes.preview,
		{ weather: true },
	);
	await tick();
	hashToken.cancel("abort-adopt-hash");
	hashGate.resolve("a".repeat(64));
	const adoptRes = await pendingAdopt;
	assert.equal(adoptRes.status, "cancelled");
	assert.deepEqual(adoptRes.written, []);
	assert.equal(vault.frontmatter(file.path)["diary_weather_meta"], undefined);

	// Cancel inside processFrontMatter callback for adoptLegacyFields
	const cbToken = createTaskToken("adopt-confirm");
	const origProcess = vault.processFrontMatter.bind(vault);
	const cbApp = vault.createApp(file);
	(cbApp.fileManager as unknown as {
		processFrontMatter: (f: TFile, m: (fm: Record<string, unknown>) => void) => Promise<void>;
	}).processFrontMatter = async (target, mutate) =>
		origProcess(target, (fm) => {
			cbToken.cancel("inside-adopt-cb");
			mutate(fm);
		});
	const cbAdoptRes = await adoptLegacyFields(
		{ ...deps, app: cbApp, token: cbToken },
		file,
		previewRes.preview,
		{ weather: true },
	);
	assert.equal(cbAdoptRes.status, "cancelled");
	assert.equal(vault.frontmatter(file.path)["diary_weather_meta"], undefined);

	// Actually adopt so we can test rollback + removal + migration cancellation
	const realAdopt = await adoptLegacyFields(deps, file, previewRes.preview, { weather: true });
	assert.equal(realAdopt.status, "adopted");

	// Removal cancelled inside callback keeps provenance intact
	const remPreview = previewProvenanceRemoval(deps, file);
	assert.equal(remPreview.status, "ready");
	if (remPreview.status !== "ready") return;
	const remToken = createTaskToken("remove-confirm");
	const remApp = vault.createApp(file);
	(remApp.fileManager as unknown as {
		processFrontMatter: (f: TFile, m: (fm: Record<string, unknown>) => void) => Promise<void>;
	}).processFrontMatter = async (target, mutate) =>
		origProcess(target, (fm) => {
			remToken.cancel("inside-remove-cb");
			mutate(fm);
		});
	const remRes = await removeProvenanceFields(
		{ ...deps, app: remApp, token: remToken },
		file,
		remPreview.preview,
		{ weather: true },
	);
	assert.equal(remRes.status, "cancelled");
	assert.ok(vault.frontmatter(file.path)["diary_weather_meta"]);

	// Migration cancelled at entry returns cancelled
	const migToken = createTaskToken("migrate");
	migToken.cancel("pre-cancel-migrate");
	const migRes = await migrateNoteProvenance({ ...deps, token: migToken }, file);
	assert.equal(migRes.status, "cancelled");

	// Create a genuine one-layer previous record via fillNote + archive update, then test rollback cancellation
	const rbFile = vault.createFile("2024-01-02.md", { 日期: "2024-01-02", 地点: "上海" });
	const rbSettings = testSettings({
		provenanceEnabled: true,
		autoUpdateWeatherArchive: true,
		savedLocations: { 上海: { ...SHANGHAI } },
	});
	const rbDeps = {
		app: vault.createApp(rbFile),
		settings: rbSettings,
		cacheLocation: async (_n: string, loc: typeof SHANGHAI) => loc,
		getSettingsVersion: () => 1,
	};
	assert.equal((await fillNote(rbDeps, rbFile, false)).status, "success");
	clock.advance(7 * 86_400_000);
	requests.handler = async (url) => ({ json: weatherResponse(startDateOf(url), { tmax: 15 }) });
	assert.equal((await autoUpdateWeatherNote(rbDeps, rbFile)).status, "updated");
	assert.equal(vault.frontmatter(rbFile.path)["天气"], "晴（1~15℃）");

	const rbPreview = previewProvenanceRollback({ ...deps, app: vault.createApp(rbFile), settings: rbSettings }, rbFile);
	assert.equal(rbPreview.status, "ready");
	if (rbPreview.status !== "ready") return;
	const rbToken = createTaskToken("rollback-confirm");
	const rbApp = vault.createApp(rbFile);
	(rbApp.fileManager as unknown as {
		processFrontMatter: (f: TFile, m: (fm: Record<string, unknown>) => void) => Promise<void>;
	}).processFrontMatter = async (target, mutate) =>
		origProcess(target, (fm) => {
			rbToken.cancel("inside-rollback-cb");
			mutate(fm);
		});
	const rbRes = await rollbackProvenanceFields(
		{ ...deps, app: rbApp, settings: rbSettings, token: rbToken },
		rbFile,
		rbPreview.preview,
		{ weather: true },
	);
	assert.equal(rbRes.status, "cancelled");
	assert.equal(vault.frontmatter(rbFile.path)["天气"], "晴（1~15℃）");

	// Cancellation AFTER actual commit in rollbackProvenanceFields reports actual written fields
	const postCommitToken = createTaskToken("rollback-confirm");
	const postCommitApp = vault.createApp(rbFile);
	(postCommitApp.fileManager as unknown as {
		processFrontMatter: (f: TFile, m: (fm: Record<string, unknown>) => void) => Promise<void>;
	}).processFrontMatter = async (target, mutate) => {
		await origProcess(target, mutate);
		postCommitToken.cancel("after-rollback-commit");
	};
	const postCommitRes = await rollbackProvenanceFields(
		{ ...deps, app: postCommitApp, settings: rbSettings, token: postCommitToken },
		rbFile,
		rbPreview.preview,
		{ weather: true },
	);
	assert.equal(postCommitRes.status, "applied");
	assert.deepEqual(postCommitRes.written, ["天气"]);
	assert.equal(vault.frontmatter(rbFile.path)["天气"], "晴（1~10℃）");
});
