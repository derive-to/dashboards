import type { Control, DateRange, Primitive } from "@derive-to/dashboards-core";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useBar, useFormat, useRangeText, useWords } from "./context";
import { useControlValues } from "./hooks";
import { Combobox } from "./listbox";
import {
	addDays,
	chosenOf,
	DAY_ONLY,
	type DateControl,
	daysLabel,
	daysPick,
	explicitDays,
	type FilterControl,
	isNegative,
	isNone,
	isoDay,
	numberDraft,
	numberPresets,
	offersNone,
	opWords,
	sameDay,
	type ValuePick,
} from "./logic";
import { Popover } from "./popover";

/* ---------------------------------------------------------------- marks */

/** What sits before a value: the host's mark, else a dot in the value's tone from the model. */
export function Mark({ control, value }: { control: Control; value: Primitive }) {
	const { fields, options } = useBar();
	const own = options.renderMark?.(control, value);
	if (own !== undefined) return <>{own}</>;
	const tones = fields[control.id]?.tones;
	if (tones === undefined || value === null) return null;
	return <span aria-hidden className="dd-fb-dot" data-tone={tones[String(value)] ?? "neutral"} />;
}

export function ValuesSummary({
	control,
	values,
}: {
	control: Control;
	values: readonly Primitive[];
}) {
	const format = useFormat();
	const [first] = values;
	if (first === undefined) return null;
	return (
		<>
			<span className="dd-fb-marks">
				{values.slice(0, 3).map((v) => (
					<Mark key={String(v)} control={control} value={v} />
				))}
			</span>
			<span className="dd-fb-value-text">{format(control, first)}</span>
			{values.length > 1 ? <span className="dd-fb-more">+{String(values.length - 1)}</span> : null}
		</>
	);
}

/* ---------------------------------------------------------------- values */

function useDebounced<T>(value: T, ms: number): T {
	const [out, setOut] = useState(value);
	useEffect(() => {
		const t = setTimeout(() => {
			setOut(value);
		}, ms);
		return () => {
			clearTimeout(t);
		};
	}, [value, ms]);
	return out;
}

/**
 * A searchable checklist of a control's values: its own list, or values searched on the server.
 * Values chosen when it opened stay on top and nothing moves while it is open; results that no
 * longer match the typed words are never offered.
 */
export function ValueList({
	control,
	pick,
	onToggle,
	onClear,
	onBack,
	before,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onToggle: (value: Primitive) => void;
	onClear: () => void;
	onBack?: () => void;
	before?: React.ReactNode;
}) {
	const words = useWords();
	const format = useFormat();
	const chosen = chosenOf(pick);
	const [query, setQuery] = useState("");
	const searched = useDebounced(query, 150);
	const { values, loading } = useControlValues(control, { search: searched, limit: 50 });
	const [pinned] = useState(() => chosen);
	const needle = query.trim().toLowerCase();
	const shown = useMemo(() => {
		const fits = (v: Primitive) =>
			(v !== null || offersNone(control)) && format(control, v).toLowerCase().includes(needle);
		const rest = values.filter((v) => !pinned.includes(v));
		const none =
			offersNone(control) && !pinned.includes(null) && !rest.includes(null) ? [null] : [];
		return [...pinned, ...rest, ...none].filter(fits);
	}, [values, pinned, needle, format, control]);
	const pending = query !== searched || loading;
	return (
		<div className="dd-fb-values">
			<Combobox
				label={words.search(control.label)}
				placeholder={words.search(control.label)}
				query={query}
				onQuery={setQuery}
				multiselect
				busy={pending}
				{...(onBack === undefined ? {} : { onBack })}
				before={before}
				empty={pending ? words.searching : words.noMatch(control.label, query)}
				options={shown.map((v) => ({
					id: String(v),
					selected: chosen.includes(v),
					onPick: () => {
						onToggle(v);
					},
					content: (
						<>
							<Mark control={control} value={v} />
							<span className="dd-fb-option-text">{format(control, v)}</span>
						</>
					),
				}))}
			/>
			<div className="dd-fb-foot" role="status">
				<span>
					{pending && shown.length > 0
						? words.searching
						: chosen.length === 0
							? words.anyValue
							: words.selected(chosen.length)}
				</span>
				{chosen.length === 0 ? null : (
					<button type="button" className="dd-fb-link" onClick={onClear}>
						{words.clear}
					</button>
				)}
			</div>
		</div>
	);
}

