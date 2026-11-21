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

/** Where Remove stands: asking or not, and the id of the question it is described by. */
type Ask = { on: boolean; set: (on: boolean) => void; id: string };

/**
 * Remove tab: the first press asks, the second removes. The question is said beside the item
 * (see `Question`) and describes it, and while it asks the item reads as the answer ("Yes,
 * remove"), so the same words are never pressed twice to mean two things. Leaving the item
 * takes the question back. Off for the only tab, saying why.
 */
function RemoveItem(props: { ask: Ask; only: boolean; busy: boolean; onRemove: () => void }) {
	const { messages } = useDashboards();
	const { ask } = props;
	const why = useId();
	const off = props.only || props.busy;
	const describedBy = props.only ? why : ask.on ? ask.id : undefined;
	return (
		<>
			<button
				type="button"
				role="menuitem"
				tabIndex={-1}
				className="dd-fb-preset dd-tab-item"
				data-asking={ask.on}
				aria-disabled={off}
				aria-describedby={describedBy}
				onClick={() => {
					if (off) return;
					if (ask.on) props.onRemove();
					ask.set(!ask.on);
				}}
				onBlur={() => {
					ask.set(false);
				}}
			>
				{ask.on ? messages.removeTabYes : messages.removeTab}
			</button>
			{props.only ? (
				<span id={why} hidden>
					{messages.lastTab}
				</span>
			) : null}
		</>
	);
}

/**
 * The question Remove asks, naming the tab and how many tiles go with it. It is an alert, so a
 * screen reader says it once as it appears while focus stays on the item; it sits after the
 * menu, not in it, since a menu may hold only its items.
 */
function Question({ tab, id }: { tab: Tab; id: string }) {
	const { messages } = useDashboards();
	return (
		<p id={id} role="alert" className="dd-tab-ask">
			{messages.removeTabAsk(tab.title, tab.layout.length)}
		</p>
	);
}

/** The open menu's items, and Remove's question while it asks. Drawn afresh each time it opens. */
function MenuBody(props: {
	tab: Tab;
	busy: boolean;
	label: string;
	pick: (step: (() => void) | undefined) => () => void;
	actions: TabActions;
}) {
	const { messages } = useDashboards();
	const { tab, busy, pick, actions } = props;
	const [asking, setAsking] = useState(false);
	const ask: Ask = { on: asking, set: setAsking, id: useId() };
	return (
		<>
			<div role="menu" aria-label={props.label} className="dd-fb-menu" onKeyDown={moveInMenu}>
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
					ask={ask}
					only={actions.remove === undefined}
					busy={busy}
					onRemove={pick(actions.remove)}
				/>
			</div>
			{asking ? <Question tab={tab} id={ask.id} /> : null}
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

/**
 * The button beside a tab's name, and the menu it opens: Rename, Move left and right, Remove.
 * `stop` puts the button in the Tab order, which the strip does for the selected tab's only.
 */
export function TabMenu(props: { tab: Tab; busy: boolean; stop: boolean; actions: TabActions }) {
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
				tabIndex={props.stop ? 0 : -1}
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
				<MenuBody tab={tab} busy={busy} label={label} pick={pick} actions={actions} />
			</Popover>
		</>
	);
}
