import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "./baseline-src/src/main";
import { DEFAULT_SETTINGS } from "./baseline-src/src/settings";
import { CITY_PROVIDER } from "./baseline-src/src/types";
import {
	cityIdentityKey,
	planCityMigration,
	resolveCachedCity,
} from "./baseline-src/src/core/cityCache";
import { SyntheticVault } from "./baseline-src/test/harness/syntheticVault";
import { register } from "./qa-suite";

void assert;

register(
	{
		DiaryWeatherPlugin,
		SyntheticVault,
		DEFAULT_SETTINGS,
		CITY_PROVIDER,
		resolveCachedCity,
		cityIdentityKey,
		planCityMigration,
	},
	"baseline-f0cda85",
);
