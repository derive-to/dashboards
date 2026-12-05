import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useDashboards } from "../context";
import { Input } from "../primitives";

export type PickerOption = {
	id: string;
	label: string;
	group: string;
	/** Other names a search finds it by, never shown (the model's `aliases`). */
	aliases?: readonly string[];
	hint?: string;
	/** A row's star: whether it is on, and what a press on it does; none where it cannot change. */
	star?: { on: boolean; toggle: (() => void) | undefined };
	/**
	 * The options this one row stands for (each statistic of one quantity). The row picks its own
	 * id; a search that names one of them ("median") shows that one and picks it.
	 */
	variants?: readonly PickerVariant[];
};

/** One of the options a row stands for: its id, and the names it shows and is searched by. */
export type PickerVariant = Pick<PickerOption, "id" | "label" | "aliases">;

type Props = {
	options: readonly PickerOption[];
	placeholder: string;
	onPick: (id: string) => void;
	/** Open with the search focused, as when the person just asked to add. */
	autoFocus?: boolean;
	onClose?: () => void;
};

/** How closely a name matches what was typed: the whole name, its start, or anywhere. */
function closeness(name: string, typed: string): number {
	const text = name.toLowerCase();
	if (text === typed) return 0;
	return text.startsWith(typed) ? 1 : 2;
}

/** An option's names: its label, then any alias it is also searched by. */
const namesOf = (o: PickerVariant): readonly string[] => [o.label, ...(o.aliases ?? [])];

/** Whether every word typed is in the group with the option's label, or with one of its aliases. */
const holdsEvery = (group: string, o: PickerVariant, words: readonly string[]) =>
	namesOf(o).some((name) => {
		const text = `${group} ${name}`.toLowerCase();
		return words.every((w) => text.includes(w));
	});

/**
 * The row as the search shows it: itself where every word typed is in its own names, else the
 * first of its variants that holds them all ("median first response" shows the median). None
 * where neither matches.
 */
function shown(o: PickerOption, words: readonly string[]): PickerOption | undefined {
	if (holdsEvery(o.group, o, words)) return o;
	const variant = o.variants?.find((v) => holdsEvery(o.group, v, words));
	if (variant === undefined) return undefined;
	const { variants: _all, aliases: _own, ...row } = o;
	return { ...row, ...variant };
}

/**
 * The options whose group and label (or an alias) hold every word typed, in their groups'
 * order, and in each group a name typed in full first, then names that start with it.
 */
function matching(options: readonly PickerOption[], search: string): PickerOption[] {
	const typed = search.trim().toLowerCase();
	const words = typed.split(/\s+/u).filter(Boolean);
	const found = options.flatMap((o) => shown(o, words) ?? []);
	if (typed === "") return found;
	// Ranked inside each group, and the groups by their best match, so a name that starts with
	// the text leads whatever group it is in; ties keep the model's order.
	const groups = [...new Set(found.map((o) => o.group))].map((group, g) => {
		const ranked = found
			.filter((o) => o.group === group)
			.map((o, i) => ({ o, i, rank: Math.min(...namesOf(o).map((n) => closeness(n, typed))) }))
			.toSorted((a, b) => a.rank - b.rank || a.i - b.i);
		return { g, ranked, best: ranked[0]?.rank ?? Number.POSITIVE_INFINITY };
	});
	return groups
		.toSorted((a, b) => a.best - b.best || a.g - b.g)
		.flatMap(({ ranked }) => ranked.map(({ o }) => o));
}

/** A label with the typed text in bold, so the match is easy to see. */
function Marked({ label, search }: { label: string; search: string }) {
	const at = search === "" ? -1 : label.toLowerCase().indexOf(search.toLowerCase());
	if (at === -1) return <>{label}</>;
	return (
		<>
			{label.slice(0, at)}
			<b>{label.slice(at, at + search.length)}</b>
			{label.slice(at + search.length)}
		</>
	);
}

type ListProps = {
	id: string;
	found: readonly PickerOption[];
	search: string;
	active: number;
	onHover: (i: number) => void;
	onPick: (option: PickerOption) => void;
};

