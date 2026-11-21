import type { Tab } from "@derive-to/dashboards-core";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { useDashboards } from "../context";
import { Popover } from "../filters/popover";

/** Arrow keys, Home and End move between the menu's items, as the ARIA menu pattern asks. */
function moveInMenu(event: KeyboardEvent<HTMLDivElement>) {
	const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
	const at = items.findIndex((item) => item === document.activeElement);
	const last = items.length - 1;
	const to: Record<string, number> = {
		ArrowDown: at >= last ? 0 : at + 1,
		ArrowUp: at <= 0 ? last : at - 1,
		Home: 0,
		End: last,
	};
	const next = to[event.key];
	if (next === undefined) return;
	event.preventDefault();
	items[next]?.focus();
}

/** One item of the menu. Off, it is still reached and read, and does nothing. */
function Item(props: { label: string; off: boolean; onPick: () => void }) {
	return (
		<button
			type="button"
			role="menuitem"
			tabIndex={-1}
			className="dd-fb-preset dd-tab-item"
			aria-disabled={props.off}
			onClick={() => {
				if (!props.off) props.onPick();
			}}
		>
			{props.label}
		</button>
	);
}

/**
 * Remove tab: the first press asks, in the item itself, naming what goes with the tab; the
 * second removes it. Leaving the item takes the question back. Off for the only tab, saying why.
 */
function RemoveItem(props: { tab: Tab; only: boolean; busy: boolean; onRemove: () => void }) {
	const { messages } = useDashboards();
	const [asking, setAsking] = useState(false);
	const why = useId();
	const off = props.only || props.busy;
	return (
		<>
			<button
				type="button"
				role="menuitem"
				tabIndex={-1}
				className="dd-fb-preset dd-tab-item"
				data-asking={asking}
				aria-disabled={off}
				aria-describedby={props.only ? why : undefined}
				onClick={() => {
					if (off) return;
					if (asking) props.onRemove();
					setAsking(!asking);
				}}
				onBlur={() => {
					setAsking(false);
				}}
			>
				{asking
					? messages.removeTabAsk(props.tab.title, props.tab.layout.length)
					: messages.removeTab}
			</button>
			{props.only ? (
				<span id={why} hidden>
					{messages.lastTab}
				</span>
			) : null}
		</>
	);
}

/** What the menu can do to its tab; a move is undefined where the tab is at that end. */
export type TabActions = {
	rename: () => void;
	left: (() => void) | undefined;
	right: (() => void) | undefined;
	/** Undefined for the only tab. */
	remove: (() => void) | undefined;
};

/** The button beside a tab's name, and the menu it opens: Rename, Move left and right, Remove. */
export function TabMenu(props: { tab: Tab; busy: boolean; actions: TabActions }) {
	const { messages } = useDashboards();
	const { tab, busy, actions } = props;
	const [open, setOpen] = useState(false);
	const anchor = useRef<HTMLButtonElement>(null);
	// Each step closes the menu first, so focus can go where the step leaves it.
	const pick = (step: (() => void) | undefined) => () => {
		setOpen(false);
		step?.();
	};
	const label = messages.tabOptions(tab.title);
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className="dd-tab-menu"
				aria-label={label}
				aria-haspopup="menu"
				aria-expanded={open}
				// It opens while a request runs too: its items say they are off until it is done.
				onClick={(event) => {
					// Focused as it opens (Safari does not focus a pressed button), so Escape gives
					// focus back to it.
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
				label={label}
				role="none"
				className="dd-tab-menu-pop"
			>
				<div role="menu" aria-label={label} className="dd-fb-menu" onKeyDown={moveInMenu}>
					<Item label={messages.renameTab} off={busy} onPick={pick(actions.rename)} />
					<Item
						label={messages.moveTabLeft}
						off={busy || actions.left === undefined}
						onPick={pick(actions.left)}
					/>
					<Item
						label={messages.moveTabRight}
						off={busy || actions.right === undefined}
						onPick={pick(actions.right)}
					/>
					<RemoveItem
						tab={tab}
						only={actions.remove === undefined}
						busy={busy}
						onRemove={pick(actions.remove)}
					/>
				</div>
			</Popover>
		</>
	);
}