/* ---------------------------------------------------------------- numbers */

/** A number range: quick picks from the model's buckets, or your own bounds, checked as you type. */
export function NumberPicker({
	control,
	pick,
	onPick,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onPick: (p: ValuePick | undefined) => void;
}) {
	const words = useWords();
	const field = useBar().fields[control.id];
	const unit = field?.unit ?? "";
	const quick = numberPresets(field?.buckets ?? [], unit);
	const [min, setMin] = useState(
		pick?.op === "between" || pick?.op === "gte" ? String(pick.values[0]) : "",
	);
	const [max, setMax] = useState(
		pick?.op === "between"
			? String(pick.values[1])
			: pick?.op === "lt"
				? String(pick.values[0])
				: "",
	);
	const draft = numberDraft(min, max);
	const errorId = useId();
	const problem =
		draft.problem === undefined
			? undefined
			: draft.problem.startsWith("Enter")
				? words.notNumbers
				: words.minOverMax;
	const apply = () => {
		if (problem === undefined) onPick(draft.pick);
	};
	const input = (value: string, set: (v: string) => void, which: string) => (
		<input
			className="dd-fb-input"
			inputMode="decimal"
			aria-label={`${which} ${control.label.toLowerCase()}`}
			aria-invalid={problem !== undefined || undefined}
			aria-describedby={problem === undefined ? undefined : errorId}
			placeholder={which}
			value={value}
			onChange={(e) => {
				set(e.target.value);
			}}
			onKeyDown={(e) => {
				if (e.key === "Enter") apply();
			}}
		/>
	);
	return (
		<div className="dd-fb-number">
			{quick.length === 0 ? null : (
				<div className="dd-fb-presets">
					{quick.map((q) => {
						const on = JSON.stringify(q.pick) === JSON.stringify(pick);
						return (
							<button
								key={q.label}
								type="button"
								className="dd-fb-preset"
								aria-pressed={on}
								onClick={() => {
									onPick(q.pick);
								}}
							>
								{q.label}
							</button>
						);
					})}
				</div>
			)}
			<div className="dd-fb-range">
				{input(min, setMin, words.min)}
				<span>{words.to}</span>
				{input(max, setMax, words.max)}
				{unit === "" ? null : <span>{unit}</span>}
			</div>
			{problem === undefined ? null : (
				<p id={errorId} role="alert" className="dd-fb-error">
					{problem}
				</p>
			)}
			<button
				type="button"
				className="dd-fb-primary"
				disabled={problem !== undefined}
				onClick={apply}
			>
				{words.apply}
			</button>
		</div>
	);
}

/* ---------------------------------------------------------------- dates */

const monthText = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const dayName = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
const fullDay = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });

