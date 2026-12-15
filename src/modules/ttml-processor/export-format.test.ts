import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { removeRomanization } from "$/modules/ttml-cleanup/remove-romanization";
import { newLyricLine, newLyricWord } from "$/types/ttml";
import { exportAmStructure, importAmStructure } from "./am-structure";
import { normalizeTtmlExport } from "./export-format";
import type { AmllLyricResult, TTMLResult } from "./types";

Object.assign(globalThis, { DOMParser, XMLSerializer });

const TT = "http://www.w3.org/ns/ttml";
const ITUNES = "http://music.apple.com/lyric-ttml-internal";
const XML = "http://www.w3.org/XML/1998/namespace";
const TTM = "http://www.w3.org/ns/ttml#metadata";

type WasmResult<T> = { success: true; data: T } | { success: false };

let wasmPromise:
	| Promise<typeof import("./wasm/ttml_processor_wasm_bg.js")>
	| undefined;

function loadWasm() {
	wasmPromise ??= (async () => {
		const bindings = await import("./wasm/ttml_processor_wasm_bg.js" as string);
		const bytes = await readFile(
			new URL("./wasm/ttml_processor_wasm_bg.wasm", import.meta.url),
		);
		const { instance } = await WebAssembly.instantiate(bytes, {
			"./ttml_processor_wasm_bg.js": bindings,
		});
		bindings.__wbg_set_wasm(instance.exports);
		(instance.exports.__wbindgen_start as () => void)();
		return bindings;
	})();
	return wasmPromise;
}

function fixture(body = "", attributes = "", metadata = ""): string {
	return `<tt xmlns="${TT}" xmlns:itunes="${ITUNES}" xmlns:ttm="${TTM}" ${attributes}><head><metadata>${metadata}</metadata></head><body>${body}</body></tt>`;
}

function rootOf(xml: string) {
	const root = new DOMParser().parseFromString(
		xml,
		"application/xml",
	).documentElement;
	assert.ok(root);
	return root;
}

test("song parts and named agents survive the real TTML generator alongside timing and backing vocals", async () => {
	const wasm = await loadWasm();
	const source = fixture(
		[
			'<div itunes:song-part="Verse"><p begin="1.000" end="3.000" ttm:agent="v2"><span begin="1.000" end="2.000">Lead</span><span ttm:role="x-bg" begin="2.000" end="3.000"><span begin="2.000" end="3.000">(Echo)</span></span></p><p begin="3.000" end="4.000" ttm:agent="v3"><span begin="3.000" end="4.000">Answer</span></p></div>',
			'<div itunes:song-part="Chorus"><p begin="4.000" end="5.000" ttm:agent="v3"><span begin="4.000" end="5.000">Together</span></p></div>',
			'<div><p begin="5.000" end="6.000"><span begin="5.000" end="6.000">Outro</span></p></div>',
		].join(""),
		'xml:lang="ja"',
		'<ttm:agent type="person" xml:id="v2"><ttm:name>A &amp; B</ttm:name></ttm:agent><ttm:agent type="group" xml:id="v3"/>',
	);
	const parsed = wasm.parseTtml(source) as WasmResult<TTMLResult>;
	assert.ok(parsed.success);
	const converted = wasm.ttmlResultToAmll(
		parsed.data,
		undefined,
	) as WasmResult<AmllLyricResult>;
	assert.ok(converted.success);
	const imported = importAmStructure(converted.data, parsed.data);
	assert.deepEqual(
		imported.lyricLines.map((line) => [line.isBG, line.agent, line.songPart]),
		[
			[false, "v2", "Verse"],
			[true, undefined, undefined],
			[false, "v3", undefined],
			[false, "v3", "Chorus"],
			[false, "", ""],
		],
	);
	assert.deepEqual(imported.agents, [
		{ id: "v2", name: "A & B", type: "person" },
		{ id: "v3", type: "group" },
	]);
	const structured = wasm.amllToTtmlResult(
		imported,
		undefined,
	) as WasmResult<TTMLResult>;
	assert.ok(structured.success);
	assert.ok(exportAmStructure(structured.data, imported));
	const generated = wasm.generateTtml(structured.data, {
		lineTiming: false,
		useAppleFormatRules: true,
	}) as WasmResult<string>;
	assert.ok(generated.success);
	const normalized = normalizeTtmlExport(generated.data, {
		lineTiming: false,
		language: "ja",
	});
	const reopened = wasm.parseTtml(normalized) as WasmResult<TTMLResult>;
	assert.ok(reopened.success);
	assert.deepEqual(
		[...(reopened.data.metadata.agents ?? [])],
		[...(parsed.data.metadata.agents ?? [])],
	);
	assert.deepEqual(
		reopened.data.lines.map((line) => [
			line.agentId,
			line.songPart,
			line.startTime,
			line.endTime,
			!!line.backgroundVocal,
		]),
		parsed.data.lines.map((line) => [
			line.agentId,
			line.songPart,
			line.startTime,
			line.endTime,
			!!line.backgroundVocal,
		]),
	);
	assert.equal(rootOf(normalized).getElementsByTagNameNS(TT, "div").length, 3);
});

