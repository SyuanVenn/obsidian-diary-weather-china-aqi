import { test } from "node:test";
import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "../src/main";
import { SyntheticVault } from "./harness/syntheticVault";

interface PluginInternals {
	loadData(): Promise<unknown>;
	saveData(data: unknown): Promise<void>;
}

async function createPlugin(
	loaded: unknown,
): Promise<{ plugin: DiaryWeatherPlugin; saved: { value: unknown } }> {
	const vault = new SyntheticVault();
	const app = vault.createApp();
	const plugin = new DiaryWeatherPlugin(app, {} as never);
	const saved = { value: null as unknown };

	(plugin as unknown as PluginInternals).loadData = async () => loaded;
	(plugin as unknown as PluginInternals).saveData = async (data) => {
		saved.value = data;
	};

	await plugin.onload();
	return { plugin, saved };
}

test("malformed saved settings are reported and never overwritten", async () => {
	const dangerousLocations = JSON.parse(
		'{"__proto__":{"name":"x","lat":1,"lon":2,"timezone":"UTC"}}',
	);
	const { plugin, saved } = await createPlugin({
		dateKey: "",
		savedLocations: dangerousLocations,
	});

	const issues = plugin.getSettingsIssues();
	assert.ok(issues.some((issue) => issue.field === "dateKey"));
	assert.ok(
		issues.some((issue) => issue.field.startsWith("savedLocations")),
	);
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(saved.value, null);
});

test("non-object saved settings are reported", async () => {
	const { plugin } = await createPlugin([]);
	assert.ok(
		plugin.getSettingsIssues().some((issue) => issue.field === "settings"),
	);
	assert.equal(await plugin.saveSettings(), true);
	assert.deepEqual(plugin.getSettingsIssues(), []);
});

test("invalid settings edits are not persisted; fixing them re-enables saving", async () => {
	const { plugin, saved } = await createPlugin(null);
	assert.deepEqual(plugin.getSettingsIssues(), []);

	plugin.settings.weatherKey = "";
	assert.equal(await plugin.saveSettings(), false);
	assert.equal(saved.value, null);
	assert.ok(
		plugin.getSettingsIssues().some((issue) => issue.field === "weatherKey"),
	);

	plugin.settings.weatherKey = "天气";
	assert.equal(await plugin.saveSettings(), true);
	assert.notEqual(saved.value, null);
	assert.deepEqual(plugin.getSettingsIssues(), []);
});

test("a settings version bump is observable even when saving fails", async () => {
	const { plugin } = await createPlugin(null);
	const before = plugin.getSettingsVersion();

	plugin.settings.weatherKey = "";
	await plugin.saveSettings();

	assert.equal(plugin.getSettingsVersion(), before + 1);
});
