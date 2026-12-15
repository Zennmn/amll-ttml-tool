import type { LyricLine, TTMLLyric } from "$/types/ttml";

export function hasRomanization(line: LyricLine): boolean {
	return (
		Boolean(line.romanLyric) || line.words.some((word) => !!word.romanWord)
	);
}

export function removeRomanization(
	lyric: TTMLLyric,
	lineIds: ReadonlySet<string>,
) {
	if (lineIds.size === 0) return { lyric, removedLines: 0, changed: false };

	let removedLines = 0;
	const lyricLines = lyric.lyricLines.map((line) => {
		if (!lineIds.has(line.id) || !hasRomanization(line)) return line;
		removedLines++;
		return {
			...line,
			romanLyric: "",
			words: line.words.map((word) =>
				word.romanWord || word.romanWarning
					? { ...word, romanWord: "", romanWarning: false }
					: word,
			),
		};
	});
	return {
		lyric: removedLines ? { ...lyric, lyricLines } : lyric,
		removedLines,
		changed: removedLines > 0,
	};
}
