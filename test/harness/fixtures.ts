import { DEFAULT_SETTINGS } from "../../src/settings";
import type { PluginSettings } from "../../src/settings";

export const SHANGHAI = {
	name: "上海",
	lat: 31.22222,
	lon: 121.45806,
	timezone: "Asia/Shanghai",
};

export function testSettings(
	overrides: Partial<PluginSettings> = {},
): PluginSettings {
	const base: PluginSettings = {
		...DEFAULT_SETTINGS,
		savedLocations: { 上海: { ...SHANGHAI } },
	};
	return { ...base, ...overrides };
}

export interface WeatherFixture {
	code?: number;
	tmax?: number;
	tmin?: number;
}

export function weatherResponse(
	dateISO: string,
	fixture: WeatherFixture = {},
): unknown {
	return {
		daily: {
			time: [dateISO],
			weather_code: [fixture.code ?? 0],
			temperature_2m_max: [fixture.tmax ?? 10.4],
			temperature_2m_min: [fixture.tmin ?? 1.2],
		},
	};
}

export function airQualityResponse(dateISO: string, pm25 = 35): unknown {
	const times = Array.from(
		{ length: 24 },
		(_, hour) => `${dateISO}T${String(hour).padStart(2, "0")}:00`,
	);
	const zeros = times.map(() => 0);
	return {
		hourly: {
			time: times,
			pm2_5: times.map(() => pm25),
			pm10: zeros,
			sulphur_dioxide: zeros,
			nitrogen_dioxide: zeros,
			carbon_monoxide: zeros,
			ozone: zeros,
		},
		hourly_units: {
			pm2_5: "µg/m³",
			pm10: "µg/m³",
			sulphur_dioxide: "µg/m³",
			nitrogen_dioxide: "µg/m³",
			carbon_monoxide: "mg/m³",
			ozone: "µg/m³",
		},
	};
}

export function startDateOf(url: string): string {
	return new URL(url).searchParams.get("start_date") ?? "";
}

export type TestRequestHandler = (
	url: string,
) => Promise<{ json: unknown }>;

export class TestRequests {
	readonly calls: string[] = [];
	handler: TestRequestHandler = async () => {
		throw new Error("Unexpected request in test");
	};

	install(): void {
		(
			globalThis as unknown as {
				__requestUrl?: (options: { url: string }) => Promise<{ json: unknown }>;
			}
		).__requestUrl = async (options) => {
			this.calls.push(options.url);
			return this.handler(options.url);
		};
	}

	weatherCalls(): string[] {
		return this.calls.filter(
			(url) => url.includes("open-meteo.com") && !url.includes("air-quality") && !url.includes("geocoding"),
		);
	}

	airCalls(): string[] {
		return this.calls.filter((url) => url.includes("air-quality"));
	}

	geoCalls(): string[] {
		return this.calls.filter((url) => url.includes("geocoding"));
	}
}