/** One month of days, Monday first, with keyboard moves (arrows, Home and End of the week). */
function Month({
	month,
	from,
	to,
	focus,
	onFocus,
	onPick,
	today,
}: {
	month: Date;
	from: Date | undefined;
	to: Date | undefined;
	focus: Date;
	onFocus: (d: Date) => void;
	onPick: (d: Date) => void;
	today: Date;
}) {
	const first = new Date(month.getFullYear(), month.getMonth(), 1, 12);
	const offset = (first.getDay() + 6) % 7;
	const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
	const cells: (Date | null)[] = [
		...Array.from({ length: offset }, () => null),
		...Array.from({ length: days }, (_, i) => addDays(first, i)),
	];
	const weeks: (Date | null)[][] = [];
	for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
	const monday = addDays(first, -offset);
	const inRange = (d: Date) => from !== undefined && to !== undefined && d >= from && d <= to;
	const onKey = (e: KeyboardEvent, d: Date) => {
		const step: Record<string, number> = {
			ArrowLeft: -1,
			ArrowRight: 1,
			ArrowUp: -7,
			ArrowDown: 7,
		};
		const by = step[e.key];
		if (by !== undefined) {
			e.preventDefault();
			onFocus(addDays(d, by));
		} else if (e.key === "Home") {
			e.preventDefault();
			onFocus(addDays(d, -((d.getDay() + 6) % 7)));
		} else if (e.key === "End") {
			e.preventDefault();
			onFocus(addDays(d, 6 - ((d.getDay() + 6) % 7)));
		}
	};
	return (
		<div className="dd-fb-month">
			<div className="dd-fb-month-title">{monthText.format(first)}</div>
			<table aria-label={monthText.format(first)}>
				<thead>
					<tr>
						{Array.from({ length: 7 }, (_, i) => (
							<th key={String(i)} scope="col" abbr={dayName.format(addDays(monday, i))}>
								{dayName.format(addDays(monday, i))}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{weeks.map((week) => (
						<tr key={week.find((d) => d !== null)?.toISOString()}>
							{Array.from({ length: 7 }, (_, i) => {
								const d = week[i];
								if (d === undefined || d === null) return <td key={String(i)} />;
								const isEdge =
									(from !== undefined && sameDay(d, from)) || (to !== undefined && sameDay(d, to));
								const after = d > today;
								return (
									<td key={isoDay(d)} data-in-range={isEdge || inRange(d) || undefined}>
										<button
											type="button"
											className="dd-fb-day"
											data-edge={isEdge || undefined}
											data-between={(inRange(d) && !isEdge) || undefined}
											data-today={sameDay(d, today) || undefined}
											disabled={after}
											aria-pressed={isEdge}
											tabIndex={sameDay(d, focus) ? 0 : -1}
											aria-label={fullDay.format(d)}
											ref={(el) => {
												if (
													el !== null &&
													sameDay(d, focus) &&
													el.ownerDocument.activeElement?.closest(".dd-fb-cal")
												)
													el.focus();
											}}
											onKeyDown={(e) => {
												onKey(e, d);
											}}
											onClick={() => {
												onPick(d);
											}}
										>
											{d.getDate()}
										</button>
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** A two-month calendar (one on a phone) for a range of whole days. */
function Calendar({
	initial,
	narrow,
	onChange,
}: {
	initial: { from: Date; to: Date } | undefined;
	narrow: boolean;
	onChange: (range: { from?: Date; to?: Date }) => void;
}) {
	const today = new Date();
	const [from, setFrom] = useState<Date | undefined>(initial?.from);
	const [to, setTo] = useState<Date | undefined>(initial?.to);
	const start =
		initial?.from ?? (narrow ? today : new Date(today.getFullYear(), today.getMonth() - 1, 1, 12));
	const [month, setMonth] = useState(new Date(start.getFullYear(), start.getMonth(), 1, 12));
	const [focus, setFocus] = useState(initial?.from ?? today);
	const shown = narrow
		? [month]
		: [month, new Date(month.getFullYear(), month.getMonth() + 1, 1, 12)];
	const move = (by: number) => {
		setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1, 12));
	};
	const onFocus = (d: Date) => {
		setFocus(d);
		const last = shown[shown.length - 1] ?? month;
		if (d < month) move(-1);
		else if (d > new Date(last.getFullYear(), last.getMonth() + 1, 0, 12)) move(1);
	};
	const onPick = (d: Date) => {
		setFocus(d);
		if (from === undefined || to !== undefined) {
			setFrom(d);
			setTo(undefined);
			onChange({ from: d });
		} else {
			const [a, b] = d < from ? [d, from] : [from, d];
			setFrom(a);
			setTo(b);
			onChange({ from: a, to: b });
		}
	};
	return (
		<div className="dd-fb-cal">
			<div className="dd-fb-cal-nav">
				<button
					type="button"
					className="dd-fb-icon-button"
					aria-label="Previous month"
					onClick={() => move(-1)}
				>
					‹
				</button>
				<button
					type="button"
					className="dd-fb-icon-button"
					aria-label="Next month"
					onClick={() => move(1)}
				>
					›
				</button>
			</div>
			<div className="dd-fb-months">
				{shown.map((m) => (
					<Month
						key={isoDay(m)}
						month={m}
						from={from}
						to={to}
						focus={focus}
						onFocus={onFocus}
						onPick={onPick}
						today={today}
					/>
				))}
			</div>
		</div>
	);
}

/** The date control's presets, then "each widget's own". */
export function PresetList({
	control,
	pick,
	onPick,
	extra,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
	extra?: React.ReactNode;
}) {
	const words = useWords();
	const rangeText = useRangeText();
	return (
		<div className="dd-fb-presets dd-fb-presets-dates">
			{control.presets.map((p) => (
				<button
					key={JSON.stringify(p)}
					type="button"
					className="dd-fb-preset"
					aria-pressed={pick !== undefined && JSON.stringify(pick) === JSON.stringify(p)}
					onClick={() => {
						onPick(p);
					}}
				>
					{rangeText(p)}
				</button>
			))}
			<button
				type="button"
				className="dd-fb-preset dd-fb-quiet"
				aria-pressed={pick === undefined}
				onClick={() => {
					onPick(undefined);
				}}
			>
				{words.widgetDates}
			</button>
			{extra}
		</div>
	);
}

/** Presets beside a calendar; the chosen days and the zone they are read in, below. */
export function DatePicker({
	control,
	pick,
	onPick,
	narrow,
}: {
	control: DateControl;
	pick: DateRange | undefined;
	onPick: (r: DateRange | undefined) => void;
	narrow: boolean;
}) {
	const words = useWords();
	const rangeText = useRangeText();
	const { timezone } = useBar();
	const initial =
		pick !== undefined && "from" in pick && DAY_ONLY.test(pick.from) && DAY_ONLY.test(pick.to)
			? (() => {
					const { first, last } = explicitDays(pick);
					return { from: first, to: last };
				})()
			: undefined;
	const [days, setDays] = useState<{ from?: Date; to?: Date }>(initial ?? {});
	const zone = timezone === undefined ? words.dashboardZone : timezone.replaceAll("_", " ");
	const ready = days.from !== undefined && days.to !== undefined;
	return (
		<div className="dd-fb-dates">
			<PresetList control={control} pick={pick} onPick={onPick} />
			<div className="dd-fb-dates-custom">
				<Calendar initial={initial} narrow={narrow} onChange={setDays} />
				<div className="dd-fb-foot">
					<span role="status" className="dd-fb-stack">
						<span>
							{ready && days.from !== undefined && days.to !== undefined
								? daysLabel(days.from, days.to)
								: pick === undefined
									? words.pickDays
									: rangeText(pick)}
						</span>
						<span className="dd-fb-quiet">{words.daysIn(zone)}</span>
					</span>
					<button
						type="button"
						className="dd-fb-primary"
						disabled={!ready}
						onClick={() => {
							if (days.from !== undefined && days.to !== undefined)
								onPick(daysPick(days.from, days.to));
						}}
					>
						{words.apply}
					</button>
				</div>
			</div>
		</div>
	);
}

/* ---------------------------------------------------------------- the operator */

/** The operator as its own small menu: what it is now, and the other choice beside it. */
export function OperatorMenu({
	label,
	pick,
	onChange,
}: {
	label: string;
	pick: ValuePick;
	onChange: (negative: boolean) => void;
}) {
	const words = useWords();
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const negative = isNegative(pick.op);
	const many = !isNone(pick) && pick.values.length > 1;
	const say = (neg: boolean) =>
		opWords(neg, many) === "is"
			? words.isWord
			: opWords(neg, many) === "is not"
				? words.isNotWord
				: opWords(neg, many) === "is any of"
					? words.isAnyOf
					: words.isNoneOf;
	return (
		<>
			<button
				ref={button}
				type="button"
				className="dd-fb-seg dd-fb-op"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-label={words.operator(label, say(negative))}
				onClick={() => {
					setOpen(!open);
				}}
			>
				{say(negative)}
			</button>
			<Popover anchor={button} open={open} onClose={() => setOpen(false)} label={label}>
				<div role="menu" aria-label={label} className="dd-fb-menu">
					{[false, true].map((neg) => (
						<button
							key={String(neg)}
							type="button"
							role="menuitemradio"
							aria-checked={neg === negative}
							className="dd-fb-preset"
							onClick={() => {
								onChange(neg);
								setOpen(false);
								button.current?.focus();
							}}
						>
							{say(neg)}
						</button>
					))}
				</div>
			</Popover>
		</>
	);
}
