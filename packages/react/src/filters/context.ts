import type { Control, DateRange, Primitive } from "@derive-to/dashboards-core";
import { type ComponentType, createContext, useContext } from "react";
import { useDashboards } from "../context";
import { defaultFormat, type Fields, rangeLabel } from "./logic";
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
	renderMark?: (control: Control, value: Primitive) => React.ReactNode;
	/** A value as words; return undefined to keep the default ("None", yes or no, a capital first). */
	formatValue?: (control: Control, value: Primitive) => string | undefined;
	/** How many unset filters show as chips before the rest wait in the Filter menu. Default 4. */
	pinned?: number;
};

export type BarState = {
	fields: Fields;
	options: FilterBarOptions;
	timezone?: string | undefined;
};

export const BarContext = createContext<BarState>({ fields: {}, options: {} });

export function useBar() {
	return useContext(BarContext);
}

/** The bar's words: English, with any the host passed as `messages.filterBar`. */
export function useWords(): FilterWords {
	const { messages } = useDashboards();
	const own = messages.filterBar;
	return own === undefined ? ENGLISH_FILTERS : { ...ENGLISH_FILTERS, ...own };
}

/** A value as words: the host's, else the default. */
export function useFormat(): (control: Control, value: Primitive) => string {
	const { options } = useBar();
	const own = options.formatValue;
	return own === undefined
		? defaultFormat
		: (control, value) => own(control, value) ?? defaultFormat(control, value);
}

/** A date range as words: a preset in the host's `messages.range`, days and times as dates. */
export function useRangeText(): (range: DateRange) => string {
	const { messages } = useDashboards();
	return (range) => ("from" in range ? rangeLabel(range) : messages.range(range));
}