test("an unassigned duet does not overwrite a real v2 singer", async () => {
	const wasm = await loadWasm();
	const lyric: AmllLyricResult = {
		metadata: [],
		agents: [{ id: "v2", type: "person", name: "Lead" }],
		lyricLines: ["v2", undefined].map((agent, index) => ({
			agent,
			isDuet: index === 1,
			isBG: false,
			translatedLyric: "",
			romanLyric: "",
			startTime: index * 1000,
			endTime: (index + 1) * 1000,
			words: [
				{
					word: index === 0 ? "Lead" : "Duet",
					startTime: index * 1000,
					endTime: (index + 1) * 1000,
				},
			],
		})),
	};
	const structured = wasm.amllToTtmlResult(
		lyric,
		undefined,
	) as WasmResult<TTMLResult>;
	assert.ok(structured.success);
	assert.ok(exportAmStructure(structured.data, lyric));
	assert.deepEqual(
		structured.data.metadata.agents?.get("v2"),
		lyric.agents?.[0],
	);
	assert.equal(
		structured.data.metadata.agents?.get("amll-duet")?.type,
		"other",
	);
	const converted = wasm.ttmlResultToAmll(
		structured.data,
		undefined,
	) as WasmResult<AmllLyricResult>;
	assert.ok(converted.success);
	assert.deepEqual(
		converted.data.lyricLines.map((line) => line.isDuet),
		[false, true],
	);
});

test("word exports include a namespaced Word declaration and UTF-8 XML header", () => {
	const xml = normalizeTtmlExport(fixture(), { lineTiming: false });
	assert.match(xml, /^<\?xml version="1.0" encoding="utf-8"\?>\n<tt/);
	const root = rootOf(xml);
	assert.equal(root.getAttributeNS(ITUNES, "timing"), "Word");
	assert.equal(root.getAttribute("xmlns:itunes"), ITUNES);
	assert.equal(root.getAttributeNS(XML, "lang"), "und");
});

test("line mode replaces an existing timing declaration without duplicates", () => {
	const source = fixture("", 'itunes:timing="Word"');
	const line = normalizeTtmlExport(source, { lineTiming: true });
	const root = rootOf(line);
	assert.equal(root.getAttributeNS(ITUNES, "timing"), "Line");
	assert.equal(
		Array.from(root.attributes).filter(
			(attribute) =>
				attribute.namespaceURI === ITUNES && attribute.localName === "timing",
		).length,
		1,
	);
	assert.equal(
		rootOf(normalizeTtmlExport(line, { lineTiming: false })).getAttributeNS(
			ITUNES,
			"timing",
		),
		"Word",
	);
});

test("source languages survive; an explicit language wins and blanks use und", () => {
	for (const language of ["en", "zh-Hans", "ja"]) {
		const root = rootOf(
			normalizeTtmlExport(fixture("", `xml:lang="${language}"`), {
				lineTiming: false,
			}),
		);
		assert.equal(root.getAttributeNS(XML, "lang"), language);
	}
	assert.equal(
		rootOf(
			normalizeTtmlExport(fixture("", 'xml:lang="en"'), {
				lineTiming: false,
				language: " ja ",
			}),
		).getAttributeNS(XML, "lang"),
		"ja",
	);
	assert.equal(
		rootOf(
			normalizeTtmlExport(fixture("", 'xml:lang=" "'), {
				lineTiming: false,
			}),
		).getAttributeNS(XML, "lang"),
		"und",
	);
});

