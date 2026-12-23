import {
	arrangeCommands,
	closeGaps,
	flowed,
	inColumns,
	type LayoutItem,
	type Tab,
} from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import { useDashboards } from "./context";
import type { DraftEditor } from "./draft";
import { Popover } from "./filters/popover";
import { MenuItem, moveInMenu } from "./menu-items";
import { madeTab } from "./steps-context";

/** What the edit bar's menu opens elsewhere on the page. */
export type BoardMenuOpens = {
	onSteps?: (() => void) | undefined;
	onFilters?: (() => void) | undefined;
	onPreview?: (() => void) | undefined;
};

/** What can be done to the whole dashboard while editing, behind one button in the edit bar. */
export function BoardMenu(props: BoardMenuOpens & { edit: DraftEditor; tab: Tab | undefined }) {
	const { messages, client } = useDashboards();
	const { edit, tab } = props;
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLButtonElement>(null);
	const item = (label: string, run: (() => void) | undefined, off = false) =>
		run === undefined ? null : (
			<MenuItem
				label={label}
				off={off}
				onPick={() => {
					setOpen(false);
					run();
				}}
			/>
		);
	const arrange = (label: string, by: (layout: readonly LayoutItem[]) => LayoutItem[]) => {
		const now = tab === undefined ? undefined : madeTab(edit, tab);
		const commands = now === undefined ? [] : arrangeCommands(now, by(now.layout));
		return item(label, () => void edit.apply(commands), commands.length === 0);
	};
	const steps = client.draftSteps === undefined ? undefined : props.onSteps;
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className="dd-button dd-quiet"
				aria-label={messages.dashboardOptions}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={(event) => {
					event.currentTarget.focus({ preventScroll: true });
					setOpen(!open);
				}}
			>
				<span aria-hidden>⋯</span>
			</button>
			<Popover
				anchor={anchor}
				open={open}
				onClose={() => {
					setOpen(false);
				}}
				label={messages.dashboardOptions}
				role="none"
				className="dd-tab-menu-pop"
			>
				<div
					role="menu"
					aria-label={messages.dashboardOptions}
					className="dd-fb-menu"
					onKeyDown={(event) => {
						moveInMenu(event, () => {
							anchor.current?.focus({ preventScroll: true });
							setOpen(false);
						});
					}}
				>
					{item(messages.steps, steps, (edit.draft?.steps ?? 0) === 0)}
					{item(messages.dashboardFilters, props.onFilters)}
					{item(messages.previewDraft, props.onPreview)}
					{arrange(messages.arrangeRows, flowed)}
					{arrange(messages.arrangeColumns(2), (layout) => inColumns(layout, 2))}
					{arrange(messages.arrangeColumns(3), (layout) => inColumns(layout, 3))}
					{arrange(messages.closeGaps, (layout) => closeGaps(layout).layout)}
				</div>
			</Popover>
		</>
	);
}
