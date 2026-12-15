import { importApple } from "./apple-import";
import { exportApple } from "./apple-export";
import {
	ttmlLanguageAtom,
	ttmlTimingModeAtom,
} from "$/modules/settings/states";
import { globalStore } from "$/states/store.ts";
import type {
	LyricLine as AppLyricLine,
	LyricWord as AppLyricWord,
	TTMLLyric as AppTTMLLyric,
	TTMLMetadata as AppTTMLMetadata,
} from "$/types/ttml";
import { exportAmStructure, hasAmStructure } from "./am-structure";
import { normalizeTtmlExport } from "./export-format";
import {
	resolveAmllOriginalLanguage,
	resolveStructuredOriginalLanguage,
} from "./language-options";
import type {
	AmllLyricLine,
	AmllLyricResult,
	AmllLyricWord,
	AmllMetadata,
	AmllToTtmlOptions,
	GeneratorConfig,
	JsError,
	TTMLResult,
	TtmlToAmllOptions,
} from "./types";
import {
	amllToTtmlResult as rawAmllToTtmlResult,
	generateTtml as rawGenerateTtml,
	parseTtml as rawParseTtml,
	ttmlResultToAmll as rawTtmlResultToAmll,
} from "./wasm/ttml_processor_wasm";

//#region 类型定义
export type Result<T> =
	| { success: true; data: T }
	| { success: false; error: JsError };

/** 导出时需要重命名的元数据键 */
const EXPORT_RENAMED_METADATA_KEYS: Record<string, string> = {
	songwriter: "songwriters",
};
//#endregion

//#region 生成器配置
export function getDefaultGeneratorConfig(): Partial<GeneratorConfig> {
	const timingMode = globalStore.get(ttmlTimingModeAtom);
	return {
		useAppleFormatRules: true,
		untimed: timingMode === "none",
		lineTiming:
			timingMode === "line" ? true : timingMode === "word" ? false : undefined,
		language: globalStore.get(ttmlLanguageAtom),
	};
}

/**
 * 将调用方传入的生成器配置与首选项中的默认配置合并
 *
 * 调用方显式指定的字段优先于首选项
 */
function withDefaultGeneratorConfig(
	config?: Partial<GeneratorConfig>,
): Partial<GeneratorConfig> {
	return {
		...getDefaultGeneratorConfig(),
		...config,
		useAppleFormatRules: true,
	};
}
//#endregion

//#region 底层 API
/**
 * 解析 TTML 字符串为 TTMLResult
 * @param ttmlContent 原始 TTML 文本
 * @returns Result 包含 TTMLResult
 */
export function parseTTML(ttmlContent: string): Result<TTMLResult> {
	return rawParseTtml(ttmlContent) as Result<TTMLResult>;
}

/**
 * 将解析后的 TTML 结构体生成为 TTML 字符串
 * @param result TTMLResult 数据模型
 * @param config TTML 生成器配置
 * @returns Result 包含生成的 TTML 字符串
 */
export function generateTTML(
	result: TTMLResult,
	config?: Partial<GeneratorConfig>,
): Result<string> {
	const { language, ...generatorConfig } = withDefaultGeneratorConfig(config);
	const lineTiming =
		generatorConfig.lineTiming ?? result.metadata.timingMode === "Line";
	const generated = rawGenerateTtml(result, {
		...generatorConfig,
		lineTiming,
	}) as Result<string>;
	if (!generated.success) return generated;
	return {
		success: true,
		data: normalizeTtmlExport(generated.data, {
			lineTiming,
			language: resolveStructuredOriginalLanguage(language, result),
		}),
	};
}
//#endregion

//#region AMLL 转换相关
/**
 * 导入 Apple Music 或旧版 AMLL 文件，保留完整轨道供编辑与导出。
 * @param ttmlContent 原始 TTML 文本
 * @param options 提取时的语言首选项
 * @returns Result 包含 AmllLyricResult
 */
