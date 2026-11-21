import type { Control } from "@derive-to/dashboards-core";
import { rangeOf, useBar, useWords } from "./context";

// What a date control says of the dashboard's dates, wherever the bar draws it: a chip on a
// wide screen, a pill in the phone's row, a row in the phone's sheet. One rule, so the dates
// are said at every width.

/** In place of dates not known yet, to the eye: the tiles' answers are on their way. */
const WAITING = "…";

/** What a control says: to the eye its pick and what goes beside it, and the two as one sentence to the ear. */
type Said = { text: string | undefined; beside: string | undefined; spoken: string };

/** What is seen and what is heard in place of the dashboard's dates: a mark and a word while they are not known. */
const datesOf = (span: string | null | undefined, loading: string) =>
	span === null ? { seen: WAITING, heard: loading } : { seen: span, heard: span };

type Words = ReturnType<typeof useWords>;

/**
 * What a date control with no pick says: the dashboard's dates, or that each widget has its
 * own. To the ear the dates shown are said as shown ("showing Aug 23 to Nov 20"), not as a
 * pick, which would read the same.
 */
function unpicked(span: string | null | undefined, words: Words): Said {
	const dates = datesOf(span, words.datesLoading);
	const heard = typeof span === "string" ? words.datesShowing(span) : dates.heard;
	const none = words.widgetDates;
	return { text: dates.seen ?? none, beside: undefined, spoken: heard ?? none };
}

/**
 * What a control says, given its pick in words (`said`). A date control says the dashboard's
 * dates (`span`): in place of a pick when there is none, and beside one that names no dates
 * itself ("Last 30 days"). A pick of dates says them already. While the dates are not known
 * yet (the tiles' answers are on their way) it says so where the dates will be: a mark to the
 * eye, a word to the ear. Any other control says its pick, and nothing with none.
 */
export function useDates(control: Control, said: string | undefined): Said {
	const { picks, span } = useBar();
	const words = useWords();
	if (control.kind !== "date_range") return { text: said, beside: undefined, spoken: said ?? "" };
	if (said === undefined) return unpicked(span, words);
	const dates = datesOf(span, words.datesLoading);
	const range = rangeOf(picks, control.id);
	if (range === undefined || !("last" in range) || dates.seen === undefined)
		return { text: said, beside: undefined, spoken: said };
	return { text: said, beside: dates.seen, spoken: `${said}, ${dates.heard ?? ""}` };
}
