import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import dictionary from "./dictionary.json";
import { generateJapaneseReadings, tokenizeJapaneseReading } from "./engine";
import { createSudachiTokenizer } from "./sudachi";
import type { JapaneseTokenizer } from "./types";

const tokenizerPromise = Promise.all([
	readFile(
		new URL(
			`../../../public/dictionaries/sudachi/system_core-${dictionary.version}.dic.gz`,
			import.meta.url,
		),
	),
	readFile(new URL("./wasm/sudachi_bg.wasm", import.meta.url)),
]).then(([data, wasm]) => createSudachiTokenizer(gunzipSync(data), wasm));

test("the current Sudachi release recognizes a newly added entry as one token", async () => {
	const tokenizer = await tokenizerPromise;
	const tokens = tokenizeJapaneseReading(tokenizer, "防災庁");
	assert.deepEqual(
		tokens.map(({ surface, reading }) => [surface, reading]),
		[["防災庁", "ボウサイチョウ"]],
	);
	assert.deepEqual(generateJapaneseReadings(tokenizer, ["防災庁"]), [
		"bousaichou",
	]);
});

test("real local dictionary generates the reference Japanese readings without any supplied romanization", async () => {
	const tokenizer = await tokenizerPromise;
	const words = Object.freeze(["夢", "中", "で", "生", "き", "る"]);
	assert.deepEqual(generateJapaneseReadings(tokenizer, words), [
		"mu",
		"chuu",
		"de",
		"i",
		"ki",
		"ru",
	]);
	assert.deepEqual(words, ["夢", "中", "で", "生", "き", "る"]);
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, [
			"其処",
			"に",
			"忽ち",
			"花",
			"が",
			"咲",
			"く",
		]),
		["soko", "ni", "tachimachi", "hana", "ga", "sa", "ku"],
	);
});

test("contextual compound readings and Japanese particles use natural pronunciations", async () => {
	const tokenizer = await tokenizerPromise;
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, ["今日", "は", "晴れ"]),
		["kyou", "wa", "hare"],
	);
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, ["学校", "へ", "行く"]),
		["gakkou", "e", "iku"],
	);
	assert.deepEqual(generateJapaneseReadings(tokenizer, ["花", "を", "見る"]), [
		"hana",
		"o",
		"miru",
	]);
	assert.deepEqual(generateJapaneseReadings(tokenizer, ["明日", "は", "雨"]), [
		"asu",
		"wa",
		"ame",
	]);
});

test("uses dictionary fragments to split contextual compound readings at timing cells", async () => {
	const tokenizer = await tokenizerPromise;

	assert.deepEqual(
		generateJapaneseReadings(tokenizer, ["夢", "見", "さ", "せ", "て"]),
		["yume", "mi", "sa", "se", "te"],
	);
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, [
			"ガー",
			"ド",
			"レー",
			"ル",
			"腰",
			"掛",
			"け",
			"て",
		]),
		["gaa", "do", "ree", "ru", "koshi", "ka", "ke", "te"],
	);
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, ["全", "部", " ", "全部"]),
		["zen", "bu", "", "zenbu"],
	);
	assert.deepEqual(generateJapaneseReadings(tokenizer, ["足", "音"]), [
		"ashi",
		"oto",
	]);
});

test("emoji, empty cells, Latin text and punctuation do not shift following Japanese readings", async () => {
	const tokenizer = await tokenizerPromise;
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, ["😀", "今日", "は", "晴れ", "！"]),
		["", "kyou", "wa", "hare", ""],
	);
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, ["Hello", " ", "world"]),
		["", "", ""],
	);
	assert.deepEqual(
		generateJapaneseReadings(tokenizer, ["", "花", "", "が", "咲く"]),
		["", "hana", "", "ga", "saku"],
	);
});

test("unknown kanji cannot become a misleading partial pronunciation", () => {
	const unknown: JapaneseTokenizer = {
		tokenize: () => [{ surface: "𠮷" }, { surface: "野", reading: "ノ" }],
	};
	assert.deepEqual(generateJapaneseReadings(unknown, ["𠮷野"]), [""]);
	assert.equal(
		tokenizeJapaneseReading(
			{ tokenize: () => [{ surface: "unrelated" }] },
			"花",
		).length,
		0,
	);
});
