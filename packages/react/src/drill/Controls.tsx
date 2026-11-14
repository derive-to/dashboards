import { useEffect, useState } from "react";
import { useDashboards } from "../context";
import { formatCell } from "../format";
import type { DrillController } from "./useDrill";

/** Breakdown's field picker, and a search in a field with more values than it draws. */
export function FieldPicker({ d }: { d: DrillController }) {
	const { messages } = useDashboards();
	const shown = d.shown;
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
				{shown.operands.map((o) => (
					<li key={o.entry}>
						<button
							type="button"
							className="dd-drill-bar-row"
							onClick={() => {
								d.openEntry(o.entry);
							}}
						>
							<span>{o.label}</span> <strong>{formatCell(o.value, {}, format)}</strong>
						</button>
					</li>
				))}
			</ul>
		</section>
	);
}
