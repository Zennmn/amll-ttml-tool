const brackets = new Map([
	["(", ")"],
	["（", "）"],
	["[", "]"],
	["［", "］"],
	["{", "}"],
	["【", "】"],
]);
const suffix = /^(?:Jr\.?|Sr\.?|II|III|IV|V)$/i;
const castCredit = /(?:\(\s*CV\s*[:：][\s\S]+\)|（\s*CV\s*[:：][\s\S]+）)$/i;

export const isCreditField = (key: string) =>
	key === "artists" || key === "songwriter";

export const creditLines = (text: string) => [
	...new Set(
		text
			.split(/\r?\n/)
			.map((name) => name.trim())
			.filter(Boolean),
	),
];

/** Suggest boundaries only outside parenthesized credits and keep name suffixes. */
export function splitCreditNames(text: string): string[] {
	const names: string[] = [];
	const stack: string[] = [];
	const separators = /[,，、;；\r\n]|[^\S\r\n]+(?:[&＆/／|]|and)[^\S\r\n]+/giy;
	let start = 0;
	let previousSeparator = "";
	const push = (end: number) => {
		const name = text.slice(start, end).trim();
		if (!name) return;
		if (names.length && /[,，]/.test(previousSeparator) && suffix.test(name)) {
			const separator = previousSeparator === "," ? ", " : "，";
			names[names.length - 1] += `${separator}${name}`;
		} else {
			names.push(name);
		}
	};
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		const closing = brackets.get(char);
		if (closing) stack.push(closing);
		else if (stack.length && stack.at(-1) === char) stack.pop();
		else if (!stack.length) {
			separators.lastIndex = i;
			const match = separators.exec(text);
			if (!match) continue;
			push(i);
			previousSeparator = match[0];
			start = separators.lastIndex;
			i = start - 1;
		}
	}
	if (stack.length) return text.trim() ? [text.trim()] : [];
	push(text.length);
	const unique = [...new Set(names)];
	return names.length < 2 && unique.length ? [text.trim()] : unique;
}

/** A flat artist display name may be a single act; repeated CV credits are explicit. */
export function splitCastCredits(text: string): string[] {
	const names = splitCreditNames(text);
	return names.length > 1 && names.every((name) => castCredit.test(name))
		? names
		: [text];
}
