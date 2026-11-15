import type { Control, DateRange, Picks, Primitive } from "@derive-to/dashboards-core";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDashboards } from "../context";
import {
	BarContext,
	type FilterBarOptions,
	type FilterIcon,
	useBar,
	useFormat,
	useRangeText,
	useWords,
} from "./context";
import { type FilterBarProps, useControlValues, useFilterFields } from "./hooks";
import { Combobox, type Option } from "./listbox";
import {
	changeText,
	chosenOf,
	type DateControl,
	type FilterControl,
	flipped,
	isNegative,
	isNumber,
	listText,
	matchingFields,
	numberText,
	opWords,
	suggest,
	suggestionPick,
	toggled,
	type ValuePick,
} from "./logic";
import {
	DatePicker,
	Mark,
	NumberPicker,
	OperatorMenu,
	PresetList,
	ValueList,
	ValuesSummary,
} from "./pickers";
import { Popover } from "./popover";

const PINNED = 4;
const NARROW = "(max-width: 640px)";

function useNarrow() {
	const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.(NARROW).matches ?? false);
	useEffect(() => {
		const media = globalThis.matchMedia?.(NARROW);
		if (media === undefined) return;
		const on = () => {
			setNarrow(media.matches);
		};
		media.addEventListener("change", on);
		return () => {
			media.removeEventListener("change", on);
		};
	}, []);
	return narrow;
}

/** A control's icon from the host, if any. */
function Icon({ control }: { control: Control }) {
	const own: FilterIcon | undefined = useBar().options.icons?.[control.id];
	if (own === undefined) return null;
	const C = own;
	return <C className="dd-fb-icon" aria-hidden />;
}

const valuePickOf = (picks: Picks, id: string) => picks[id] as ValuePick | undefined;
const rangeOf = (picks: Picks, id: string) => picks[id] as DateRange | undefined;

/* ---------------------------------------------------------------- one filter's picker */

/** The picker for one control: values, a number range, or dates. */
function Picker({
	control,
	picks,
	setPick,
	narrow,
	close,
}: {
	control: Control;
	picks: Picks;
	setPick: (id: string, pick: Picks[string] | undefined) => void;
	narrow: boolean;
	close: () => void;
}) {
	const { fields } = useBar();
	if (control.kind === "date_range")
		return (
			<DatePicker
				control={control}
				pick={rangeOf(picks, control.id)}
				narrow={narrow}
				onPick={(r) => {
					setPick(control.id, r);
					close();
				}}
			/>
		);
	if (control.kind !== "filter") return null;
	const pick = valuePickOf(picks, control.id);
	if (isNumber(control, fields))
		return (
			<NumberPicker
				control={control}
				pick={pick}
				onPick={(p) => {
					setPick(control.id, p);
					close();
				}}
			/>
		);
	return (
		<ValueList
			control={control}
			pick={pick}
			onToggle={(v) => {
				setPick(control.id, toggled(control, pick, v));
			}}
			onClear={() => {
				setPick(control.id, undefined);
			}}
		/>
	);
}

/** What a control's chip says about its pick, in words, for summaries and screen readers. */
function useSummary() {
	const { fields } = useBar();
	const words = useWords();
	const format = useFormat();
	const rangeText = useRangeText();
	return (control: Control, picks: Picks): string | undefined => {
		if (control.kind === "date_range") {
			const r = rangeOf(picks, control.id);
			return r === undefined ? undefined : rangeText(r);
		}
		if (control.kind !== "filter") return undefined;
		const pick = valuePickOf(picks, control.id);
		if (pick === undefined) return undefined;
		if (isNumber(control, fields)) return numberText(pick, fields[control.id]?.unit ?? "");
		const chosen = chosenOf(pick);
		const op = opWords(isNegative(pick.op), chosen.length > 1);
		const said =
			op === "is"
				? words.isWord
				: op === "is not"
					? words.isNotWord
					: op === "is any of"
						? words.isAnyOf
						: words.isNoneOf;
		return `${said} ${listText(control, chosen, format)}`;
	};
}

/* ---------------------------------------------------------------- desktop chips */

