import { uid } from "uid";
import {
	Add16Regular,
	Delete16Regular,
	Settings16Regular,
} from "@fluentui/react-icons";
import {
	Badge,
	Button,
	Dialog,
	Flex,
	Grid,
	IconButton,
	Select,
	Switch,
	Tabs,
	Text,
	TextField,
	Tooltip,
} from "@radix-ui/themes";
import { produce } from "immer";
import { atom, useAtom, useAtomValue } from "jotai";
import { useSetImmerAtom } from "jotai-immer";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
	lyricLinesAtom,
	selectedLinesAtom,
	projectIdAtom,
} from "$/states/main";
import {
	addTrack,
	ensureTracks,
	kinds,
	readEntry,
	showEntry,
	storeEntry,
	switchTrack,
	trackLanguage,
	type Kind,
	type Entry,
	type Syllable,
	syllableText,
} from "$/modules/ttml-processor/apple-model";
import { normalizeTtmlLanguage } from "$/modules/ttml-processor/export-options";
import type { TTMLLyric } from "$/types/ttml";
import { RibbonSection } from "./common";
import { audioEngine } from "$/modules/audio/audio-engine";
import { currentDurationAtom, audioPlayingAtom } from "$/modules/audio/states";
const tracksAtom = atom((get) => get(lyricLinesAtom).apple);
function Field({
	label,
	value,
	change,
	placeholder,
	invalid,
}: {
	label: string;
	value?: string;
	change: (v: string) => void;
	placeholder?: string;
	invalid?: boolean;
}) {
	return (
		<Flex direction="column" gap="1" asChild>
			<label>
				<Text size="1" weight="medium" color={invalid ? "red" : "gray"}>
					{label}
				</Text>
				<TextField.Root
					color={invalid ? "red" : undefined}
					aria-invalid={invalid}
					value={value ?? ""}
					placeholder={placeholder}
					onChange={(e) => change(e.target.value)}
				/>
			</label>
		</Flex>
	);
}
function Picker({
	label,
	value,
	options,
	change,
}: {
	label: string;
	value: string;
	options: [string, string][];
	change: (v: string) => void;
}) {
	return (
		<Select.Root value={value} onValueChange={change}>
			<Select.Trigger aria-label={label} style={{ maxWidth: "100%" }} />
			<Select.Content>
				{options.map(([id, name]) => (
					<Select.Item key={id} value={id}>
						{name}
					</Select.Item>
				))}
			</Select.Content>
		</Select.Root>
	);
}
function SyllableTiming({
	entry,
	start,
	end,
	editWords,
}: {
	entry?: Entry;
	start: number;
	end: number;
	editWords: (words: Syllable[]) => void;
}) {
	const { t } = useTranslation();
	const [cursor, setCursor] = useState(-1);
	const duration = useAtomValue(currentDurationAtom);
	const playing = useAtomValue(audioPlayingAtom);
	function stamp() {
		const words = entry?.words;
		if (!words?.length) return;
		const now = Math.round(audioEngine.musicCurrentTime * 1000);
		const index = cursor >= words.length ? -1 : cursor;
		if (index >= 0 && now < words[index].startTime) return;
		editWords(
			words.map((w, i) =>
				i === index
					? { ...w, endTime: now }
					: i === index + 1
						? { ...w, startTime: now, endTime: Math.max(now, w.endTime) }
						: w,
			),
		);
		if (index + 1 === words.length) {
			setCursor(-1);
			audioEngine.pauseMusic();
		} else setCursor(index + 1);
	}
	return (
		<>
			<Flex justify="between" align="center">
				<Text size="2" weight="medium">
					{t("apple.times", "独立时间轴（毫秒）")}
				</Text>
				<Button
					size="1"
					variant="soft"
					onClick={() => {
						const list = entry?.words ?? [];
						const startTime = list.at(-1)?.endTime ?? start;
						editWords([
							...list,
							{
								id: uid(),
								text: list.length ? "" : (entry?.text ?? ""),
								startTime,
								endTime: Math.max(end, startTime),
							},
						]);
					}}
				>
					<Add16Regular />
					{t("apple.syllable", "添加音节")}
				</Button>
			</Flex>
			{duration > 0 && entry?.words?.length ? (
				<Flex gap="2" align="center" wrap="wrap">
					<Button
						size="1"
						variant="soft"
						color="gray"
						onClick={() => {
							setCursor(-1);
							audioEngine.seekMusic(Math.max(0, start / 1000 - 0.7));
							audioEngine.resumeMusic();
						}}
					>
						{t("apple.listen", "从本行试听")}
					</Button>
					<Button
						size="1"
						variant="outline"
						color="gray"
						onClick={() => audioEngine.pauseMusic()}
					>
						{t("apple.pause", "暂停")}
					</Button>
					<Button size="1" disabled={!playing} onClick={stamp}>
						{cursor < 0
							? t("apple.begin", "标记首音")
							: cursor === entry.words.length - 1
								? t("apple.finish", "标记结束")
								: t("apple.next", "下一音节")}{" "}
						{cursor >= 0 && String(cursor + 1) + "/" + entry.words.length}
					</Button>
				</Flex>
			) : null}
			{entry?.words?.map((w, i) => (
				<Grid
					key={w.id}
					style={{
						background: cursor === i ? "var(--accent-a3)" : undefined,
						borderRadius: "var(--radius-3)",
					}}
					columns="minmax(70px,2fr) minmax(64px,1fr) minmax(64px,1fr) auto"
					gap="2"
					align="end"
				>
					{(["text", "startTime", "endTime"] as const).map((k, j) => (
						<Field
							key={k}
							label={
								[
									t("apple.text", "内容"),
									t("apple.start", "开始"),
									t("apple.end", "结束"),
								][j]
							}
							invalid={
								k !== "text" && (w.endTime < w.startTime || w.startTime < 0)
							}
							value={String(w[k])}
							change={(v) => {
								if (k !== "text" && !Number.isSafeInteger(Number(v))) return;
								editWords(
									(entry.words ?? []).map((a, n) =>
										n === i
											? {
													...a,
													[k]: k === "text" ? v : Number(v),
												}
											: a,
									),
								);
							}}
						/>
					))}
					<IconButton
						m="1"
						variant="ghost"
						color="gray"
						aria-label={t("apple.delete", "删除")}
						onClick={() =>
							editWords((entry.words ?? []).filter((_, n) => i !== n))
						}
					>
						<Delete16Regular />
					</IconButton>
				</Grid>
			))}
		</>
	);
}
function appleData(d: TTMLLyric) {
	if (!d.apple) throw Error("Missing track data");
	return d.apple;
}
function TrackDialog({
	initial,
	close,
	createInitial,
}: {
	initial: Kind;
	createInitial: boolean;
	close: () => void;
}) {
	const { t } = useTranslation();
	const [current, save] = useAtom(lyricLinesAtom);
	const selected = useAtomValue(selectedLinesAtom);
	const [doc, setDoc] = useState(() =>
		produce(current, (d) => {
			const a = ensureTracks(d);
			for (const track of a.tracks)
				if (!track.language) track.language = trackLanguage(d, track.kind);
			if (createInitial && !a.active[initial])
				addTrack(a, initial, trackLanguage(d, initial));
		}),
	);
	const update = (fn: (d: TTMLLyric) => void) =>
		setDoc((prev) =>
			produce(prev, (d) => {
				fn(d);
			}),
		);
	const am = appleData(doc);
	const [tab, setTab] = useState<string>(initial);
	const kind: Kind = tab === "translation" ? "translation" : "transliteration";
	const [index, setIndex] = useState(() =>
		Math.max(
			0,
			doc.lyricLines.findIndex((l) => selected.has(l.id)),
		),
	);
	const line = doc.lyricLines[index];
	const tracks = am.tracks.filter((a) => a.kind === kind);
	const track = tracks.find((a) => a.id === am.active[kind]);
	const entry = line && track ? readEntry(line, track, true) : undefined;
	function select(id: string) {
		update((d) => {
			const a = appleData(d).tracks.find((a) => a.id === id);
			if (a) switchTrack(d, a);
		});
	}
	function create() {
		update((d) => {
			const a = addTrack(
				appleData(d),
				kind,
				tracks.length ? "" : trackLanguage(d, kind),
			);
			switchTrack(d, a);
		});
	}
	function remove() {
		if (!track) return;
		update((d) => {
			const a = appleData(d);
			const other = a.tracks.find((v) => v.kind === kind && v.id !== track.id);
			if (other) switchTrack(d, other);
			else delete a.active[kind];
			a.tracks = a.tracks.filter((v) => v.id !== track.id);
			for (const l of d.lyricLines) {
				if (!other) showEntry(l, kind);
				if (l.apple?.entries) delete l.apple.entries[track.id];
			}
		});
	}
	function editWords(words: Syllable[]) {
		if (!track) return;
		update((d) => {
			const l = d.lyricLines[index];
			const next = {
				text: syllableText(words),
				words,
				attrs: entry?.attrs,
			};
			storeEntry(l, track.id, next);
			showEntry(l, kind, next);
		});
	}
	const setTrack = (patch: Partial<NonNullable<typeof track>>) =>
		update((d) => {
			const a = appleData(d).tracks.find((v) => v.id === track?.id);
			if (a) Object.assign(a, patch);
		});
	const invalidLang = am.tracks.some((a) => !normalizeTtmlLanguage(a.language));
	const invalidWords = doc.lyricLines.some((l) =>
		Object.values(l.apple?.entries ?? {}).some((e) =>
			e.words?.some((w) => w.endTime < w.startTime || w.startTime < 0),
		),
	);
	const label = (k: Kind) =>
		k === "translation"
			? t("apple.translation", "翻译")
			: t("apple.transliteration", "音译");
	const del = t("apple.delete", "删除");
	return (
		<Dialog.Root open onOpenChange={(open) => !open && close()}>
			<Dialog.Content
				maxWidth="660px"
				style={{ padding: 0, overflow: "hidden" }}
				onKeyDown={(e) => {
					if (e.key !== "Escape") e.stopPropagation();
				}}
			>
				<Flex direction="column" style={{ maxHeight: "82dvh" }}>
					<Flex direction="column" px="5" pt="5">
						<Dialog.Title mb="1">
							{t("apple.title", "管理歌词轨道")}
						</Dialog.Title>
						<Dialog.Description size="2" color="gray">
							{t(
								"apple.desc",
								"选择要在编辑器中显示的轨道。保存歌词时会导出所有语言。",
							)}
						</Dialog.Description>
					</Flex>
					<Tabs.Root
						value={tab}
						onValueChange={setTab}
						style={{ display: "flex", flexDirection: "column", minHeight: 0 }}
					>
						<Tabs.List mx="5" mt="3">
							{kinds.map((k) => (
								<Tabs.Trigger key={k} value={k}>
									{label(k)}
									<Badge ml="2" color="gray" radius="full">
										{am.tracks.filter((a) => a.kind === k).length}
									</Badge>
								</Tabs.Trigger>
							))}
						</Tabs.List>
						<Flex
							direction="column"
							p="5"
							gap="4"
							style={{ overflowY: "auto", minHeight: "min(185px,30vh)" }}
						>
							<Flex align="center" gap="2" wrap="wrap">
								{tracks.map((a, i) => (
									<Button
										key={a.id}
										size="2"
										variant={track === a ? "solid" : "soft"}
										color={track === a ? undefined : "gray"}
										onClick={() => select(a.id)}
									>
										{a.language || label(kind) + " " + (i + 1)}
										{a.type === "replacement"
											? " · " + t("apple.replace", "替换")
											: ""}
									</Button>
								))}
								<Button variant="outline" onClick={create}>
									<Add16Regular />
									{t("apple.add", "添加轨道")}
								</Button>
							</Flex>
							{track ? (
								<Flex
									direction="column"
									gap="3"
									p="3"
									style={{
										background: "var(--gray-2)",
										borderRadius: "var(--radius-3)",
										border: "1px solid var(--gray-a5)",
									}}
								>
									<Flex align="end" gap="3" wrap="wrap">
										<Field
											label={t("apple.tag", "语言标签")}
											placeholder={
												kind === "translation" ? "zh-Hans" : "ja-Latn"
											}
											value={track.language}
											invalid={!normalizeTtmlLanguage(track.language)}
											change={(v) => setTrack({ language: v.trim() })}
										/>
										{kind === "translation" && (
											<Picker
												label={label(kind)}
												value={track.type || "subtitle"}
												options={[
													["subtitle", t("apple.subtitle", "字幕")],
													["replacement", t("apple.replace", "替换")],
												]}
												change={(type) => setTrack({ type })}
											/>
										)}
										<Flex asChild align="center" gap="2" pb="1">
											<label>
												<Switch
													size="1"
													checked={track.automatic === "true"}
													onCheckedChange={(v) =>
														setTrack({ automatic: String(v) })
													}
												/>
												<Text size="2">{t("apple.auto", "自动生成")}</Text>
											</label>
										</Flex>
										<Tooltip content={t("apple.remove", "删除此轨道")}>
											<IconButton
												ml="auto"
												mr="1"
												mb="1"
												color="red"
												variant="ghost"
												aria-label={del}
												onClick={remove}
											>
												<Delete16Regular />
											</IconButton>
										</Tooltip>
									</Flex>
								</Flex>
							) : (
								<Text color="gray" size="2">
									{t("apple.empty", "添加一条轨道，填写语言标签后即可编辑。")}
								</Text>
							)}
							{line && track && (
								<>
									<Flex direction="column" gap="2">
										<Text weight="medium" size="2">
											{t("apple.line", "歌词行")}
										</Text>
										<Picker
											label={t("apple.line", "歌词行")}
											value={String(index)}
											options={doc.lyricLines.map((l, i) => [
												String(i),
												i +
													1 +
													" · " +
													l.words
														.map((w) => w.word)
														.join("")
														.slice(0, 48),
											])}
											change={(v) => setIndex(Number(v))}
										/>
									</Flex>
									{!entry?.words?.length && (
										<Field
											label={label(kind)}
											value={entry?.text}
											change={(text) =>
												update((d) => {
													const l = d.lyricLines[index];
													const e = text
														? { text, attrs: entry?.attrs }
														: undefined;
													storeEntry(l, track.id, e);
													showEntry(l, kind, e);
												})
											}
										/>
									)}
									<SyllableTiming
										key={track.id + ":" + line.id}
										entry={entry}
										start={line.startTime}
										end={line.endTime}
										editWords={editWords}
									/>
								</>
							)}
						</Flex>
					</Tabs.Root>
					<Flex
						p="4"
						gap="3"
						justify="end"
						align="center"
						style={{ borderTop: "1px solid var(--gray-a5)" }}
					>
						{(invalidLang || invalidWords) && (
							<Text size="1" color="red" mr="auto">
								{invalidLang
									? t("apple.invalid", "请填写有效的语言标签，如 en 或 ja-Latn")
									: t("apple.invalidTime", "请检查时间格式和起止顺序")}
							</Text>
						)}
						<Button variant="soft" color="gray" onClick={close}>
							{t("apple.cancel", "取消")}
						</Button>
						<Button
							disabled={invalidLang || invalidWords}
							onClick={() => {
								save(doc);
								close();
							}}
						>
							{t("apple.apply", "应用")}
						</Button>
					</Flex>
				</Flex>
			</Dialog.Content>
		</Dialog.Root>
	);
}
export function AppleTracks() {
	const { t } = useTranslation();
	const am = useAtomValue(tracksAtom);
	const edit = useSetImmerAtom(lyricLinesAtom);
	const [open, setOpen] = useState<Kind>();
	const [adding, setAdding] = useState(false);
	const project = useAtomValue(projectIdAtom);
	return (
		<RibbonSection label={t("apple.tracks", "歌词轨道")}>
			<Grid gap="1" columns="auto auto auto" align="center">
				{kinds.map((k) => {
					const list = am?.tracks.filter((a) => a.kind === k) ?? [];
					const name =
						k === "translation"
							? t("apple.translation", "翻译")
							: t("apple.transliteration", "音译");
					return (
						<Flex key={k} style={{ display: "contents" }}>
							<Text size="1">{name}</Text>
							{list.length ? (
								<Select.Root
									size="1"
									value={am?.active[k]}
									onValueChange={(id) =>
										edit((d) => {
											const track = d.apple?.tracks.find((a) => a.id === id);
											if (track) switchTrack(d, track);
										})
									}
								>
									<Select.Trigger aria-label={name} style={{ width: 100 }} />
									<Select.Content>
										{list.map((a) => (
											<Select.Item key={a.id} value={a.id}>
												{a.language || name}
											</Select.Item>
										))}
									</Select.Content>
								</Select.Root>
							) : (
								<Button
									variant="soft"
									size="1"
									onClick={() => {
										setAdding(true);
										setOpen(k);
									}}
								>
									<Add16Regular />
									{t("apple.add", "添加轨道")}
								</Button>
							)}
							<Tooltip content={t("apple.title", "管理歌词轨道")}>
								<IconButton
									size="1"
									variant="soft"
									aria-label={t("apple.title", "管理歌词轨道") + name}
									onClick={() => setOpen(k)}
								>
									<Settings16Regular />
								</IconButton>
							</Tooltip>
						</Flex>
					);
				})}
			</Grid>
			{open && (
				<TrackDialog
					key={project}
					initial={open}
					createInitial={adding}
					close={() => {
						setOpen(undefined);
						setAdding(false);
					}}
				/>
			)}
		</RibbonSection>
	);
}