test("seconds, minute and hour clocks retain millisecond precision", () => {
	const source = fixture(
		'<div begin="0.000" end="1:02:03.004" dur="3723.004"><p begin="3.416" end="1:02.003"><span begin="59.999" end="60.001">word</span></p></div>',
	);
	const root = rootOf(normalizeTtmlExport(source, { lineTiming: false }));
	const div = root.getElementsByTagNameNS(TT, "div").item(0);
	const p = root.getElementsByTagNameNS(TT, "p").item(0);
	const span = root.getElementsByTagNameNS(TT, "span").item(0);
	assert.equal(div?.getAttribute("begin"), "0:00.000");
	assert.equal(div?.getAttribute("end"), "62:03.004");
	assert.equal(div?.getAttribute("dur"), "62:03.004");
	assert.equal(p?.getAttribute("begin"), "0:03.416");
	assert.equal(p?.getAttribute("end"), "1:02.003");
	assert.equal(span?.getAttribute("begin"), "0:59.999");
	assert.equal(span?.getAttribute("end"), "1:00.001");
});

test("Apple translations are typed subtitles and retain language, type and line links", () => {
	const metadata = `<iTunesMetadata xmlns="${ITUNES}"><translations><translation xml:lang="zh-Hans"><text for="L1">你好<span ttm:role="x-bg">哦</span></text></translation><translation type="custom" xml:lang="ja"><text for="L1">こんにちは</text></translation></translations><transliterations><transliteration><text for="L1"><span begin="1.234" end="2.345">ni hao</span></text></transliteration></transliterations></iTunesMetadata>`;
	const root = rootOf(
		normalizeTtmlExport(fixture("", "", metadata), { lineTiming: false }),
	);
	const translations = root.getElementsByTagNameNS(ITUNES, "translation");
	assert.equal(translations.item(0)?.getAttribute("type"), "subtitle");
	assert.equal(translations.item(1)?.getAttribute("type"), "custom");
	assert.equal(translations.item(0)?.getAttributeNS(XML, "lang"), "zh-Hans");
	assert.equal(
		root.getElementsByTagNameNS(ITUNES, "text").item(0)?.getAttribute("for"),
		"L1",
	);
	assert.equal(
		root.getElementsByTagNameNS(ITUNES, "span").item(1)?.getAttribute("begin"),
		"0:01.234",
	);
});

test("AMLL inline languages, text spacing, vocal roles and custom attributes survive", () => {
	const source = fixture(
		'<div><p begin="1.000" end="3.000" itunes:key="L1" ttm:agent="v7" data-test="keep"><span begin="1.000" end="2.000">Hello &amp; &lt;world&gt;</span>  <span ttm:role="x-bg" begin="1.500" end="2.500"><span begin="1.500" end="2.500">(echo)</span></span><span ttm:role="x-translation" xml:lang="zh-Hans">你好</span><span ttm:role="x-roman">ni hao</span></p></div>',
	);
	const before = rootOf(source).getElementsByTagNameNS(TT, "p").item(0);
	const root = rootOf(normalizeTtmlExport(source, { lineTiming: false }));
	const after = root.getElementsByTagNameNS(TT, "p").item(0);
	assert.equal(after?.textContent, before?.textContent);
	assert.equal(after?.getAttributeNS(ITUNES, "key"), "L1");
	assert.equal(after?.getAttributeNS(TTM, "agent"), "v7");
	assert.equal(after?.getAttribute("data-test"), "keep");
	assert.deepEqual(
		Array.from(root.getElementsByTagNameNS(TT, "span"))
			.map((span) => span.getAttributeNS(TTM, "role"))
			.filter(Boolean),
		["x-bg", "x-translation", "x-roman"],
	);
	assert.equal(root.getElementsByTagNameNS(ITUNES, "translations").length, 0);
});

