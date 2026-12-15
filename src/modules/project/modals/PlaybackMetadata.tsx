import { Button, Flex, Grid, Text, TextField } from "@radix-ui/themes";
import { useImmerAtom } from "jotai-immer";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { uid } from "uid";
import { lyricLinesAtom } from "$/states/main";
import {
	type AppleDocument,
	emptyApple,
} from "$/modules/ttml-processor/apple-model";
import { ms } from "$/modules/ttml-processor/apple-xml";

type Audio = NonNullable<AppleDocument["audio"]>[number];
function milliseconds(time?: string) {
	if (!time) return "";
	try {
		return String((time.startsWith("-") ? -1 : 1) * ms(time.replace(/^-/, "")));
	} catch {
		return time;
	}
}
function Input({
	label,
	value,
	placeholder,
	unit,
	save,
	validate,
}: {
	label: string;
	value?: string;
	placeholder?: string;
	unit?: string;
	save: (v: string) => void;
	validate?: (v: string) => boolean;
}) {
	const [draft, setDraft] = useState<string>();
	const text = draft ?? value ?? "";
	const invalid = !!text && !!validate && !validate(text);
	const { t } = useTranslation();
	return (
		<Flex direction="column" gap="1" style={{ minWidth: 0 }}>
			<Text as="label" size="2" weight="medium">
				{label}
				<TextField.Root
					mt="1"
					aria-label={label}
					aria-invalid={invalid}
					color={invalid ? "red" : undefined}
					placeholder={placeholder}
					value={text}
					onChange={(e) => setDraft(e.currentTarget.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter" && !e.nativeEvent.isComposing) {
							e.preventDefault();
							e.currentTarget.blur();
						}
						if (e.key === "Escape" && draft !== undefined) {
							e.stopPropagation();
							setDraft(undefined);
						}
					}}
					onBlur={() => {
						if (draft !== undefined && !invalid) {
							if (text.trim() !== (value ?? "")) save(text.trim());
							setDraft(undefined);
						}
					}}
					style={{ fontVariantNumeric: "tabular-nums" }}
				>
					{unit && <TextField.Slot side="right">{unit}</TextField.Slot>}
				</TextField.Root>
			</Text>
			{invalid && (
				<Text size="1" color="red">
					{t("apple.badValue", "格式有误，仍保留原值")}
				</Text>
			)}
		</Flex>
	);
}
function AudioFields({
	audio,
	save,
	convert,
}: {
	audio?: Audio;
	save: (offset?: string) => void;
	convert?: () => void;
}) {
	const { t } = useTranslation();
	const legacy = audio && audio.role !== "spatial";
	return (
		<Flex
			direction="column"
			gap="2"
			p="4"
			style={{
				background: "var(--gray-a2)",
				border: "1px solid var(--gray-a4)",
				borderRadius: "var(--radius-3)",
			}}
		>
			<Input
				label={
					legacy
						? t("apple.importedOffset", "原文件偏移") +
							(audio.role ? " · " + audio.role : "")
						: t("apple.spatialOffset", "空间音频播放偏移")
				}
				placeholder="0"
				unit="ms"
				value={milliseconds(audio?.offset)}
				validate={(v) =>
					/^[+-]?[0-9]+$/.test(v) && Number.isSafeInteger(Number(v))
				}
				save={(v) =>
					save(Number(v) ? (Number(v) / 1000).toFixed(3) : undefined)
				}
			/>
			<Flex align="center" justify="between" gap="2" wrap="wrap">
				<Text size="1" color="gray">
					{legacy
						? t("apple.importedHint", "此偏移来自原文件，未标记为空间音频。")
						: t(
								"apple.spatialHelp",
								"普通播放沿用原时间轴。仅空间音频按此值调整，正数延后，负数提前。填 0 或留空不写入偏移。",
							)}
				</Text>
				{legacy && convert && Number(milliseconds(audio.offset)) !== 0 && (
					<Button size="1" variant="soft" onClick={convert}>
						{t("apple.convertOffset", "改为仅空间音频生效")}
					</Button>
				)}
			</Flex>
		</Flex>
	);
}
export function PlaybackMetadata() {
	const { t } = useTranslation();
	const [doc, edit] = useImmerAtom(lyricLinesAtom);
	const am = doc.apple;
	const update = (fn: (a: AppleDocument) => void) =>
		edit((d) => {
			d.apple ??= emptyApple();
			fn(d.apple);
		});
	const writers = [
		...new Set(
			doc.metadata
				.filter((m) => ["songwriter", "songwriters"].includes(m.key))
				.flatMap((m) => m.value)
				.filter((n) => n.trim()),
		),
	];
	return (
		<Flex direction="column" gap="4">
			{(am?.audio?.length ? am.audio : [undefined]).map((a, i) => (
				<AudioFields
					key={i === 0 ? "primary" : a?.id}
					audio={a}
					save={(offset) =>
						update((apple) => {
							const item = apple.audio?.[i];
							if (!item) {
								if (offset)
									apple.audio = [{ id: uid(), role: "spatial", offset }];
								return;
							}
							if (offset) item.offset = offset;
							else if (
								item.attrs?.length ||
								(item.role && item.role !== "spatial" && item.role !== "stereo")
							)
								delete item.offset;
							else apple.audio?.splice(i, 1);
						})
					}
					convert={
						a &&
						(!a.role || a.role === "stereo") &&
						!am?.audio?.some((item) => item.role === "spatial")
							? () =>
									update((apple) => {
										const item = apple.audio?.[i];
										if (item) item.role = "spatial";
									})
							: undefined
					}
				/>
			))}
			<Grid columns="repeat(auto-fit,minmax(170px,1fr))" gap="3">
				<Input
					label={t("apple.duration", "歌曲时长")}
					value={am?.duration}
					placeholder="3:42.000"
					validate={(v) =>
						/^([0-9]+:[0-5][0-9]|[0-9]+)([.][0-9]{1,3})?$/.test(v)
					}
					save={(v) =>
						update((a) => {
							a.duration = v || undefined;
						})
					}
				/>
				<Input
					label={t("apple.silence", "前导静音")}
					unit="ms"
					placeholder="0"
					value={milliseconds(am?.silence)}
					validate={(v) =>
						/^[0-9]+$/.test(v) && Number.isSafeInteger(Number(v))
					}
					save={(v) =>
						update((a) => {
							a.silence = v ? (Number(v) / 1000).toFixed(3) : undefined;
						})
					}
				/>
			</Grid>
			<Input
				label={t("apple.gen", "歌词生成 ID")}
				value={am?.generation}
				save={(v) =>
					update((a) => {
						a.generation = v || undefined;
					})
				}
			/>
			{writers.length > 0 && (
				<Flex
					direction="column"
					gap="2"
					pt="3"
					style={{ borderTop: "1px solid var(--gray-a4)" }}
				>
					<Text size="2" weight="bold">
						{t("apple.writerIds", "词曲作者 Apple ID")}
					</Text>
					<Grid columns="repeat(auto-fit,minmax(170px,1fr))" gap="3">
						{writers.map((name) => (
							<Input
								key={name}
								label={name}
								placeholder="Apple Artist ID"
								value={am?.writers?.find((w) => w.name === name)?.artistId}
								save={(v) =>
									update((a) => {
										a.writers ??= [];
										const w = a.writers.find((w) => w.name === name);
										if (w) w.artistId = v || undefined;
										else if (v) a.writers.push({ name, artistId: v });
									})
								}
							/>
						))}
					</Grid>
				</Flex>
			)}
		</Flex>
	);
}
