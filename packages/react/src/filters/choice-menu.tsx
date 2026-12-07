import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useHostComponents } from "../context";
import { Popover } from "./popover";

/** One thing to choose: its id, and the words it shows and is typed to by. */
export type ChoiceItem<T extends string> = { id: T; label: string };

const itemsOf = (menu: HTMLElement) => [
	...menu.querySelectorAll<HTMLElement>("[role=menuitemradio]"),
];

/** The item a typed letter goes to: the next one after the focused that starts with it. */
function typedTo(items: readonly HTMLElement[], at: number, key: string): number | undefined {
	if (key.length !== 1 || key === " ") return undefined;
	const letter = key.toLocaleLowerCase();
	const after = [...items.keys()].map((i) => (at + 1 + i) % items.length);
	return after.find(
		(i) => items[i]?.textContent.trim().toLocaleLowerCase().startsWith(letter) === true,
	);
}

/** Arrow keys, Home and End move between a menu's items, as the ARIA menu pattern asks; a letter goes to the next item that starts with it. */
function moveInMenu(e: KeyboardEvent<HTMLDivElement>) {
	const items = itemsOf(e.currentTarget);
	const at = items.findIndex((i) => i === document.activeElement);
	const last = items.length - 1;
	const to: Record<string, number> = {
		ArrowDown: at >= last ? 0 : at + 1,
		ArrowUp: at <= 0 ? last : at - 1,
		Home: 0,
		End: last,
	};
	const next =
		to[e.key] ?? (e.metaKey || e.ctrlKey || e.altKey ? undefined : typedTo(items, at, e.key));
	if (next === undefined) return;
	e.preventDefault();
	items[next]?.focus();
}

/**
 * One choice among a few, as a menu: the one chosen is ticked and takes focus first. The one
 * menu of the kit, behind a filter's operator and every `ChoiceMenu`.
 */
export function RadioMenu<T extends string>(props: {
	label: string;
	items: readonly ChoiceItem<T>[];
	chosen: T | undefined;
	onPick: (id: T) => void;
	/** Tab leaves a menu, as it leaves a select: the owner closes it and takes focus back. */
	onLeave?: () => void;
}) {
	const none = !props.items.some((item) => item.id === props.chosen);
	const menu = useRef<HTMLDivElement>(null);
	// The menu owns its first focus, so it holds in a host's popover as in the kit's.
	useEffect(() => {
		const box = menu.current;
		if (box === null || box.contains(document.activeElement)) return;
		box.querySelector<HTMLElement>("[tabindex='0']")?.focus({ preventScroll: true });
	}, []);
	return (
		<div
			ref={menu}
			role="menu"
			aria-label={props.label}
			className="dd-fb-menu"
			onKeyDown={(e) => {
				if (e.key !== "Tab" || props.onLeave === undefined) {
					moveInMenu(e);
					return;
				}
				e.preventDefault();
				props.onLeave();
			}}
		>
			{props.items.map((item, i) => {
				const checked = item.id === props.chosen;
				return (
					<button
						key={item.id}
						type="button"
						role="menuitemradio"
						aria-checked={checked}
						tabIndex={checked || (none && i === 0) ? 0 : -1}
						className="dd-fb-preset"
						data-value={item.id}
						onClick={() => {
							props.onPick(item.id);
						}}
					>
						<span className="dd-choice-text">{item.label}</span>
					</button>
				);
			})}
		</div>
	);
}

type ChoiceMenuProps<T extends string> = {
	/** What is chosen here, as a screen reader hears it: "Compare with". */
	label: string;
	items: readonly ChoiceItem<T>[];
	chosen: T | undefined;
	onPick: (id: T) => void;
	/** The button's class; `dd-control` draws it as a field. */
	className?: string;
	/** For a `<label for>` beside it; the button keeps `label` as its own name too, so it is named either way. */
	id?: string;
	describedBy?: string;
};

const OPENS = new Set(["ArrowDown", "ArrowUp"]);

/**
 * The value on the page is the control: a button that reads the one chosen and opens the kit's
 * own menu of the rest. It stands where a native select stood, so it looks and moves the same on
 * every platform, takes the host's theme, and is one pattern with the filter bar's menus.
 */
export function KitChoiceMenu<T extends string>(props: ChoiceMenuProps<T>) {
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const chosen = props.items.find((item) => item.id === props.chosen);
	// The button is named for what it chooses and described by the one chosen, as a select is.
	const value = useId();
	// With nothing chosen the button reads its own name, so only the caller's words describe it.
	const described = [chosen === undefined ? undefined : value, props.describedBy]
		.filter(Boolean)
		.join(" ");
	return (
		<>
			<button
				ref={button}
				type="button"
				id={props.id}
				className={props.className ?? "dd-control"}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={props.label}
				aria-describedby={described === "" ? undefined : described}
				data-value={props.chosen}
				onClick={() => {
					setOpen(!open);
				}}
				onKeyDown={(e) => {
					if (!OPENS.has(e.key)) return;
					e.preventDefault();
					setOpen(true);
				}}
			>
				<span id={value} className="dd-choice-value">
					{chosen?.label ?? props.label}
				</span>
			</button>
			<Popover
				anchor={button}
				open={open}
				onClose={() => {
					setOpen(false);
				}}
				label={props.label}
				role="none"
				className="dd-choice-pop"
			>
				<RadioMenu
					label={props.label}
					items={props.items}
					chosen={props.chosen}
					onLeave={() => {
						setOpen(false);
					}}
					onPick={(id) => {
						setOpen(false);
						if (id !== props.chosen) props.onPick(id);
					}}
				/>
			</Popover>
		</>
	);
}

/**
 * One value from a few: the host's `Select` where it gives one, else the kit's own menu. The
 * host's is handed plain string ids, and its pick is read back to this menu's own ids.
 */
export function ChoiceMenu<T extends string>(props: ChoiceMenuProps<T>) {
	const Host = useHostComponents().Select;
	if (Host === undefined) return <KitChoiceMenu {...props} />;
	return (
		<Host
			{...props}
			onPick={(id) => {
				const item = props.items.find((entry) => entry.id === id);
				if (item !== undefined && item.id !== props.chosen) props.onPick(item.id);
			}}
		/>
	);
}