test("normalizing existing output is idempotent with one XML declaration", () => {
	const source = `<?xml version='1.0' encoding='utf-8'?>${fixture('<div begin="0:00.000" end="0:01.000"/>', 'xml:lang="en"')}`;
	const first = normalizeTtmlExport(source, { lineTiming: false });
	assert.equal(normalizeTtmlExport(first, { lineTiming: false }), first);
	assert.equal(first.match(/<\?xml\b/g)?.length, 1);
});

test("non-clock expressions and extension namespace attributes are preserved", () => {
	const root = rootOf(
		normalizeTtmlExport(
			fixture(
				'<div begin="100ms" end="indefinite"><extra xmlns="urn:custom" begin="1.000"/></div>',
			),
			{ lineTiming: false },
		),
	);
	assert.equal(
		root.getElementsByTagNameNS(TT, "div").item(0)?.getAttribute("begin"),
		"100ms",
	);
	assert.equal(
		root.getElementsByTagNameNS(TT, "div").item(0)?.getAttribute("end"),
		"indefinite",
	);
	assert.equal(
		root
			.getElementsByTagNameNS("urn:custom", "extra")
			.item(0)
			?.getAttribute("begin"),
		"1.000",
	);
});

test("AMLL duet exports keep vocal roles through the vendored generator and parser", async () => {
	const wasm = await loadWasm();
	for (const order of [
		[true, false],
		[false, true],
	]) {
		const expected = order.map((isDuet) => ({
			text: isDuet ? "Answer" : "Lead",
			isDuet,
		}));
		const amll: AmllLyricResult = {
			lyricLines: expected.map(({ text, isDuet }, i) => {
				const startTime = i * 1_000;
				const endTime = startTime + 1_000;
				return {
					words: [{ word: text, startTime, endTime }],
					translatedLyric: "",
					romanLyric: "",
					isBG: false,
					isDuet,
					startTime,
					endTime,
				};
			}),
			metadata: [],
		};
		const generated = wasm.amllToTtml(amll, undefined, {
			lineTiming: false,
			useAppleFormatRules: false,
		}) as WasmResult<string>;
		assert.ok(generated.success);
		const amllExport = normalizeTtmlExport(generated.data, {
			lineTiming: false,
			amllDuetAgent: true,
		});
		const agents = rootOf(amllExport).getElementsByTagNameNS(TTM, "agent");
		assert.equal(agents.item(0)?.getAttribute("type"), "person");
		assert.equal(agents.item(1)?.getAttribute("type"), "other");
		const reimported = wasm.ttmlToAmll(
			amllExport,
			undefined,
		) as WasmResult<AmllLyricResult>;
		assert.ok(reimported.success);
		assert.deepEqual(
			reimported.data.lyricLines.map((parsed) => ({
				text: parsed.words.map((word) => word.word).join(""),
				isDuet: parsed.isDuet,
			})),
			expected,
		);
	}
});

test("external TTML exports leave non-AMLL vocal agents unchanged", () => {
	const source = fixture(
		'<div><p begin="0.000" end="1.000" itunes:key="L1" ttm:agent="v1"><span begin="0.000" end="1.000">Lead</span></p><p begin="1.000" end="2.000" itunes:key="L2" ttm:agent="v2"><span begin="1.000" end="2.000">Answer</span></p></div>',
		"",
		'<ttm:agent type="person" xml:id="v1"/><ttm:agent type="person" xml:id="v2"/>',
	);
	const exported = normalizeTtmlExport(source, { lineTiming: false });
	assert.deepEqual(
		Array.from(rootOf(exported).getElementsByTagNameNS(TTM, "agent")).map(
			(agent) => agent.getAttribute("type"),
		),
		["person", "person"],
	);
});

