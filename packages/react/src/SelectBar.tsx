import type { Doc, Tab } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import { useDashboards } from "./context";
import { Popover } from "./filters/popover";
import { MenuItem, moveInMenu } from "./menu-items";
import type { Selection, TileSteps } from "./steps-context";
import { otherTabs, stepOf, type TileStep } from "./tile-steps";

/** The other tabs, to move what is picked to. */
function ToTab(props: { doc: Doc; tab: Tab; off: boolean; onPick: (to: string) => void }) {
	const { messages } = useDashboards();
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLButtonElement>(null);
	const others = otherTabs(props.doc, props.tab);
	if (others.length === 0) return null;
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className="dd-button dd-quiet"
				aria-haspopup="menu"
				aria-expanded={open}
				disabled={props.off}
				onClick={() => {
					setOpen(!open);
				}}
			>
				{messages.moveTo}
			</button>
			<Popover
				anchor={anchor}
				open={open}
				onClose={() => {
					setOpen(false);
				}}
				label={messages.moveTo}
				role="none"
				className="dd-tab-menu-pop"
			>
				<div
					role="menu"
					aria-label={messages.moveTo}
					className="dd-fb-menu"
					onKeyDown={(event) => {
						moveInMenu(event, () => {
							anchor.current?.focus({ preventScroll: true });
							setOpen(false);
						});
					}}
				>
					{others.map(({ id, title }) => (
						<MenuItem
							key={id}
							label={title}
							off={false}
							onPick={() => {
								setOpen(false);
								props.onPick(id);
							}}
						/>
					))}
				</div>
			</Popover>
		</>
	);
}

/** What can be done to the tiles picked together, each as one step. */
export function SelectBar(props: {
	doc: Doc;
	tab: Tab;
	selection: Selection;
	steps: TileSteps;
	busy: boolean;
}) {
	const { messages } = useDashboards();
	const { doc, tab, selection, steps, busy } = props;
	const { ids } = selection;
	const run = (step: TileStep) => {
		steps.send(stepOf(doc, tab, ids, step));
	};
	const act = (label: string, step: TileStep) => (
		<button
			type="button"
			className="dd-button dd-quiet"
			disabled={busy}
			onClick={() => {
				run(step);
			}}
		>
			{label}
		</button>
	);
	return (
		<div className="dd-select-bar" role="toolbar" aria-label={messages.selected(ids.length)}>
			<span role="status">{messages.selected(ids.length)}</span>
			{act(messages.moveRowUp, { do: "row", by: -1 })}
			{act(messages.moveRowDown, { do: "row", by: 1 })}
			<ToTab
				doc={doc}
				tab={tab}
				off={busy}
				onPick={(to) => {
					run({ do: "tab", to });
				}}
			/>
			{act(messages.duplicate, { do: "duplicate" })}
			{act(messages.remove, { do: "remove" })}
			<button
				type="button"
				className="dd-button dd-quiet"
				aria-label={messages.deselectAll}
				onClick={selection.clear}
			>
				×
			</button>
		</div>
	);
}
