import type { Grain } from "@derive-to/dashboards-core";
import { useEffect, useState } from "react";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import { formatFull } from "../headline";
import { TrendPeriod } from "./Notes";
import type { DrillController } from "./useDrill";
import { ENGLISH_DRILL } from "./words";

/**
 * One choice among a few, each a button and the one chosen pressed: every way to look at the
 * step is in view and one click away. A fieldset named for a screen reader; for the eye a word
 * before the buttons, which take a second line under the first button, never under the word.
 */
function Choice<T extends string>(props: {
	/** What is being chosen, as a screen reader hears it: "Break down by". */
	name: string;
	options: readonly { id: T; label: string }[];
	chosen: T | undefined;
	onPick: (id: T) => void;
}) {
	const { messages } = useDashboards();
	return (
		<fieldset className="dd-drill-by">
			<legend className="dd-sr-only">{props.name}</legend>
			<span aria-hidden="true">{messages.drillByShort ?? ENGLISH_DRILL.drillByShort}</span>
			<div className="dd-drill-chips">
				{props.options.map((option) => (
					<button
						key={option.id}
						type="button"
						className="dd-drill-chip"
						aria-pressed={option.id === props.chosen}
						onClick={() => {
							props.onPick(option.id);
						}}
					>
						{option.label}
					</button>
				))}
			</div>
		</fieldset>
	);
}

/** Over time's grain, and its range in words where that is not the selection's own. */
function TrendControls({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const shown = d.shown;
	if (shown?.by !== "trend") return null;
	const grains: readonly Grain[] = shown.grains ?? [];
	return (
		<div className="dd-drill-controls">
			{grains.length < 2 ? null : (
				<Choice
					name={messages.drillViews.trend}
					options={grains.map((id) => ({ id, label: messages.drillGrains[id] }))}
					chosen={shown.grain}
					onPick={(grain) => {
						d.setView({ by: "trend", grain });
					}}
				/>
			)}
			<TrendPeriod range={shown.range} summary={d.summary} />
		</div>
	);
}

/** Past this many fields a row of them is a wall: they go in a menu instead. */
const MOST_CHIPS = 8;

/**
 * Breakdown's field: each one it offers as a button, or a menu where there are too many to lay
 * out. A search in a field with more values than it draws; Over time's grain.
 */
export function FieldPicker({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const shown = d.shown;
	if (shown?.by === "trend") return <TrendControls d={d} />;
	if (shown?.by !== "breakdown") return null;
	const member = shown.member ?? "";
	const pick = (id: string) => {
		d.setView({ by: "breakdown", member: id });
	};
	return (
		<div className="dd-drill-controls">
			{shown.offered.length > MOST_CHIPS ? (
				<label className="dd-drill-by">
					{messages.drillBy}{" "}
					<select
						value={member}
						onChange={(e) => {
							pick(e.target.value);
						}}
					>
						{shown.offered.map((f) => (
							<option key={f.id} value={f.id}>
								{f.label}
							</option>
						))}
					</select>
				</label>
			) : (
				<Choice name={messages.drillBy} options={shown.offered} chosen={member} onPick={pick} />
			)}
			{shown.searchable === true ? (
				<Search d={d} member={member} text={shown.search ?? ""} />
			) : null}
		</div>
	);
}

/** A search in a field's values; it asks again a moment after the person stops typing. */
function Search({ d, member, text }: { d: DrillController; member: string; text: string }) {
	const { messages } = useDashboards();
	const [typed, setTyped] = useState(text);
	const { setView } = d;
	useEffect(() => {
		if (typed === text) return;
		const wait = setTimeout(() => {
			setView({ by: "breakdown", member, ...(typed === "" ? {} : { search: typed }) });
		}, 300);
		return () => {
			clearTimeout(wait);
		};
	}, [typed, text, member, setView]);
	return (
		<input
			type="search"
			className="dd-drill-search"
			aria-label={messages.drillSearch}
			placeholder={messages.drillSearch}
			value={typed}
			onChange={(e) => {
				setTyped(e.target.value);
			}}
			onKeyDown={(e) => {
				// Escape clears a search first; only an empty search lets Escape close the panel.
				if (e.key !== "Escape" || typed === "") return;
				e.stopPropagation();
				setTyped("");
			}}
		/>
	);
}

/** A ratio's Items: a toggle that lists only the rows its numerator counts. */
export function OnlyToggle({ d }: { d: DrillController }) {
	const format = useDashboards();
	const numerator = d.items.view?.numerator;
	if (numerator === undefined) return null;
	const count =
		numerator.count === undefined ? "" : formatCell(numerator.count, { type: "int" }, format);
	const only = numerator.only === true;
	return (
		<>
			<button
				type="button"
				className="dd-drill-only"
				aria-pressed={only}
				onClick={() => {
					d.setView(only ? { by: "items" } : { by: "items", numerator: true });
				}}
			>
				{format.messages.drillOnly(numerator.label, count)}
			</button>
			{numerator.unmarked === true ? (
				<p className="dd-tile-note">{format.messages.drillReasons.RATIO_UNMARKED}</p>
			) : null}
		</>
	);
}

/** A formula's parts: each measure it reads with its value, each opening its own drill. */
export function Operands({ d }: { d: DrillController }) {
	const format = useDashboards();
	const shown = d.shown;
	if (shown?.by !== "explanation") return null;
	return (
		<section>
			<h4>{format.messages.drillOperands}</h4>
			<ul className="dd-drill-operands">
				{shown.operands.map((o) => {
					const body = (
						<>
							<span>
								{o.label}{" "}
								<span className="dd-drill-scope">{format.messages.drillScope[o.scope]}</span>
							</span>{" "}
							{/* As the header writes a value in full: a rate as a percent, an amount in its unit. */}
							<strong>{formatFull(o.value, o.column ?? {}, format)}</strong>
						</>
					);
					const state = o.state;
					return (
						<li key={`${o.entry}-${o.scope}`}>
							{state === undefined || !o.can.ok ? (
								<div className="dd-drill-bar-row">{body}</div>
							) : (
								<button
									type="button"
									className="dd-drill-bar-row"
									onClick={() => {
										d.openState(state);
									}}
								>
									{body}
								</button>
							)}
						</li>
					);
				})}
			</ul>
		</section>
	);
}
