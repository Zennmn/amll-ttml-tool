import { AM } from "$/modules/ttml-processor/apple-xml";
import {
	Button,
	Checkbox,
	Dialog,
	Flex,
	Grid,
	Select,
	Text,
	TextField,
} from "@radix-ui/themes";
import { atom, useAtomValue } from "jotai";
import { useSetImmerAtom } from "jotai-immer";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { refreshAgentDuetStates } from "$/modules/ttml-processor";
import {
	lyricLinesAtom,
	projectIdAtom,
	selectedLinesAtom,
	selectedWordsAtom,
} from "$/states/main";
import type { TTMLAgent } from "$/types/ttml";
import { RibbonSection } from "./common";

const NONE = ":none";
const CUSTOM = ":custom";
const PARTS = [
	"Intro",
	"Verse",
	"PreChorus",
	"Chorus",
	"Refrain",
	"Hook",
	"Bridge",
	"Instrumental",
	"Transition",
	"Reprise",
	"FalseChorus",
	"Outro",
];
const AGENT_TYPES = ["person", "group", "other"];
const VALID_ID = /^[\p{L}_][\p{L}\p{M}\p{N}_.-]*$/u;
const NO_AGENTS: TTMLAgent[] = [];

const selectedRowsAtom = atom((get) => {
	const selected = get(selectedLinesAtom);
	return get(lyricLinesAtom).lyricLines.filter((line) => selected.has(line.id));
});
const agentsAtom = atom((get) => get(lyricLinesAtom).agents ?? NO_AGENTS);

interface AgentDraft extends TTMLAgent {
	key: number;
	originalId?: string;
}

