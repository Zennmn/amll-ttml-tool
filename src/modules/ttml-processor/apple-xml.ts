import type { Attrs } from "./apple-model";
export const TT = "http://www.w3.org/ns/ttml",
	AM = "http://music.apple.com/lyric-ttml-internal",
	TTM = TT + "#metadata",
	TTS = TT + "#styling",
	AMLL = "http://www.example.com/ns/amll",
	XML = "http://www.w3.org/XML/1998/namespace",
	XMLNS = "http://www.w3.org/2000/xmlns/";
export const namespaces: Record<string, string> = {
	itunes: AM,
	ttm: TTM,
	tts: TTS,
	amll: AMLL,
	xml: XML,
	xmlns: XMLNS,
};
export function parse(xml: string) {
	const d = new DOMParser().parseFromString(xml, "application/xml");
	if (!d.documentElement || d.getElementsByTagName("parsererror").length)
		throw Error("Invalid TTML XML");
	return d;
}
export function serialize(e: Node) {
	return new XMLSerializer().serializeToString(e);
}
export function children(e?: Element, name?: string) {
	return e
		? Array.from(e.childNodes).filter(
				(n): n is Element =>
					n.nodeType === 1 && (!name || (n as Element).localName === name),
			)
		: [];
}
export function all(e: Element, name: string) {
	return Array.from(e.getElementsByTagNameNS("*", name));
}
export function attr(e: Element | undefined, k: string) {
	if (!e) return undefined;
	const [prefix, local] = k.split(":");
	return (
		(local ? e.getAttributeNS(namespaces[prefix], local) : null) ??
		e.getAttribute(k) ??
		undefined
	);
}
export function attrs(
	e: Element | undefined,
	skip: string[] = [],
): Attrs | undefined {
	if (!e) return;
	const result = Array.from(e.attributes)
		.filter(
			(a) =>
				!skip.includes(a.name) &&
				!(
					a.namespaceURI === XMLNS &&
					(a.name === "xmlns" || namespaces[a.localName])
				),
		)
		.map((a) => ({ name: a.name, ns: a.namespaceURI, value: a.value }));
	return result.length ? result : undefined;
}
export function set(e: Element, name: string, value?: string) {
	if (value !== undefined && value !== "")
		e.setAttributeNS(
			name.includes(":") ? namespaces[name.split(":")[0]] : null,
			name,
			value,
		);
}
export function apply(e: Element, attributes?: Attrs) {
	for (const a of attributes ?? []) e.setAttributeNS(a.ns, a.name, a.value);
}
export function node(parent: Element, name: string, attributes?: Attrs) {
	const e = parent.ownerDocument.createElementNS(
		name.includes(":") ? namespaces[name.split(":")[0]] : parent.namespaceURI,
		name,
	);
	parent.appendChild(e);
	apply(e, attributes);
	return e;
}
export function append(e: Element, text: string) {
	e.appendChild(e.ownerDocument.createTextNode(text));
}
export function restore(e: Element, xml: string) {
	const child = e.ownerDocument.importNode(parse(xml).documentElement, true);
	e.appendChild(child);
	return child;
}
export function ms(value?: string) {
	if (!value) return 0;
	const n = value.endsWith("ms")
		? Number(value.slice(0, -2))
		: value
				.replace(/s$/, "")
				.split(":")
				.reduce((v, t) => 60 * v + Number(t), 0) * 1000;
	if (!Number.isFinite(n)) throw Error("Invalid TTML time " + value);
	return Math.round(n);
}
export function clock(time: number) {
	const v = Math.max(0, Math.round(time));
	return (
		Math.floor(v / 60000) +
		":" +
		String(Math.floor(v / 1000) % 60).padStart(2, "0") +
		"." +
		String(v % 1000).padStart(3, "0")
	);
}
export function interval(e: Element, start: number, end: number) {
	set(e, "begin", clock(start));
	set(e, "end", clock(end));
}
export function bg(e: Element) {
	return all(e, "span").find((n) => attr(n, "ttm:role") === "x-bg");
}
export function legacy(e: Element) {
	return ["x-roman", "x-translation"].includes(attr(e, "ttm:role") ?? "");
}
export function plain(e: Element): string {
	return Array.from(e.childNodes)
		.map((n) => {
			if (n.nodeType === 3 || n.nodeType === 4) return n.nodeValue;
			if (n.nodeType !== 1) return "";
			const el = n as Element;
			return legacy(el) ||
				attr(el, "ttm:role") === "x-bg" ||
				attr(el, "tts:ruby") === "textContainer"
				? ""
				: el.localName === "br"
					? String.fromCharCode(10)
					: plain(el);
		})
		.join("");
}
