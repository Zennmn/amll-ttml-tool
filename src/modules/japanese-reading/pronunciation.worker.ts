import { generateJapaneseReadings } from "./engine";
import { createSudachiTokenizer } from "./sudachi";
import type {
	JapaneseReadingRequest,
	JapaneseReadingResponse,
	JapaneseTokenizer,
} from "./types";

const scope = self as unknown as DedicatedWorkerGlobalScope;
let tokenizerPromise: Promise<JapaneseTokenizer> | undefined;

async function initializeTokenizer(dictionaryPath: string) {
	const response = await fetch(dictionaryPath);
	if (!response.ok || !response.body) {
		throw new Error("Unable to load the Japanese dictionary");
	}
	const decoded = response.body.pipeThrough(new DecompressionStream("gzip"));
	const dictionary = new Uint8Array(await new Response(decoded).arrayBuffer());
	const tokenizer = await createSudachiTokenizer(dictionary);
	scope.postMessage({ type: "ready" } satisfies JapaneseReadingResponse);
	return tokenizer;
}

function loadTokenizer(dictionaryPath: string): Promise<JapaneseTokenizer> {
	tokenizerPromise ??= initializeTokenizer(dictionaryPath);
	return tokenizerPromise;
}

scope.onmessage = async (event: MessageEvent<JapaneseReadingRequest>) => {
	const { id, words, dictionaryPath } = event.data;
	try {
		if (
			!Number.isSafeInteger(id) ||
			!Array.isArray(words) ||
			words.some((word) => typeof word !== "string") ||
			typeof dictionaryPath !== "string"
		) {
			throw new Error("Invalid reading request");
		}
		const tokenizer = await loadTokenizer(dictionaryPath);
		const readings = generateJapaneseReadings(tokenizer, words);
		scope.postMessage({ id, readings } satisfies JapaneseReadingResponse);
	} catch {
		scope.postMessage({
			id,
			error: "generationFailed",
		} satisfies JapaneseReadingResponse);
	}
};