/** The matching options under their group headings. */
function OptionList({ id, found, search, active, onHover, onPick }: ListProps) {
	return (
		<div className="dd-picker-list" id={id} role="listbox">
			{found.map((option, i) => (
				<div key={option.id}>
					{found[i - 1]?.group === option.group ? null : (
						<div className="dd-picker-group">{option.group}</div>
					)}
					{/* The star sits beside its option, never inside it: an option holds no control. */}
					<div className="dd-picker-row">
						<div
							id={`${id}-${i}`}
							role="option"
							tabIndex={-1}
							aria-selected={i === active}
							className="dd-picker-option"
							onMouseEnter={() => {
								onHover(i);
							}}
							onMouseDown={(event) => {
								event.preventDefault();
								onPick(option);
							}}
						>
							<span>
								<Marked label={option.label} search={search} />
							</span>
							{option.hint === undefined ? null : <i>{option.hint}</i>}
						</div>
						{option.star === undefined ? null : <Star label={option.label} star={option.star} />}
					</div>
				</div>
			))}
		</div>
	);
}

/** A row's star: filled while starred; a press toggles it and leaves the row unpicked. */
function Star({ label, star }: { label: string; star: NonNullable<PickerOption["star"]> }) {
	const { messages } = useDashboards();
	const { toggle } = star;
	// A star this person cannot change is a mark, not a control.
	if (toggle === undefined)
		return (
			<span className="dd-star" title={messages.favorite} role="img" aria-label={messages.favorite}>
				★
			</span>
		);
	return (
		<button
			type="button"
			className="dd-star"
			aria-pressed={star.on}
			aria-label={`${messages.favorite} ${label}`}
			title={messages.favorite}
			onMouseDown={(event) => {
				// The row picks on mouse down: a press on its star is the star's alone.
				event.preventDefault();
				event.stopPropagation();
			}}
			onClick={(event) => {
				event.stopPropagation();
				toggle();
			}}
		>
			{star.on ? "★" : "☆"}
		</button>
	);
}

/** Options with no hint: a field's type says nothing a person picks it by. */
export const unhinted = (options: readonly PickerOption[]): PickerOption[] =>
	options.map(({ hint: _type, ...option }) => option);

/** A key handler that runs the action for a key and swallows it, and ignores other keys. */
function keyHandler(actions: Record<string, (() => void) | undefined>) {
	return (event: KeyboardEvent<HTMLInputElement>) => {
		const act = actions[event.key];
		if (act === undefined) return;
		event.preventDefault();
		act();
	};
}

/** What has been typed, the options it matches, the one under the cursor, and picking it. */
function useSearch(options: readonly PickerOption[], onPick: (id: string) => void) {
	const [search, setSearch] = useState("");
	const [active, setActive] = useState(0);
	const found = matching(options, search);
	const pick = (option: PickerOption | undefined) => {
		if (option === undefined) return;
		onPick(option.id);
		setSearch("");
		setActive(0);
	};
	return { search, setSearch, active, setActive, found, pick };
}

/**
 * When the picker goes (picked or closed), focus goes to its section's add link, or the
 * section's first button, rather than to the page.
 */
function useFocusBackOnClose() {
	const root = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const section = root.current?.closest(".dd-builder-section");
		return () => {
			// Only when focus fell to the page with the picker; a click elsewhere keeps its own.
			requestAnimationFrame(() => {
				if (document.activeElement !== null && document.activeElement !== document.body) return;
				section?.querySelector<HTMLElement>(".dd-link, button")?.focus();
			});
		};
	}, []);
	return root;
}

/**
 * Search-first picking: type to narrow, arrows to move, Enter to pick, Escape to clear, then close. Never
 * a dropdown: what was picked shows as an entry elsewhere, not inside this box.
 */
export function Picker({ options, placeholder, onPick, autoFocus, onClose }: Props) {
	const { messages } = useDashboards();
	const { search, setSearch, active, setActive, found, pick } = useSearch(options, onPick);
	const list = useId();
	const root = useFocusBackOnClose();
	const onKey = keyHandler({
		ArrowDown: () => {
			setActive((a) => Math.min(a + 1, found.length - 1));
		},
		ArrowUp: () => {
			setActive((a) => Math.max(a - 1, 0));
		},
		Enter: () => {
			pick(found[active]);
		},
		// Escape clears what was typed first, then closes where the picker can close.
		Escape:
			search === ""
				? onClose
				: () => {
						setSearch("");
						setActive(0);
					},
	});
	return (
		<div ref={root} className="dd-picker">
			<Input
				className="dd-search"
				type="search"
				role="combobox"
				aria-expanded="true"
				aria-controls={list}
				aria-activedescendant={found[active] === undefined ? undefined : `${list}-${active}`}
				placeholder={placeholder}
				title={messages.pickerHint}
				value={search}
				autoFocus={autoFocus}
				onChange={(event) => {
					setSearch(event.target.value);
					setActive(0);
				}}
				onKeyDown={onKey}
			/>
			<OptionList
				id={list}
				found={found}
				search={search}
				active={active}
				onHover={setActive}
				onPick={pick}
			/>
		</div>
	);
}
