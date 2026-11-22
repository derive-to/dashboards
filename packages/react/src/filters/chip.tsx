import type { Control } from "@derive-to/dashboards-core";
import { useRef } from "react";
import { rangeOf, useBar, useSummary, useWords, valuePickOf } from "./context";
import { DatePicker } from "./dates";
import { useDates } from "./dates-said";
import { chosenOf, flipped, isNumber, toggled } from "./logic";
import { NumberPicker } from "./number";
import { OperatorMenu } from "./operator";
import { Popover } from "./popover";
import { ValueList, ValuesSummary } from "./values";

/** A control's icon from the host, if any. */
export function Icon({ control }: { control: Control }) {
	const Own = useBar().options.icons?.[control.id];
	return Own === undefined ? null : <Own className="dd-fb-icon" aria-hidden />;
}

/** The picker for one control: values, a number range, or dates. Picking a range closes it. */
export function Picker({
	control,
	narrow,
	close,
}: {
	control: Control;
	narrow: boolean;
	close: () => void;
}) {
	const { fields, picks, setPick } = useBar();
	const done = (pick: Parameters<typeof setPick>[1]) => {
		setPick(control.id, pick);
		close();
	};
	if (control.kind === "date_range")
		return (
			<DatePicker
				control={control}
				pick={rangeOf(picks, control.id)}
				narrow={narrow}
				onPick={done}
			/>
		);
	if (control.kind !== "filter") return null;
	const pick = valuePickOf(picks, control.id);
	if (isNumber(control, fields))
		return <NumberPicker control={control} pick={pick} onPick={done} />;
	return (
		<ValueList
			control={control}
			pick={pick}
			onToggle={(v) => {
				setPick(control.id, toggled(control, pick, v));
				// A list that takes one value is done once it has one.
				if (!control.multi) close();
			}}
			onClear={() => {
				setPick(control.id, undefined);
			}}
		/>
	);
}

/** What a chip's value segment shows: the chosen values with their marks, or the pick in words. */
function ChipValue({ control, said }: { control: Control; said: string | undefined }) {
	const { fields, picks } = useBar();
	const pick = valuePickOf(picks, control.id);
	const { text, beside } = useDates(control, said);
	if (control.kind === "filter" && pick !== undefined && !isNumber(control, fields))
		return <ValuesSummary control={control} values={chosenOf(pick)} />;
	return (
		<>
			{text}
			{beside === undefined ? null : <span className="dd-fb-span">{beside}</span>}
		</>
	);
}

function FieldSegment({
	control,
	open,
	toggle,
}: {
	control: Control;
	open: boolean;
	toggle: () => void;
}) {
	const words = useWords();
	return (
		<button
			type="button"
			className="dd-fb-seg dd-fb-field"
			aria-haspopup="dialog"
			aria-expanded={open}
			aria-label={words.field(control.label)}
			onClick={toggle}
		>
			<Icon control={control} />
			{control.label}
		</button>
	);
}

function RemoveSegment({ control }: { control: Control }) {
	const words = useWords();
	const { setPick } = useBar();
	return (
		<button
			type="button"
			className="dd-fb-seg dd-fb-remove"
			aria-label={words.remove(control.label)}
			onClick={() => {
				setPick(control.id, undefined);
			}}
		>
			<span aria-hidden>×</span>
		</button>
	);
}

/** A set filter (or the date control, set or not): field, operator, values, remove. */
function SetChip({
	control,
	said,
	open,
	toggle,
}: {
	control: Control;
	said: string | undefined;
	open: boolean;
	toggle: () => void;
}) {
	const words = useWords();
	const { fields, picks, setPick } = useBar();
	const pick = valuePickOf(picks, control.id);
	const operator = control.kind === "filter" && pick !== undefined && !isNumber(control, fields);
	const { spoken: now, beside, dates } = useDates(control, said);
	// Nothing picked, and no more said than the dashboard's dates: quieter than a pick. Dates
	// named in words ("Last 13 weeks") are in ink, the dates beside them quiet.
	const unset = said === undefined && beside === undefined;
	return (
		<fieldset
			className="dd-fb-chip"
			data-dates={control.kind === "date_range" ? "" : undefined}
			aria-label={`${control.label} ${now}`}
		>
			{/* Dates say what they are: the field's name before them is kept for the ear alone. */}
			{dates === true ? null : <FieldSegment control={control} open={open} toggle={toggle} />}
			{operator ? (
				<OperatorMenu
					control={control}
					pick={pick}
					onChange={(neg) => {
						setPick(control.id, flipped(control, pick, neg));
					}}
				/>
			) : null}
			<button
				type="button"
				className="dd-fb-seg dd-fb-value"
				data-unset={unset || undefined}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-label={words.changeValues(control.label, now)}
				onClick={toggle}
			>
				<ChipValue control={control} said={said} />
			</button>
			{said === undefined ? null : <RemoveSegment control={control} />}
		</fieldset>
	);
}

/**
 * A control on the bar: a quiet button while nothing is set, a chip once it is. Both share one
 * anchor and one panel, so the picker keeps its search, order and place when the first value
 * turns one into the other.
 */
export function Chip({
	control,
	open,
	setOpen,
}: {
	control: Control;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const words = useWords();
	const said = useSummary()(control);
	const anchor = useRef<HTMLDivElement>(null);
	const toggle = () => {
		setOpen(!open);
	};
	const close = () => {
		setOpen(false);
	};
	return (
		<div ref={anchor} className="dd-fb-slot">
			{said === undefined && control.kind !== "date_range" ? (
				<button
					type="button"
					className="dd-fb-unset"
					aria-haspopup="dialog"
					aria-expanded={open}
					aria-label={words.filterBy(control.label)}
					onClick={toggle}
				>
					<Icon control={control} />
					{control.label}
				</button>
			) : (
				<SetChip control={control} said={said} open={open} toggle={toggle} />
			)}
			<Popover anchor={anchor} open={open} onClose={close} label={control.label}>
				<Picker control={control} narrow={false} close={close} />
			</Popover>
		</div>
	);
}
