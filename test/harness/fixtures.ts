import { DEFAULT_SETTINGS } from "../../src/settings";
import type { PluginSettings } from "../../src/settings";
import { configureRequestQueue, resetRequestQueue } from "../../src/api/requestQueue";

export const SHANGHAI = {
	name: "上海",
	lat: 31.22222,
	lon: 121.45806,
	timezone: "Asia/Shanghai",
};

export const SHANGHAI_API_LOCATION = {
	latitude: 31.25,
	longitude: 121.5,
	timezone: SHANGHAI.timezone,
	utc_offset_seconds: 28_800,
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
		...SHANGHAI_API_LOCATION,
		daily_units: {
			time: "iso8601",
			weather_code: "wmo code",
			temperature_2m_max: "°C",
			temperature_2m_min: "°C",
		},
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
		...SHANGHAI_API_LOCATION,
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
			time: "iso8601",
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

export interface TestRequestResponse {
	json: unknown;
	status?: number;
	headers?: Record<string, string>;
}

export type TestRequestHandler = (url: string) => Promise<TestRequestResponse>;

export class TestRequests {
	readonly calls: string[] = [];
	/** Number of handler invocations currently awaiting a response. */
	active = 0;
	/** Peak concurrent handler invocations observed by this harness. */
	maxActive = 0;
	handler: TestRequestHandler = async () => {
		throw new Error("Unexpected request in test");
	};

	install(): void {
		// Legacy P3.1 tests assert one call per logical request and rely on
		// replacing handlers between calls. P3.2 retry/cache behaviour gets its
		// own explicit configuration in the dedicated regression files.
		resetRequestQueue();
		configureRequestQueue({ maxAttempts: 1, cacheTtlMs: 0, circuitFailureThreshold: 0 });
		this.active = 0;
		this.maxActive = 0;
		(
			globalThis as unknown as {
				__requestUrl?: (options: { url: string }) => Promise<TestRequestResponse>;
			}
		).__requestUrl = async (options) => {
			this.calls.push(options.url);
			this.active++;
			this.maxActive = Math.max(this.maxActive, this.active);
			try {
				const response = await this.handler(options.url);
				return {
					status: response.status ?? 200,
					headers: response.headers ?? {},
					get json() { return response.json; },
				};
			} finally {
				this.active--;
			}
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
