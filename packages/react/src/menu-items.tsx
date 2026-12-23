import type { KeyboardEvent } from "react";

// What every menu of steps shares (a tab's, a tile's): its items, and the keys between them.

/**
 * Arrow keys, Home and End move between the menu's items, as the ARIA menu pattern asks. Tab
 * leaves the menu: `leave` closes it and puts focus on what opened it, which Tab moves on from.
 */
export function moveInMenu(event: KeyboardEvent<HTMLDivElement>, leave: () => void) {
	if (event.key === "Tab") {
		leave();
		return;
	}
	const items = [
		...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem], [role=menuitemradio]"),
	];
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

/** One item of a menu. Off, it is still reached and read, and does nothing. */
export function MenuItem(props: { label: string; off: boolean; onPick: () => void }) {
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
