import type { Control, Primitive } from "@derive-to/dashboards-core";
import { useCallback, useEffect, useState } from "react";
import { Icon } from "./chip";
import { useBar, useFormat, useRangeText, useSummary, useWords } from "./context";
import { useControlValues, useDebounced } from "./hooks";
import { Combobox, type Option } from "./listbox";
import { type DateControl, type FilterControl, isNumber } from "./logic";
import { type Grammar, matchingFields, type Suggestion, suggest, suggestionPick } from "./suggest";
import { Mark } from "./values";

/** Reads one control's values into the menu's suggestions. One per control, so hooks stay fixed. */
function Collect({
	control,
	query,
	onValues,
}: {
	control: FilterControl;
	query: string;
	onValues: OnValues;
}) {
	const { grammar } = useWords();
	const read = useControlValues(control, { search: searchTerm(control, query, grammar) });
	const { values, failed, signedOut, retry } = read;
	useEffect(() => {
		onValues(control.id, values, failed ? { retry, signedOut } : null);
	}, [control.id, values, failed, signedOut, retry, onValues]);
	return null;
}

/** Every text filter's values, read while the menu is open, for its typed suggestions. */
function Collectors({
	controls,
	query,
	onValues,
}: {
	controls: readonly Control[];
	query: string;
	onValues: OnValues;
}) {
	const { fields } = useBar();
	return controls
		.filter((c): c is FilterControl => c.kind === "filter" && !isNumber(c, fields))
		.map((c) => <Collect key={c.id} control={c} query={query} onValues={onValues} />);
}

/**
 * What to ask the server for a lookup while someone types: the longest typed word that is not
 * the field's name or grammar ("assignee not ada" asks Assignee for "ada"). Own lists need none.
 */
function searchTerm(control: FilterControl, query: string, grammar: Grammar): string {
	if (typeof control.values === "object") return "";
	const label = control.label.toLowerCase().split(/\s+/u);
	const rest = query
		.trim()
		.toLowerCase()
		.split(/\s+/u)
		.filter((w) => w !== "" && !grammar.not.includes(w) && !grammar.skip.includes(w))
		.filter((w) => !label.some((p) => p.startsWith(w)));
	return rest.reduce((a, w) => (w.length > a.length ? w : a), "");
}

/** The values each text filter has, as the menu reads them, for its typed suggestions. */
/** A read of one control's values that failed: how to ask again, and whether the viewer is signed out. */
type Failed = { retry: () => void; signedOut: boolean };

/** Hands one control's values to the menu, with its failure while its read fails. */
type OnValues = (id: string, values: readonly Primitive[], failed: Failed | null) => void;

function useKnown() {
	const [known, setKnown] = useState<Known>({});
	const [failed, setFailed] = useState<Readonly<Record<string, Failed>>>({});
	const onValues: OnValues = useCallback((id, values, retry) => {
		setKnown((k) =>
			JSON.stringify(k[id]) === JSON.stringify(values) ? k : { ...k, [id]: values },
		);
		setFailed((f) => {
			// The same failure as before, or still none: the same record, so nothing draws again.
			if (f[id]?.signedOut === retry?.signedOut) return f;
			const { [id]: _, ...rest } = f;
			return retry === null ? rest : { ...rest, [id]: retry };
		});
	}, []);
	return { known, failed: Object.values(failed), onValues };
}

/**
 * Some fields' values could not be read, so suggestions may be missing: say so, with Retry.
 * Where the viewer is signed out the line says to sign in, with no Retry that could never pass.
 */
function MenuFailed({ failed }: { failed: readonly Failed[] }) {
	const words = useWords();
	if (failed.length === 0) return null;
	const signedOut = failed.some((one) => one.signedOut);
	return (
		<div className="dd-fb-foot dd-fb-error" role="alert">
			<span>{signedOut ? words.valuesSignedOut : words.valuesFailed}</span>
			{signedOut ? null : (
				<button
					type="button"
					className="dd-fb-link"
					onClick={() => {
						for (const one of failed) one.retry();
					}}
				>
					{words.retry}
				</button>
			)}
		</div>
	);
}