test("generated romanization tracks carry selectable Latin-script language tags", async () => {
	const wasm = await loadWasm();
	for (const [language, expected] of [
		["ja", "ja-Latn"],
		["ko", "ko-Latn"],
		["zh-Hans", "zh-Latn"],
		["zh-Hant-TW", "zh-Latn-TW"],
	]) {
		const amll: AmllLyricResult = {
			lyricLines: [
				{
					words: [
						{ word: "君", romanWord: "kimi", startTime: 1000, endTime: 2000 },
						{ word: "の", romanWord: "no", startTime: 2000, endTime: 3000 },
					],
					translatedLyric: "",
					romanLyric: "kimi no",
					isBG: false,
					isDuet: false,
					startTime: 1000,
					endTime: 3000,
				},
			],
			metadata: [{ key: "language", value: ["en"] }],
		};
		for (const [lineTiming, useAppleFormatRules] of [
			[false, false],
			[false, true],
			[true, true],
		]) {
			const generated = wasm.amllToTtml(amll, undefined, {
				lineTiming,
				useAppleFormatRules,
			}) as WasmResult<string>;
			assert.ok(generated.success);
			const exported = normalizeTtmlExport(generated.data, {
				lineTiming,
				language,
			});
			const parsed = wasm.parseTtml(exported) as WasmResult<TTMLResult>;
			assert.ok(parsed.success);
			assert.equal(parsed.data.lines[0].romanizations?.[0].language, expected);
			const reimported = wasm.ttmlToAmll(exported, {
				romanizationLanguage: expected,
			}) as WasmResult<AmllLyricResult>;
			assert.ok(reimported.success);
			const importedLine = reimported.data.lyricLines[0];
			if (lineTiming) {
				assert.equal(importedLine.romanLyric, "kimi no");
			} else {
				assert.deepEqual(importedLine.words, amll.lyricLines[0].words);
			}
		}
	}
});

test("unknown original languages fill only unlabeled tracks and preserve explicit tracks", () => {
	const metadata = `<iTunesMetadata xmlns="${ITUNES}"><transliterations><transliteration xml:lang="ru-Latn"><text for="L1">privet</text></transliteration><transliteration xml:lang="ja-Kana"><text for="L1">きみ</text></transliteration><transliteration><text for="L1">kimi</text></transliteration><transliteration xml:lang=" "><text for="L1">no</text></transliteration></transliterations></iTunesMetadata>`;
	for (const language of [undefined, "und", "not valid"]) {
		const exported = normalizeTtmlExport(fixture("", "", metadata), {
			lineTiming: false,
			language,
		});
		const tracks = Array.from(
			rootOf(exported).getElementsByTagNameNS(ITUNES, "transliteration"),
		);
		assert.deepEqual(
			tracks.map((track) => track.getAttributeNS(XML, "lang")),
			["ru-Latn", "ja-Kana", "und-Latn", "und-Latn"],
		);
		assert.deepEqual(
			tracks.map((track) => track.textContent),
			["privet", "きみ", "kimi", "no"],
		);
		assert.equal(
			normalizeTtmlExport(exported, { lineTiming: false, language }),
			exported,
		);
	}
});

test("batch removal exports selected lines without romanization in AMLL and Apple TTML", async () => {
	const wasm = await loadWasm();
	const lines = ["君", "僕"].map((word, index) => {
		const startTime = 1000 + index * 1000;
		const endTime = startTime + 1000;
		const romanization = index === 0 ? "kimi" : "boku";
		return {
			...newLyricLine(),
			startTime,
			endTime,
			translatedLyric: index === 0 ? "你" : "我",
			romanLyric: romanization,
			words: [
				{
					...newLyricWord(),
					word,
					startTime,
					endTime,
					romanWord: romanization,
				},
			],
		};
	});
	const { lyric } = removeRomanization(
		{ lyricLines: lines, metadata: [] },
		new Set([lines[0].id]),
	);
	for (const useAppleFormatRules of [false, true]) {
		for (const lineTiming of [false, true]) {
			const generated = wasm.amllToTtml(lyric, undefined, {
				useAppleFormatRules,
				lineTiming,
			}) as WasmResult<string>;
			assert.ok(generated.success);
			const parsed = wasm.parseTtml(generated.data) as WasmResult<TTMLResult>;
			assert.ok(parsed.success);
			const [removed, kept] = parsed.data.lines;
			assert.equal(removed.romanizations?.length ?? 0, 0);
			assert.equal(removed.translations?.length, 1);
			assert.equal(kept.romanizations?.length, 1);
		}
	}
});
