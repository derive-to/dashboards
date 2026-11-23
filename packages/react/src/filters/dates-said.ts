import type { Control } from "@derive-to/dashboards-core";
import { useDashboards } from "../context";
import { rangeOf, useBar, useWords } from "./context";

// What a date control says of the dashboard's dates, wherever the bar draws it: a chip on a
// wide screen, a pill in the phone's row, a row in the phone's sheet. One rule, so the dates
// are said at every width.

/** In place of dates not known yet, to the eye: the tiles' answers are on their way. */
const WAITING = "…";

/**
 * What a control says: to the eye its pick and what goes beside it, and the two as one sentence
 * to the ear. `dates` is set when what it says is dates, which need no field's name before
 * them: "Last 13 weeks Aug 17 to Nov 15" reads alone, where "Each widget's own" does not.
 */
type Said = {
	text: string | undefined;
	beside: string | undefined;
	spoken: string;
	dates?: true;
};

/** What is seen and what is heard in place of the dashboard's dates: a mark and a word while they are not known. */
const datesOf = (span: string | null | undefined, loading: string) =>
	span === null ? { seen: WAITING, heard: loading } : { seen: span, heard: span };

type Words = ReturnType<typeof useWords>;

/**
 * What a date control with no pick says: the dashboard's dates, or that each widget has its
 * own. Dates counted back from now are named first (`period`, "Last 13 weeks") with the dates
 * beside them, as a pick of the same kind reads. To the ear the dates shown are said as shown
 * ("showing Aug 23 to Nov 20"), not as a pick, which would read the same.
 */
function unpicked(
	at: { span: string | null | undefined; period: string | undefined },
	words: Words,
): Said {
	const dates = datesOf(at.span, words.datesLoading);
	const heard = typeof at.span === "string" ? words.datesShowing(at.span) : dates.heard;
	const none = words.widgetDates;
	if (at.period !== undefined && typeof at.span === "string")
		return {
			text: at.period,
			beside: at.span,
			spoken: `${at.period}, ${heard ?? ""}`,
			dates: true,
		};
	if (dates.seen === undefined) return { text: none, beside: undefined, spoken: heard ?? none };
	return { text: dates.seen, beside: undefined, spoken: heard ?? none, dates: true };
}

/**
 * What a control says, given its pick in words (`said`). A date control says the dashboard's
 * dates (`span`): in place of a pick when there is none, and beside one that names no dates
 * itself ("Last 30 days"). A pick of dates says them already. While the dates are not known
 * yet (the tiles' answers are on their way) it says so where the dates will be: a mark to the
 * eye, a word to the ear. Any other control says its pick, and nothing with none.
 */
export function useDates(control: Control, said: string | undefined): Said {
	const { picks, span, period } = useBar();
	const words = useWords();
	const { messages } = useDashboards();
	if (control.kind !== "date_range") return { text: said, beside: undefined, spoken: said ?? "" };
	if (said === undefined) return unpicked({ span, period }, words);
	const dates = datesOf(span, words.datesLoading);
	const range = rangeOf(picks, control.id);
	// Beside a pick ("Last 7 days") only dates: tiles that read every date are not the pick's.
	if (
		range === undefined ||
		!("last" in range) ||
		dates.seen === undefined ||
		span === messages.tileAllTime
	)
		return { text: said, beside: undefined, spoken: said, dates: true };
	return { text: said, beside: dates.seen, spoken: `${said}, ${dates.heard ?? ""}`, dates: true };
}
