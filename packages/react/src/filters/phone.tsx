import type { Control, DateRange } from "@derive-to/dashboards-core";
import { useState } from "react";
import { rangeOf, useBar, useRangeText, useWords, valuePickOf } from "./context";
import { chosenOf, isNumber, numberText, type ValuePick } from "./logic";
import { Sheet } from "./sheet";
import { useShortcuts } from "./state";
import { ValuesSummary } from "./values";

/** A filter in use on the phone row: its label and its pick, which opens it in the sheet. */
function Pill({ control, onOpen }: { control: Control; onOpen: () => void }) {
	const { fields, picks } = useBar();
	const rangeText = useRangeText();
	const values = control.kind === "filter" && !isNumber(control, fields);
	const said =
		control.kind === "date_range"
			? rangeText(rangeOf(picks, control.id) as DateRange)
			: numberText(valuePickOf(picks, control.id) as ValuePick, fields[control.id]?.unit ?? "");
	return (
		<button type="button" className="dd-fb-pill" onClick={onOpen}>
			<span className="dd-fb-quiet">{control.label}</span>
			{values ? (
				<ValuesSummary control={control} values={chosenOf(valuePickOf(picks, control.id))} />
			) : (
				<span>{said}</span>
			)}
		</button>
	);
}

/** On a phone: the filters in use in one row, and Filters, which opens the sheet. */
/** The phone row: Filters with how many are set, then a pill per filter in use. */
function PhoneRow({
	inUse,
	sheetOpen,
	onOpen,
}: {
	inUse: readonly Control[];
	sheetOpen: boolean;
	onOpen: (id: string | null) => void;
}) {
	const words = useWords();
	return (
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
				aria-expanded={sheetOpen}
				onClick={() => onOpen(null)}
			>
				{words.filters(inUse.length)}
			</button>
			<div className="dd-fb-scroll">
				{inUse.map((c) => (
					<Pill key={c.id} control={c} onOpen={() => onOpen(c.id)} />
				))}
			</div>
		</div>
	);
}

/** On a phone: the filters in use in one row, and Filters, which opens the sheet of every filter. */
export function PhoneBar({
	controls,
	removeLast,
	onReset,
}: {
	controls: readonly Control[];
	removeLast: () => void;
	onReset: () => void;
}) {
	const { picks } = useBar();
	const [sheet, setSheet] = useState(false);
	const [expanded, setExpanded] = useState<string | null>(null);
	const open = (id: string | null) => {
		setExpanded(id);
		setSheet(true);
	};
	useShortcuts(() => open(null), removeLast);
	return (
		<>
			<PhoneRow
				inUse={controls.filter((c) => picks[c.id] !== undefined)}
				sheetOpen={sheet}
				onOpen={open}
			/>
			<Sheet
				controls={controls}
				open={sheet}
				onClose={() => setSheet(false)}
				expanded={expanded}
				setExpanded={setExpanded}
				onReset={onReset}
			/>
		</>
	);
}