function ArtistManager({ onDismiss }: { onDismiss: () => void }) {
	const { t } = useTranslation();
	const lyric = useAtomValue(lyricLinesAtom);
	const editLyric = useSetImmerAtom(lyricLinesAtom);
	const [drafts, setDrafts] = useState<AgentDraft[]>(() =>
		(lyric.agents ?? []).map((agent, key) => ({
			...agent,
			key,
			originalId: agent.id,
		})),
	);
	const [nextKey, setNextKey] = useState(drafts.length);
	const ids = drafts.map((agent) => agent.id.trim());
	const valid =
		ids.every((id) => VALID_ID.test(id)) && new Set(ids).size === ids.length;
	const artists = lyric.metadata
		.filter((entry) => entry.key === "artists")
		.flatMap((entry) => entry.value)
		.map((name) => name.trim())
		.filter(Boolean);
	const canFillNames =
		drafts.length > 0 &&
		artists.length === drafts.length &&
		drafts.some((agent) => !agent.name?.trim()) &&
		drafts.every((agent) => !agent.type || agent.type === "person") &&
		artists.every((_, index) => ids.includes("v" + (index + 1)));

	const change = (key: number, patch: Partial<TTMLAgent>) => {
		setDrafts((rows) =>
			rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
		);
	};
	const apply = () => {
		if (!valid) return;
		const replacements = new Map(
			drafts.flatMap((row) =>
				row.originalId ? [[row.originalId, row.id.trim()] as const] : [],
			),
		);
		editLyric((state) => {
			const oldIds = new Set(state.agents?.map((agent) => agent.id));
			state.agents = drafts.map(({ id, name, type, artistId, attrs }) => ({
				artistId: artistId?.trim(),
				attrs,
				id: id.trim(),
				name: name?.trim() || undefined,
				type,
			}));
			for (const line of state.lyricLines) {
				if (line.apple?.sectionAgent && oldIds.has(line.apple.sectionAgent))
					line.apple.sectionAgent = replacements.get(line.apple.sectionAgent);
				for (const word of line.words)
					if (word.agent && oldIds.has(word.agent))
						word.agent = replacements.get(word.agent);
				if (line.agent && oldIds.has(line.agent)) {
					line.agent = replacements.get(line.agent) ?? "";
				}
			}
			refreshAgentDuetStates(state);
		});
		onDismiss();
	};

	return (
		<Dialog.Root open onOpenChange={(open) => !open && onDismiss()}>
			<Dialog.Content maxWidth="720px">
				<Dialog.Title>{t("amTags.manage", "管理演唱者")}</Dialog.Title>
				<Dialog.Description size="2" color="gray">
					{t(
						"amTags.manageDescription",
						"姓名可留空，歌词行会显示 ID。改动 ID 会更新歌词行；删除演唱者会取消对应行的分配。",
					)}
				</Dialog.Description>
				<form
					onSubmit={(event) => {
						event.preventDefault();
						apply();
					}}
				>
					<Flex direction="column" gap="3" mt="3">
						{canFillNames && (
							<Flex direction="column" gap="1" align="start">
								<Button
									type="button"
									variant="soft"
									size="2"
									onClick={() =>
										setDrafts((rows) =>
											rows.map((row) =>
												row.name?.trim()
													? row
													: {
															...row,
															name: artists[Number(row.id.trim().slice(1)) - 1],
														},
											),
										)
									}
								>
									{t("amTags.fillNames", "按艺人顺序填入姓名")}
								</Button>
								<Text size="1" color="gray">
									{t(
										"amTags.fillNamesHelp",
										"仅填入空白姓名，保存前请核对名单和行归属。",
									)}
								</Text>
							</Flex>
						)}
						{drafts.length > 0 && (
							<Grid
								columns="minmax(5em, 1fr) minmax(8em, 2fr) minmax(8em,1fr) minmax(6em, 1fr) auto"
								gap="2"
								align="center"
								style={{ maxHeight: "45vh", overflow: "auto" }}
							>
								<Text size="1" weight="medium">
									ID
								</Text>
								<Text size="1" weight="medium">
									{t("amTags.name", "姓名")}
								</Text>
								<Text size="1" weight="medium">
									Apple Artist ID
								</Text>
								<Text size="1" weight="medium">
									{t("amTags.type", "类型")}
								</Text>
								<span />
								{drafts.map((agent, index) => (
									<AgentRow
										key={agent.key}
										agent={agent}
										index={index}
										change={(patch) => change(agent.key, patch)}
										remove={() =>
											setDrafts((rows) =>
												rows.filter((row) => row.key !== agent.key),
											)
										}
									/>
								))}
							</Grid>
						)}
						{!valid && (
							<Text size="2" color="red" role="alert">
								{t(
									"amTags.invalidIds",
									"ID 必须唯一，以字母或下划线开头，且不能包含空格或冒号。",
								)}
							</Text>
						)}
						<Flex gap="2" justify="between" wrap="wrap">
							<Button
								size="2"
								variant="soft"
								type="button"
								onClick={() => {
									let number = 1;
									while (ids.includes("v" + number)) number += 1;
									setDrafts((rows) => [
										...rows,
										{ key: nextKey, id: "v" + number, type: "person" },
									]);
									setNextKey(nextKey + 1);
								}}
							>
								{t("amTags.add", "新增演唱者")}
							</Button>
							<Flex gap="2">
								<Button
									type="button"
									variant="soft"
									color="gray"
									onClick={onDismiss}
								>
									{t("common.cancel", "取消")}
								</Button>
								<Button type="submit" disabled={!valid}>
									{t("common.apply", "应用")}
								</Button>
							</Flex>
						</Flex>
					</Flex>
				</form>
			</Dialog.Content>
		</Dialog.Root>
	);
}

function AgentRow({
	agent,
	index,
	change,
	remove,
}: {
	agent: AgentDraft;
	index: number;
	change: (patch: Partial<TTMLAgent>) => void;
	remove: () => void;
}) {
	const { t } = useTranslation();
	const row = String(index + 1);
	const types = {
		person: t("amTags.person", "个人"),
		group: t("amTags.group", "合唱"),
		other: t("amTags.other", "其他"),
	};
	return (
		<>
			<TextField.Root
				size="2"
				aria-label={"ID " + row}
				value={agent.id}
				onChange={(event) => change({ id: event.currentTarget.value })}
			/>
			<TextField.Root
				size="2"
				aria-label={t("amTags.name", "姓名") + " " + row}
				value={agent.name ?? ""}
				onChange={(event) => change({ name: event.currentTarget.value })}
			/>
			<TextField.Root
				aria-label={"Apple Artist ID " + row}
				value={agent.artistId ?? ""}
				onChange={(e) => change({ artistId: e.target.value })}
			/>
			<Select.Root
				value={agent.type || NONE}
				onValueChange={(value) =>
					change({ type: value === NONE ? undefined : value })
				}
				size="2"
			>
				<Select.Trigger aria-label={t("amTags.type", "类型") + " " + row} />
				<Select.Content>
					<Select.Item value={NONE}>{t("amTags.none", "无")}</Select.Item>
					{Object.entries(types).map(([value, label]) => (
						<Select.Item key={value} value={value}>
							{label}
						</Select.Item>
					))}
					{agent.type && !AGENT_TYPES.includes(agent.type) && (
						<Select.Item value={agent.type}>{agent.type}</Select.Item>
					)}
				</Select.Content>
			</Select.Root>
			<Button
				size="1"
				variant="soft"
				color="red"
				type="button"
				aria-label={t("amTags.remove", "删除") + " " + agent.id}
				onClick={remove}
			>
				{t("amTags.remove", "删除")}
			</Button>
		</>
	);
}

