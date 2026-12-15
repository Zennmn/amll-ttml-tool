import { uid } from "uid";
import {
	addTrack,
	emptyApple,
	kinds,
	showEntry,
	storeEntry,
	type Entry,
	type Kind,
	type AppleDocument,
} from "./apple-model";
import {
	all,
	attr,
	attrs,
	bg,
	children,
	legacy,
	ms,
	parse,
	plain,
	serialize,
} from "./apple-xml";
import type {
	AmllLyricLine,
	AmllLyricResult,
	AmllLyricWord,
	TtmlToAmllOptions,
} from "./types/amll";
function timing(e: Element, start = 0, end = 0) {
	const startTime = attr(e, "begin") ? ms(attr(e, "begin")) : start;
	return {
		startTime,
		endTime: attr(e, "end")
			? ms(attr(e, "end"))
			: attr(e, "dur")
				? startTime + ms(attr(e, "dur"))
				: end,
	};
}
function entry(e: Element, raw = true): Entry {
	const words: NonNullable<Entry["words"]> = [];
	let pending = "";
	for (const child of Array.from(e.childNodes)) {
		if (child.nodeType === 3 || child.nodeType === 4) {
			pending += child.nodeValue ?? "";
			continue;
		}
		if (child.nodeType !== 1) continue;
		const s = child as Element;
		if (attr(s, "ttm:role") === "x-bg") continue;
		if (!attr(s, "begin")) {
			pending += plain(s);
			continue;
		}
		words.push({
			id: uid(),
			before: pending,
			text: plain(s),
			...timing(s),
			attrs: attrs(s, ["begin", "end", "dur"]),
		});
		pending = "";
	}
	if (words.length && pending) words[words.length - 1].after = pending;
	return {
		text: plain(e),
		words,
		attrs: attrs(e, ["for", "ttm:role", "xml:lang"]),
		raw: raw ? serialize(e) : undefined,
	};
}
// Only the outermost x-bg starts a new editor line. Some writers also mark its children.
function backingGroups(p: Element) {
	return all(p, "span").filter((s) => {
		if (attr(s, "ttm:role") !== "x-bg") return false;
		for (let n = s.parentNode; n && n !== p; n = n.parentNode)
			if (attr(n as Element, "ttm:role") === "x-bg") return false;
		return true;
	});
}
function words(
	e: Element,
	start: number,
	end: number,
	backing: boolean,
	leaves?: Node[],
) {
	const out: AmllLyricWord[] = [];
	function walk(parent: Element) {
		for (const n of Array.from(parent.childNodes)) {
			if (n.nodeType === 3 || n.nodeType === 4) {
				const word = n.nodeValue ?? "";
				if (!word) continue;
				leaves?.push(n);
				out.push({
					word,
					startTime: word.trim() ? start : 0,
					endTime: word.trim() ? end : 0,
				});
				continue;
			}
			if (n.nodeType !== 1) continue;
			const el = n as Element;
			if (legacy(el) || (!backing && attr(el, "ttm:role") === "x-bg")) continue;
			if (el.localName === "br") {
				leaves?.push(el);
				out.push({ word: String.fromCharCode(10), startTime: 0, endTime: 0 });
				continue;
			}
			const ruby = (attr(el, "tts:ruby") === "container" ? all(el, "span") : [])
				.filter((s) => attr(s, "tts:ruby") === "text")
				.map((s) => ({ word: plain(s), ...timing(s) }));
			if (!ruby.length && children(el, "span").length) {
				walk(el);
				continue;
			}
			leaves?.push(el);
			out.push({
				word: plain(el),
				...timing(el, ruby[0]?.startTime ?? start, ruby.at(-1)?.endTime ?? end),
				ruby: ruby.length ? ruby : undefined,
				obscene: attr(el, "amll:obscene") === "true",
				emptyBeat: Number(attr(el, "amll:empty-beat")) || 0,
				agent: attr(el, "ttm:agent"),
				attrs: attrs(el, [
					"begin",
					"end",
					"dur",
					"ttm:agent",
					"tts:ruby",
					"amll:obscene",
					"amll:empty-beat",
				]),
			});
		}
	}
	walk(e);
	return out;
}
export function signature(line: AmllLyricLine) {
	return JSON.stringify([
		line.startTime,
		line.endTime,
		line.words.map((w) => [
			w.word,
			w.startTime,
			w.endTime,
			w.agent,
			w.obscene || false,
			w.emptyBeat || 0,
			w.ruby?.map((r) => [r.word, r.startTime, r.endTime]),
		]),
	]);
}
// Keep enclosing word timing, spaces and unknown markup when just the spelling changes.
export function patchText(original: Element, line: AmllLyricLine) {
	const leaves: Node[] = [];
	const previous = words(
		original,
		line.startTime,
		line.endTime,
		line.isBG,
		leaves,
	);
	if (
		previous.length !== line.words.length ||
		leaves.length !== previous.length
	)
		return false;
	const restored = previous.map((w, i) => ({ ...line.words[i], word: w.word }));
	if (signature({ ...line, words: restored }) !== line.apple?.signature)
		return false;
	for (const [i, leaf] of leaves.entries()) {
		if (previous[i].word === line.words[i].word) continue;
		if (
			leaf.nodeType === 1 &&
			((leaf as Element).localName === "br" || children(leaf as Element).length)
		)
			return false;
		leaf.textContent = line.words[i].word;
	}
	return true;
}
function vocal(
	e: Element,
	am: AppleDocument,
	parent?: AmllLyricLine,
): AmllLyricLine {
	const times = timing(e, parent?.startTime, parent?.endTime);
	const list = words(e, times.startTime, times.endTime, !!parent);
	const timed = list.filter((w) => w.word.trim());
	if (!attr(e, "begin") && timed.length) times.startTime = timed[0].startTime;
	if (!attr(e, "end") && !attr(e, "dur") && timed.length)
		times.endTime = timed.at(-1)?.endTime ?? 0;
	const agent = attr(e, "ttm:agent") ?? "";
	const line: AmllLyricLine = {
		...times,
		words: list,
		agent,
		isBG: !!parent,
		isDuet: agent === "v2",
		translatedLyric: "",
		romanLyric: "",
		apple: {
			key: attr(e, "itunes:key"),
			attrs: attrs(e, [
				"begin",
				"end",
				"dur",
				"itunes:key",
				"ttm:agent",
				...(parent ? ["ttm:role"] : []),
			]),
		},
	};
	const copy = e.cloneNode(true) as Element;
	if (!parent)
		for (const backing of backingGroups(copy))
			backing.parentNode?.removeChild(backing);
	for (const span of all(copy, "span").filter(legacy)) {
		const kind: Kind =
			attr(span, "ttm:role") === "x-roman" ? "transliteration" : "translation";
		const lang = attr(span, "xml:lang") || "";
		const track =
			am.tracks.find(
				(t) => t.kind === kind && (!lang || t.language === lang),
			) ?? addTrack(am, kind, lang);
		storeEntry(line, track.id, entry(span, false));
		span.parentNode?.removeChild(span);
	}
	if (line.apple) {
		line.apple.source = serialize(copy);
		line.apple.signature = signature(line);
	}
	return line;
}
export function importApple(
	xml: string,
	options?: Partial<TtmlToAmllOptions>,
): AmllLyricResult {
	const root = parse(xml).documentElement;
	const body = children(root, "body")[0];
	if (root.localName !== "tt" || !body)
		throw Error("Expected a TTML document with a body");
	const head = children(root, "head")[0],
		meta = children(head, "metadata")[0],
		itunes = children(meta, "iTunesMetadata")[0];
	const am = emptyApple();
	const doc: AmllLyricResult = { metadata: [], lyricLines: [], apple: am };
	const put = (key: string, value?: string) => {
		if (!value || !key) return;
		const k =
			key === "title"
				? "musicName"
				: key === "songwriters"
					? "songwriter"
					: key;
		let m = doc.metadata.find((m) => m.key === k);
		if (!m) {
			m = { key: k, value: [] };
			doc.metadata.push(m);
		}
		if (!m.value.includes(value)) m.value.push(value);
	};
	put("language", attr(root, "xml:lang"));
	am.root = attrs(root, ["itunes:timing", "itunes:lyricGenId", "xml:lang"]);
	am.body = attrs(body, ["dur"]);
	am.metadata = attrs(meta);
	am.itunes = attrs(itunes, ["leadingSilence"]);
	am.generation = attr(root, "itunes:lyricGenId");
	am.silence = attr(itunes, "leadingSilence");
	am.duration = attr(body, "dur");
	const mode = attr(root, "itunes:timing")?.toLowerCase();
	am.timing =
		mode === "none"
			? "None"
			: mode === "line"
				? "Line"
				: mode === "word"
					? "Word"
					: all(body, "span").some((s) => attr(s, "begin"))
						? "Word"
						: all(body, "p").some((p) => attr(p, "begin"))
							? "Line"
							: "None";
	am.head = children(head)
		.filter((e) => e !== meta)
		.map(serialize);
	am.extra = [];
	am.extraApple = [];
	for (const e of children(meta)) {
		switch (e.localName) {
			case "title":
				put("musicName", e.textContent ?? "");
				break;
			case "agent": {
				const id = attr(e, "xml:id");
				if (id) {
					doc.agents ??= [];
					doc.agents.push({
						id,
						name: children(e, "name")[0]?.textContent ?? undefined,
						type: attr(e, "type"),
						artistId: attr(e, "itunes:artistId"),
						attrs: attrs(e, ["xml:id", "type", "itunes:artistId"]),
					});
				}
				break;
			}
			case "meta":
				put(attr(e, "key") ?? "", attr(e, "value") ?? e.textContent ?? "");
				break;
			case "iTunesMetadata":
				break;
			default:
				am.extra.push(serialize(e));
		}
	}
	for (const e of children(itunes)) {
		if (e.localName === "songwriters") {
			am.writers = children(e, "songwriter").map((s) => ({
				name: s.textContent ?? "",
				artistId: attr(s, "artistId"),
				attrs: attrs(s, ["artistId"]),
			}));
			for (const w of am.writers) put("songwriter", w.name);
		} else if (e.localName === "audio") {
			am.audio ??= [];
			am.audio.push({
				id: uid(),
				role: attr(e, "role"),
				offset: attr(e, "lyricOffset"),
				attrs: attrs(e, ["role", "lyricOffset"]),
			});
		} else if (!["translations", "transliterations"].includes(e.localName))
			am.extraApple.push(serialize(e));
	}
	const byKey = new Map<string, AmllLyricLine[]>();
	let last: ParentNode | null = null;
	for (const p of all(body, "p")) {
		const section = p.parentNode as Element;
		const lead = vocal(p, am);
		if (section !== last && section !== body && lead.apple) {
			lead.songPart = attr(section, "itunes:songPart") ?? "";
			lead.apple.sectionAgent = attr(section, "ttm:agent");
			lead.apple.section = attrs(section, ["itunes:songPart", "ttm:agent"]);
		}
		last = section;
		const group = [lead];
		for (const backing of backingGroups(p))
			group.push(vocal(backing, am, lead));
		doc.lyricLines.push(...group);
		if (lead.apple?.key) byKey.set(lead.apple.key, group);
	}
	let inline = [...am.tracks];
	for (const kind of kinds) {
		for (const track of children(children(itunes, kind + "s")[0], kind)) {
			const lang = attr(track, "xml:lang") ?? "";
			const t =
				inline.find(
					(a) => a.kind === kind && (a.language === lang || !a.language),
				) ?? addTrack(am, kind, lang);
			inline = inline.filter((a) => a !== t);
			t.language = lang;
			t.attrs = attrs(track, ["xml:lang", "type", "automaticallyCreated"]);
			t.type = attr(track, "type") ?? t.type;
			t.automatic = attr(track, "automaticallyCreated");
			for (const text of children(track, "text")) {
				const group = byKey.get(attr(text, "for") ?? "");
				if (!group) continue;
				const backing = bg(text);
				if (backing) {
					if (group[1]) storeEntry(group[1], t.id, entry(backing));
					else {
						storeEntry(group[0], t.id, entry(text));
						continue;
					}
					backing.parentNode?.removeChild(backing);
				}
				storeEntry(group[0], t.id, entry(text));
			}
		}
		const preferred =
			kind === "translation"
				? options?.translationLanguage
				: options?.romanizationLanguage;
		const active =
			am.tracks.find((t) => t.kind === kind && t.language === preferred)?.id ??
			am.active[kind];
		if (active) {
			am.active[kind] = active;
			for (const line of doc.lyricLines)
				showEntry(line, kind, line.apple?.entries?.[active]);
		}
	}
	if (
		doc.agents?.some((a) => a.name) &&
		!doc.metadata.some((m) => m.key === "artists")
	) {
		am.importedArtists = doc.agents.flatMap((a) => (a.name ? [a.name] : []));
		for (const a of doc.agents) put("artists", a.name);
	}
	let inherited: string | undefined;
	let leadAgent: string | undefined;
	for (const line of doc.lyricLines) {
		if (line.songPart !== undefined) inherited = line.apple?.sectionAgent;
		if (!line.isBG) leadAgent = line.agent || inherited;
		const id = line.agent || leadAgent;
		if (id)
			line.isDuet =
				doc.agents?.findIndex((a) => a.id === id) === 1 || id === "v2";
	}
	return doc;
}
