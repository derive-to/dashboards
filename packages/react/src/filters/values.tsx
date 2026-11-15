import type { Control, Primitive } from "@derive-to/dashboards-core";
import { type ReactNode, useMemo, useState } from "react";
import { useBar, useFormat, useWords } from "./context";
import { useControlValues, useDebounced } from "./hooks";
import { Combobox } from "./listbox";
import { chosenOf, type FilterControl, offersNone, type ValuePick } from "./logic";

/** What sits before a value: the host's mark, else a dot in the value's tone from the model. */
export function Mark({ control, value }: { control: Control; value: Primitive }) {
	const { fields, options } = useBar();
	const own = options.renderMark?.(control, value);
	if (own !== undefined) return <>{own}</>;
	const tones = fields[control.id]?.tones;
	if (tones === undefined || value === null) return null;
	return <span aria-hidden className="dd-fb-dot" data-tone={tones[String(value)] ?? "neutral"} />;
}

/** The first chosen value with its mark, and how many more: "● Review +1". */
export function ValuesSummary({
	control,
	values,
}: {
	control: Control;
	values: readonly Primitive[];
}) {
	const format = useFormat();
	const [first] = values;
	if (first === undefined) return null;
	return (
		<>
			<span className="dd-fb-marks">
				{values.slice(0, 3).map((v) => (
					<Mark key={String(v)} control={control} value={v} />
				))}
			</span>
			<span className="dd-fb-value-text">{format(control, first)}</span>
			{values.length > 1 ? <span className="dd-fb-more">+{String(values.length - 1)}</span> : null}
		</>
	);
}

/**
 * The values to list for a search: those chosen when the list opened first (so nothing moves
 * while it is open), then the rest, then None where the control offers it. Results that no longer
 * match the typed words are never offered.
 */
function useShownValues(control: FilterControl, chosen: readonly Primitive[], query: string) {
	const format = useFormat();
	const searched = useDebounced(query, 150);
	// A control's own list is searched here by what it shows ("Yes", a name for an id); a lookup
	// is searched on the server, which matches stored values, so either may match.
	const own = typeof control.values === "object";
	const read = useControlValues(control, { search: own ? "" : searched, limit: 50 });
	const [pinned] = useState(() => chosen);
	const needle = query.trim().toLowerCase();
	const shown = useMemo(() => {
		const none = offersNone(control);
		const rest = read.values.filter((v) => !pinned.includes(v));
		const tail = none && !pinned.includes(null) && !rest.includes(null) ? [null] : [];
		const fits = (v: Primitive) =>
			format(control, v).toLowerCase().includes(needle) ||
			(!own && String(v).toLowerCase().includes(needle));
		return [...pinned, ...rest, ...tail].filter((v) => (v !== null || none) && fits(v));
	}, [read.values, pinned, needle, format, control, own]);
	return { shown, pending: query !== searched || read.loading, read };
}

function ValueFoot({
	count,
	searching,
	onClear,
}: {
	count: number;
	searching: boolean;
	onClear: () => void;
}) {
	const words = useWords();
	const said = searching ? words.searching : count === 0 ? words.anyValue : words.selected(count);
	return (
		<div className="dd-fb-foot" role="status">
			<span>{said}</span>
			{count === 0 ? null : (
				<button type="button" className="dd-fb-link" onClick={onClear}>
					{words.clear}
				</button>
			)}
		</div>
	);
}

/** An empty list: still searching, nothing matches, or the values could not be read (with Retry). */
function ValuesEmpty({
	failed,
	retry,
	pending,
	label,
	query,
}: {
	failed: boolean;
	retry: () => void;
	pending: boolean;
	label: string;
	query: string;
}) {
	const words = useWords();
	if (!failed) return <>{pending ? words.searching : words.noMatch(label, query)}</>;
	return (
		<div className="dd-fb-empty" role="alert">
			{words.valuesFailed}{" "}
			<button type="button" className="dd-fb-link" onClick={retry}>
				{words.retry}
			</button>
		</div>
	);
}

function ValueRow({ control, value }: { control: Control; value: Primitive }) {
	const format = useFormat();
	return (
		<>
			<Mark control={control} value={value} />
			<span className="dd-fb-option-text">{format(control, value)}</span>
		</>
	);
}

/** The list's rows: each value with its mark, checked when chosen. */
function optionsOf(
	control: FilterControl,
	shown: readonly Primitive[],
	chosen: readonly Primitive[],
	onToggle: (value: Primitive) => void,
) {
	return shown.map((v) => ({
		id: String(v),
		selected: chosen.includes(v),
		onPick: () => onToggle(v),
		content: <ValueRow control={control} value={v} />,
	}));
}

/** A searchable checklist of a control's values: its own list, or values searched on the server. */
export function ValueList({
	control,
	pick,
	onToggle,
	onClear,
	onBack,
	before,
}: {
	control: FilterControl;
	pick: ValuePick | undefined;
	onToggle: (value: Primitive) => void;
	onClear: () => void;
	onBack?: () => void;
	before?: ReactNode;
}) {
	const words = useWords();
	const chosen = chosenOf(pick);
	const [query, setQuery] = useState("");
	const { shown, pending, read } = useShownValues(control, chosen, query);
	const options = optionsOf(control, shown, chosen, onToggle);
	return (
		<div className="dd-fb-values">
			<Combobox
				label={words.search(control.label)}
				placeholder={words.search(control.label)}
				query={query}
				onQuery={setQuery}
				multiselect
				busy={pending}
				{...(onBack === undefined ? {} : { onBack })}
				before={before}
				empty={
					<ValuesEmpty
						failed={read.failed}
						retry={read.retry}
						pending={pending}
						label={control.label}
						query={query}
					/>
				}
				options={options}
			/>
			<ValueFoot count={chosen.length} searching={pending && shown.length > 0} onClear={onClear} />
		</div>
	);
}
