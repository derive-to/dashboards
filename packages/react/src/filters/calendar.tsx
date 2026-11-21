import { type KeyboardEvent, useState } from "react";
import { useBar, useLocale, useWords } from "./context";
import {
	addDays,
	dateFormat,
	isoDay,
	monthEnd,
	monthStart,
	sameDay,
	todayIn,
	weekday,
} from "./days";

/** What every day of a calendar needs: the range so far, the day with focus, and the moves. */
type Days = {
	from: Date | undefined;
	to: Date | undefined;
	focus: Date;
	today: Date;
	/** The last day that can be picked: today, or none where the dashboard holds days to come. */
	last: Date | undefined;
	locale: string | undefined;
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
				aria-pressed={marks.edge}
				// A day to come cannot be picked: every day is at noon, so a later one is a later day.
				disabled={days.last !== undefined && d > days.last}
				tabIndex={focused ? 0 : -1}
				aria-label={dateFormat(days.locale, { dateStyle: "full" }).format(d)}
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
	const title = dateFormat(days.locale, { month: "long", year: "numeric" }).format(month);
	const dayName = dateFormat(days.locale, { weekday: "narrow" });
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
/** The same day of the month in another month, the last day when it has fewer. */
const sameDayIn = (d: Date, month: Date) =>
	new Date(
		month.getFullYear(),
		month.getMonth(),
		Math.min(d.getDate(), monthEnd(month).getDate()),
		12,
	);

/** A day, or the last day that can be picked when it is after that one. */
const upTo = (d: Date, last: Date | undefined) => (last !== undefined && d > last ? last : d);

function useRange(initial: { from: Date; to: Date } | undefined, narrow: boolean) {
	// "Today" is the dashboard's: its zone is the one calendar days are read in.
	const bar = useBar();
	const today = todayIn(bar.timezone);
	// A dashboard of what happened has nothing after today; one of what is planned says so.
	const last = bar.options.futureDays === true ? undefined : today;
	const [range, setRange] = useState<{ from?: Date; to?: Date }>(initial ?? {});
	// The keyboard's day starts where the range picked starts, or at the last day that can be
	// picked when the range starts after it (a shared link, a default in code): it never rests
	// on a day that cannot be pressed, and the months shown are the ones that hold it.
	const start = upTo(initial?.from ?? today, last);
	const [month, setMonth] = useState(() =>
		monthStart(start, initial === undefined && !narrow ? -1 : 0),
	);
	const [focus, setFocus] = useState(start);
	const shown = narrow ? [month] : [month, monthStart(month, 1)];
	// The keyboard's day stops at the last day that can be picked: it never rests on one that cannot.
	const onFocus = (to: Date) => {
		const d = upTo(to, last);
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
	// The month buttons carry the keyboard's day along, so a day can always take focus.
	const turn = (by: number) => {
		setMonth(monthStart(month, by));
		setFocus(upTo(sameDayIn(focus, monthStart(focus, by)), last));
	};
	// With the last month that holds a day to pick in sight, there is no month to turn to.
	const ended = last !== undefined && monthEnd(shown.at(-1) ?? month) >= last;
	return { today, last, range, month, turn, ended, focus, shown, onFocus, pickDay };
}

function MonthNav({ onTurn, ended }: { onTurn: (by: number) => void; ended: boolean }) {
	const words = useWords();
	return (
		<div className="dd-fb-cal-nav">
			<button
				type="button"
				className="dd-fb-icon-button"
				aria-label={words.previousMonth}
				onClick={() => {
					onTurn(-1);
				}}
			>
				‹
			</button>
			<button
				type="button"
				className="dd-fb-icon-button"
				aria-label={words.nextMonth}
				disabled={ended}
				onClick={() => {
					onTurn(1);
				}}
			>
				›
			</button>
		</div>
	);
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
	const locale = useLocale();
	const cal = useRange(initial, narrow);
	const days: Days = {
		from: cal.range.from,
		to: cal.range.to,
		focus: cal.focus,
		today: cal.today,
		last: cal.last,
		locale,
		onFocus: cal.onFocus,
		onPick: (d) => {
			onChange(cal.pickDay(d));
		},
	};
	return (
		<div className="dd-fb-cal">
			<MonthNav onTurn={cal.turn} ended={cal.ended} />
			<div className="dd-fb-months">
				{cal.shown.map((m) => (
					<Month key={isoDay(m)} month={m} days={days} />
				))}
			</div>
		</div>
	);
}
