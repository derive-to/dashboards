import type { Control, Picks } from "@derive-to/dashboards-core";
import { useRef, useState } from "react";
import type { Held } from "../held";
import { useBar, useSummary, useWords, valuePickOf } from "./context";
import { useDates } from "./dates-said";
import { chosenOf, isNegative, isNumber } from "./logic";
import { numberText } from "./numbers";
import { Sheet } from "./sheet";
import { useShortcuts } from "./state";
import { ValuesSummary } from "./values";

/**
 * A date control's pick, or with none the dashboard's dates, and those dates beside a pick that
 * names none; a number filter's pick, said short.
 */
function PickText({ control, said }: { control: Control; said: string | undefined }) {
	const { fields, picks } = useBar();
	const { text, beside } = useDates(control, said);
	if (control.kind === "date_range")
		return (
			<>
				<span data-unset={(said === undefined && beside === undefined) || undefined}>{text}</span>
				{beside === undefined ? null : <span className="dd-fb-span">{beside}</span>}
			</>
		);
	const pick = valuePickOf(picks, control.id);
	return (
		<span>{pick === undefined ? null : numberText(pick, fields[control.id]?.unit ?? "")}</span>
	);
}

/**
 * A filter in use on the phone row: its label and its pick, which opens it in the sheet. The
 * date control is always there, set or not, as on a wide screen: it is where the dashboard's
 * dates are read.
 */
function Pill({ control, onOpen }: { control: Control; onOpen: () => void }) {
	const { fields, picks } = useBar();
	const words = useWords();
	const said = useSummary()(control);
	const { spoken, dates } = useDates(control, said);
	const pick = valuePickOf(picks, control.id);
	const values = control.kind === "filter" && pick !== undefined && !isNumber(control, fields);
	return (
		// The full sentence for screen readers; the pill shows it short, "not" kept for exclusions.
		<button
			type="button"
			className="dd-fb-pill"
			aria-label={`${control.label} ${spoken}`}
			onClick={onOpen}
		>
			{/* Dates say what they are: the field's name before them is kept for the ear alone. */}
			{dates === true ? null : <span className="dd-fb-quiet">{control.label}</span>}
			{values && isNegative(pick.op) ? (
				<span className="dd-fb-quiet">{words.isNotWord}</span>
			) : null}
			{values ? (
				<ValuesSummary control={control} values={chosenOf(pick)} />
			) : (
				<PickText control={control} said={said} />
			)}
		</button>
	);
}

/** The phone row: Filters with how many are set, then the date control and a pill per filter in use. */
function PhoneRow({
	row,
	set,
	inUse,
	sheetOpen,
	onOpen,
}: {
	row: Held<HTMLDivElement>;
	set: number;
	inUse: readonly Control[];
	sheetOpen: boolean;
	onOpen: (id: string | null) => void;
}) {
	const words = useWords();
	return (
		<div
			className="dd-fb dd-fb-bar"
			ref={row}
			data-narrow
			role="toolbar"
			aria-label={words.filters(set)}
		>
			<button
				type="button"
				className="dd-fb-add"
				aria-haspopup="dialog"
				aria-expanded={sheetOpen}
				onClick={() => {
					onOpen(null);
				}}
			>
				{words.filters(set)}
			</button>
			<div className="dd-fb-scroll">
				{inUse.map((c) => (
					<Pill
						key={c.id}
						control={c}
						onOpen={() => {
							onOpen(c.id);
						}}
					/>
				))}
			</div>
		</div>
	);
}

/**
 * The pills of the phone row: the date control first, set or not, as on a wide screen, then the
 * filters in use in the order the dashboard lists them.
 */
function shownOf(controls: readonly Control[], picks: Picks): Control[] {
	const dates = controls.filter((c) => c.kind === "date_range");
	const set = controls.filter((c) => c.kind !== "date_range" && picks[c.id] !== undefined);
	return [...dates, ...set];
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
	const row = useRef<HTMLDivElement>(null);
	const [sheet, setSheet] = useState(false);
	const [expanded, setExpanded] = useState<string | null>(null);
	const open = (id: string | null) => {
		setExpanded(id);
		setSheet(true);
	};
	useShortcuts(() => {
		open(null);
	}, removeLast);
	return (
		<>
			<PhoneRow
				row={row}
				set={controls.filter((c) => picks[c.id] !== undefined).length}
				inUse={shownOf(controls, picks)}
				sheetOpen={sheet}
				onOpen={open}
			/>
			<Sheet
				anchor={row}
				controls={controls}
				open={sheet}
				onClose={() => {
					setSheet(false);
				}}
				expanded={expanded}
				setExpanded={setExpanded}
				onReset={onReset}
			/>
		</>
	);
}
