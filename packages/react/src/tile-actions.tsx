import type { Widget } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import { useDashboards } from "./context";
import { Popover } from "./filters/popover";
import { MenuItem, moveInMenu } from "./menu-items";

/**
 * What a reader can do with a framed tile, one owner for every place it is offered: the tile's
 * own buttons, the one menu a narrow tile folds them into, and a host's `TileActionsMenu`.
 */
export type TileAction = {
	/** Opens the rows behind the tile, saves its answer as a file, or opens it in Explore. */
	id: "rows" | "csv" | "explore";
	/** The word on it: "Rows". */
	label: string;
	/** Its whole name, for a screen reader: "Rows behind Revenue". */
	name: string;
	/** Offered but not ready: the tile is reading its next answer. */
	disabled: boolean;
	run: () => void;
};

const BUTTON: Record<TileAction["id"], string> = {
	rows: "dd-tile-open-rows",
	csv: "dd-tile-csv",
	explore: "dd-tile-explore",
};

/** The one button a narrow tile has for its actions, and their menu. */
function More({ widget, actions }: { widget: Widget; actions: readonly TileAction[] }) {
	const { messages } = useDashboards();
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLButtonElement>(null);
	const label = messages.tileOptions(widget.title);
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className="dd-tile-rows dd-tile-more"
				data-roving=""
				tabIndex={-1}
				aria-label={label}
				aria-haspopup="menu"
				aria-expanded={open}
				onClick={(event) => {
					// Focused as it opens (Safari does not focus a pressed button), so Escape comes back to it.
					event.currentTarget.focus({ preventScroll: true });
					setOpen(!open);
				}}
				onKeyDown={(event) => {
					if (event.key !== "ArrowDown") return;
					event.preventDefault();
					setOpen(true);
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
				label={label}
				role="none"
				align="end"
				className="dd-tab-menu-pop dd-tile-menu-pop"
			>
				<div
					role="menu"
					aria-label={label}
					className="dd-fb-menu"
					onKeyDown={(event) => {
						moveInMenu(event, () => {
							anchor.current?.focus({ preventScroll: true });
							setOpen(false);
						});
					}}
				>
					{actions.map((action) => (
						<MenuItem
							key={action.id}
							label={action.label}
							off={action.disabled}
							onPick={() => {
								setOpen(false);
								action.run();
							}}
						/>
					))}
				</div>
			</Popover>
		</>
	);
}

/**
 * A tile's actions as its buttons, each one of the tile's roving stops. Two or more have a menu
 * beside them, which takes their place where the tile is narrow; one alone stays. Where a host
 * draws a menu that lists them (`hosted`, its `TileActionsMenu`), that one takes their place.
 */
export function TileActions(props: {
	widget: Widget;
	actions: readonly TileAction[];
	hosted: boolean;
}) {
	const { widget, actions } = props;
	const folds = props.hosted || actions.length > 1;
	return (
		<>
			{actions.map((action) => (
				<button
					key={action.id}
					type="button"
					className={`dd-tile-rows ${BUTTON[action.id]}`}
					data-roving=""
					tabIndex={-1}
					aria-label={action.name}
					disabled={action.disabled}
					{...(folds ? { "data-folds": "" } : {})}
					onClick={action.run}
				>
					{action.label}
				</button>
			))}
			{folds && !props.hosted ? <More widget={widget} actions={actions} /> : null}
		</>
	);
}