export function ttmlToAmll(
	ttmlContent: string,
	options?: Partial<TtmlToAmllOptions>,
): Result<AmllLyricResult> {
	try {
		return { success: true, data: importApple(ttmlContent, options) };
	} catch (error) {
		return {
			success: false,
			error: { kind: "ParseError", message: String(error) },
		};
	}
}

/**
 * 将编辑器内部的单个歌词单词降级为 AMLL 简化结构
 *
 * 会丢弃 `id`、`romanWarning` 等编辑器专用字段
 */
function normalizeExportWord(word: AppLyricWord): AmllLyricWord {
	return {
		startTime: word.startTime,
		endTime: word.endTime,
		word: word.word,
		romanWord: word.romanWord,
		obscene: word.obscene,
		emptyBeat: word.emptyBeat,
		ruby: word.ruby,
		attrs: word.attrs,
		agent: word.agent,
	};
}

/**
 * 将编辑器内部的单行歌词降级为 AMLL 简化结构
 *
 * 会丢弃 `id`、`ignoreSync`、`endTimeLink` 等编辑器专用字段
 */
function normalizeExportLine(line: AppLyricLine): AmllLyricLine {
	return {
		words: line.words.map(normalizeExportWord),
		translatedLyric: line.translatedLyric,
		romanLyric: line.romanLyric,
		isBG: line.isBG,
		isDuet: line.isDuet,
		startTime: line.startTime,
		endTime: line.endTime,
		agent: line.agent,
		apple: line.apple,
		songPart: line.songPart,
	};
}

/**
 * 将编辑器内部的元数据降级为 AMLL 简化结构
 */
function normalizeExportMetadata(metadata: AppTTMLMetadata[]): AmllMetadata[] {
	return metadata.map((meta) => ({
		key: EXPORT_RENAMED_METADATA_KEYS[meta.key] ?? meta.key,
		value: [...meta.value],
	}));
}

/**
 * 将编辑器内部使用的 `TTMLLyric` 结构转换为 AMLL 所使用的较简单的结构
 * @param ttmlLyric 编辑器内部的歌词数据
 * @returns AmllLyricResult 结构
 */
export function ttmlLyricToAmllResult(
	ttmlLyric: AppTTMLLyric,
): AmllLyricResult {
	return {
		lyricLines: ttmlLyric.lyricLines.map(normalizeExportLine),
		metadata: normalizeExportMetadata(ttmlLyric.metadata),
		agents: ttmlLyric.agents,
		apple: ttmlLyric.apple,
	};
}

function postProcessLyricLines(amllResult: AmllLyricResult): AmllLyricResult {
	return {
		...amllResult,
		lyricLines: amllResult.lyricLines.map((line) => ({
			...line,
			startTime: Math.round(line.startTime),
			endTime: Math.round(line.endTime),
			words: line.words.map((word) => {
				const processedWord: AmllLyricWord = {
					...word,
					startTime: Math.round(word.startTime),
					endTime: Math.round(word.endTime),
					ruby: word.ruby
						? word.ruby.map((r) => ({
								...r,
								startTime: Math.round(r.startTime),
								endTime: Math.round(r.endTime),
							}))
						: undefined,
				};

				if (processedWord.emptyBeat == null || processedWord.emptyBeat === 0) {
					processedWord.emptyBeat = undefined;
				}

				if (!processedWord.romanWord || processedWord.romanWord.trim() === "") {
					processedWord.romanWord = undefined;
				}

				return processedWord;
			}),
		})),
	};
}

/**
 * 判断给定的歌词是否为逐行歌词
 *
 * 如果所有非背景人声的歌词行都只有一个音节，则判定为逐行歌词
 */
export function isLineTimingLyrics(
	lyric: AmllLyricResult | AppTTMLLyric,
): boolean {
	const nonBgLines = lyric.lyricLines.filter((line) => !line.isBG);
	return (
		nonBgLines.length > 0 && nonBgLines.every((line) => line.words.length === 1)
	);
}

/**
 * 便捷方法，将 AMLL 格式的歌词和元数据生成为 TTML 字符串
 *
 * 保留编辑器中非当前语言的轨道、原始行标识和独立音节时间。
 * @param amllResult AMLL 结构体数据
 * @param options 语言配置
 * @param config TTML 生成器配置
 * @returns Result 包含生成的 TTML 字符串
 */
