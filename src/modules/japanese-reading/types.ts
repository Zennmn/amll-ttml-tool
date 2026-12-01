import type { JapaneseReadingToken } from "./alignment";

interface TokenizerMorpheme {
	surface: string;
	reading?: string;
	pos?: string;
}

export interface JapaneseTokenizer {
	tokenize(text: string): TokenizerMorpheme[];
}

export interface JapaneseReadingRequest {
	id: number;
	words: string[];
	dictionaryPath: string;
}

export type JapaneseReadingResponse =
	| { type: "ready" }
	| { id: number; readings: string[] }
	| { id: number; error: string };

export type { JapaneseReadingToken };