/**
 * A control on the bar: a quiet button while nothing is set, a chip once it is (field, operator,
 * values, remove). Both share one anchor and one popover, so the picker keeps its search, order
 * and place when the first value turns one into the other.
 */
function Chip({
	control,
	picks,
	setPick,
	open,
	setOpen,
}: {
	control: Control;
	picks: Picks;
	setPick: (id: string, pick: Picks[string] | undefined) => void;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const words = useWords();
	const { fields } = useBar();
	const summary = useSummary();
	const anchor = useRef<HTMLDivElement>(null);
	const said = summary(control, picks);
	const isDate = control.kind === "date_range";
	const valuePick = control.kind === "filter" ? valuePickOf(picks, control.id) : undefined;
	const remove = () => {
		setPick(control.id, undefined);
	};
	const toggle = () => {
		setOpen(!open);
	};
	let body: ReactNode;
	if (said === undefined && !isDate)
		body = (
			<button
				type="button"
				className="dd-fb-unset"
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-label={words.filterBy(control.label)}
				onClick={toggle}
			>
				<Icon control={control} />
				{control.label}
			</button>
		);
	else
		body = (
			<fieldset className="dd-fb-chip" aria-label={`${control.label} ${said ?? words.widgetDates}`}>
				<button
					type="button"
					className="dd-fb-seg dd-fb-field"
					aria-haspopup="dialog"
					aria-expanded={open}
					aria-label={`${control.label} filter`}
					onClick={toggle}
				>
					<Icon control={control} />
					{control.label}
				</button>
				{valuePick !== undefined && control.kind === "filter" && !isNumber(control, fields) ? (
					<OperatorMenu
						label={control.label}
						pick={valuePick}
						onChange={(neg) => {
							setPick(control.id, flipped(valuePick, neg));
						}}
					/>
				) : null}
				<button
					type="button"
					className="dd-fb-seg dd-fb-value"
					data-unset={said === undefined || undefined}
					aria-haspopup="dialog"
					aria-expanded={open}
					aria-label={words.changeValues(control.label, said ?? words.widgetDates)}
					onClick={toggle}
				>
					{control.kind === "filter" && valuePick !== undefined && !isNumber(control, fields) ? (
						<ValuesSummary control={control} values={chosenOf(valuePick)} />
					) : (
						(said ?? words.widgetDates)
					)}
				</button>
				{said === undefined ? null : (
					<button
						type="button"
						className="dd-fb-seg dd-fb-remove"
						aria-label={words.remove(control.label)}
						onClick={remove}
					>
						<span aria-hidden>×</span>
					</button>
				)}
			</fieldset>
		);
	return (
		<div ref={anchor} className="dd-fb-slot">
			{body}
			<Popover anchor={anchor} open={open} onClose={() => setOpen(false)} label={control.label}>
				<Picker
					control={control}
					picks={picks}
					setPick={setPick}
					narrow={false}
					close={() => setOpen(false)}
				/>
			</Popover>
		</div>
	);
}

/* ---------------------------------------------------------------- the Filter menu */

/** Reads one control's values into the menu's suggestions. One per control, so hooks stay fixed. */
function Collect({
	control,
	onValues,
}: {
	control: FilterControl;
	onValues: (id: string, values: readonly Primitive[]) => void;
}) {
	const { values } = useControlValues(control);
	useEffect(() => {
		onValues(control.id, values);
	}, [control.id, values, onValues]);
	return null;
}

/**
 * The menu behind Filter and the F key: type a field, a value or both ("stat rev", "last 90"),
 * or pick a field to open its picker here. It holds every filter, set or not, so the bar can
 * show only the ones in use.
 */
function FilterMenu({
	controls,
	picks,
	setPick,
	open,
	setOpen,
	openChip,
	hidden,
}: {
	controls: readonly Control[];
	picks: Picks;
	setPick: (id: string, pick: Picks[string] | undefined) => void;
	open: boolean;
	setOpen: (open: boolean) => void;
	openChip: (id: string) => void;
	hidden: number;
}) {
	const words = useWords();
	const format = useFormat();
	const { fields } = useBar();
	const summary = useSummary();
	const rangeText = useRangeText();
	const anchor = useRef<HTMLButtonElement>(null);
	const [query, setQuery] = useState("");
	const [field, setField] = useState<Control | null>(null);
	const [known, setKnown] = useState<Record<string, readonly Primitive[]>>({});
	const onValues = useCallback((id: string, values: readonly Primitive[]) => {
		setKnown((k) =>
			JSON.stringify(k[id]) === JSON.stringify(values) ? k : { ...k, [id]: values },
		);
	}, []);
	const filters = controls.filter((c): c is FilterControl => c.kind === "filter");
	const textFilters = filters.filter((c) => !isNumber(c, fields));
	const date = controls.find((c): c is DateControl => c.kind === "date_range");
	const close = () => {
		setOpen(false);
		setField(null);
		setQuery("");
	};
	const options: Option[] = [
		...suggest(textFilters, date, known, query, format, rangeText).map((s): Option => {
			const key =
				s.kind === "date"
					? `date:${JSON.stringify(s.range)}`
					: `${s.control.id}:${String(s.value)}`;
			return {
				id: key,
				group: words.suggestions,
				onPick: () => {
					setPick(s.control.id, suggestionPick(s, picks));
					close();
				},
				content: (
					<>
						<Icon control={s.control} />
						<span className="dd-fb-quiet">{s.control.label}</span>
						{s.kind === "date" ? (
							<span className="dd-fb-option-text">{rangeText(s.range)}</span>
						) : (
							<>
								<span className="dd-fb-quiet">{s.negative ? words.isNotWord : words.isWord}</span>
								<Mark control={s.control} value={s.value} />
								<span className="dd-fb-option-text">{format(s.control, s.value)}</span>
							</>
						)}
					</>
				),
			};
		}),
		...matchingFields(controls, query).map(
			(c): Option => ({
				id: `field:${c.id}`,
				group: words.fields,
				onPick: () => {
					setField(c);
					setQuery("");
				},
				content: (
					<>
						<Icon control={c} />
						<span className="dd-fb-option-text">{c.label}</span>
						{summary(c, picks) === undefined ? null : (
							<span className="dd-fb-quiet dd-fb-end">{summary(c, picks)}</span>
						)}
					</>
				),
			}),
		),
	];
	const back = (
		<button
			type="button"
			className="dd-fb-back"
			onClick={() => {
				setField(null);
			}}
		>
			<span aria-hidden>←</span> {field?.label}
		</button>
	);
	// A new step takes focus at its first field, so typing and Enter keep working.
	const focusStep = useCallback((node: HTMLDivElement | null) => {
		node
			?.querySelector<HTMLElement>("input, button:not(.dd-fb-back)")
			?.focus({ preventScroll: true });
	}, []);
	let body: ReactNode;
	if (field === null)
		body = (
			<>
				<Combobox
					label={words.filter}
					placeholder={words.menuPlaceholder}
					query={query}
					onQuery={setQuery}
					options={options}
					empty={words.menuNoMatch}
				/>
				<div className="dd-fb-keys" aria-hidden>
					<span>
						<kbd>↵</kbd> {words.keys.pick}
					</span>
					<span>
						<kbd>⇧</kbd>
						<kbd>F</kbd> {words.keys.removeLast}
					</span>
					<span>
						<kbd>esc</kbd> {words.keys.close}
					</span>
				</div>
			</>
		);
	else if (field.kind === "date_range")
		body = (
			<>
				{back}
				<PresetList
					control={field}
					pick={rangeOf(picks, field.id)}
					onPick={(r) => {
						setPick(field.id, r);
						close();
					}}
					extra={
						<button
							type="button"
							className="dd-fb-preset"
							onClick={() => {
								close();
								openChip(field.id);
							}}
						>
							{words.customRange}…
						</button>
					}
				/>
			</>
		);
	else if (field.kind === "filter" && isNumber(field, fields))
		body = (
			<>
				{back}
				<NumberPicker
					control={field}
					pick={valuePickOf(picks, field.id)}
					onPick={(p) => {
						setPick(field.id, p);
						close();
					}}
				/>
			</>
		);
	else if (field.kind === "filter")
		body = (
			<ValueList
				control={field}
				pick={valuePickOf(picks, field.id)}
				before={back}
				onBack={() => {
					setField(null);
				}}
				onToggle={(v) => {
					setPick(field.id, toggled(field, valuePickOf(picks, field.id), v));
				}}
				onClear={() => {
					setPick(field.id, undefined);
				}}
			/>
		);
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className="dd-fb-add"
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-keyshortcuts="F"
				aria-label={hidden > 0 ? `${words.filter} (${words.more(hidden)})` : words.filter}
				onClick={() => {
					if (open) close();
					else setOpen(true);
				}}
			>
				<span className="dd-fb-add-icon" aria-hidden>
					+
				</span>
				{words.filter}
				{hidden > 0 ? <span className="dd-fb-count">{words.more(hidden)}</span> : null}
				<kbd aria-hidden>F</kbd>
			</button>
			<Popover
				anchor={anchor}
				open={open}
				onClose={close}
				label={words.filter}
				className="dd-fb-menu-pop"
			>
				{textFilters.map((c) => (
					<Collect key={c.id} control={c} onValues={onValues} />
				))}
				<div key={field?.id ?? ""} ref={focusStep}>
					{body}
				</div>
			</Popover>
		</>
	);
}

