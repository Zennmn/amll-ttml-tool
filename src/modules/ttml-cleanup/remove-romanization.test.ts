import assert from "node:assert/strict";
import test from "node:test";
import { createStore } from "jotai";
import {
	lyricLinesAtom,
	redoLyricLinesAtom,
	selectedLinesAtom,
	undoableLyricLinesAtom,
	undoLyricLinesAtom,
} from "$/states/main";
import { newLyricLine, newLyricWord, type TTMLLyric } from "$/types/ttml";
import { removeRomanizationAtom } from "./editor-state";
import { hasRomanization } from "./remove-romanization";

test("removes line and word romanization together in one editor undo step", () => {
	const word = {
		...newLyricWord(),
		word: "君",
		romanWord: "kimi",
		romanWarning: true,
		startTime: 1200,
		endTime: 1600,
		ruby: [{ word: "きみ", startTime: 1200, endTime: 1600 }],
	};
	const missingRoman = { ...newLyricWord(), word: "の", romanWarning: true };
	const main = {
		...newLyricLine(),
		translatedLyric: "你",
		romanLyric: "kimi",
		words: [word, missingRoman],
		agent: "v1",
		songPart: "Verse",
	};
	const background = {
		...newLyricLine(),
		isBG: true,
		words: [{ ...newLyricWord(), word: "あ", romanWord: "a" }],
	};
	const duet = { ...newLyricLine(), isDuet: true, romanLyric: "sou" };
	const unselected = { ...newLyricLine(), romanLyric: "nokosu" };
	const translationOnly = { ...newLyricLine(), translatedLyric: "保留" };
	const input: TTMLLyric = {
		lyricLines: [main, background, duet, unselected, translationOnly],
		metadata: [{ key: "musicName", value: ["Sample"] }],
	};
	const store = createStore();
	store.set(lyricLinesAtom, input);
	const selectedIds = new Set([
		main.id,
		background.id,
		duet.id,
		translationOnly.id,
	]);
	store.set(selectedLinesAtom, selectedIds);
	const unsubscribe = store.sub(undoableLyricLinesAtom, () => {});
	try {
		const result = store.set(removeRomanizationAtom, selectedIds);
		assert.equal(result.removedLines, 3);
		assert.equal(result.lyric.metadata, input.metadata);
		assert.deepEqual(result.lyric.lyricLines.map(hasRomanization), [
			false,
			false,
			false,
			true,
			false,
		]);
		assert.deepEqual(result.lyric.lyricLines[0], {
			...main,
			romanLyric: "",
			words: [
				{ ...word, romanWord: "", romanWarning: false },
				{ ...missingRoman, romanWarning: false },
			],
		});
		assert.equal(result.lyric.lyricLines[3], unselected);
		assert.equal(result.lyric.lyricLines[4], translationOnly);
		assert.equal(store.get(selectedLinesAtom), selectedIds);
		assert.equal(store.get(lyricLinesAtom), result.lyric);
		assert.equal(store.set(removeRomanizationAtom, selectedIds).changed, false);
		store.set(undoLyricLinesAtom);
		assert.equal(store.get(lyricLinesAtom), input);
		assert.equal(store.get(undoableLyricLinesAtom).canUndo, false);
		store.set(redoLyricLinesAtom);
		assert.equal(store.get(lyricLinesAtom), result.lyric);
	} finally {
		unsubscribe();
	}
});