const selectedTokensAtom = atom((get) => {
	const ids = get(selectedWordsAtom);
	if (!ids.size) return [];
	return get(lyricLinesAtom).lyricLines.flatMap((l) =>
		l.words.filter((w) => ids.has(w.id)),
	);
});
export function KeepParentheses() {
	const { t } = useTranslation();
	const id = useId();
	const selected = useAtomValue(selectedRowsAtom);
	const edit = useSetImmerAtom(lyricLinesAtom);
	const count = selected.filter((l) =>
		l.apple?.attrs?.some(
			(a) => a.name === "itunes:parenthesis" && a.value === "keep",
		),
	).length;
	return (
		<>
			<Text size="1" wrap="nowrap">
				<label htmlFor={id}>{t("apple.keep", "保留括号")}</label>
			</Text>
			<Checkbox
				id={id}
				disabled={!selected.length}
				checked={
					count === 0
						? false
						: count === selected.length
							? true
							: "indeterminate"
				}
				onCheckedChange={(value) => {
					const ids = new Set(selected.map((l) => l.id));
					edit((d) => {
						for (const l of d.lyricLines) {
							if (!ids.has(l.id)) continue;
							l.apple ??= {};
							const attrs =
								l.apple.attrs?.filter((a) => a.name !== "itunes:parenthesis") ??
								[];
							if (value === true)
								attrs.push({
									name: "itunes:parenthesis",
									ns: AM,
									value: "keep",
								});
							l.apple.attrs = attrs;
						}
					});
				}}
			/>
		</>
	);
}
function AgentSelect({
	label,
	values,
	change,
}: {
	label: string;
	values: (string | undefined)[];
	change: (id: string) => void;
}) {
	const { t } = useTranslation();
	const agents = useAtomValue(agentsAtom);
	const ids = new Set(values.map((v) => v || NONE));
	return (
		<>
			<Text size="1" wrap="nowrap">
				{label}
			</Text>
			<Select.Root
				size="1"
				value={ids.size === 1 ? [...ids][0] : ""}
				disabled={!values.length || !agents.length}
				onValueChange={(v) => change(v === NONE ? "" : v)}
			>
				<Select.Trigger
					aria-label={label}
					placeholder={
						ids.size > 1
							? t("amTags.mixed", "多个值")
							: t("amTags.unassigned", "未分配")
					}
				/>
				<Select.Content>
					<Select.Item value={NONE}>{t("apple.inherit", "继承")}</Select.Item>
					{agents.map((a) => (
						<Select.Item key={a.id} value={a.id}>
							{a.name ? a.name + " · " + a.id : a.id}
						</Select.Item>
					))}
				</Select.Content>
			</Select.Root>
		</>
	);
}
function AmTagsContent() {
	const { t } = useTranslation();
	const selected = useAtomValue(selectedRowsAtom);
	const editLyric = useSetImmerAtom(lyricLinesAtom);
	const words = useAtomValue(selectedTokensAtom);
	const [manageOpen, setManageOpen] = useState(false);
	const [editingPart, setEditingPart] = useState<{
		lineId: string;
		value: string;
	}>();
	const first = selected.find((l) => !l.isBG);
	const part = first?.songPart || NONE;
	const partLabel = t("amTags.songPart", "Song Part");

	const manageLabel = t("amTags.manage", "管理演唱者");
	const savePart = (lineId: string, value?: string) =>
		editLyric((state) => {
			const line = state.lyricLines.find(
				(item) => item.id === lineId && !item.isBG,
			);
			if (line) line.songPart = value;
		});

	return (
		<RibbonSection label={t("amTags.title", "AM 标记")}>
			<Grid columns="auto 102px auto 102px" gapX="2" gapY="1" align="center">
				<Text
					size="1"
					title={t("amTags.partHint", "从选中的第一条主歌词行开始此段落")}
				>
					{partLabel}
				</Text>
				<Select.Root
					size="1"
					value={part}
					disabled={!first}
					onValueChange={(value) => {
						if (!first) return;
						if (value === CUSTOM)
							setEditingPart({ lineId: first.id, value: first.songPart ?? "" });
						else savePart(first.id, value === NONE ? undefined : value);
					}}
				>
					<Select.Trigger aria-label={partLabel} />
					<Select.Content>
						<Select.Item value={NONE}>{t("amTags.none", "无")}</Select.Item>
						{PARTS.map((item) => (
							<Select.Item key={item} value={item}>
								{item}
							</Select.Item>
						))}
						{part !== NONE && !PARTS.includes(part) && (
							<Select.Item value={part}>{part}</Select.Item>
						)}
						<Select.Item value={CUSTOM}>
							{t("amTags.customPart", "自定义段落…")}
						</Select.Item>
					</Select.Content>
				</Select.Root>
				<AgentSelect
					label={t("apple.sectionSinger", "段落演唱者")}
					values={first ? [first.apple?.sectionAgent] : []}
					change={(value) =>
						editLyric((d) => {
							const l = d.lyricLines.find((l) => l.id === first?.id);
							if (!l || (!value && !l.apple?.sectionAgent)) return;
							l.songPart ??= "";
							l.apple ??= {};
							l.apple.sectionAgent = value || undefined;
							refreshAgentDuetStates(d);
						})
					}
				/>
				<AgentSelect
					label={t("apple.lineSinger", "本行演唱者")}
					values={selected.map((l) => l.agent)}
					change={(value) => {
						const ids = new Set(selected.map((l) => l.id));
						editLyric((d) => {
							for (const l of d.lyricLines) if (ids.has(l.id)) l.agent = value;
							refreshAgentDuetStates(d);
						});
					}}
				/>
				<AgentSelect
					label={t("apple.wordSinger", "逐字演唱者")}
					values={words.map((w) => w.agent)}
					change={(value) => {
						const ids = new Set(words.map((w) => w.id));
						editLyric((d) => {
							for (const line of d.lyricLines)
								for (const w of line.words)
									if (ids.has(w.id)) w.agent = value || undefined;
						});
					}}
				/>
				<Grid gridColumn="1 / -1">
					<Button size="1" variant="soft" onClick={() => setManageOpen(true)}>
						{manageLabel}
					</Button>
				</Grid>
			</Grid>
			{manageOpen && <ArtistManager onDismiss={() => setManageOpen(false)} />}
			{editingPart && (
				<Dialog.Root
					open
					onOpenChange={(open) => !open && setEditingPart(undefined)}
				>
					<Dialog.Content maxWidth="400px">
						<Dialog.Title>{t("amTags.customPart", "自定义段落…")}</Dialog.Title>
						<Dialog.Description size="2">
							{t("amTags.partHint", "从选中的第一条主歌词行开始此段落")}
						</Dialog.Description>
						<form
							onSubmit={(event) => {
								event.preventDefault();
								if (!editingPart.value.trim()) return;
								savePart(editingPart.lineId, editingPart.value.trim());
								setEditingPart(undefined);
							}}
						>
							<Flex direction="column" gap="3" mt="3">
								<TextField.Root
									autoFocus
									aria-label={partLabel}
									value={editingPart.value}
									onChange={(event) =>
										setEditingPart({
											...editingPart,
											value: event.currentTarget.value,
										})
									}
								/>
								<Flex justify="end" gap="2">
									<Button
										type="button"
										variant="soft"
										color="gray"
										onClick={() => setEditingPart(undefined)}
									>
										{t("common.cancel", "取消")}
									</Button>
									<Button type="submit" disabled={!editingPart.value.trim()}>
										{t("common.apply", "应用")}
									</Button>
								</Flex>
							</Flex>
						</form>
					</Dialog.Content>
				</Dialog.Root>
			)}
		</RibbonSection>
	);
}

export function AmTagsRibbon() {
	const projectId = useAtomValue(projectIdAtom);
	return <AmTagsContent key={projectId} />;
}
