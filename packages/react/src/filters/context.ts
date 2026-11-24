import {
	type Control,
	type DateRange,
	isDateRange,
	isValuePick,
	type Picks,
	type Primitive,
} from "@derive-to/dashboards-core";
import { type ComponentType, createContext, type ReactNode, useContext } from "react";
import { useDashboards } from "../context";
import { rangeLabel } from "./days";
import {
	chosenOf,
	defaultFormat,
	type Fields,
	isNumber,
	listText,
	pickOpWord,
	type ValuePick,
} from "./logic";
import { numberText } from "./numbers";
import { ENGLISH_FILTERS, type FilterWords } from "./words";

/** An icon: any component taking a className, such as one from lucide-react. */
export type FilterIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** What a host may add to the filter bar. Everything else comes from the model. */
export type FilterBarOptions = {
	/** An icon per control id. None by default. */
	icons?: Readonly<Record<string, FilterIcon>>;
	/**
	 * Drawn before a value in lists and chips, such as a person's avatar. Return undefined to keep
	 * the default: a dot in the value's tone from the model.
	 */
	renderMark?: (control: Control, value: Primitive) => ReactNode;
	/** A value as words; return undefined to keep the default ("None", booleans as words, text as stored). */
	formatValue?: (control: Control, value: Primitive) => string | undefined;
	/** How many unset filters show as chips before the rest wait in the Filter menu. Default 4. */
	pinned?: number;
	/**
	 * Whether the bar takes its two keys: F opens the Filter menu and Shift+F removes the last
	 * filter, anywhere on the page but in a field. On by default. A page with keys of its own
	 * turns them off, and the Filter button then shows no key.
	 */
	shortcuts?: boolean;
	/**
	 * Whether a day after today can be picked in the calendar. Off by default: a dashboard of what
	 * happened has nothing there, and a range that runs into next month reads as a chart that
	 * broke. A dashboard of what is planned (renewals, bookings) turns it on.
	 */
	futureDays?: boolean;
};

/** Sets one control's pick; undefined removes it. */
export type SetPick = (id: string, pick: Picks[string] | undefined) => void;

/** What every part of the bar reads: the fields, the host's options, and the picks. */
export type BarState = {
	fields: Fields;
	options: FilterBarOptions;
	timezone?: string | undefined;
	/** The dates most tiles cover, as text, for the date control to say; null while not known yet. */
	span?: string | null | undefined;
	/** Those dates in words, when they are counted back from now ("Last 13 weeks"). */
	period?: string | undefined;
	picks: Picks;
	setPick: SetPick;
	/** By control id: the labels of a labelled field's values (ids), as far as they were read. */
	labels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

export const BarContext = createContext<BarState>({
	fields: {},
	options: {},
	picks: {},
	setPick: () => {},
});

export function useBar() {
	return useContext(BarContext);
}

export const valuePickOf = (picks: Picks, id: string): ValuePick | undefined => {
	const pick = picks[id];
	return isValuePick(pick) ? pick : undefined;
};
export const rangeOf = (picks: Picks, id: string): DateRange | undefined => {
	const pick = picks[id];
	return pick !== undefined && isDateRange(pick) ? pick : undefined;
};

/** The bar's words: English, with any the host passed as `messages.filterBar`. */
export function useWords(): FilterWords {
	const { messages } = useDashboards();
	const own = messages.filterBar;
	return own === undefined ? ENGLISH_FILTERS : { ...ENGLISH_FILTERS, ...own };
}

/** The locale dates are written in: the provider's, else the viewer's. */
export function useLocale(): string | undefined {
	return useDashboards().locale;
}

/** A value as words: the host's `formatValue`, else None, Yes or No in the bar's words, else the default. */
export function useFormat(): (control: Control, value: Primitive) => string {
	const { options, labels } = useBar();
	const words = useWords();
	const own = options.formatValue;
	const base = (control: Control, value: Primitive) => {
		if (value === null) return words.none;
		if (typeof value === "boolean") return value ? words.yes : words.no;
		const label = typeof value === "string" ? labels?.[control.id]?.[value] : undefined;
		const empty = value === "" ? words.emptyText : undefined;
		return typeof label === "string" ? label : (empty ?? defaultFormat(control, value));
	};
	return own === undefined ? base : (control, value) => own(control, value) ?? base(control, value);
}

/** A date range as words: a preset in the host's `messages.range`, days and times as dates. */
export function useRangeText(): (range: DateRange) => string {
	const { messages, locale } = useDashboards();
	return (range) => ("from" in range ? rangeLabel(range, locale) : messages.range(range));
}

/** A pick's operator in the host's words; `negative` names the other choice. */
export function useOpText(): (pick: ValuePick, negative?: boolean) => string {
	const words = useWords();
	return (pick, negative) => words[pickOpWord(pick, negative)];
}

/** What a control's pick says, in words ("is any of Review, Done", "2–8 h", "Last 7 days"). */
export function useSummary(): (control: Control) => string | undefined {
	const { fields, picks } = useBar();
	const format = useFormat();
	const rangeText = useRangeText();
	const opText = useOpText();
	return (control) => {
		if (control.kind === "date_range") {
			const r = rangeOf(picks, control.id);
			return r === undefined ? undefined : rangeText(r);
		}
		const pick = control.kind === "filter" ? valuePickOf(picks, control.id) : undefined;
		if (pick === undefined || control.kind !== "filter") return;
		if (isNumber(control, fields)) return numberText(pick, fields[control.id]?.unit ?? "");
		return `${opText(pick)} ${listText(control, chosenOf(pick), format)}`;
	};
}