function SuggestionRow({ s }: { s: Suggestion }) {
	const words = useWords();
	const format = useFormat();
	const rangeText = useRangeText();
	return (
		<>
			<Icon control={s.control} />
			<span className="dd-fb-quiet">{s.control.label}</span>
			{s.kind === "date" ? (
				<span className="dd-fb-option-text">{rangeText(s.range)}</span>
			) : (
				<>
					<span className="dd-fb-quiet">{s.negative ? words.isNotWord : words.isWord}</span>
					<Mark control={s.control} value={s.value} />
					<span className="dd-fb-option-text">{format(s.control, s.value)}</span>
				</>
			)}
		</>
	);
}

function FieldRow({ control }: { control: Control }) {
	const said = useSummary()(control);
	return (
		<>
			<Icon control={control} />
			<span className="dd-fb-option-text">{control.label}</span>
			{said === undefined ? null : <span className="dd-fb-quiet dd-fb-end">{said}</span>}
		</>
	);
}

type Known = Readonly<Record<string, readonly Primitive[]>>;

/**
 * The fields the menu lists. Before anything is typed, not the dates: they have a control of
 * their own right beside the menu, and listed here they read as one more filter to add. Typed
 * for ("per", "last 90"), they are found as any field is.
 */
function offeredFields(controls: readonly Control[], query: string, dates: readonly string[]) {
	const found = matchingFields(controls, query, dates);
	return query.trim() === "" ? found.filter((c) => c.kind !== "date_range") : found;
}

/** The menu's first step: typed suggestions, then the fields that match. */
function useMenuOptions(
	controls: readonly Control[],
	query: string,
	known: Known,
	steps: Steps,
): Option[] {
	const words = useWords();
	const format = useFormat();
	const rangeText = useRangeText();
	const { fields, picks, setPick } = useBar();
	const filters = controls.filter((c): c is FilterControl => c.kind === "filter");
	const date = controls.find((c): c is DateControl => c.kind === "date_range");
	const textFilters = filters.filter((c) => !isNumber(c, fields));
	const grammar = words.grammar;
	const found = suggest({
		filters: textFilters,
		date,
		known,
		query,
		format,
		dateText: rangeText,
		grammar,
	});
	return [
		...found.map((s) => ({
			id:
				s.kind === "date"
					? `date:${JSON.stringify(s.range)}`
					: `${s.control.id}:${String(s.value)}`,
			group: words.suggestions,
			onPick: () => {
				setPick(s.control.id, suggestionPick(s, picks));
				steps.close();
			},
			content: <SuggestionRow s={s} />,
		})),
		...offeredFields(controls, query, grammar.dates).map((c) => ({
			id: `field:${c.id}`,
			group: words.fields,
			onPick: () => {
				steps.go(c);
			},
			content: <FieldRow control={c} />,
		})),
	];
}

/** How the menu's steps move: into a field, back, closed, or on to the date chip's calendar. */
export type Steps = {
	go: (field: Control | null) => void;
	close: () => void;
	openChip: (id: string) => void;
};

function Keys() {
	const words = useWords();
	return (
		<div className="dd-fb-keys" aria-hidden>
			<span>
				<kbd>↵</kbd> {words.keys.pick}
			</span>
			<span>
				<kbd>⇧</kbd>
				<kbd>F</kbd> {words.keys.removeLast}
			</span>
			<span>
				<kbd>esc</kbd> {words.keys.close}
			</span>
		</div>
	);
}

export function MenuSearch({ controls, steps }: { controls: readonly Control[]; steps: Steps }) {
	const words = useWords();
	const [query, setQuery] = useState("");
	const { known, failed, onValues } = useKnown();
	const searched = useDebounced(query, 150);
	const options = useMenuOptions(controls, query, known, steps);
	return (
		<>
			<Collectors controls={controls} query={searched} onValues={onValues} />
			<Combobox
				label={words.filter}
				placeholder={words.menuPlaceholder}
				query={query}
				onQuery={setQuery}
				options={options}
				empty={words.menuNoMatch}
			/>
			<MenuFailed failed={failed} />
			<Keys />
		</>
	);
}
