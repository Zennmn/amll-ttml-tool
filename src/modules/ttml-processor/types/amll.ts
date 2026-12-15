import type {
	AppleDocument,
	AppleLine,
	Attrs,
} from "$/modules/ttml-processor/apple-model";
import type { TTMLAgent } from "$/types/ttml";

export interface LyricWordBase {
	startTime: number;
	endTime: number;
	word: string;
}

export interface AmllLyricWord {
	startTime: number;
	endTime: number;
	word: string;
	romanWord?: string;
	agent?: string;
	attrs?: Attrs;
	obscene?: boolean;
	emptyBeat?: number;
	ruby?: LyricWordBase[];
}

export interface AmllLyricLine {
	words: AmllLyricWord[];
	translatedLyric: string;
	romanLyric: string;
	isBG: boolean;
	isDuet: boolean;
	startTime: number;
	endTime: number;
	agent?: string;
	apple?: AppleLine;
	songPart?: string;
}

export interface AmllMetadata {
	key: string;
	value: string[];
}

export interface AmllLyricResult {
	lyricLines: AmllLyricLine[];
	metadata: AmllMetadata[];
	agents?: TTMLAgent[];
	apple?: AppleDocument;
}

export interface TtmlToAmllOptions {
	translationLanguage?: string;
	romanizationLanguage?: string;
}

export interface AmllToTtmlOptions {
	translationLanguage?: string;
	romanizationLanguage?: string;
}
