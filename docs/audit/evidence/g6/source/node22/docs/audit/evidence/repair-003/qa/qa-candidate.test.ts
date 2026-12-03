import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "../diary-repair003-qa/src/main";
import { DEFAULT_SETTINGS } from "../diary-repair003-qa/src/settings";
import { CITY_PROVIDER } from "../diary-repair003-qa/src/types";
import {
	cityIdentityKey,
	planCityMigration,
	resolveCachedCity,
} from "../diary-repair003-qa/src/core/cityCache";
import { SyntheticVault } from "../diary-repair003-qa/test/harness/syntheticVault";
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
	"candidate",
);
