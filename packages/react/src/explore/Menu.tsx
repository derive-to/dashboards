import { type KeyboardEvent, useId, useState } from "react";
import { matching, type PickerOption } from "../builder/Picker";
import { Input } from "../primitives";

// The list inside each menu of Explore's sentence: the kit's menu (`dd-fb-menu`, its rows
// `dd-fb-preset`), with group headings, a short word at the right of a row (a unit), the one
// chosen ticked, a search on top where the list is long, and actions at its foot. Arrows move,
// Home and End go to the ends, Enter or Space choose (each row is a button), a letter typed goes
// to the search where there is one. The popover around it closes it on Escape. The menu itself
// (`role="menu"`) holds only its rows, each group of them named by its heading, and the actions:
// the search and the words over it stand beside it, as a menu may own nothing but its items.

/** An action at the menu's foot: "Add another number", "Remove". */
export type MenuAction = { id: string; label: string; onPick: () => void };

type Props = {
	label: string;
	/** A heading over the list: "Dates", "Split by". */
	heading?: string;
	options: readonly PickerOption[];
	/** The rows chosen now: ticked, and the first to take focus. */
	chosen: readonly string[];
	onPick: (id: string) => void;
	/** A search over the rows, with its placeholder; none where the list is short. */
	search?: { placeholder: string; none: string };
	actions?: readonly MenuAction[];
};

const ROWS = "[role=menuitemradio], [role=menuitem]";

/** The row a key moves to, from the one focused; none for any other key. */
function moved(key: string, at: number, last: number): number | undefined {
	const to: Record<string, number> = {
		ArrowDown: at >= last ? 0 : at + 1,
		ArrowUp: at <= 0 ? last : at - 1,
		Home: 0,
		End: last,
	};
	return to[key];
}

/** Arrows, Home and End between the rows, from wherever focus is in the menu. */
function moveIn(e: KeyboardEvent<HTMLDivElement>): boolean {
	// In the search field Home and End move the caret, as in any field.
	if (e.target instanceof HTMLInputElement && (e.key === "Home" || e.key === "End")) return false;
	const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(ROWS)];
	const at = rows.findIndex((r) => r === document.activeElement);
	const next = moved(e.key, at, rows.length - 1);
	if (next === undefined) return false;
	e.preventDefault();
	rows[next]?.focus();
	return true;
}

/** Whether a key is a letter or a figure typed, to go to the search. */
const typed = (e: KeyboardEvent) =>
	e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey;

/** One row: a choice, ticked when chosen, with its short word at the right. */
function Row(props: {
	option: PickerOption;
	checked: boolean;
	/** The row Tab reaches: the chosen one, or the first where none is. */
	reached: boolean;
	onPick: () => void;
}) {
	const { option } = props;
	return (
		<button
			type="button"
			role="menuitemradio"
			aria-checked={props.checked}
			tabIndex={props.reached ? 0 : -1}
			className="dd-fb-preset dd-explore-row-item"
			onClick={props.onPick}
		>
			<span className="dd-choice-text">{option.label}</span>
			{option.hint === undefined ? null : <span className="dd-explore-unit">{option.hint}</span>}
		</button>
	);
}

type Run = { group: string; rows: PickerOption[] };

/** The rows in runs of one group each, in the order given. */
function runsOf(found: readonly PickerOption[]): Run[] {
	const runs: Run[] = [];
	for (const option of found) {
		const last = runs.at(-1);
		if (last !== undefined && last.group === option.group) last.rows.push(option);
		else runs.push({ group: option.group, rows: [option] });
	}
	return runs;
}

/** The rows, each run of one group under its heading and named by it. */
function Rows(props: Pick<Props, "chosen" | "onPick"> & { found: readonly PickerOption[] }) {
	const { found } = props;
	const id = useId();
	// One row is in the tab order: the chosen one, or the first where none of those shown is.
	const reached = found.find((o) => props.chosen.includes(o.id))?.id ?? found[0]?.id;
	return runsOf(found).map((run, i) => {
		const rows = run.rows.map((option) => (
			<Row
				key={option.id}
				option={option}
				checked={props.chosen.includes(option.id)}
				reached={option.id === reached}
				onPick={() => {
					props.onPick(option.id);
				}}
			/>
		));
		const key = `${run.group}:${run.rows[0]?.id ?? ""}`;
		const heading = `${id}g${String(i)}`;
		return run.group === "" ? (
			<div key={key} className="dd-explore-menu-entry">
				{rows}
			</div>
		) : (
			// biome-ignore lint/a11y/useSemanticElements: a fieldset draws its own box; this group is a menu's, named by the heading over its rows.
			<div key={key} role="group" aria-labelledby={heading} className="dd-explore-menu-entry">
				<div id={heading} className="dd-explore-menu-heading">
					{run.group}
				</div>
				{rows}
			</div>
		);
	});
}

/** A menu of Explore's sentence. */
export function Menu(props: Props) {
	const [search, setSearch] = useState("");
	const found = props.search === undefined ? props.options : matching(props.options, search);
	const actions = props.actions ?? [];
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the keys of the menu inside it, and of the search beside that menu, are read here once.
		<div
			className="dd-fb-menu dd-explore-menu"
			onKeyDown={(e) => {
				if (moveIn(e) || props.search === undefined || !typed(e)) return;
				if (e.target instanceof HTMLInputElement) return;
				e.preventDefault();
				setSearch((was) => was + e.key);
				e.currentTarget.querySelector<HTMLInputElement>("input")?.focus();
			}}
		>
			{props.heading === undefined ? null : (
				<p className="dd-explore-menu-heading">{props.heading}</p>
			)}
			{props.search === undefined ? null : (
				<Input
					type="search"
					className="dd-search dd-explore-menu-search"
					aria-label={props.search.placeholder}
					placeholder={props.search.placeholder}
					value={search}
					onChange={(e) => {
						setSearch(e.target.value);
					}}
					onKeyDown={(e) => {
						if (e.key !== "Enter") return;
						e.preventDefault();
						const first = found[0];
						if (first !== undefined) props.onPick(first.id);
					}}
				/>
			)}
			{found.length === 0 && props.search !== undefined ? (
				<p className="dd-explore-menu-none">{props.search.none}</p>
			) : null}
			<div role="menu" aria-label={props.label}>
				<Rows found={found} chosen={props.chosen} onPick={props.onPick} />
				{actions.length === 0 ? null : (
					<div className="dd-explore-menu-foot">
						{actions.map((a) => (
							<button
								key={a.id}
								type="button"
								role="menuitem"
								tabIndex={-1}
								className="dd-fb-preset"
								onClick={a.onPick}
							>
								<span className="dd-choice-text">{a.label}</span>
							</button>
						))}
					</div>
				)}
			</div>
		</div>
	);
}
