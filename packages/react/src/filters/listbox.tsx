import { type KeyboardEvent, type ReactNode, useId, useState } from "react";

/** One row of a listbox: what it shows, the words it is found by, whether it is chosen. */
export type Option = {
	id: string;
	content: ReactNode;
	/** For a multi-select list: whether the value is chosen (`aria-selected`). */
	selected?: boolean;
	/** A heading this row sits under; rows of one group come together. */
	group?: string;
	onPick: () => void;
};

/**
 * A search box over a list, the one keyboard pattern of the bar: type to search, arrows to
 * move, Enter to pick, Backspace on an empty box to go back. The active row is separate from the
 * chosen ones, as ARIA's listbox pattern asks, so a screen reader hears both.
 */
export function Combobox({
	label,
	placeholder,
	query,
	onQuery,
	options,
	multiselect = false,
	empty,
	busy = false,
	onBack,
	before,
}: {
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
}) {
	const id = useId();
	const [active, setActive] = useState(0);
	// A new search starts at the first row (set while rendering, so no frame shows a stale row).
	const [searched, setSearched] = useState(query);
	if (searched !== query) {
		setSearched(query);
		setActive(0);
	}
	const at = Math.min(active, options.length - 1);
	const current = options[at];
	const rowId = (i: number) => `${id}-r${String(i)}`;
	const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === "ArrowDown") {
			e.preventDefault();
			setActive(Math.min(at + 1, options.length - 1));
		} else if (e.key === "ArrowUp") {
			e.preventDefault();
			setActive(Math.max(at - 1, 0));
		} else if (e.key === "Home" && options.length > 0) {
			setActive(0);
		} else if (e.key === "End" && options.length > 0) {
			setActive(options.length - 1);
		} else if (e.key === "Enter") {
			e.preventDefault();
			current?.onPick();
		} else if (e.key === "Backspace" && query === "" && onBack !== undefined) {
			e.preventDefault();
			onBack();
		}
	};
	let lastGroup: string | undefined;
	return (
		<div className="dd-fb-combobox">
			{before}
			<input
				className="dd-fb-search"
				role="combobox"
				aria-expanded
				aria-controls={`${id}-list`}
				aria-activedescendant={current === undefined ? undefined : rowId(at)}
				aria-autocomplete="list"
				aria-label={label}
				placeholder={placeholder}
				value={query}
				onChange={(e) => {
					onQuery(e.target.value);
				}}
				onKeyDown={onKey}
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
					<div className="dd-fb-empty">{empty}</div>
				) : (
					options.map((o, i) => {
						const heading =
							o.group !== undefined && o.group !== lastGroup ? (
								<div className="dd-fb-group" aria-hidden>
									{o.group}
								</div>
							) : null;
						lastGroup = o.group;
						return (
							<div key={o.id} role="presentation">
								{heading}
								{/* biome-ignore lint/a11y/useKeyWithClickEvents: the search box above drives the keyboard (aria-activedescendant) */}
								<div
									id={rowId(i)}
									role="option"
									aria-selected={multiselect ? o.selected === true : i === at}
									data-active={i === at || undefined}
									tabIndex={-1}
									className="dd-fb-option"
									onMouseMove={() => {
										if (i !== at) setActive(i);
									}}
									onMouseDown={(e) => {
										e.preventDefault();
									}}
									onClick={() => {
										setActive(i);
										o.onPick();
									}}
								>
									{multiselect ? (
										<span
											className="dd-fb-check"
											data-on={o.selected === true || undefined}
											aria-hidden
										/>
									) : null}
									{o.content}
								</div>
							</div>
						);
					})
				)}
			</div>
		</div>
	);
}
