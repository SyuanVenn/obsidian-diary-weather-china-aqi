import { test } from "node:test";
import * as assert from "node:assert/strict";
import {
	CHINA_DIVISION_META,
	divisionAncestor,
	divisionPath,
	divisionShortPath,
	divisionToCityLocation,
	getCities,
	getCounties,
	getDivision,
	getProvinces,
	searchDivisions,
} from "../src/core/chinaDivisions";
import { CITY_PROVIDER } from "../src/types";

function first(query: string) {
	const [division] = searchDivisions(query, 20);
	assert.ok(division, `expected a match for ${query}`);
	return division;
}

test("bundled divisions form a complete province/city/county tree", () => {
	assert.ok(CHINA_DIVISION_META.counts.provinces >= 30);
	assert.ok(CHINA_DIVISION_META.counts.cities >= 300);
	assert.ok(CHINA_DIVISION_META.counts.counties >= 2500);
	assert.match(CHINA_DIVISION_META.sourceUrl, /^https:\/\/download\.geonames\.org\//);

	const kana = /[぀-ヿ]/;
	const latin = /[A-Za-z]/;
	const ids = new Set<number>();
	for (const province of getProvinces()) {
		assert.equal(province.level, 1);
		assert.equal(province.parentId, null);
		assert.doesNotMatch(province.name + province.fullName, kana);
		assert.doesNotMatch(province.name + province.fullName, latin);
		assert.ok(province.aliases.every((alias) => !kana.test(alias)));
		ids.add(province.id);
	}
	for (const province of getProvinces()) {
		for (const city of getCities(province.id)) {
			assert.equal(city.level, 2);
			assert.equal(city.parentId, province.id);
			assert.doesNotMatch(city.name + city.fullName, kana);
			assert.doesNotMatch(city.name + city.fullName, latin);
			assert.ok(city.aliases.every((alias) => !kana.test(alias)));
			ids.add(city.id);
			for (const county of getCounties(city.id)) {
				assert.equal(county.level, 3);
				assert.equal(county.parentId, city.id);
				assert.doesNotMatch(county.name + county.fullName, kana);
				assert.doesNotMatch(county.name + county.fullName, latin);
				assert.ok(county.aliases.every((alias) => !kana.test(alias)));
				ids.add(county.id);
				assert.ok(county.name.length > 0);
				assert.ok(county.lat >= -90 && county.lat <= 90);
				assert.ok(county.lon >= -180 && county.lon <= 180);
				assert.ok(county.timezone.length > 0);
			}
		}
	}
	assert.equal(ids.size, CHINA_DIVISION_META.counts.provinces + CHINA_DIVISION_META.counts.cities + CHINA_DIVISION_META.counts.counties);
});

test("display names are simplified Chinese while traditional aliases stay searchable", () => {
	const innerMongolia = getProvinces().find((province) => province.id === 2035607);
	assert.ok(innerMongolia);
	assert.equal(innerMongolia.name, "内蒙古");
	assert.equal(innerMongolia.fullName, "内蒙古自治区");
	assert.ok(innerMongolia.aliases.includes("內蒙古"));

	assert.equal(first("深圳").name, "深圳");
	assert.equal(first("深圳").fullName, "深圳市");
	assert.equal(first("迪庆").fullName, "迪庆藏族自治州");
	assert.equal(first("陈巴尔虎旗").fullName, "陈巴尔虎旗");
	const traditional = searchDivisions("陳巴爾虎旗", 5).find(
		(division) => division.id === 2038088,
	);
	assert.ok(traditional);
});

test("search finds 黄浦 by Chinese name and administrative suffixes", () => {
	for (const query of ["黄浦", "黄浦区"]) {
		const division = first(query);
		assert.equal(division.id, 1807293);
		assert.equal(division.name, "黄浦");
		assert.equal(division.level, 3);
		assert.equal(divisionPath(division), "上海市 / 黄浦区");
		assert.equal(divisionShortPath(division), "上海市 / 黄浦");
		const province = divisionAncestor(division, 1);
		assert.equal(province?.fullName, "上海市");
		assert.ok(Math.abs(division.lat - 31.224) < 0.01);
		assert.ok(Math.abs(division.lon - 121.47923) < 0.01);
		assert.equal(division.timezone, "Asia/Shanghai");
	}
});

test("search returns municipality rows and excludes province rows", () => {
	const shanghai = first("上海");
	assert.equal(shanghai.id, 12324204);
	assert.equal(shanghai.level, 2);
	assert.equal(shanghai.fullName, "上海市");
	assert.equal(divisionPath(shanghai), "上海市");
	// The province row is context, not a selectable location.
	assert.notEqual(shanghai.level, 1);
});

test("same-name counties stay distinguishable by their paths", () => {
	const matches = searchDivisions("鼓楼", 20);
	const nanjing = matches.find((division) =>
		divisionPath(division).startsWith("江苏省 / 南京市 / 鼓楼"),
	);
	const fuzhou = matches.find((division) =>
		divisionPath(division).startsWith("福建省 / 福州市 / 鼓楼"),
	);
	assert.ok(nanjing);
	assert.ok(fuzhou);
	assert.equal(nanjing.id, 6567624);
	assert.equal(fuzhou.id, 6607645);
});

test("pinyin and municipality paths remain searchable", () => {
	const shanghai = searchDivisions("shanghai", 20).find(
		(division) => division.id === 12324204,
	);
	assert.ok(shanghai);
	const huangpu = searchDivisions("huangpu", 20).find(
		(division) => division.id === 1807293,
	);
	assert.ok(huangpu);

	const dongcheng = first("东城区");
	assert.equal(divisionPath(dongcheng), "北京市 / 东城区");
	assert.equal(divisionShortPath(dongcheng), "北京市 / 东城区");
});

test("divisionToCityLocation builds a cacheable GeoNames location", () => {
	const division = first("黄浦");
	const location = divisionToCityLocation(division);
	assert.deepEqual(location, {
		name: "黄浦",
		lat: 31.224,
		lon: 121.47923,
		timezone: "Asia/Shanghai",
		provider: CITY_PROVIDER,
		providerId: 1807293,
		admin1: "上海市",
		country: "中国",
	});
	assert.equal(getDivision(division.id)?.name, "黄浦");
});
