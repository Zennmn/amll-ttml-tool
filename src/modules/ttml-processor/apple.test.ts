import assert from "node:assert/strict";
import test from "node:test";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { importApple } from "./apple-import";
import { exportApple } from "./apple-export";
import { switchTrack } from "./apple-model";
import { all, attr, parse, AM, TT, TTM, TTS, AMLL } from "./apple-xml";
Object.assign(globalThis, { DOMParser, XMLSerializer });
const fixture = (meta: string, body: string, mode = "Word") =>
	'<tt xmlns="' +
	TT +
	'" xmlns:itunes="' +
	AM +
	'" xmlns:ttm="' +
	TTM +
	'" xmlns:tts="' +
	TTS +
	'" xmlns:amll="' +
	AMLL +
	'" xml:lang="ja" itunes:timing="' +
	mode +
	'" itunes:lyricGenId="abc"><head><metadata>' +
	meta +
	'</metadata></head><body dur="12.000"><div itunes:songPart="Verse" ttm:agent="v1">' +
	body +
	"</div></body></tt>";
const native = fixture(
	'<ttm:title>Demo</ttm:title><ttm:agent xml:id="v1" itunes:artistId="55"><ttm:name>A</ttm:name></ttm:agent><iTunesMetadata xmlns="' +
		AM +
		'" leadingSilence="1.000"><songwriters><songwriter artistId="7">B</songwriter></songwriters><audio role="spatial" lyricOffset="0.250"/><translations><translation type="replacement" xml:lang="fr" automaticallyCreated="true"><text for="L42">Bon</text></translation><translation xml:lang="en" type="subtitle"><text for="L42">Good</text></translation></translations><transliterations><transliteration xml:lang="ja-Latn"><text for="L42"><span begin="1.100" end="1.450">i</span><span begin="1.450" end="2.000">i</span></text></transliteration></transliterations></iTunesMetadata>',
	'<p itunes:key="L42" begin="1.000" end="2.000"><span ttm:agent="v2" begin="1.000" end="2.000">良い</span><span ttm:role="x-bg" itunes:parenthesis="keep">(Oh)</span></p>',
);
test("edit, switch tracks, serialize project and recover independent pronunciation and references", () => {
	const doc = importApple(native);
	const am = doc.apple;
	assert.ok(am);
	assert.equal(doc.lyricLines[0].translatedLyric, "Bon");
	switchTrack(doc, am.tracks[1]);
	assert.equal(doc.lyricLines[0].translatedLyric, "Good");
	doc.lyricLines[0].translatedLyric = "Great";
	doc.lyricLines[0].words[0].word = "良";
	switchTrack(doc, am.tracks[0]);
	const xml = exportApple(JSON.parse(JSON.stringify(doc)), "Word", "ja");
	const root = parse(xml).documentElement;
	assert.equal(attr(root, "itunes:lyricGenId"), "abc");
	assert.equal(attr(all(root, "div")[0], "ttm:agent"), "v1");
	assert.equal(attr(all(root, "body")[0], "dur"), "12.000");
	assert.equal(attr(all(root, "songwriter")[0], "artistId"), "7");
	assert.equal(attr(all(root, "agent")[0], "itunes:artistId"), "55");
	assert.equal(attr(all(root, "audio")[0], "lyricOffset"), "0.250");
	assert.equal(attr(all(root, "iTunesMetadata")[0], "leadingSilence"), "1.000");
	assert.equal(attr(all(root, "translation")[0], "type"), "replacement");
	assert.equal(
		attr(all(root, "translation")[0], "automaticallyCreated"),
		"true",
	);
	assert.deepEqual(
		all(root, "text").map((e) => attr(e, "for")),
		["L42", "L42", "L42"],
	);
	const restored = importApple(xml, { translationLanguage: "en" });
	assert.equal(restored.lyricLines[0].translatedLyric, "Great");
	assert.equal(restored.lyricLines[0].words[0].agent, "v2");
	assert.equal(restored.lyricLines[1].words[0].word, "(Oh)");
	assert.ok(xml.includes('itunes:parenthesis="keep"'));
	assert.deepEqual(
		restored.lyricLines[0].apple?.entries?.track3.words?.map(
			(w) => w.startTime,
		),
		[1100, 1450],
	);
});
test("migrate legacy fields and retain the four extensions", () => {
	const doc = importApple(
		fixture(
			'<amll:meta key="musicName" value="Title"/><amll:meta key="ncmMusicId" value="987"/>',
			'<p begin="1" end="2"><span amll:obscene="true" amll:empty-beat="2" tts:ruby="container"><span tts:ruby="base">字</span><span tts:ruby="textContainer"><span tts:ruby="text" begin="1" end="2">じ</span></span></span><span ttm:role="x-translation" xml:lang="en">character</span><span ttm:role="x-roman">ji</span></p>',
		),
	);
	const xml = exportApple(doc, "Word", "ja");
	assert.doesNotMatch(xml, /musicName|x-roman|x-translation/);
	for (const field of [
		"ttm:title",
		"ncmMusicId",
		"amll:obscene",
		"amll:empty-beat",
		"tts:ruby",
		"<translations",
		"<transliterations",
	])
		assert.ok(xml.includes(field), xml);
	const line = importApple(xml).lyricLines[0];
	assert.equal(line.words[0].word, "字");
	assert.equal(line.words[0].ruby?.[0].word, "じ");
	assert.equal(line.translatedLyric, "character");
	assert.equal(line.romanLyric, "ji");
});
test("untimed output strips synchronization and keeps text", () => {
	const xml = exportApple(importApple(native), "None", "ja");
	assert.doesNotMatch(xml, / (begin|end)="/);
	assert.equal(importApple(xml).lyricLines[0].words[0].word, "良い");
});

test("preserve inherited singers and group multiple backing parts under one role", () => {
	const doc = importApple(
		fixture(
			'<ttm:agent xml:id="v1"/><ttm:agent xml:id="v2"/>',
			'<p begin="0" end="1">A<span ttm:role="x-bg">B</span><span ttm:role="x-bg">C</span></p>',
		).replace('ttm:agent="v1"', 'ttm:agent="v2"'),
	);
	assert.equal(doc.lyricLines[0].isDuet, true);
	const root = parse(exportApple(doc, "Line", "en")).documentElement;
	const p = all(root, "p")[0];
	assert.equal(attr(p, "ttm:agent"), undefined);
	assert.equal(attr(all(root, "div")[0], "ttm:agent"), "v2");
	assert.equal(
		all(p, "span").filter((s) => attr(s, "ttm:role") === "x-bg").length,
		1,
	);
	assert.equal(p.textContent, "ABC");
});
test("new lines and duplicates get unique keys without changing the original track links", () => {
	const doc = importApple(native);
	const original = doc.lyricLines[0];
	doc.lyricLines.unshift({
		...original,
		apple: undefined,
		translatedLyric: "First",
		romanLyric: "",
	});
	doc.lyricLines.push(structuredClone(original));
	const root = parse(exportApple(doc, "Word", "ja")).documentElement;
	const keys = all(root, "p").map((p) => attr(p, "itunes:key"));
	assert.equal(keys[1], "L42");
	assert.equal(new Set(keys).size, 3);
	assert.deepEqual(
		all(all(root, "translation")[0], "text").map((t) => attr(t, "for")),
		keys,
	);
});
test("old project without source XML exports native titles, artist roles, auxiliary timing and platform IDs", () => {
	const line = {
		words: [{ word: "絵", romanWord: "e", startTime: 100, endTime: 600 }],
		translatedLyric: "画",
		romanLyric: "e",
		startTime: 100,
		endTime: 600,
		isBG: false,
		isDuet: false,
	};
	const xml = exportApple(
		{
			metadata: [
				{ key: "musicName", value: ["絵"] },
				{ key: "artists", value: ["Singer"] },
				{ key: "album", value: ["A"] },
			],
			lyricLines: [line, { ...line, isDuet: true }],
		},
		"Word",
		"ja",
	);
	const root = parse(xml).documentElement;
	assert.deepEqual(
		all(root, "p").map((p) => attr(p, "ttm:agent")),
		["v1", "v2"],
	);
	assert.equal(all(root, "name")[0].textContent, "Singer");
	assert.equal(attr(all(root, "transliteration")[0], "xml:lang"), "ja-Latn");
	assert.deepEqual(
		all(root, "meta").map((m) => attr(m, "key")),
		["album"],
	);
	assert.equal(
		attr(all(all(root, "transliteration")[0], "span")[0], "begin"),
		"0:00.100",
	);
});

test("only exactly aligned pronunciation tracks populate editor words", () => {
	const doc = importApple(
		fixture(
			`<iTunesMetadata xmlns="${AM}"><transliterations>
				<transliteration xml:lang="ja-Latn"><text for="L1"><span begin="1" end="2">me</span> <span begin="2" end="3">o</span></text></transliteration>
				<transliteration xml:lang="ja"><text for="L1"><span begin="1" end="2">め</span><span begin="2" end="3.1">を</span></text></transliteration>
			</transliterations></iTunesMetadata>`,
			'<p itunes:key="L1" begin="1" end="3"><span begin="1" end="2">目</span><span begin="2" end="3">を</span></p>',
		),
	);
	const line = doc.lyricLines[0];
	const readings = () => line.words.map((w) => w.romanWord);
	assert.ok(doc.apple);
	const [latin, kana] = doc.apple.tracks;
	assert.deepEqual(readings(), ["me", "o"]);
	assert.equal(line.romanLyric, "");
	line.words[1].romanWord = "wo";
	switchTrack(doc, kana);
	assert.deepEqual(readings(), ["", ""]);
	assert.equal(line.romanLyric, "");
	assert.equal(line.apple?.entries?.[kana.id].text, "めを");
	switchTrack(doc, latin);
	assert.deepEqual(readings(), ["me", "wo"]);
	const reopened = importApple(exportApple(doc, "Word", "ja")).lyricLines[0];
	assert.equal(reopened.romanLyric, "");
	assert.equal(reopened.apple?.entries?.[latin.id].text, "me wo");
	assert.deepEqual(
		reopened.words.map((w) => w.romanWord),
		["me", "wo"],
	);
});

test("editing a pronunciation preserves the untimed gap and other syllables", () => {
	const doc = importApple(
		native.replace('</span><span begin="1.450"', '</span> <span begin="1.450"'),
	);
	doc.lyricLines[0].romanLyric = "a i";
	const root = parse(exportApple(doc, "Word", "ja")).documentElement;
	const text = all(root, "transliteration")[0];
	assert.equal(text.textContent, "a i");
	assert.deepEqual(
		all(text, "span").map((s) => attr(s, "begin")),
		["0:01.100", "0:01.450"],
	);
});

test("a background group inherits time even when its child repeats the backing role", () => {
	const doc = importApple(
		fixture(
			"",
			'<p begin="1" end="3">Lead<span ttm:role="x-bg"><span ttm:role="x-bg" begin="1.2" end="2.5">(<span begin="1.2" end="2.5">Echo</span>)</span></span></p>',
		),
	);
	assert.equal(doc.lyricLines.length, 2);
	assert.equal(doc.lyricLines[1].words.map((w) => w.word).join(""), "(Echo)");
	const root = parse(exportApple(doc, "Word", "en")).documentElement;
	const spans = all(root, "span");
	assert.equal(spans.length, 3);
	assert.equal(attr(spans[0], "begin"), undefined);
	assert.equal(attr(spans[1], "begin"), "1.2");
	assert.equal(spans[0].textContent, "(Echo)");
});
test("correcting one syllable retains nested word bounds, whitespace and Unicode", () => {
	const doc = importApple(
		fixture(
			"",
			'<p begin="1" end="3"><span begin="1" end="2"><span begin="1" end="1.4">Te</span><span begin="1.4" end="2">st</span></span>  <span begin="2" end="3">e🎵</span></p>',
		),
	);
	doc.lyricLines[0].words[0].word = "Be";
	const root = parse(exportApple(doc, "Word", "en")).documentElement;
	const p = all(root, "p")[0];
	assert.equal(p.textContent, "Best  e🎵");
	const word = all(p, "span")[0];
	assert.equal(attr(word, "end"), "2");
	assert.equal(all(word, "span").length, 2);
});
test("untimed lyrics preserve source section bounds and line-timed harmonies stay untimed", () => {
	const input = fixture("", "<p>静</p>", "None").replace(
		"<div ",
		'<div begin="1" end="4" ',
	);
	const root = parse(
		exportApple(importApple(input), "None", "ja"),
	).documentElement;
	assert.equal(attr(all(root, "div")[0], "end"), "4");
	const lyric = importApple(
		fixture(
			"",
			'<p begin="1" end="2">Hi<span ttm:role="x-bg">(Hey)</span></p>',
			"Line",
		),
	);
	const line = parse(exportApple(lyric, "Line", "en")).documentElement;
	assert.equal(attr(all(line, "span")[0], "begin"), undefined);
});

test("zero spatial offsets leave no audio stub, while imported custom roles survive", () => {
	for (const value of ["0", "0.000", "-0.000", "0:00.000", ""]) {
		const doc = importApple(
			native.replace('lyricOffset="0.250"', 'lyricOffset="' + value + '"'),
		);
		const xml = exportApple(doc, "Word", "ja");
		assert.doesNotMatch(xml, /lyricOffset|<audio/);
		assert.match(xml, /leadingSilence="1.000"/);
	}
	const doc = importApple(
		native.replace(
			'role="spatial" lyricOffset="0.250"',
			'role="custom" lyricOffset="0"',
		),
	);
	const xml = exportApple(doc, "Word", "ja");
	assert.match(xml, /role="custom"/);
	assert.doesNotMatch(xml, /lyricOffset/);
});
test("spatial offset does not change the original timing", () => {
	const doc = importApple(native);
	const baseline = exportApple(doc, "Word", "ja").split("<body")[1];
	for (const offset of ["-0.250", "0.125"]) {
		assert.ok(doc.apple);
		doc.apple.audio = [{ role: "spatial", offset }];
		const xml = exportApple(doc, "Word", "ja");
		assert.equal(xml.split("<body")[1], baseline);
		assert.ok(xml.includes('role="spatial" lyricOffset="' + offset + '"'));
	}
});
