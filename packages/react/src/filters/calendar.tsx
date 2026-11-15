import { type KeyboardEvent, useState } from "react";
import { useWords } from "./context";
import { addDays, isoDay, monthEnd, monthStart, sameDay, weekday } from "./days";

const monthText = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
const dayName = new Intl.DateTimeFormat(undefined, { weekday: "narrow" });
const fullDay = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });

/** What every day of a calendar needs: the range so far, the day with focus, and the moves. */
type Days = {
	from: Date | undefined;
	to: Date | undefined;
	focus: Date;
	today: Date;
	onFocus: (d: Date) => void;
	onPick: (d: Date) => void;
};

/** A month's days in weeks from Monday, with empty cells before the first. */
function weeksOf(month: Date): (Date | null)[][] {
	const first = monthStart(month);
	const cells: (Date | null)[] = [
		...Array.from({ length: weekday(first) }, () => null),
		...Array.from({ length: monthEnd(month).getDate() }, (_, i) => addDays(first, i)),
	];
	return Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) =>
		cells.slice(w * 7, w * 7 + 7),
	);
}

const STEPS: Readonly<Record<string, number>> = {
	ArrowLeft: -1,
	ArrowRight: 1,
	ArrowUp: -7,
	ArrowDown: 7,
};

/** Where a key moves focus from a day: arrows by a day or a week, Home and End to the week's ends. */
function moved(key: string, d: Date): Date | undefined {
	const by = STEPS[key];
	if (by !== undefined) return addDays(d, by);
	if (key === "Home") return addDays(d, -weekday(d));
	return key === "End" ? addDays(d, 6 - weekday(d)) : undefined;
}

/** How a day looks: an edge of the range, between them, today. */
function inRange(d: Date, from: Date | undefined, to: Date | undefined) {
	const edge = (from !== undefined && sameDay(d, from)) || (to !== undefined && sameDay(d, to));
	return { edge, between: from !== undefined && to !== undefined && d > from && d < to };
}

function dayMarks(d: Date, days: Days) {
	const { edge, between } = inRange(d, days.from, days.to);
	return {
		edge,
		cell: { "data-in-range": edge || between || undefined },
		day: {
			"data-edge": edge || undefined,
			"data-between": between || undefined,
			"data-today": sameDay(d, days.today) || undefined,
		},
	};
}

function Day({ d, days }: { d: Date; days: Days }) {
	const marks = dayMarks(d, days);
	const focused = sameDay(d, days.focus);
	const onKey = (e: KeyboardEvent) => {
		const next = moved(e.key, d);
		if (next === undefined) return;
		e.preventDefault();
		days.onFocus(next);
	};
	return (
		<td {...marks.cell}>
			<button
				type="button"
				className="dd-fb-day"
				{...marks.day}
				disabled={d > days.today}
				aria-pressed={marks.edge}
				tabIndex={focused ? 0 : -1}
				aria-label={fullDay.format(d)}
				ref={(el) => {
					// Keyboard moves carry focus along; a calendar that just opened leaves it alone.
					if (focused && el?.ownerDocument.activeElement?.closest(".dd-fb-cal")) el.focus();
				}}
				onKeyDown={onKey}
				onClick={() => {
					days.onPick(d);
				}}
			>
				{d.getDate()}
			</button>
		</td>
	);
}

/** One month of days, Monday first. */
function Month({ month, days }: { month: Date; days: Days }) {
	const title = monthText.format(month);
	const monday = addDays(monthStart(month), -weekday(monthStart(month)));
	return (
		<div className="dd-fb-month">
			<div className="dd-fb-month-title">{title}</div>
			<table aria-label={title}>
				<thead>
					<tr>
						{Array.from({ length: 7 }, (_, i) => {
							const name = dayName.format(addDays(monday, i));
							return (
								<th key={String(i)} scope="col" abbr={name}>
									{name}
								</th>
							);
						})}
					</tr>
				</thead>
				<tbody>
					{weeksOf(month).map((week, w) => (
						<tr key={String(w)}>
							{week.map((d, i) =>
								d === null ? <td key={String(i)} /> : <Day key={isoDay(d)} d={d} days={days} />,
							)}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** The calendar's state: the range so far (first click, then second), the month shown, focus. */
function useRange(initial: { from: Date; to: Date } | undefined, narrow: boolean) {
	const today = new Date();
	const [range, setRange] = useState<{ from?: Date; to?: Date }>(initial ?? {});
	const [month, setMonth] = useState(() =>
		monthStart(initial?.from ?? today, initial === undefined && !narrow ? -1 : 0),
	);
	const [focus, setFocus] = useState(initial?.from ?? today);
	const shown = narrow ? [month] : [month, monthStart(month, 1)];
	const onFocus = (d: Date) => {
		setFocus(d);
		if (d < month) setMonth(monthStart(month, -1));
		else if (d > monthEnd(shown.at(-1) ?? month)) setMonth(monthStart(month, 1));
	};
	const pickDay = (d: Date) => {
		setFocus(d);
		const { from, to } = range;
		const next =
			from === undefined || to !== undefined
				? { from: d }
				: d < from
					? { from: d, to: from }
					: { from, to: d };
		setRange(next);
		return next;
	};
	return { today, range, month, setMonth, focus, shown, onFocus, pickDay };
}

/** A two-month calendar (one on a phone) for a range of whole days. */
export function Calendar({
	initial,
	narrow,
	onChange,
}: {
	initial: { from: Date; to: Date } | undefined;
	narrow: boolean;
	onChange: (range: { from?: Date; to?: Date }) => void;
}) {
	const words = useWords();
	const cal = useRange(initial, narrow);
	const days: Days = {
		from: cal.range.from,
		to: cal.range.to,
		focus: cal.focus,
		today: cal.today,
		onFocus: cal.onFocus,
		onPick: (d) => {
			onChange(cal.pickDay(d));
		},
	};
	return (
		<div className="dd-fb-cal">
			<div className="dd-fb-cal-nav">
				<button
					type="button"
					className="dd-fb-icon-button"
					aria-label={words.previousMonth}
					onClick={() => cal.setMonth(monthStart(cal.month, -1))}
				>
					‹
				</button>
				<button
					type="button"
					className="dd-fb-icon-button"
					aria-label={words.nextMonth}
					onClick={() => cal.setMonth(monthStart(cal.month, 1))}
				>
					›
				</button>
			</div>
			<div className="dd-fb-months">
				{cal.shown.map((m) => (
					<Month key={isoDay(m)} month={m} days={days} />
				))}
			</div>
		</div>
	);
}
