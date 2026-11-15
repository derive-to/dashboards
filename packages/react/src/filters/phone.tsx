import type { Control, DateRange } from "@derive-to/dashboards-core";
import { useState } from "react";
import { rangeOf, useBar, useRangeText, useSummary, useWords, valuePickOf } from "./context";
import { chosenOf, isNegative, isNumber, type ValuePick } from "./logic";
import { numberText } from "./numbers";
import { Sheet } from "./sheet";
import { useShortcuts } from "./state";
import { ValuesSummary } from "./values";

/** A filter in use on the phone row: its label and its pick, which opens it in the sheet. */
function Pill({ control, onOpen }: { control: Control; onOpen: () => void }) {
	const { fields, picks } = useBar();
	const words = useWords();
	const rangeText = useRangeText();
	const said = useSummary()(control);
	const pick = valuePickOf(picks, control.id);
	const values = control.kind === "filter" && pick !== undefined && !isNumber(control, fields);
	return (
		// The full sentence for screen readers; the pill shows it short, "not" kept for exclusions.
		<button
			type="button"
			className="dd-fb-pill"
			aria-label={`${control.label} ${said ?? ""}`}
			onClick={onOpen}
		>
			<span className="dd-fb-quiet">{control.label}</span>
			{values && isNegative(pick.op) ? (
				<span className="dd-fb-quiet">{words.isNotWord}</span>
			) : null}
			{values ? (
				<ValuesSummary control={control} values={chosenOf(pick)} />
			) : (
				<span>
					{control.kind === "date_range"
						? rangeText(rangeOf(picks, control.id) as DateRange)
						: numberText(pick as ValuePick, fields[control.id]?.unit ?? "")}
				</span>
			)}
		</button>
	);
}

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
