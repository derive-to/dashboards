import type { Control, Primitive } from "@derive-to/dashboards-core";
import { type ReactNode, useMemo, useState } from "react";
import { BarContext, useBar, useFormat, useWords } from "./context";
import { useControlValues, useDebounced, type ValuesState } from "./hooks";
import { Combobox } from "./listbox";
import {
	chosenOf,
	type FilterControl,
	isNegative,
	offersNone,
	takesMany,
	type ValuePick,
} from "./logic";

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
			(read.labels?.[String(v)] ?? "").toLowerCase().includes(needle) ||
			(!own && String(v).toLowerCase().includes(needle));
		return [...pinned, ...rest, ...tail].filter((v) => (v !== null || none) && fits(v));
	}, [read.values, read.labels, pinned, needle, format, control, own]);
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

/**
 * The values could not be read: said beside whatever the list still shows, with Retry. Where
 * the viewer is signed out there is no Retry, which could never pass: the line says to sign in.
 */
function ValuesFailed({ read }: { read: Pick<ValuesState, "signedOut" | "retry"> }) {
	const words = useWords();
	return (
		<div className="dd-fb-foot dd-fb-error" role="alert">
			<span>{read.signedOut ? words.valuesSignedOut : words.valuesFailed}</span>
			{read.signedOut ? null : (
				<button type="button" className="dd-fb-link" onClick={read.retry}>
					{words.retry}
				</button>
			)}
		</div>
	);
}

/**
 * What an empty list says: that it is still searching; that nothing matches what was typed;
 * that there are no values, where nothing was typed; and nothing where the read failed, since
 * the line under the list says why it is empty.
 */
function emptyWords(words: ReturnType<typeof useWords>, list: Empty): string | null {
	if (list.pending) return words.searching;
	if (list.failed) return null;
	return list.query.trim() === "" ? words.noValues : words.noMatch(list.label, list.query);
}

type Empty = { pending: boolean; failed: boolean; label: string; query: string };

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
		onPick: () => {
			onToggle(v);
		},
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
	const bar = useBar();
	// The list's own labels join those the bar knows, so each row says a name, never an id.
	const named = useMemo(
		() =>
			read.labels === undefined
				? bar
				: {
						...bar,
						labels: {
							...bar.labels,
							[control.id]: { ...bar.labels?.[control.id], ...read.labels },
						},
					},
		[bar, read.labels, control.id],
	);
	return (
		<BarContext.Provider value={named}>
			<div className="dd-fb-values">
				<Combobox
					label={words.search(control.label)}
					placeholder={words.search(control.label)}
					query={query}
					onQuery={setQuery}
					multiselect={takesMany(control, pick !== undefined && isNegative(pick.op))}
					busy={pending}
					{...(onBack === undefined ? {} : { onBack })}
					before={before}
					empty={emptyWords(words, { pending, failed: read.failed, label: control.label, query })}
					options={options}
				/>
				{read.failed ? <ValuesFailed read={read} /> : null}
				<ValueFoot
					count={chosen.length}
					searching={pending && shown.length > 0}
					onClear={onClear}
				/>
			</div>
		</BarContext.Provider>
	);
}
