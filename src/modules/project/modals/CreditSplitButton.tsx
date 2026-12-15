import { Button, Flex, Popover, Text, TextArea } from "@radix-ui/themes";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { creditLines, splitCreditNames } from "../logic/credit-names";

export function CreditSplitButton({
	value,
	onSplit,
}: {
	value: string;
	onSplit: (values: string[]) => void;
}) {
	const { t } = useTranslation();
	const id = useId();
	const draftId = `${id}-draft`;
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState("");
	const suggested = splitCreditNames(value);
	if (suggested.length < 2) return null;
	const values = creditLines(draft);
	return (
		<Popover.Root
			open={open}
			onOpenChange={(nextOpen) => {
				if (nextOpen) setDraft(suggested.join("\n"));
				setOpen(nextOpen);
			}}
		>
			<Popover.Trigger>
				<Button type="button" size="1" color="gray" variant="soft">
					{t("metadataDialog.splitCredits", "拆分名单")}
				</Button>
			</Popover.Trigger>
			<Popover.Content
				width="min(25rem, calc(100vw - 2rem))"
				aria-labelledby={id}
			>
				<Flex direction="column" gap="3">
					<Text as="label" id={id} htmlFor={draftId} size="2">
						{t(
							"metadataDialog.splitCreditsHint",
							"请核对名单，每行保留一个名字。乐队名或姓名里的标点可以保留。",
						)}
					</Text>
					<TextArea
						id={draftId}
						rows={Math.min(8, Math.max(3, suggested.length))}
						value={draft}
						onChange={(event) => setDraft(event.currentTarget.value)}
					/>
					<Flex justify="end" gap="2">
						<Popover.Close>
							<Button type="button" variant="soft" color="gray">
								{t("metadataDialog.cancelCreditSplit", "取消")}
							</Button>
						</Popover.Close>
						<Button
							type="button"
							disabled={values.length < 2}
							onClick={() => {
								onSplit(values);
								setOpen(false);
							}}
						>
							{t("metadataDialog.applyCreditSplit", "应用拆分")}
						</Button>
					</Flex>
				</Flex>
			</Popover.Content>
		</Popover.Root>
	);
}
