import type { Control } from "@derive-to/dashboards-core";
import { rangeOf, useBar, useWords } from "./context";

// What a date control says of the dashboard's dates, wherever the bar draws it: a chip on a
// wide screen, a pill in the phone's row, a row in the phone's sheet. One rule, so the dates
// are said at every width.

/** In place of dates not known yet: the tiles' answers are on their way. */
const WAITING = "…";

/** What a date control with no pick says: the dates most tiles cover, a mark while they are not known, or that there are none. */
function unpicked(dates: string | null | undefined, none: string): string {
	if (dates === null) return WAITING;
	return dates ?? none;
}

/**
 * What a control says, given its pick in words (`said`). A date control says the dashboard's
 * dates (`span`): in place of a pick when there is none, and beside one that names no dates
 * itself ("Last 30 days"). A pick of dates says them already; while the dates are not known yet
 * a pick stands alone. Any other control says its pick, and nothing with none.
 */
export function useDates(control: Control, said: string | undefined) {
	const { picks, span } = useBar();
	const words = useWords();
	if (control.kind !== "date_range") return { text: said, beside: undefined };
	if (said === undefined) return { text: unpicked(span, words.widgetDates), beside: undefined };
	const range = rangeOf(picks, control.id);
	const relative = range !== undefined && "last" in range;
	return { text: said, beside: relative ? (span ?? undefined) : undefined };
}

/** A control's pick and the dates beside it as one sentence, for a name read aloud. */
export const datesSentence = (said: { text: string | undefined; beside: string | undefined }) =>
	[said.text, said.beside].filter((part) => part !== undefined).join(", ");
