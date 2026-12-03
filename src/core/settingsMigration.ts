import type { PluginSettings } from "../settings";
import { CURRENT_SETTINGS_SCHEMA } from "../settings";

export { CURRENT_SETTINGS_SCHEMA };

export type SettingsSchemaStatus =
	| "current"
	| "migrated"
	| "future"
	| "invalid";

export interface SettingsMigrationPlan {
	/** 纯迁移后的设置；原对象不变。 */
	next: PluginSettings;
	/** 是否需要写盘：只有旧版本迁移为 true。 */
	changed: boolean;
	status: SettingsSchemaStatus;
	/** 迁移前版本（仅用于报告）；非法时为 null。 */
	fromVersion: number | null;
	reason?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const prototype: unknown = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

/**
 * 只复制已知的设置外壳并规范化版本字段；未知顶层键原样保留。
 * 这里不做深拷贝，也不扫描/改写任何笔记。
 */
function withVersion(settings: PluginSettings, version: number): PluginSettings {
	const next: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(settings)) {
		Object.defineProperty(next, key, {
			value,
			enumerable: true,
			configurable: true,
			writable: true,
		});
	}
	Object.defineProperty(next, "settingsSchemaVersion", {
		value: version,
		enumerable: true,
		configurable: true,
		writable: true,
	});
	return next as unknown as PluginSettings;
}

/**
 * 纯函数：规划 `data.json` 的设置 schema 迁移。
 *
 * - 当前版本：`changed=false`，幂等，不产生第二次保存。
 * - 旧版本（0）：升级到当前版本；保留未知顶层键与未知嵌套值。
 * - 更高版本：不降级、不改写，返回 future，由调用方报告并失败关闭。
 * - 非整数/负数：不推测、不改写，返回 invalid。
 *
 * 迁移只改配置，不扫描或重写任何笔记。
 */
export function planSettingsMigration(
	settings: PluginSettings,
): SettingsMigrationPlan {
	if (!isPlainObject(settings)) {
		return {
			next: settings,
			changed: false,
			status: "invalid",
			fromVersion: null,
			reason: "设置数据必须是对象",
		};
	}

	const raw = (settings as unknown as Record<string, unknown>)
		.settingsSchemaVersion;
	if (
		typeof raw !== "number" ||
		!Number.isInteger(raw) ||
		raw < 0
	) {
		return {
			next: settings,
			changed: false,
			status: "invalid",
			fromVersion: null,
			reason: "settingsSchemaVersion 必须是非负整数",
		};
	}

	if (raw > CURRENT_SETTINGS_SCHEMA) {
		return {
			next: settings,
			changed: false,
			status: "future",
			fromVersion: raw,
			reason: "设置来自更新版本的插件，拒绝降级覆盖",
		};
	}

	if (raw === CURRENT_SETTINGS_SCHEMA) {
		return {
			next: settings,
			changed: false,
			status: "current",
			fromVersion: raw,
		};
	}

	return {
		next: withVersion(settings, CURRENT_SETTINGS_SCHEMA),
		changed: true,
		status: "migrated",
		fromVersion: raw,
	};
}

/** 用于日志/报告：只暴露版本与状态，不包含用户配置内容。 */
export function describeSettingsMigrationIssue(
	plan: SettingsMigrationPlan,
): string | null {
	if (plan.status === "future") {
		return "设置由更新版本的插件写入（settingsSchemaVersion 更高）；为避免降级覆盖，本次不迁移、不保存。";
	}
	if (plan.status === "invalid") {
		return `设置迁移版本无效（${plan.reason ?? "未知原因"}）；为避免破坏数据，本次不迁移、不保存。`;
	}
	return null;
}