/* ---------------------------------------------------------------- phone sheet */

/**
 * On a phone the bar is one row: the filters in use, and Filters, which opens a sheet of every
 * filter. A filter's picker opens inside the sheet, never on top of it.
 */
function Sheet({
	controls,
	picks,
	setPick,
	open,
	onClose,
	expanded,
	setExpanded,
	onReset,
}: {
	controls: readonly Control[];
	picks: Picks;
	setPick: (id: string, pick: Picks[string] | undefined) => void;
	open: boolean;
	onClose: () => void;
	expanded: string | null;
	setExpanded: (id: string | null) => void;
	onReset: () => void;
}) {
	const words = useWords();
	const resetWord = useDashboards().messages.reset;
	const { fields } = useBar();
	const summary = useSummary();
	const panel = useRef<HTMLDivElement>(null);
	const titleId = useId();
	useEffect(() => {
		if (!open) return;
		const previous = document.activeElement as HTMLElement | null;
		const overflow = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		panel.current?.querySelector<HTMLElement>("button")?.focus();
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") onClose();
		};
		document.addEventListener("keydown", onKey);
		return () => {
			document.body.style.overflow = overflow;
			document.removeEventListener("keydown", onKey);
			previous?.focus();
		};
	}, [open, onClose]);
	if (!open) return null;
	const any = Object.keys(picks).length > 0;
	return createPortal(
		<div className="dd-fb dd-fb-sheet-layer">
			<button type="button" className="dd-fb-backdrop" aria-label={words.done} onClick={onClose} />
			<div
				ref={panel}
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				className="dd-fb-sheet"
			>
				<div className="dd-fb-sheet-head">
					<span id={titleId} className="dd-fb-sheet-title">
						{words.filters(0)}
					</span>
					{any ? (
						<button type="button" className="dd-fb-link" onClick={onReset}>
							{resetWord}
						</button>
					) : null}
					<button type="button" className="dd-fb-primary" onClick={onClose}>
						{words.done}
					</button>
				</div>
				<div className="dd-fb-sheet-list">
					{controls.map((c) => {
						const said = summary(c, picks);
						const isOpen = expanded === c.id;
						const pick = c.kind === "filter" ? valuePickOf(picks, c.id) : undefined;
						return (
							<div key={c.id} className="dd-fb-sheet-item" data-open={isOpen || undefined}>
								<button
									type="button"
									className="dd-fb-sheet-row"
									aria-expanded={isOpen}
									onClick={() => {
										setExpanded(isOpen ? null : c.id);
									}}
								>
									<Icon control={c} />
									<span className="dd-fb-sheet-label">{c.label}</span>
									<span className="dd-fb-sheet-said" data-unset={said === undefined || undefined}>
										{said ?? (c.kind === "date_range" ? words.widgetDates : words.anyValue)}
									</span>
								</button>
								{isOpen ? (
									<div className="dd-fb-sheet-picker">
										{pick !== undefined && c.kind === "filter" && !isNumber(c, fields) ? (
											<fieldset className="dd-fb-seg-row" aria-label={c.label}>
												{[false, true].map((neg) => (
													<button
														key={String(neg)}
														type="button"
														aria-pressed={isNegative(pick.op) === neg}
														className="dd-fb-preset"
														onClick={() => {
															setPick(c.id, flipped(pick, neg));
														}}
													>
														{neg ? words.isNotWord : words.isWord}
													</button>
												))}
											</fieldset>
										) : null}
										<Picker
											control={c}
											picks={picks}
											setPick={setPick}
											narrow
											close={() => {
												setExpanded(null);
											}}
										/>
										{said === undefined ? null : (
											<button
												type="button"
												className="dd-fb-link"
												onClick={() => {
													setPick(c.id, undefined);
												}}
											>
												{words.remove(c.label)}
											</button>
										)}
									</div>
								) : null}
							</div>
						);
					})}
				</div>
			</div>
		</div>,
		document.body,
	);
}

