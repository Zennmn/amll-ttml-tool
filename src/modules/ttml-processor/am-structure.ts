import type { AmllLyricResult } from "./types/amll";
import type { Agent, TTMLResult } from "./types/ttml";

export function hasAmStructure(lyric: AmllLyricResult): boolean {
	return (
		!!lyric.agents?.length ||
		lyric.lyricLines.some(
			(line) =>
				!line.isBG && (line.agent !== undefined || line.songPart !== undefined),
		)
	);
}

/** The WASM AMLL conversion emits each background line after its primary line. */
export function importAmStructure(
	lyric: AmllLyricResult,
	structured: TTMLResult,
): AmllLyricResult {
	const agents = new Map(structured.metadata.agents);
	const hasAgents =
		agents.size > 0 || structured.lines.some((line) => line.agentId);
	const hasSongParts = structured.lines.some((line) => !!line.songPart);
	let index = 0;
	const lyricLines = lyric.lyricLines.map((line) => {
		if (line.isBG) return line;
		const source = structured.lines[index];
		const previous = structured.lines[index - 1];
		index += 1;
		if (!source) return line;
		const beginsPart =
			hasSongParts &&
			(source.blockIndex !== previous?.blockIndex ||
				source.songPart !== previous?.songPart);
		if (source.agentId && !agents.has(source.agentId)) {
			agents.set(source.agentId, { id: source.agentId, type: "person" });
		}
		if (!hasAgents && !beginsPart) return line;
		return {
			...line,
			agent: hasAgents ? (source.agentId ?? "") : undefined,
			// An empty marker separates a subsequent unlabelled block from a named part.
			songPart: beginsPart ? (source.songPart ?? "") : undefined,
		};
	});
	return {
		...lyric,
		lyricLines,
		...(agents.size ? { agents: [...agents.values()] } : {}),
	};
}

/** Add editor labels to the normal WASM-generated text, timings and sublyrics. */
export function exportAmStructure(
	structured: TTMLResult,
	lyric: AmllLyricResult,
): boolean {
	const primary = lyric.lyricLines.filter((line) => !line.isBG);
	if (primary.length !== structured.lines.length) return false;
	const hasSongParts = primary.some((line) => line.songPart !== undefined);
	const hasExplicitAgents =
		!!lyric.agents?.length || primary.some((line) => line.agent !== undefined);
	const agents = new Map<string, Agent>(
		hasExplicitAgents
			? lyric.agents?.map((agent) => [agent.id, { ...agent }])
			: structured.metadata.agents,
	);
	for (const line of primary) {
		if (line.agent && !agents.has(line.agent)) {
			agents.set(line.agent, { id: line.agent, type: "person" });
		}
	}
	let legacyDuetId = "v2";
	if (hasExplicitAgents && agents.has(legacyDuetId)) {
		legacyDuetId = "amll-duet";
		for (let n = 2; agents.has(legacyDuetId); n += 1) {
			legacyDuetId = "amll-duet-" + n;
		}
	}
	if (
		hasExplicitAgents &&
		primary.some((line) => line.agent === undefined && line.isDuet)
	) {
		agents.set(legacyDuetId, { id: legacyDuetId, type: "other" });
	} else if (!hasExplicitAgents) {
		const generatedDuet = agents.get(legacyDuetId);
		if (generatedDuet)
			agents.set(legacyDuetId, { ...generatedDuet, type: "other" });
	}
	structured.metadata.agents = agents;
	let block = 1;
	for (const [index, line] of structured.lines.entries()) {
		const source = primary[index];
		if (hasExplicitAgents) {
			line.agentId =
				source.agent === ""
					? undefined
					: (source.agent ?? (source.isDuet ? legacyDuetId : undefined));
		}
		if (hasSongParts) {
			if (index > 0 && source.songPart !== undefined) block += 1;
			line.blockIndex = block;
			line.songPart = source.songPart || undefined;
		}
	}
	return true;
}
