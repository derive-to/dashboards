import type { Control, Primitive } from "@derive-to/dashboards-core";
import { useState } from "react";
import { Icon } from "./chip";
import { useBar, useFormat, useRangeText, useSummary, useWords } from "./context";
import { Combobox, type Option } from "./listbox";
import { type DateControl, type FilterControl, isNumber } from "./logic";
import { matchingFields, type Suggestion, suggest, suggestionPick } from "./suggest";
import { Mark } from "./values";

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

export type Known = Readonly<Record<string, readonly Primitive[]>>;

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
	const found = suggest({ filters: textFilters, date, known, query, format, dateText: rangeText });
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
		...matchingFields(controls, query).map((c) => ({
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

export function MenuSearch({
	controls,
	known,
	steps,
}: {
	controls: readonly Control[];
	known: Known;
	steps: Steps;
}) {
	const words = useWords();
	const [query, setQuery] = useState("");
	const options = useMenuOptions(controls, query, known, steps);
	return (
		<>
			<Combobox
				label={words.filter}
				placeholder={words.menuPlaceholder}
				query={query}
				onQuery={setQuery}
				options={options}
				empty={words.menuNoMatch}
			/>
			<Keys />
		</>
	);
}
