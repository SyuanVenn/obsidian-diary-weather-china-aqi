import * as assert from "node:assert/strict";
import DiaryWeatherPlugin from "/tmp/diary-resume-g02-g3-qa/src/main";
import { DEFAULT_SETTINGS } from "/tmp/diary-resume-g02-g3-qa/src/settings";
import { CITY_PROVIDER } from "/tmp/diary-resume-g02-g3-qa/src/types";
import {
	cityIdentityKey,
	planCityMigration,
	resolveCachedCity,
} from "/tmp/diary-resume-g02-g3-qa/src/core/cityCache";
import { SyntheticVault } from "/tmp/diary-resume-g02-g3-qa/test/harness/syntheticVault";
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
