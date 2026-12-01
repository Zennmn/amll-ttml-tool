import { isKanaOnly } from "$/modules/segmentation/utils/Transliteration/TransliterationUtils";
import { alignJapaneseReadings } from "./alignment";
import type { JapaneseReadingToken, JapaneseTokenizer } from "./types";

export const containsJapaneseScript = (text: string) =>
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);

// Fallbacks for literary spellings the tokenizer cannot resolve.
const supplementalReadings = new Map([
	["此処", "ココ"],
	["其処", "ソコ"],
	["何処", "ドコ"],
	["彼処", "アソコ"],
]);

const particlePronunciations = new Map([
	["は", "ワ"],
	["へ", "エ"],
	["を", "オ"],
]);

export function tokenizeJapaneseReading(
	tokenizer: JapaneseTokenizer,
	text: string,
): JapaneseReadingToken[] {
	let cursor = 0;
	let tokens = tokenizer.tokenize(text).flatMap((token) => {
		const { surface } = token;
		if (!surface) return [];
		// Search sequentially instead of trusting code-point positions as UTF-16
		// offsets, so emoji and supplementary characters cannot shift readings.
		const start = text.indexOf(surface, cursor);
		if (start < 0) return [];
		cursor = start + surface.length;
		const reading =
			token.reading && token.reading !== "*"
				? token.reading
				: isKanaOnly(surface)
					? surface
					: undefined;
		return [
			{
				surface,
				reading,
				// Particles use their actual pronunciation (は→wa, へ→e).
				// Else retain dictionary spelling, including long vowels such as きょう.
				pronunciation:
					token.pos === "助詞"
						? particlePronunciations.get(surface)
						: undefined,
				start,
				end: cursor,
			},
		];
	});
	for (const [surface, reading] of supplementalReadings) {
		let start = text.indexOf(surface);
		while (start >= 0) {
			const end = start + surface.length;
			const covered = tokens.filter(
				(token) => token.start < end && token.end > start,
			);
			if (
				covered.length &&
				covered[0].start === start &&
				covered.at(-1)?.end === end &&
				covered.some((token) => !token.reading)
			) {
				tokens = tokens.filter(
					(token) => token.start >= end || token.end <= start,
				);
				tokens.push({ surface, reading, pronunciation: undefined, start, end });
				tokens.sort((left, right) => left.start - right.start);
			}
			start = text.indexOf(surface, end);
		}
	}
	return tokens;
}

export function generateJapaneseReadings(
	tokenizer: JapaneseTokenizer,
	words: readonly string[],
): string[] {
	const text = words.join("");
	if (!containsJapaneseScript(text)) return words.map(() => "");
	if (words.length > 2048 || text.length > 8192) {
		throw new Error("Japanese lyric line is too long");
	}
	const tokens = tokenizeJapaneseReading(tokenizer, text);
	const fragmentReadings = new Map<string, string | undefined>();
	const lookupReading = (surface: string) => {
		if (fragmentReadings.has(surface)) return fragmentReadings.get(surface);
		const parts = tokenizeJapaneseReading(tokenizer, surface);
		const reading =
			parts.map((part) => part.surface).join("") === surface &&
			parts.every((part) => part.reading)
				? parts.map((part) => part.reading).join("")
				: undefined;
		fragmentReadings.set(surface, reading);
		return reading;
	};
	const readings = alignJapaneseReadings(
		words.map((word) => ({ word })),
		tokens,
		lookupReading,
	);
	let offset = 0;
	return readings.map((reading, index) => {
		const start = offset;
		offset += words[index].length;
		// Do not present a partial reading as the pronunciation of an unknown name.
		return tokens.some(
			(token) =>
				!token.reading &&
				/\p{Script=Han}/u.test(token.surface) &&
				token.start < offset &&
				token.end > start,
		)
			? ""
			: reading;
	});
}
