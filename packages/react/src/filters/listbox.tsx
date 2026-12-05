import { type KeyboardEvent, type ReactNode, useId, useState } from "react";
import { Input } from "../primitives";

/** One row of a listbox: what it shows, whether it is chosen, and what picking it does. */
export type Option = {
	id: string;
	content: ReactNode;
	/** For a multi-select list: whether the value is chosen (`aria-selected`). */
	selected?: boolean;
	/** A heading this row sits under; rows of one group come together. */
	group?: string;
	onPick: () => void;
};

/** Where each key moves the active row, given the row now and how many there are. */
const MOVES: Readonly<Record<string, (at: number, last: number) => number>> = {
	ArrowDown: (at, last) => Math.min(at + 1, last),
	ArrowUp: (at) => Math.max(at - 1, 0),
};

/**
 * The row the keyboard is on, apart from the chosen ones (as ARIA's listbox pattern asks). A new
 * search starts at the first row, set while rendering, so no frame shows a stale row.
 */
function useActive(query: string, count: number) {
	const [active, setActive] = useState(0);
	const [searched, setSearched] = useState(query);
	if (searched !== query) {
		setSearched(query);
		setActive(0);
	}
	return [Math.min(active, count - 1), setActive] as const;
}

function Row({
	id,
	option,
	active,
	multiselect,
	onHover,
}: {
	id: string;
	option: Option;
	active: boolean;
	multiselect: boolean;
	onHover: () => void;
}) {
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the search box above drives the keyboard (aria-activedescendant)
		<div
			id={id}
			role="option"
			aria-selected={option.selected ?? (multiselect ? false : active)}
			data-active={active || undefined}
			tabIndex={-1}
			className="dd-fb-option"
			onMouseMove={() => {
				if (!active) onHover();
			}}
			onMouseDown={(e) => {
				e.preventDefault();
			}}
			ref={(el) => {
				// The keyboard's row stays in view as it moves through a long list.
				if (active) el?.scrollIntoView?.({ block: "nearest" });
			}}
			onClick={option.onPick}
		>
			{option.selected === undefined ? null : (
				<span
					className="dd-fb-check"
					data-single={!multiselect || undefined}
					data-on={option.selected || undefined}
					aria-hidden
				/>
			)}
			{option.content}
		</div>
	);
}

function Rows({
	id,
	options,
	at,
	multiselect,
	setActive,
}: {
	id: string;
	options: readonly Option[];
	at: number;
	multiselect: boolean;
	setActive: (i: number) => void;
}) {
	return options.map((o, i) => (
		<div key={o.id} role="presentation">
			{o.group !== undefined && o.group !== options[i - 1]?.group ? (
				<div className="dd-fb-group" aria-hidden>
					{o.group}
				</div>
			) : null}
			<Row
				id={`${id}-r${String(i)}`}
				option={o}
				active={i === at}
				multiselect={multiselect}
				onHover={() => {
					setActive(i);
				}}
			/>
		</div>
	));
}

export type ComboboxProps = {
	label: string;
	placeholder: string;
	query: string;
	onQuery: (q: string) => void;
	options: readonly Option[];
	multiselect?: boolean;
	empty: ReactNode;
	busy?: boolean;
	onBack?: () => void;
	before?: ReactNode;
};

/**
 * A search box over a list, the one keyboard pattern of the bar: type to search, arrows to
 * move, Enter to pick, Backspace on an empty box to go back.
 */
/** The search box's keys: arrows move; Enter picks; Backspace on an empty box goes back. */
function keysFor(p: ComboboxProps, at: number, setActive: (i: number) => void) {
	return (e: KeyboardEvent<HTMLInputElement>) => {
		// Typing in a language that composes characters: Enter and the arrows belong to the IME.
		if (e.nativeEvent.isComposing) return;
		const move = MOVES[e.key];
		if (move !== undefined && p.options.length > 0) {
			e.preventDefault();
			setActive(move(at, p.options.length - 1));
		} else if (e.key === "Enter") {
			e.preventDefault();
			p.options[at]?.onPick();
		} else if (e.key === "Backspace" && p.query === "" && p.onBack !== undefined) {
			e.preventDefault();
			p.onBack();
		}
	};
}

export function Combobox(props: ComboboxProps) {
	const { label, query, options, multiselect = false, busy = false } = props;
	const id = useId();
	const [at, setActive] = useActive(query, options.length);
	return (
		<div className="dd-fb-combobox">
			{props.before}
			<Input
				className="dd-fb-search"
				role="combobox"
				aria-expanded
				aria-controls={`${id}-list`}
				aria-activedescendant={options[at] === undefined ? undefined : `${id}-r${String(at)}`}
				aria-autocomplete="list"
				aria-label={label}
				placeholder={props.placeholder}
				value={query}
				onChange={(e) => {
					props.onQuery(e.target.value);
				}}
				onKeyDown={keysFor(props, at, setActive)}
			/>
			<div
				id={`${id}-list`}
				role="listbox"
				aria-label={label}
				aria-multiselectable={multiselect || undefined}
				aria-busy={busy || undefined}
				className="dd-fb-list"
			>
				{options.length === 0 ? (
					<div className="dd-fb-empty">{props.empty}</div>
				) : (
					<Rows id={id} options={options} at={at} multiselect={multiselect} setActive={setActive} />
				)}
			</div>
		</div>
	);
}
