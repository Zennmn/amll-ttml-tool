import type { JapaneseTokenizer } from "./types";
import init, {
	type InitInput,
	SudachiStateful,
	TokenizeMode,
} from "./wasm/sudachi.js";

export async function createSudachiTokenizer(
	dictionary: Uint8Array,
	wasm?: InitInput,
): Promise<JapaneseTokenizer> {
	await init(wasm === undefined ? undefined : { module_or_path: wasm });
	const tokenizer = new SudachiStateful();
	try {
		tokenizer.initialize_from_bytes(dictionary, TokenizeMode.C);
	} catch (error) {
		tokenizer.free();
		throw error;
	}
	return {
		tokenize(text) {
			return tokenizer.tokenize_raw(text).map((token) => ({
				surface: token.surface,
				reading: token.oov ? undefined : token.reading_form,
				pos: token.poses[0],
			}));
		},
	};
}
