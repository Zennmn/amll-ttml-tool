import { PlaybackMetadata } from "./PlaybackMetadata";
import { SoundWaveCircle20Regular } from "@fluentui/react-icons";
import {
	Add16Regular,
	AlbumRegular,
	Delete16Regular,
	Info16Regular,
	MusicNote1Regular,
	NumberSymbol16Regular,
	Open16Regular,
	Person16Regular,
} from "@fluentui/react-icons";
import {
	Button,
	Dialog,
	Flex,
	Heading,
	IconButton,
	Text,
	TextField,
} from "@radix-ui/themes";
import { AnimatePresence, motion } from "framer-motion";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useImmerAtom } from "jotai-immer";
import {
	memo,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { metadataEditorDialogAtom } from "$/states/dialogs.ts";
import { lyricLinesAtom, projectIdAtom } from "$/states/main.ts";
import type { TTMLLyric, TTMLMetadata } from "$/types/ttml";
import { importAppleMusicMetadataAtom } from "../logic/apple-music-metadata-state";
import { creditLines, isCreditField } from "../logic/credit-names";
import { AppleMusicMetadataImport } from "./AppleMusicMetadataImport";
import { CreditSplitButton } from "./CreditSplitButton";
import styles from "./MetadataEditor.module.css";
import {
	AppleMusicIcon,
	GithubIcon,
	NeteaseIcon,
	QQMusicIcon,
	SpotifyIcon,
} from "./PlatformIcons";

interface SelectOption {
	label: string;
	value: string;
	icon: ReactNode;
	isLinkable?: true;
	urlFormatter?: (value: string) => string | null;
	validation?: {
		verifier: (value: string) => boolean;
		message: string;
		/** red for true, orange for false */
		severe?: boolean;
	};
}

interface MetadataItemEditorProps {
	entry: TTMLMetadata | null;
	option: SelectOption;
	setLyricLines: (args: (prev: TTMLLyric) => void) => void;
}

const contentTransition = {
	duration: 0.25,
	ease: [0.4, 0, 0.2, 1],
} as const;

const contentVariants = {
	initial: { opacity: 0, y: 12 },
	animate: { opacity: 1, y: 0 },
} as const;

const splitDroppedValues = (text: string) =>
	text
		.split(/[\n,;/，；、|\\]/)
		.map((s) => s.trim())
		.filter((s) => s !== "");

const MetadataItemEditor = memo(
	({ entry, option, setLyricLines }: MetadataItemEditorProps) => {
		const { t } = useTranslation();
		const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
		const [focusIndex, setFocusIndex] = useState<number | null>(null);
		const [isDraggingCategory, setIsDraggingCategory] = useState(false);
		const [dragInputIndex, setDragInputIndex] = useState<number | null>(null);
		const values = entry?.value ?? [];
		const validation = option.validation;
		const isCredit = isCreditField(option.value);

		useEffect(() => {
			if (focusIndex === null) return;

			const targetInput = inputRefs.current[focusIndex];
			if (targetInput) {
				targetInput.focus();
				const len = targetInput.value.length;
				targetInput.setSelectionRange(len, len);
			}
			setFocusIndex(null);
		}, [focusIndex]);

		const editEntry = useCallback(
			(editor: (metadata: TTMLMetadata) => void) => {
				setLyricLines((prev) => {
					let metadata = prev.metadata.find(
						(item) => item.key === option.value,
					);
					if (!metadata) {
						metadata = { key: option.value, value: [] };
						prev.metadata.push(metadata);
					}
					editor(metadata);
				});
			},
			[option.value, setLyricLines],
		);

		const updateValue = useCallback(
			(index: number, value: string) => {
				editEntry((metadata) => {
					metadata.value[index] = value;
				});
			},
			[editEntry],
		);

		const addValue = useCallback(
			(value = "") => {
				editEntry((metadata) => {
					metadata.value.push(value);
				});
				setFocusIndex(values.length);
			},
			[editEntry, values.length],
		);

		const splitValue = (index: number, original: string, parts: string[]) => {
			editEntry((metadata) => {
				if (metadata.value[index] === original) {
					metadata.value.splice(index, 1, ...parts);
				}
			});
			setFocusIndex(index);
		};

		const removeValue = useCallback(
			(index: number) => {
				setLyricLines((prev) => {
					const metadataIndex = prev.metadata.findIndex(
						(item) => item.key === option.value,
					);
					if (metadataIndex === -1) return;

					prev.metadata[metadataIndex].value.splice(index, 1);
					if (prev.metadata[metadataIndex].value.length === 0) {
						prev.metadata.splice(metadataIndex, 1);
					}
				});
			},
			[option.value, setLyricLines],
		);

		const appendDroppedValues = useCallback(
			(text: string) => {
				const parts = isCredit ? creditLines(text) : splitDroppedValues(text);
				if (parts.length === 0) return;

				editEntry((metadata) => {
					const existingSet = new Set<string>();
					const emptyIndices: number[] = [];

					metadata.value.forEach((val, i) => {
						if (val.trim() === "") {
							emptyIndices.push(i);
						} else {
							existingSet.add(val);
						}
					});

					for (const part of parts) {
						if (existingSet.has(part)) continue;

						if (emptyIndices.length > 0) {
							const slotIndex = emptyIndices.shift();
							if (slotIndex !== undefined) metadata.value[slotIndex] = part;
						} else {
							metadata.value.push(part);
						}
						existingSet.add(part);
					}
				});
			},
			[editEntry, isCredit],
		);

		const rowHasError = validation
			? values.some((val) => val.trim() !== "" && !validation.verifier(val))
			: false;
		const rowHasDuplicate = useMemo(() => {
			const filledValues = values.filter((v) => v.trim() !== "");
			return new Set(filledValues).size !== filledValues.length;
		}, [values]);

		return (
			<div
				className={`${styles.editorPanel} ${
					isDraggingCategory ? styles.dragOverCategory : ""
				}`}
				onDragOver={(e) => {
					e.preventDefault();
					setIsDraggingCategory(true);
				}}
				onDragLeave={(e) => {
					if (!e.currentTarget.contains(e.relatedTarget as Node)) {
						setIsDraggingCategory(false);
					}
				}}
				onDrop={(e) => {
					e.preventDefault();
					setIsDraggingCategory(false);
					appendDroppedValues(e.dataTransfer.getData("text"));
				}}
			>
				<div className={styles.valueList}>
					{values.length === 0 && (
						<div className={styles.emptyState}>
							<Text color="gray">
								{t("metadataDialog.emptyItem", "此项尚未添加任何条目")}
							</Text>
						</div>
					)}
					{values.map((value, index) => {
						const itemHasError = validation
							? value.trim() !== "" && !validation.verifier(value)
							: false;
						const isDuplicate =
							value.trim() !== "" &&
							values.filter((item) => item === value).length > 1;
						const hasAnyError = itemHasError || isDuplicate;
						const url = option.urlFormatter?.(value);
						const isValid = validation ? validation.verifier(value) : true;
						const isButtonEnabled = !!url && isValid;

						return (
							<Flex
								// biome-ignore lint/suspicious/noArrayIndexKey: Editable string slots have no stable IDs and may contain duplicates.
								key={`${option.value}-${index}`}
								gap="2"
								align="center"
								className={styles.valueRow}
							>
								<TextField.Root
									data-metadata-input="true"
									ref={(el) => {
										inputRefs.current[index] = el;
									}}
									value={value}
									className={`${styles.metadataInput} ${
										dragInputIndex === index ? styles.dragOverInput : ""
									}`}
									onChange={(e) => updateValue(index, e.currentTarget.value)}
									onPaste={(e) => {
										if (!isCredit) return;
										const input = e.currentTarget;
										if (
											input.selectionStart !== 0 ||
											input.selectionEnd !== value.length
										)
											return;
										const parts = creditLines(
											e.clipboardData.getData("text/plain"),
										);
										if (parts.length < 2) return;
										e.preventDefault();
										splitValue(index, value, parts);
									}}
									onKeyDown={(e) => {
										if (e.key === "Enter") {
											e.preventDefault();
											addValue();
										} else if (
											e.key === "Backspace" &&
											e.currentTarget.value === ""
										) {
											if (e.repeat) return;

											e.preventDefault();
											removeValue(index);
											setFocusIndex(index > 0 ? index - 1 : 0);
										}
									}}
									onDragOver={(e) => {
										e.preventDefault();
										e.stopPropagation();
										setDragInputIndex(index);
									}}
									onDragLeave={() => setDragInputIndex(null)}
									onDrop={(e) => {
										e.preventDefault();
										e.stopPropagation();
										setDragInputIndex(null);
										setIsDraggingCategory(false);
										const text = e.dataTransfer.getData("text");
										const parts = isCredit ? creditLines(text) : [];
										if (parts.length > 1) splitValue(index, value, parts);
										else if (text) updateValue(index, parts[0] ?? text);
									}}
									variant={hasAnyError ? "soft" : "surface"}
									color={
										itemHasError
											? validation?.severe
												? "red"
												: "orange"
											: isDuplicate
												? "red"
												: undefined
									}
								/>
								{isCredit && (
									<CreditSplitButton
										value={value}
										onSplit={(parts) => splitValue(index, value, parts)}
									/>
								)}
								{option.isLinkable && (
									<IconButton
										disabled={!isButtonEnabled}
										asChild={isButtonEnabled}
										variant="soft"
										title={t("metadataDialog.openLink", "打开链接")}
									>
										{isButtonEnabled ? (
											<a
												href={url || ""}
												target="_blank"
												rel="noopener noreferrer"
											>
												<Open16Regular />
											</a>
										) : (
											<Open16Regular />
										)}
									</IconButton>
								)}
								<IconButton variant="soft" onClick={() => removeValue(index)}>
									<Delete16Regular />
								</IconButton>
							</Flex>
						);
					})}
				</div>

				{validation && rowHasError && (
					<Text
						color={validation.severe ? "red" : "orange"}
						size="1"
						wrap="wrap"
					>
						{validation.message}
					</Text>
				)}
				{rowHasDuplicate && (
					<Text color="red" size="1" wrap="wrap">
						{t("metadataDialog.duplicateMsg", "存在重复的元数据值")}
					</Text>
				)}
				<Button variant="soft" onClick={() => addValue()}>
					<Add16Regular />
					{t("metadataDialog.addValue", "添加")}
				</Button>
			</div>
		);
	},
);

export const MetadataEditor = () => {
	const [metadataEditorDialog, setMetadataEditorDialog] = useAtom(
		metadataEditorDialogAtom,
	);
	const [customKey, setCustomKey] = useState("");
	const [lyricLines, setLyricLines] = useImmerAtom(lyricLinesAtom);
	const projectId = useAtomValue(projectIdAtom);
	const importAppleMusicMetadata = useSetAtom(importAppleMusicMetadataAtom);
	const [panel, setPanel] = useState<"fields" | "import" | "playback">(
		"fields",
	);
	const appleMusicImportOpen = panel === "import";
	const playback = panel === "playback";

	const { t } = useTranslation();

	const builtinOptions: SelectOption[] = useMemo(() => {
		const numeric = (value: string) => /^\d+$/.test(value);
		const alphanumeric = (value: string) => /^[a-zA-Z0-9]+$/.test(value);

		const getPlatformUrl = (key: string, value: string) => {
			if (!value?.trim()) return null;

			switch (key) {
				case "ncmMusicId":
					return `https://music.163.com/#/song?id=${value}`;
				case "qqMusicId":
					return `https://y.qq.com/n/ryqq/songDetail/${value}`;
				case "spotifyId":
					return `https://open.spotify.com/track/${value}`;
				case "appleMusicId":
					return `https://music.apple.com/song/${value}`;
				case "ttmlAuthorGithubLogin":
					return `https://github.com/${value}`;
				case "isrc":
					return `https://isrcsearch.ifpi.org/?tab=%22code%22&isrcCode=%22${value}%22`;
				default:
					return null;
			}
		};
		return [
			{
				label: t("metadataDialog.builtinOptions.musicName", "歌曲名称"),
				value: "musicName",
				icon: <MusicNote1Regular />,
			},
			{
				label: t("metadataDialog.builtinOptions.artists", "歌曲的艺术家"),
				value: "artists",
				icon: <Person16Regular />,
			},
			{
				label: t("metadataDialog.builtinOptions.songwriter", "词曲作者"),
				value: "songwriter",
				icon: <Person16Regular />,
			},
			{
				label: t("metadataDialog.builtinOptions.album", "歌曲的专辑名"),
				value: "album",
				icon: <AlbumRegular />,
			},
			{
				label: t("metadataDialog.builtinOptions.ncmMusicId", "网易云音乐 ID"),
				value: "ncmMusicId",
				icon: <NeteaseIcon />,
				isLinkable: true,
				urlFormatter: (val) => getPlatformUrl("ncmMusicId", val),
				validation: {
					verifier: numeric,
					message: t(
						"metadataDialog.builtinOptions.ncmMusicIdInvalidMsg",
						"网易云音乐 ID 应为纯数字",
					),
					severe: true,
				},
			},
			{
				label: t("metadataDialog.builtinOptions.qqMusicId", "QQ 音乐 ID"),
				value: "qqMusicId",
				icon: <QQMusicIcon />,
				isLinkable: true,
				urlFormatter: (val) => getPlatformUrl("qqMusicId", val),
				validation: {
					verifier: alphanumeric,
					message: t(
						"metadataDialog.builtinOptions.qqMusicIdInvalidMsg",
						"QQ 音乐 ID 应为字母或数字",
					),
					severe: true,
				},
			},
			{
				label: t("metadataDialog.builtinOptions.spotifyId", "Spotify 音乐 ID"),
				value: "spotifyId",
				icon: <SpotifyIcon />,
				isLinkable: true,
				urlFormatter: (val) => getPlatformUrl("spotifyId", val),
				validation: {
					verifier: alphanumeric,
					message: t(
						"metadataDialog.builtinOptions.spotifyIdInvalidMsg",
						"Spotify ID 应为字母或数字",
					),
					severe: true,
				},
			},
			{
				label: t(
					"metadataDialog.builtinOptions.appleMusicId",
					"Apple Music 音乐 ID",
				),
				value: "appleMusicId",
				icon: <AppleMusicIcon />,
				isLinkable: true,
				urlFormatter: (val) => getPlatformUrl("appleMusicId", val),
				validation: {
					verifier: numeric,
					message: t(
						"metadataDialog.builtinOptions.appleMusicIdInvalidMsg",
						"Apple Music ID 应为纯数字",
					),
					severe: true,
				},
			},
			{
				label: t("metadataDialog.builtinOptions.isrc", "歌曲的 ISRC 号码"),
				value: "isrc",
				icon: <NumberSymbol16Regular />,
				isLinkable: true,
				urlFormatter: (val) => getPlatformUrl("isrc", val),
				validation: {
					verifier: (value: string) =>
						/^[A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5}$/.test(value),
					message: t(
						"metadataDialog.builtinOptions.isrcInvalidMsg",
						"ISRC 编码格式应为 CC-XXX-YY-NNNNN",
					),
					severe: true,
				},
			},
			{
				label: t(
					"metadataDialog.builtinOptions.ttmlAuthorGithub",
					"歌词作者 GitHub ID",
				),
				value: "ttmlAuthorGithub",
				icon: <GithubIcon />,
				validation: {
					verifier: numeric,
					message: t(
						"metadataDialog.builtinOptions.ttmlAuthorGithubInvalidMsg",
						"GitHub ID 应为纯数字",
					),
					severe: true,
				},
			},
			{
				label: t(
					"metadataDialog.builtinOptions.ttmlAuthorGithubLogin",
					"歌词作者 GitHub 用户名",
				),
				value: "ttmlAuthorGithubLogin",
				icon: <GithubIcon />,
				isLinkable: true,
				urlFormatter: (val) => getPlatformUrl("ttmlAuthorGithubLogin", val),
				validation: {
					verifier: (value: string) =>
						/^(?!.*--)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/.test(
							value,
						),
					message: t(
						"metadataDialog.builtinOptions.ttmlAuthorGithubLoginInvalidMsg",
						"GitHub username should be alphanumeric or hyphens, up to 39 characters",
					),
					severe: true,
				},
			},
		];
	}, [t]);

	const customOptions: SelectOption[] = useMemo(
		() =>
			lyricLines.metadata
				.filter(
					(metadata) =>
						!builtinOptions.some((option) => option.value === metadata.key),
				)
				.map((metadata) => ({
					label: metadata.key,
					value: metadata.key,
					icon: <Info16Regular />,
				})),
		[builtinOptions, lyricLines.metadata],
	);
	const navOptions = useMemo(
		() => [...builtinOptions, ...customOptions],
		[builtinOptions, customOptions],
	);
	const [activeKey, setActiveKey] = useState(
		() => builtinOptions[0]?.value ?? "",
	);
	const activeOption =
		navOptions.find((option) => option.value === activeKey) ?? navOptions[0];
	const activeEntry =
		lyricLines.metadata.find(
			(metadata) => metadata.key === activeOption?.value,
		) ?? null;

	useEffect(() => {
		if (activeOption) return;
		setActiveKey(builtinOptions[0]?.value ?? "");
	}, [activeOption, builtinOptions]);

	const addCustomKey = useCallback(() => {
		const nextKey = customKey.trim();
		if (!nextKey) return;

		setLyricLines((prev) => {
			if (!prev.metadata.some((metadata) => metadata.key === nextKey)) {
				prev.metadata.push({ key: nextKey, value: [] });
			}
		});
		setActiveKey(nextKey);
		setPanel("fields");
		setCustomKey("");
	}, [customKey, setLyricLines]);

	const clearAllMetadata = useCallback(() => {
		setLyricLines((prev) => {
			prev.metadata = [];
		});
		setActiveKey(builtinOptions[0]?.value ?? "");
	}, [builtinOptions, setLyricLines]);

	return (
		<Dialog.Root
			open={metadataEditorDialog}
			onOpenChange={(open) => {
				setMetadataEditorDialog(open);
				if (!open) setPanel("fields");
			}}
		>
			<Dialog.Content className={styles.dialogContent}>
				<Dialog.Title className={styles.srOnly}>
					{t("metadataDialog.title", "元数据编辑器")}
				</Dialog.Title>

				<aside className={styles.sidebar}>
					<Text as="div" weight="bold" size="2" className={styles.sidebarTitle}>
						{t("metadataDialog.title", "元数据编辑器")}
					</Text>
					<nav className={styles.navList}>
						<button
							type="button"
							className={styles.navItem}
							data-active={appleMusicImportOpen || undefined}
							onClick={() => setPanel("import")}
						>
							<span className={styles.navIcon}>
								<AppleMusicIcon />
							</span>
							<span className={styles.navItemText}>
								{t("metadataDialog.appleMusic.title", "从 Apple Music 导入")}
							</span>
						</button>
						<button
							type="button"
							className={styles.navItem}
							data-active={playback || undefined}
							onClick={() => setPanel("playback")}
						>
							<span className={styles.navIcon}>
								<SoundWaveCircle20Regular />
							</span>
							<span className={styles.navItemText}>
								{t("apple.playback", "播放信息")}
							</span>
						</button>
						{navOptions.map((option) => {
							const selected =
								panel === "fields" && activeOption?.value === option.value;
							const entry = lyricLines.metadata.find(
								(metadata) => metadata.key === option.value,
							);
							const valueCount =
								entry?.value.filter((value) => value.trim() !== "").length ?? 0;

							return (
								<button
									key={option.value}
									type="button"
									className={styles.navItem}
									data-active={selected || undefined}
									onClick={() => {
										setPanel("fields");
										setActiveKey(option.value);
									}}
								>
									<span className={styles.navIcon}>{option.icon}</span>
									<span className={styles.navItemText}>{option.label}</span>
									{valueCount > 0 && (
										<span className={styles.navBadge}>{valueCount}</span>
									)}
								</button>
							);
						})}
					</nav>
					<div className={styles.customKeyForm}>
						<TextField.Root
							placeholder={t("metadataDialog.customKey", "自定义键名")}
							value={customKey}
							onChange={(e) => setCustomKey(e.currentTarget.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter") {
									e.preventDefault();
									addCustomKey();
								}
							}}
						/>
						<IconButton variant="soft" onClick={addCustomKey}>
							<Add16Regular />
						</IconButton>
					</div>
				</aside>

				<section className={styles.mainPane}>
					<header className={styles.header}>
						<div className={styles.titleBlock}>
							<Heading size="7" className={styles.pageTitle}>
								{playback
									? t("apple.playback", "播放信息")
									: appleMusicImportOpen
										? t(
												"metadataDialog.appleMusic.title",
												"从 Apple Music 导入",
											)
										: activeOption?.label}
							</Heading>
							{activeOption && panel === "fields" && (
								<Text size="2" color="gray" className={styles.titleMeta}>
									{activeOption.value}
								</Text>
							)}
						</div>
					</header>

					<div key={panel} className={styles.scrollContent}>
						{playback ? (
							<PlaybackMetadata key={projectId} />
						) : appleMusicImportOpen && metadataEditorDialog ? (
							<AppleMusicMetadataImport
								key={projectId}
								metadata={lyricLines.metadata}
								onCancel={() => setPanel("fields")}
								onApply={(preview, fields) => {
									const result = importAppleMusicMetadata({
										projectId,
										preview,
										fields,
									});
									if (result === "staleProject") return;
									if (result === "changed") {
										toast.success(
											t(
												"metadataDialog.appleMusic.imported",
												"已导入所选元数据",
											),
										);
									} else {
										toast.info(
											t(
												"metadataDialog.appleMusic.unchanged",
												"所选元数据已是最新",
											),
										);
									}
									setPanel("fields");
									setActiveKey(fields[0] ?? "musicName");
								}}
							/>
						) : (
							<AnimatePresence mode="wait" initial={false}>
								{activeOption && (
									<motion.div
										key={activeOption.value}
										className={styles.contentTransition}
										variants={contentVariants}
										initial="initial"
										animate="animate"
										transition={contentTransition}
									>
										<MetadataItemEditor
											entry={activeEntry}
											option={activeOption}
											setLyricLines={setLyricLines}
										/>
									</motion.div>
								)}
							</AnimatePresence>
						)}
					</div>

					{playback ? (
						<Flex className={styles.dialogFooter} justify="end">
							<Dialog.Close>
								<Button>{t("apple.done", "完成")}</Button>
							</Dialog.Close>
						</Flex>
					) : (
						<Flex
							gap="2"
							direction={{
								sm: "row",
								initial: "column",
							}}
							className={styles.dialogFooter}
						>
							<Button
								style={{ flex: "1 0 auto" }}
								color="red"
								variant="solid"
								onClick={clearAllMetadata}
							>
								<Delete16Regular />
								{t("metadataDialog.clear", "清空")}
							</Button>
							<Button asChild variant="soft">
								<a
									target="_blank"
									rel="noreferrer"
									href="https://github.com/amll-dev/amll-ttml-tool/wiki/%E6%AD%8C%E8%AF%8D%E5%85%83%E6%95%B0%E6%8D%AE"
								>
									<Info16Regular />
									{t("metadataDialog.info", "了解详情")}
								</a>
							</Button>
						</Flex>
					)}
				</section>
			</Dialog.Content>
		</Dialog.Root>
	);
};
