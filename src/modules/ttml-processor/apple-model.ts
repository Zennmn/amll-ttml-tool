import type { AmllLyricLine, AmllLyricResult } from "./types/amll";
export type Kind = "translation" | "transliteration";
export type Attrs = Array<{ name: string; ns: string | null; value: string }>;
export interface AppleTrack {
	id: string;
	kind: Kind;
	language: string;
	type?: string;
	automatic?: string;
	attrs?: Attrs;
}
export interface Syllable {
	before?: string;
	after?: string;
	id?: string;
	text: string;
	startTime: number;
	endTime: number;
	attrs?: Attrs;
}
export function syllableText(words: Syllable[]) {
	return words.map((w) => (w.before ?? "") + w.text + (w.after ?? "")).join("");
}
export interface Entry {
	text: string;
	words?: Syllable[];
	attrs?: Attrs;
	raw?: string;
}
export interface AppleLine {
	key?: string;
	sectionAgent?: string;
	section?: Attrs;
	attrs?: Attrs;
	entries?: Record<string, Entry>;
	source?: string;
	signature?: string;
}
export interface AppleDocument {
	importedArtists?: string[];
	timing?: "None" | "Line" | "Word";
	duration?: string;
	generation?: string;
	silence?: string;
	audio?: { id?: string; role?: string; offset?: string; attrs?: Attrs }[];
	writers?: { name: string; artistId?: string; attrs?: Attrs }[];
	tracks: AppleTrack[];
	active: Partial<Record<Kind, string>>;
	root?: Attrs;
	body?: Attrs;
	metadata?: Attrs;
	itunes?: Attrs;
	extra?: string[];
	extraApple?: string[];
	head?: string[];
}
export const kinds: Kind[] = ["translation", "transliteration"];
export function emptyApple(): AppleDocument {
	return { tracks: [], active: {} };
}
export function latin(language: string) {
	try {
		return new Intl.Locale(language, { script: "Latn" }).baseName;
	} catch {
		return "und-Latn";
	}
}
export function trackLanguage(doc: AmllLyricResult, kind: Kind) {
	return kind === "translation"
		? "zh-Hans"
		: latin(doc.metadata.find((m) => m.key === "language")?.value[0] || "und");
}
export function addTrack(am: AppleDocument, kind: Kind, language: string) {
	let n = 1;
	while (am.tracks.some((t) => t.id === "track" + n)) n++;
	const track: AppleTrack = {
		id: "track" + n,
		kind,
		language,
		type: kind === "translation" ? "subtitle" : undefined,
	};
	am.tracks.push(track);
	am.active[kind] ??= track.id;
	return track;
}
// The editor projects one track of each kind. Untouched entries retain their own timing and markup.
// Apple pronunciation tracks can have their own segmentation and timing.
function alignedReadings(line: AmllLyricLine, entry?: Entry) {
	const words = entry?.words;
	if (!words?.length || words.length !== line.words.length) return;
	if (
		words.every(
			(w, i) =>
				w.startTime === line.words[i].startTime &&
				w.endTime === line.words[i].endTime,
		)
	)
		return words;
}
export function readEntry(
	line: AmllLyricLine,
	track: AppleTrack,
	active: boolean,
): Entry | undefined {
	const stored = line.apple?.entries?.[track.id];
	if (!active) return stored;
	const roman = track.kind === "transliteration";
	const text = roman ? line.romanLyric : line.translatedLyric;
	const aligned = roman ? alignedReadings(line, stored) : undefined;
	// Reuse the original XML until a reading changes. Gaps belong outside spans.
	if (
		aligned &&
		(!text || text === stored?.text) &&
		aligned.every((w, i) => w.text === line.words[i].romanWord)
	)
		return stored;
	const words = roman
		? line.words
				.map((w, i) => ({
					id: "id" in w ? String(w.id) : undefined,
					...aligned?.[i],
					text: w.romanWord || "",
					startTime: w.startTime,
					endTime: w.endTime,
				}))
				.filter((w) => w.text.trim())
		: [];
	// Independently timed tracks have no editable word projection to clear.
	if (roman && stored?.words?.length && !aligned && !text && !words.length)
		return stored;
	if (text === (stored?.text ?? "") && !words.length) return stored;
	if (words.length && (!stored || !text || text === stored.text))
		return {
			text: syllableText(words),
			words,
			attrs: stored?.attrs,
		};
	if (text && stored?.words?.length) {
		// A correction inside one syllable should not discard timing on the other syllables.
		const list = stored.words;
		const old = stored.text;
		if (syllableText(list) === old) {
			let left = 0,
				right = 0;
			while (
				left < Math.min(text.length, old.length) &&
				text[left] === old[left]
			)
				left++;
			while (
				right < Math.min(text.length, old.length) - left &&
				text[text.length - right - 1] === old[old.length - right - 1]
			)
				right++;
			let pos = 0;
			for (const [i, word] of list.entries()) {
				pos += word.before?.length ?? 0;
				const end = pos + word.text.length;
				if (left >= pos && old.length - right <= end) {
					const next = list.slice();
					next[i] = {
						...word,
						text: text.slice(pos, end + text.length - old.length),
					};
					return { text, words: next, attrs: stored.attrs };
				}
				pos = end + (word.after?.length ?? 0);
			}
		}
	}
	return text ? { text, attrs: stored?.attrs } : undefined;
}
export function showEntry(line: AmllLyricLine, kind: Kind, entry?: Entry) {
	if (kind === "translation") line.translatedLyric = entry?.text ?? "";
	else {
		line.romanLyric = entry?.words?.length ? "" : (entry?.text ?? "");
		const aligned = alignedReadings(line, entry);
		for (const [i, word] of line.words.entries())
			word.romanWord = aligned?.[i].text ?? "";
	}
}
export function storeEntry(line: AmllLyricLine, id: string, entry?: Entry) {
	line.apple ??= {};
	const apple = line.apple;
	apple.entries ??= {};
	const entries = apple.entries;
	if (entry) entries[id] = entry;
	else delete entries[id];
}
export function switchTrack(doc: AmllLyricResult, track: AppleTrack) {
	const am = doc.apple;
	if (!am) return;
	const previous = am.tracks.find((t) => t.id === am.active[track.kind]);
	if (previous?.id === track.id) return;
	for (const line of doc.lyricLines) {
		if (previous)
			storeEntry(line, previous.id, readEntry(line, previous, true));
		showEntry(line, track.kind, line.apple?.entries?.[track.id]);
	}
	am.active[track.kind] = track.id;
}
export function ensureTracks(doc: AmllLyricResult, language?: string) {
	doc.apple ??= emptyApple();
	const am = doc.apple;
	for (const kind of kinds) {
		if (
			!am.active[kind] &&
			doc.lyricLines.some((l) =>
				kind === "translation"
					? l.translatedLyric
					: l.romanLyric || l.words.some((w) => w.romanWord),
			)
		)
			addTrack(
				am,
				kind,
				kind === "transliteration" && language
					? latin(language)
					: trackLanguage(doc, kind),
			);
	}
	return am;
}
