import { test } from "node:test";
import * as assert from "node:assert/strict";
import { validateSettings } from "../src/core/settingsValidation";
import type { PluginSettings } from "../src/settings";
import { testSettings } from "./harness/fixtures";

function issues(overrides: Partial<PluginSettings>): string[] {
	return validateSettings(testSettings(overrides)).map((issue) => issue.field);
}

test("default test settings are valid", () => {
	assert.deepEqual(validateSettings(testSettings()), []);
});

test("rejects empty and duplicate Frontmatter keys", () => {
	assert.ok(issues({ dateKey: "" }).includes("dateKey"));
	assert.ok(issues({ weatherKey: "   " }).includes("weatherKey"));

	const duplicate = validateSettings(
		testSettings({ locationKey: "日期" }),
	);
	assert.ok(
		duplicate.some(
			(issue) =>
				issue.field === "locationKey" &&
				(issue.message.includes("重复") || issue.message.includes("相同")),
		),
	);
});

test("rejects dangerous object property names", () => {
	const result = validateSettings(
		testSettings({
			dateKey: "__proto__",
			locationKey: "constructor",
			weatherKey: "prototype",
		}),
	);
	for (const field of ["dateKey", "locationKey", "weatherKey"]) {
		assert.ok(
			result.some((issue) => issue.field === field),
			`${field} should be rejected`,
		);
	}
});

test("rejects empty templates and invalid types", () => {
	assert.ok(issues({ weatherTemplate: "" }).includes("weatherTemplate"));
	assert.ok(issues({ aqiTemplate: "   " }).includes("aqiTemplate"));
	assert.ok(
		issues({ dateFormat: 42 as unknown as string }).includes("dateFormat"),
	);
	assert.ok(
		issues({ defaultCity: 5 as unknown as string }).includes("defaultCity"),
	);
});

test("rejects unsafe or absolute diary folders", () => {
	assert.ok(issues({ diaryFolder: "/tmp/diary" }).includes("diaryFolder"));
	assert.ok(
		issues({ diaryFolder: "日记/../其他" }).includes("diaryFolder"),
	);
	assert.ok(issues({ diaryFolder: "." }).includes("diaryFolder"));
	assert.deepEqual(issues({ diaryFolder: "20_Areas/日记" }), []);
	assert.deepEqual(issues({ diaryFolder: "" }), []);
	assert.deepEqual(issues({ diaryFolder: "/" }), []);
});

test("rejects malformed savedLocations and dangerous location keys", () => {
	assert.ok(
		issues({ savedLocations: [] as unknown as PluginSettings["savedLocations"] })
			.includes("savedLocations"),
	);
	assert.ok(
		issues({
			savedLocations: null as unknown as PluginSettings["savedLocations"],
		}).includes("savedLocations"),
	);

	const badCoordinates = validateSettings(
		testSettings({
			savedLocations: {
				上海: {
					name: "上海",
					lat: 91,
					lon: 121,
					timezone: "Asia/Shanghai",
				},
			},
		}),
	);
	assert.ok(
		badCoordinates.some((issue) =>
			issue.field.startsWith("savedLocations"),
		),
	);

	const badTimezone = validateSettings(
		testSettings({
			savedLocations: {
				上海: {
					name: "上海",
					lat: 31,
					lon: 121,
					timezone: "Mars/Phobos",
				},
			},
		}),
	);
	assert.ok(
		badTimezone.some((issue) => issue.message.includes("时区")),
	);

	const dangerous = JSON.parse(
		'{"__proto__":{"name":"x","lat":1,"lon":2,"timezone":"UTC"}}',
	) as PluginSettings["savedLocations"];
	assert.ok(
		issues({ savedLocations: dangerous }).some(
			(field) =>
				field === "savedLocations" ||
				field.startsWith("savedLocations."),
		),
	);
});

test("rejects invalid auto-fill configuration", () => {
	assert.ok(
		issues({ autoFillOnCreate: "yes" as unknown as boolean }).includes(
			"autoFillOnCreate",
		),
	);
	for (const delay of [499, 5001, 1500.5, Number.NaN]) {
		assert.ok(
			issues({ autoFillDelayMs: delay }).includes("autoFillDelayMs"),
			`delay ${delay}`,
		);
	}
});

test("accepts custom valid values and coordinate boundaries", () => {
	const result = validateSettings(
		testSettings({
			dateKey: "日记日期",
			locationKey: "城市",
			weatherKey: "当日天气",
			aqiKey: "空气质量",
			weatherTemplate: "{{condition}} | {{tmin}}~{{tmax}}℃",
			aqiTemplate: "AQI {{aqi}} / {{category}} / {{primary}}",
			diaryFolder: "20_Areas/日记",
			defaultCity: "上海",
			autoFillOnCreate: true,
			autoFillDelayMs: 5000,
			savedLocations: {
				上海: { name: "上海", lat: 90, lon: -180, timezone: "Asia/Shanghai" },
			},
		}),
	);
	assert.deepEqual(result, []);
});

test("the property-key length cap applies only to the provenance key", () => {
	const longKey = "k".repeat(129);
	assert.deepEqual(validateSettings(testSettings({ dateKey: longKey })), []);
	assert.deepEqual(validateSettings(testSettings({ weatherKey: longKey })), []);
	assert.ok(issues({ provenanceKey: longKey }).includes("provenanceKey"));
});
