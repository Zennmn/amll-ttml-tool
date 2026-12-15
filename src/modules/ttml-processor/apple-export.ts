import { patchText, signature } from "./apple-import";
import {
	emptyApple,
	ensureTracks,
	kinds,
	latin,
	readEntry,
	type AppleDocument,
	type Entry,
} from "./apple-model";
import {
	AM,
	TTM,
	children,
	TT,
	XMLNS,
	apply,
	append,
	attr,
	clock,
	interval,
	ms,
	namespaces,
	node,
	parse,
	restore,
	serialize,
	set,
} from "./apple-xml";
import type {
	AmllLyricResult,
	AmllLyricLine,
	AmllToTtmlOptions,
} from "./types/amll";
import type { TTMLAgent } from "../../types/ttml";
type Mode = NonNullable<AppleDocument["timing"]>;
function writeVocal(
	parent: Element,
	line: AmllLyricLine,
	mode: Mode,
	sourceMode?: Mode,
) {
	const a = line.apple;
	const el = node(parent, line.isBG ? "span" : "p", a?.attrs);
	if (line.isBG) set(el, "ttm:role", "x-bg");
	const original =
		a?.source && sourceMode === mode
			? parse(a.source).documentElement
			: undefined;
	const unchanged = a?.signature === signature(line);
	const reuse = original && (unchanged || patchText(original, line));
	const inherited =
		line.isBG &&
		original &&
		reuse &&
		!attr(original, "begin") &&
		!attr(original, "end") &&
		!attr(original, "dur");
	if (mode !== "None" && !inherited) interval(el, line.startTime, line.endTime);
	if (original && reuse && mode !== "None") {
		for (const n of Array.from(original.childNodes))
			el.appendChild(el.ownerDocument.importNode(n, true));
		return el;
	}
	for (const w of line.words) {
		const marked =
			w.agent || w.attrs?.length || w.obscene || w.emptyBeat || w.ruby?.length;
		if (!marked && (mode !== "Word" || !w.word.trim())) {
			append(el, w.word);
			continue;
		}
		const span = node(el, "span", w.attrs);
		set(span, "ttm:agent", w.agent);
		if (w.obscene) set(span, "amll:obscene", "true");
		if (w.emptyBeat) set(span, "amll:empty-beat", String(w.emptyBeat));
		if (mode === "Word") interval(span, w.startTime, w.endTime);
		if (w.ruby?.length) {
			set(span, "tts:ruby", "container");
			const base = node(span, "span");
			set(base, "tts:ruby", "base");
			append(base, w.word);
			const text = node(span, "span");
			set(text, "tts:ruby", "textContainer");
			for (const r of w.ruby) {
				const child = node(text, "span");
				set(child, "tts:ruby", "text");
				if (mode === "Word") interval(child, r.startTime, r.endTime);
				append(child, r.word);
			}
		} else append(span, w.word);
	}
	return el;
}
function writeEntry(parent: Element, e: Entry, back: boolean, mode: Mode) {
	if (e.raw && mode !== "None") {
		const raw = restore(parent, e.raw);
		if (raw.namespaceURI === parent.namespaceURI) raw.removeAttribute("xmlns");
		return raw;
	}
	const el = node(parent, back ? "span" : "text", e.attrs);
	if (back) set(el, "ttm:role", "x-bg");
	if (mode === "None") {
		for (const k of ["begin", "end", "dur"]) el.removeAttribute(k);
	}
	if (e.words?.length && mode !== "None") {
		for (const w of e.words) {
			if (w.before) append(el, w.before);
			const s = node(el, "span", w.attrs);
			interval(s, w.startTime, w.endTime);
			append(s, w.text);
			if (w.after) append(el, w.after);
		}
	} else append(el, e.text);
	return el;
}
// Apple plays only one x-bg per line. Keep extra backing parts as nested spans.
function mergeBacking(parent: Element) {
	const parts = children(parent, "span").filter(
		(s) => attr(s, "ttm:role") === "x-bg",
	);
	if (parts.length < 2) return;
	const container = node(parent, "span");
	set(container, "ttm:role", "x-bg");
	for (const part of parts) {
		part.removeAttributeNS(TTM, "role");
		container.appendChild(part);
	}
	for (const k of ["begin", "end"]) {
		const times = parts.flatMap((p) => (attr(p, k) ? [ms(attr(p, k))] : []));
		if (times.length)
			set(
				container,
				k,
				clock(k === "begin" ? Math.min(...times) : Math.max(...times)),
			);
	}
}
function writeTracks(
	itunes: Element,
	am: AppleDocument,
	groups: Map<string, AmllLyricLine[]>,
	lang: string,
	mode: Mode,
	options?: Partial<AmllToTtmlOptions>,
) {
	for (const kind of kinds) {
		let container: Element | undefined;
		for (const track of am.tracks.filter((t) => t.kind === kind)) {
			const active = am.active[kind] === track.id;
			const translation = kind === "translation";
			const language =
				(active &&
					(translation
						? options?.translationLanguage
						: options?.romanizationLanguage)) ||
				track.language ||
				(translation ? "zh-Hans" : latin(lang));
			container ??= node(itunes, kind + "s");
			const t = node(container, kind, track.attrs);
			set(t, "xml:lang", language);
			set(t, "type", track.type);
			set(t, "automaticallyCreated", track.automatic);
			for (const [key, lines] of groups) {
				let text: Element | undefined;
				for (const line of lines) {
					const e = readEntry(line, track, active);
					if (!e) continue;
					if (!line.isBG) text = writeEntry(t, e, false, mode);
					else {
						text ??= node(t, "text");
						writeEntry(text, e, true, mode);
					}
				}
				if (text) {
					mergeBacking(text);
					set(text, "for", key);
				}
			}
		}
	}
}
function people(doc: AmllLyricResult, meta: Element) {
	const agents = new Map<string, TTMLAgent>(
		doc.agents?.map((a) => [a.id, { ...a }]),
	);
	const artists = doc.metadata
		.filter((m) => m.key === "artists" || m.key === "artist")
		.flatMap((m) => m.value)
		.filter(Boolean);
	for (const line of doc.lyricLines) {
		for (const id of [
			line.agent,
			line.apple?.sectionAgent,
			...line.words.map((w) => w.agent),
		])
			if (id && !agents.has(id)) agents.set(id, { id, type: "person" });
	}
	let n = 1;
	function next() {
		while (agents.has("v" + n)) n++;
		return "v" + n++;
	}
	for (const name of artists) {
		if (doc.apple?.importedArtists?.includes(name)) continue;
		if ([...agents.values()].some((a) => a.name === name)) continue;
		const a = [...agents.values()].find((a) => !a.name && a.type === "person");
		if (a) a.name = name;
		else {
			const id = next();
			agents.set(id, { id, name, type: "person" });
		}
	}
	const duet = doc.lyricLines.some(
		(l) => !l.isBG && l.agent === undefined && l.isDuet,
	);
	if (!agents.size && duet) agents.set("v1", { id: "v1", type: "person" });
	const first = agents.keys().next().value;
	let second = [...agents.keys()][1];
	if (duet && !second) {
		second = next();
		agents.set(second, { id: second, type: "other" });
	}
	for (const a of agents.values()) {
		const e = node(meta, "ttm:agent", a.attrs);
		set(e, "xml:id", a.id);
		set(e, "type", a.type || "person");
		set(e, "itunes:artistId", a.artistId);
		if (a.name) append(node(e, "ttm:name"), a.name);
	}
	return { first, second, duet };
}
export function exportApple(
	doc: AmllLyricResult,
	mode: Mode,
	lang: string,
	options?: Partial<AmllToTtmlOptions>,
) {
	const am = ensureTracks(
		{
			...doc,
			apple: doc.apple
				? {
						...doc.apple,
						tracks: [...doc.apple.tracks],
						active: { ...doc.apple.active },
					}
				: emptyApple(),
		},
		lang,
	);
	const root = parse('<tt xmlns="' + TT + '"/>').documentElement;
	apply(root, am.root);
	for (const [k, v] of Object.entries(namespaces))
		if (k !== "xml" && k !== "xmlns")
			root.setAttributeNS(XMLNS, "xmlns:" + k, v);
	set(root, "xml:lang", lang);
	set(root, "itunes:timing", mode);
	set(root, "itunes:lyricGenId", am.generation);
	const head = node(root, "head");
	for (const extra of am.head ?? []) restore(head, extra);
	const meta = node(head, "metadata", am.metadata);
	const { first, second, duet } = people(doc, meta);
	const writers = new Set<string>();
	const titles = new Set<string>();
	for (const m of doc.metadata) {
		for (const value of m.value) {
			if (!value) continue;
			switch (m.key) {
				case "musicName":
				case "title":
					titles.add(value);
					break;
				case "songwriter":
				case "songwriters":
					writers.add(value);
					break;
				case "artist":
				case "artists":
				case "language":
				case "timingMode":
					break;
				default: {
					const e = node(meta, "amll:meta");
					set(e, "key", m.key);
					set(e, "value", value);
				}
			}
		}
	}
	for (const title of titles) append(node(meta, "ttm:title"), title);
	for (const extra of am.extra ?? []) restore(meta, extra);
	const itunes = root.ownerDocument.createElementNS(AM, "iTunesMetadata");
	itunes.setAttributeNS(XMLNS, "xmlns", AM);
	meta.appendChild(itunes);
	apply(itunes, am.itunes);
	set(itunes, "leadingSilence", am.silence);
	if (writers.size) {
		const container = node(itunes, "songwriters");
		for (const name of writers) {
			const w = am.writers?.find((w) => w.name === name);
			const el = node(container, "songwriter", w?.attrs);
			set(el, "artistId", w?.artistId);
			append(el, name);
		}
	}
	for (const a of am.audio ?? []) {
		// Omit zero offsets, including those imported as signed or clock-form zero.
		const offset = a.offset?.trim();
		const hasOffset =
			offset && !/^[+-]?(?:0+:)*0+(?:[.]0+)?(?:ms|s)?$/.test(offset);
		if (
			!hasOffset &&
			!a.attrs?.length &&
			(!a.role || a.role === "spatial" || a.role === "stereo")
		)
			continue;
		const el = node(itunes, "audio", a.attrs);
		set(el, "role", a.role);
		if (hasOffset) set(el, "lyricOffset", offset);
	}
	for (const extra of am.extraApple ?? []) restore(itunes, extra);
	const body = node(root, "body", am.body);
	const groups = new Map<string, AmllLyricLine[]>();
	const reserved = new Set(doc.lyricLines.map((l) => l.apple?.key));
	let counter = 1;
	let section: Element | undefined;
	let lead: Element | undefined;
	let group: AmllLyricLine[] = [];
	let duration = 0;
	let sectionStart = 0,
		sectionEnd = 0;
	function finish() {
		if (!section) return;
		if (mode === "None" && am.timing === "None") return;
		if (mode === "None") {
			for (const k of ["begin", "end", "dur"]) section.removeAttribute(k);
		} else {
			const start = attr(section, "begin"),
				end = attr(section, "end");
			if (!start || ms(start) > sectionStart)
				set(section, "begin", clock(sectionStart));
			const duration = attr(section, "dur");
			const naturalEnd = duration ? ms(start) + ms(duration) : 0;
			if (!end || ms(end) < sectionEnd)
				set(section, "end", clock(Math.max(sectionEnd, naturalEnd)));
			section.removeAttribute("dur");
		}
	}
	for (const line of doc.lyricLines) {
		if (
			!section ||
			(!line.isBG && (line.songPart !== undefined || line.apple?.sectionAgent))
		) {
			finish();
			section = node(body, "div", line.apple?.section);
			set(section, "itunes:songPart", line.songPart);
			set(section, "ttm:agent", line.apple?.sectionAgent);
			sectionStart = line.startTime;
			sectionEnd = 0;
		}
		sectionStart = Math.min(sectionStart, line.startTime);
		sectionEnd = Math.max(sectionEnd, line.endTime);
		duration = Math.max(duration, sectionEnd);
		if (!line.isBG || !lead) {
			if (lead) mergeBacking(lead);
			let key = line.apple?.key;
			if (!key || groups.has(key)) {
				while (reserved.has("L" + counter) || groups.has("L" + counter))
					counter++;
				key = "L" + counter++;
			}
			group = [];
			groups.set(key, group);
			lead = line.isBG
				? node(section, "p")
				: writeVocal(section, line, mode, am.timing);
			set(lead, "itunes:key", key);
			if (line.isBG && mode !== "None")
				interval(lead, line.startTime, line.endTime);
			set(
				lead,
				"ttm:agent",
				line.agent ??
					(line.isDuet
						? second
						: duet && !attr(section, "ttm:agent")
							? first
							: undefined),
			);
		}
		if (line.isBG) {
			const back = writeVocal(lead, line, mode, am.timing);
			set(back, "ttm:agent", line.agent);
		}
		group.push(line);
	}
	if (lead) mergeBacking(lead);
	finish();
	if (am.duration && ms(am.duration) >= duration) set(body, "dur", am.duration);
	else if (mode !== "None") set(body, "dur", clock(duration));
	writeTracks(itunes, am, groups, lang, mode, options);
	if (!itunes.hasChildNodes() && itunes.attributes.length === 1)
		meta.removeChild(itunes);
	return (
		'<?xml version="1.0" encoding="utf-8"?>' +
		String.fromCharCode(10) +
		serialize(root)
	);
}