/* ---------------------------------------------------------------- the bar */

type Undo = { text: string; picks: Picks };

/**
 * The dashboard's filter bar, built in: one chip per filter, F to add one with typed suggestions,
 * Shift+F to remove the last, Undo, Reset. Unset filters past the first `pinned` wait in the
 * Filter menu, so a dashboard with many filters keeps one calm row; on a phone everything moves
 * into a sheet. It reads field types, tones, buckets and units from the model.
 *
 * Every part carries a `dd-fb-*` class and the theme styles it in its own cascade layer, so your
 * CSS wins without `!important`; colors and sizes are the theme's `--dd-*` variables.
 */
export function FilterBar({
	controls,
	picks,
	onChange,
	timezone,
	...options
}: FilterBarProps & FilterBarOptions) {
	const words = useWords();
	const rangeText = useRangeText();
	const { messages } = useDashboards();
	const fields = useFilterFields(controls);
	const narrow = useNarrow();
	const [adding, setAdding] = useState(false);
	const [openId, setOpenId] = useState<string | null>(null);
	const [sheet, setSheet] = useState(false);
	const [expanded, setExpanded] = useState<string | null>(null);
	const [undo, setUndo] = useState<Undo | null>(null);
	const order = useRef<string[]>([]);
	const [fromLink] = useState(() =>
		Object.keys(picks).length === 0 ? null : JSON.stringify(picks),
	);
	// Unset filters that were pinned when the bar opened stay on it after they are set and cleared,
	// so chips do not jump around while someone works.
	const [shownOnce] = useState(() => new Set<string>());
	useEffect(() => {
		if (undo === null) return;
		const t = setTimeout(() => {
			setUndo(null);
		}, 8000);
		return () => {
			clearTimeout(t);
		};
	}, [undo]);
	const change = useCallback(
		(next: Picks) => {
			const text = changeText(controls, picks, next);
			setUndo(text === undefined ? null : { text, picks });
			onChange(next);
		},
		[controls, picks, onChange],
	);
	const setPick = useCallback(
		(id: string, pick: Picks[string] | undefined) => {
			const next: Picks = { ...picks };
			if (pick === undefined) delete next[id];
			else next[id] = pick;
			order.current = [
				...order.current.filter((x) => x !== id),
				...(pick === undefined ? [] : [id]),
			];
			change(next);
		},
		[picks, change],
	);
	// F opens the Filter menu; Shift+F removes the filter set last.
	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const target = e.target as HTMLElement | null;
			if (target?.closest("input, textarea, select, [contenteditable], [role=dialog]")) return;
			if (e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
			e.preventDefault();
			if (e.shiftKey) {
				const last =
					order.current.filter((id) => picks[id] !== undefined).at(-1) ?? Object.keys(picks).at(-1);
				if (last !== undefined) setPick(last, undefined);
			} else if (narrow) setSheet(true);
			else setAdding(true);
		};
		globalThis.addEventListener("keydown", onKey);
		return () => {
			globalThis.removeEventListener("keydown", onKey);
		};
	}, [picks, setPick, narrow]);
	const bar = { fields, options, timezone };
	if (controls.length === 0) return null;
	const set = (c: Control) => picks[c.id] !== undefined;
	const date = controls.find((c) => c.kind === "date_range");
	const others = controls.filter((c) => c.kind === "filter");
	const room = options.pinned ?? PINNED;
	const unsetShown = others.filter((c) => !set(c)).slice(0, room);
	for (const c of unsetShown) shownOnce.add(c.id);
	const visible = others.filter((c) => set(c) || shownOnce.has(c.id));
	const hidden = others.length - visible.length;
	const any = Object.keys(picks).length > 0;
	const linked = fromLink !== null && JSON.stringify(picks) === fromLink;
	const reset = () => {
		order.current = [];
		change({});
	};
	const chip = (c: Control) => (
		<Chip
			key={c.id}
			control={c}
			picks={picks}
			setPick={setPick}
			open={openId === c.id}
			setOpen={(o) => {
				setOpenId(o ? c.id : null);
			}}
		/>
	);
	const status = any ? (
		<div className="dd-fb-status">
			<span className="dd-fb-quiet">{linked ? words.fromLink : words.yourView}</span>
			<button type="button" className="dd-fb-link" onClick={reset}>
				{messages.reset}
			</button>
		</div>
	) : null;
	const toast =
		undo === null
			? null
			: createPortal(
					<div className="dd-fb dd-fb-toast" role="status" aria-live="polite">
						{undo.text}
						<button
							type="button"
							className="dd-fb-toast-action"
							onClick={() => {
								onChange(undo.picks);
								setUndo(null);
							}}
						>
							{words.undo}
						</button>
					</div>,
					document.body,
				);
	if (narrow) {
		const inUse = controls.filter(set);
		return (
			<BarContext.Provider value={bar}>
				<div
					className="dd-fb dd-fb-bar"
					data-narrow
					role="toolbar"
					aria-label={words.filters(inUse.length)}
				>
					<button
						type="button"
						className="dd-fb-add"
						aria-haspopup="dialog"
						aria-expanded={sheet}
						onClick={() => {
							setExpanded(null);
							setSheet(true);
						}}
					>
						{words.filters(inUse.length)}
					</button>
					<div className="dd-fb-scroll">
						{inUse.map((c) => (
							<button
								key={c.id}
								type="button"
								className="dd-fb-pill"
								onClick={() => {
									setExpanded(c.id);
									setSheet(true);
								}}
							>
								<span className="dd-fb-quiet">{c.label}</span>
								{c.kind === "filter" && !isNumber(c, fields) ? (
									<ValuesSummary control={c} values={chosenOf(valuePickOf(picks, c.id))} />
								) : (
									<span>
										{c.kind === "date_range"
											? rangeText(rangeOf(picks, c.id) as DateRange)
											: numberText(valuePickOf(picks, c.id) as ValuePick, fields[c.id]?.unit ?? "")}
									</span>
								)}
							</button>
						))}
					</div>
				</div>
				<Sheet
					controls={controls}
					picks={picks}
					setPick={setPick}
					open={sheet}
					onClose={() => {
						setSheet(false);
					}}
					expanded={expanded}
					setExpanded={setExpanded}
					onReset={reset}
				/>
				{toast}
			</BarContext.Provider>
		);
	}
	const last = visible.at(-1);
	return (
		<BarContext.Provider value={bar}>
			<div className="dd-fb dd-fb-bar" role="toolbar" aria-label={words.filters(0)}>
				{date === undefined ? null : chip(date)}
				{visible.slice(0, -1).map(chip)}
				{/* The last chip and Filter wrap together, so Filter never sits alone on a row. */}
				<span className="dd-fb-keep">
					{last === undefined ? null : chip(last)}
					<FilterMenu
						controls={controls}
						picks={picks}
						setPick={setPick}
						open={adding}
						setOpen={setAdding}
						openChip={(id) => {
							setOpenId(id);
						}}
						hidden={hidden}
					/>
				</span>
				{status}
			</div>
			{toast}
		</BarContext.Provider>
	);
}

export type { FilterBarOptions } from "./context";
