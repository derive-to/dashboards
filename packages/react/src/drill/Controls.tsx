import type { Grain } from "@derive-to/dashboards-core";
import { useEffect, useState } from "react";
import { useDashboards } from "../context";
import { formatCell, formatInstantAt } from "../format";
import type { DrillController } from "./useDrill";

/** Over time's range in words and its grain picker. */
function TrendControls({ d }: { d: DrillController }) {
	const format = useDashboards();
	const { messages } = format;
	const shown = d.shown;
	if (shown?.by !== "trend") return null;
	const zone = d.summary?.receipt.calendar.timezone;
	const range = shown.range;
	const day = (text: string) => formatInstantAt(text, "day", format.locale, zone);
	return (
		<div className="dd-drill-controls">
			{range === undefined ? null : (
				<span className="dd-drill-range">
					{messages.drillRange(day(range.from), day(range.to))}
				</span>
			)}
			{(shown.grains ?? []).length < 2 ? null : (
				<label className="dd-drill-by">
					<span className="dd-sr-only">{messages.drillViews.trend}</span>
					<select
						value={shown.grain ?? ""}
						onChange={(e) => {
							// The options are the grains the server offered.
							// oxlint-disable-next-line typescript/no-unsafe-type-assertion
							d.setView({ by: "trend", grain: e.target.value as Grain });
						}}
					>
						{(shown.grains ?? []).map((g) => (
							<option key={g} value={g}>
								{messages.drillGrains[g]}
							</option>
						))}
					</select>
				</label>
			)}
		</div>
	);
}

/** Breakdown's field picker, and a search in a field with more values than it draws; Over time's grain. */
export function FieldPicker({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const shown = d.shown;
	if (shown?.by === "trend") return <TrendControls d={d} />;
	if (shown?.by !== "breakdown") return null;
	const member = shown.member ?? "";
	return (
		<div className="dd-drill-controls">
			<label className="dd-drill-by">
				{messages.drillBy}{" "}
				<select
					value={member}
					onChange={(e) => {
						d.setView({ by: "breakdown", member: e.target.value });
					}}
				>
					{shown.offered.map((f) => (
						<option key={f.id} value={f.id}>
							{f.label}
						</option>
					))}
				</select>
			</label>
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
							<strong>{formatCell(o.value, {}, format)}</strong>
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
