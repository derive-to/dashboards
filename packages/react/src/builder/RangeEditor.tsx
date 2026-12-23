import { type DateRange, isDateOnly, type RelativeRange } from "@derive-to/dashboards-core";
import { useState } from "react";
import { useDashboards } from "../context";
import { ChoiceMenu } from "../filters/choice-menu";
import { addDays, fromIsoDay, isoDay } from "../filters/days";
import { Checkbox, Input } from "../primitives";
import type { RangeUnit } from "./words";

const UNITS: readonly RangeUnit[] = ["minute", "hour", "day", "week", "month", "quarter", "year"];
/** The most of a unit a range is written in: a day of minutes, a week of hours. More is days. */
const mostOf = (unit: RangeUnit) => (unit === "minute" ? 1440 : unit === "hour" ? 168 : 999);
type Days = { from: string; last: string };

/** What a range counted back from now ends with: this minute, or today. */
const rolledTo = (unit: RangeUnit) => (unit === "minute" || unit === "hour" ? "minute" : "day");

/** A rolling range as it stands, or a starting one: the last 6 months so far. */
const rollingOf = (r: DateRange): RelativeRange =>
	"from" in r ? { last: 6, unit: "month", includeCurrent: true } : r;

/** A fixed range's first and last day included, or the last 30 days when it has none. */
function daysOf(r: DateRange): Days {
	if ("from" in r && isDateOnly(r.from) && isDateOnly(r.to))
		return { from: r.from, last: isoDay(addDays(fromIsoDay(r.to), -1)) };
	const today = new Date();
	return { from: isoDay(addDays(today, -29)), last: isoDay(today) };
}

function UnitSelect(props: { unit: RangeUnit; onPick: (u: RangeUnit) => void }) {
	const { messages } = useDashboards();
	return (
		<ChoiceMenu
			label={messages.unit}
			items={UNITS.map((u) => ({ id: u, label: messages.units[u] }))}
			chosen={props.unit}
			onPick={props.onPick}
		/>
	);
}

function Rolling(props: { range: RelativeRange; onChange: (r: DateRange) => void }) {
	const { messages } = useDashboards();
	const r = props.range;
	const unit: RangeUnit = r.unit;
	const set = (change: Partial<RelativeRange>) => {
		const next = { ...r, unit, ...change };
		props.onChange({ ...next, last: Math.min(next.last, mostOf(next.unit)) });
	};
	return (
		<>
			<div className="dd-custom-row">
				{messages.last}
				<Input
					type="number"
					className="dd-control"
					min={1}
					max={mostOf(unit)}
					aria-label={messages.last}
					value={r.last}
					onChange={(e) => {
						const n = Math.trunc(Number(e.target.value));
						if (n >= 1) set({ last: n });
					}}
				/>
				<UnitSelect
					unit={unit}
					onPick={(u) => {
						set({ unit: u });
					}}
				/>
			</div>
			<Checkbox
				checked={r.includeCurrent}
				onChange={(checked) => {
					set({ includeCurrent: checked });
				}}
			>
				{messages.withCurrent(r.rolling === true ? rolledTo(unit) : unit)}
			</Checkbox>
		</>
	);
}

function Between(props: { range: DateRange; onChange: (r: DateRange) => void }) {
	const { messages } = useDashboards();
	const [days, setDays] = useState<Days>(() => daysOf(props.range));
	// A range set from outside (the dashboard's, an undo) shows its own days; the fields' own
	// change comes back as the days already shown, and is left as typed.
	const [seen, setSeen] = useState(props.range);
	if (JSON.stringify(seen) !== JSON.stringify(props.range)) {
		setSeen(props.range);
		const given = daysOf(props.range);
		if (given.from !== days.from || given.last !== days.last) setDays(given);
	}
	const wrong = days.from !== "" && days.last !== "" && days.last < days.from;
	const set = (next: Days) => {
		setDays(next);
		if (isDateOnly(next.from) && isDateOnly(next.last) && next.last >= next.from)
			props.onChange({ from: next.from, to: isoDay(addDays(fromIsoDay(next.last), 1)) });
	};
	return (
		<>
			<div className="dd-custom-dates">
				<span className="dd-form-label">{messages.fromDay}</span>
				<Input
					type="date"
					className="dd-control"
					aria-label={messages.betweenDates}
					value={days.from}
					onChange={(e) => {
						set({ ...days, from: e.target.value });
					}}
				/>
				<span className="dd-form-label">{messages.toDay}</span>
				<Input
					type="date"
					className="dd-control"
					aria-label={messages.rangeTo}
					aria-invalid={wrong}
					value={days.last}
					onChange={(e) => {
						set({ ...days, last: e.target.value });
					}}
				/>
			</div>
			{wrong ? <p className="dd-builder-error">{messages.endBeforeStart}</p> : null}
		</>
	);
}

/** A range of the widget's own, inline: one that moves with today, or fixed days. */
export function RangeEditor(props: { range: DateRange; onChange: (r: DateRange) => void }) {
	const { messages } = useDashboards();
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
		<div className="dd-custom">
			<span className="dd-seg">
				{(["rolling", "between"] as const).map((m) => (
					<button
						key={m}
						type="button"
						aria-pressed={mode === m}
						onClick={() => {
							pick(m);
						}}
					>
						{m === "rolling" ? messages.rolling : messages.betweenDates}
					</button>
				))}
			</span>
			{mode === "rolling" ? (
				<Rolling range={rollingOf(props.range)} onChange={props.onChange} />
			) : (
				<Between range={props.range} onChange={props.onChange} />
			)}
		</div>
	);
}