export function amllToTTML(
	amllResult: AmllLyricResult,
	options?: Partial<AmllToTtmlOptions>,
	config?: Partial<GeneratorConfig>,
): Result<string> {
	const cfg = withDefaultGeneratorConfig(config);
	const source = amllResult.apple?.timing;
	// Promote a previously static or line-timed import once the user adds finer timing.
	const wordTimed =
		source !== "Word" &&
		amllResult.lyricLines.some((l) =>
			l.words.some(
				(w) =>
					w.word.trim() &&
					(w.startTime || w.endTime) &&
					(w.startTime !== l.startTime || w.endTime !== l.endTime) &&
					l.words.filter((w) => w.word.trim()).length > 1,
			),
		);
	const automatic = wordTimed
		? "Word"
		: source === "None" &&
				amllResult.lyricLines.some((l) => l.startTime || l.endTime)
			? "Line"
			: source;

	const mode = cfg.untimed
		? "None"
		: cfg.lineTiming !== undefined
			? cfg.lineTiming
				? "Line"
				: "Word"
			: (automatic ?? (isLineTimingLyrics(amllResult) ? "Line" : "Word"));
	try {
		const language = resolveAmllOriginalLanguage(cfg.language, amllResult);
		return {
			success: true,
			data: exportApple(amllResult, mode, language, options),
		};
	} catch (error) {
		return {
			success: false,
			error: { kind: "ConversionError", message: String(error) },
		};
	}
}

/**
 * 工具方法，将复杂的 TTMLResult 结构降级为 AMLL 所使用的较简单的数据结构
 * @param ttmlResult 复杂的 TTMLResult 数据树
 * @param options 提取时的语言首选项
 * @returns Result 包含 AmllLyricResult
 */
export function ttmlResultToAmll(
	ttmlResult: TTMLResult,
	options?: Partial<TtmlToAmllOptions>,
): Result<AmllLyricResult> {
	return rawTtmlResultToAmll(ttmlResult, options) as Result<AmllLyricResult>;
}

/**
 * 工具方法，将 AMLL 格式的歌词和元数据转换为 TTMLResult 结构
 *
 * 保留编辑器中非当前语言的轨道、原始行标识和独立音节时间。
 * @param amllResult AMLL 结构体数据
 * @param options 语言配置
 * @returns Result 包含 TTMLResult
 */
export function amllToTTMLResult(
	amllResult: AmllLyricResult,
	options?: Partial<AmllToTtmlOptions>,
): Result<TTMLResult> {
	const processedAmllResult = postProcessLyricLines(amllResult);
	const result = rawAmllToTtmlResult(
		processedAmllResult,
		options,
	) as Result<TTMLResult>;
	if (
		result.success &&
		hasAmStructure(amllResult) &&
		!exportAmStructure(result.data, amllResult)
	) {
		return {
			success: false,
			error: {
				kind: "ConversionError",
				message: "Cannot match song parts and singers to exported lyric lines.",
			},
		};
	}
	return result;
}

/** Keep the preview's two-sided alignment in step with explicit TTML agents. */
export function refreshAgentDuetStates(lyric: AppTTMLLyric): void {
	if (
		!lyric.lyricLines.some((line) => !line.isBG && line.agent !== undefined)
	) {
		return;
	}
	const result = amllToTTMLResult(ttmlLyricToAmllResult(lyric));
	if (!result.success) return;
	const converted = ttmlResultToAmll(result.data);
	if (!converted.success) return;
	const primary = converted.data.lyricLines.filter((line) => !line.isBG);
	let index = 0;
	let assignedDuet: boolean | undefined;
	for (const line of lyric.lyricLines) {
		if (!line.isBG) {
			const convertedLine = primary[index++];
			assignedDuet =
				line.agent !== undefined ? convertedLine?.isDuet : undefined;
		}
		if (assignedDuet !== undefined) line.isDuet = assignedDuet;
	}
}
//#endregion
