import type { DateRange, RelativeRange } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { addDays, DAY_ONLY, fromIsoDay, isoDay, rangeLabel } from "../filters/days";
import { Chip } from "./Sections";
import type { RangeUnit } from "./words";

const UNITS: readonly RangeUnit[] = ["day", "week", "month", "quarter", "year"];
type Days = { from: string; last: string };

/** A rolling range as it stands, or a starting one: the last 6 months so far. */
const rollingOf = (r: DateRange): RelativeRange =>
	"from" in r ? { last: 6, unit: "month", includeCurrent: true } : r;

/** A fixed range's first and last day included, or the last 30 days when it has none. */
function daysOf(r: DateRange): Days {
	if ("from" in r && DAY_ONLY.test(r.from) && DAY_ONLY.test(r.to))
		return { from: r.from, last: isoDay(addDays(fromIsoDay(r.to), -1)) };
	const today = new Date();
	return { from: isoDay(addDays(today, -29)), last: isoDay(today) };
}

function UnitSelect(props: { unit: RangeUnit; onPick: (u: RangeUnit) => void }) {
	const { messages } = useDashboards();
	return (
		<select
			aria-label={messages.unit}
			value={props.unit}
			onChange={(e) => {
				props.onPick(e.target.value as RangeUnit);
			}}
		>
			{UNITS.map((u) => (
				<option key={u} value={u}>
					{messages.units[u]}
				</option>
			))}
		</select>
	);
}

function Rolling(props: { range: RelativeRange; onChange: (r: DateRange) => void }) {
	const { messages } = useDashboards();
	const r = props.range;
	const unit: RangeUnit = r.unit === "hour" ? "day" : r.unit;
	const set = (change: Partial<RelativeRange>) => {
		props.onChange({ ...r, unit, ...change });
	};
	return (
		<>
			<div className="dd-range-row">
				{messages.last}
				<input
					type="number"
					min={1}
					max={999}
					aria-label={messages.last}
					value={r.last}
					onChange={(e) => {
						const n = Math.trunc(Number(e.target.value));
						if (n >= 1 && n <= 999) set({ last: n });
					}}
				/>
				<UnitSelect unit={unit} onPick={(u) => set({ unit: u })} />
			</div>
			<div className="dd-chips">
				<Chip
					on={r.includeCurrent}
					label={messages.withCurrent(unit)}
					onClick={() => set({ includeCurrent: true })}
				/>
				<Chip
					on={!r.includeCurrent}
					label={messages.completeOnly(unit)}
					onClick={() => set({ includeCurrent: false })}
				/>
			</div>
		</>
	);
}

function Between(props: { range: DateRange; onChange: (r: DateRange) => void }) {
	const { messages } = useDashboards();
	const [days, setDays] = useState<Days>(() => daysOf(props.range));
	const wrong = days.from !== "" && days.last !== "" && days.last < days.from;
	const set = (next: Days) => {
		setDays(next);
		if (DAY_ONLY.test(next.from) && DAY_ONLY.test(next.last) && next.last >= next.from)
			props.onChange({ from: next.from, to: isoDay(addDays(fromIsoDay(next.last), 1)) });
	};
	return (
		<>
			<div className="dd-range-row">
				<input
					type="date"
					aria-label={messages.betweenDates}
					value={days.from}
					onChange={(e) => set({ ...days, from: e.target.value })}
				/>
				{messages.rangeTo}
				<input
					type="date"
					aria-label={messages.rangeTo}
					aria-invalid={wrong}
					value={days.last}
					onChange={(e) => set({ ...days, last: e.target.value })}
				/>
			</div>
			{wrong ? (
				<p className="dd-builder-error">{messages.endBeforeStart}</p>
			) : (
				<p className="dd-builder-note">{messages.bothDaysIncluded}</p>
			)}
		</>
	);
}

/** A range of the widget's own, inline: one that moves with today, or fixed days. */
export function RangeEditor(props: { range: DateRange; onChange: (r: DateRange) => void }) {
	const { messages, locale } = useDashboards();
	const [mode, setMode] = useState<"rolling" | "between">(
		"from" in props.range ? "between" : "rolling",
	);
	const pick = (next: "rolling" | "between") => {
		setMode(next);
		if (next === "rolling") props.onChange(rollingOf(props.range));
		else {
			const d = daysOf(props.range);
			props.onChange({ from: d.from, to: isoDay(addDays(fromIsoDay(d.last), 1)) });
		}
	};
	return (
		<div className="dd-inline">
			<div className="dd-chips">
				<Chip on={mode === "rolling"} label={messages.rolling} onClick={() => pick("rolling")} />
				<Chip
					on={mode === "between"}
					label={messages.betweenDates}
					onClick={() => pick("between")}
				/>
			</div>
			{mode === "rolling" ? (
				<Rolling range={rollingOf(props.range)} onChange={props.onChange} />
			) : (
				<Between range={props.range} onChange={props.onChange} />
			)}
			<p className="dd-builder-note">{rangeLabel(props.range, locale)}</p>
		</div>
	);
}
