import { isDateRange, type Picks, type TileResult } from "@derive-to/dashboards-core";
import { useState } from "react";
import { formatPeriod } from "./format-time";
import type { Messages } from "./messages";
import { sharedSpan, spanKey } from "./Tile";

// The dates a dashboard says it is showing: the span most of its tiles cover, from the answers
// to the picks as they are now.

type Results = ReadonlyMap<string, TileResult>;

/** A dashboard's tiles: their answers, and the tiles still waiting for the answer to the picks as they are. */
type Tiles = { results: Results; pending: ReadonlySet<string> };

/** The answer of a tile that covers the span most tiles do; none when the tiles share none. */
export function sharedAnswer(results: Results): TileResult | undefined {
	const shared = sharedSpan(results);
	return shared === undefined
		? undefined
		: [...results.values()].find((result) => spanKey(result) === shared);
}

/**
 * The dates most tiles cover, as the date control says them ("Aug 23 to Nov 20"). A tile still
 * waiting holds its last answer, which is of the picks before, so only the tiles that have
 * answered say. Undefined when they share none. Null while a tile that could say is still
 * waiting: the control then says neither the dates of the picks before nor that there are none.
 */
export function datesShown(
	tiles: Tiles,
	format: { locale?: string | undefined; messages: Messages },
): string | null | undefined {
	const answered = new Map([...tiles.results].filter(([widget]) => !tiles.pending.has(widget)));
	const one = sharedAnswer(answered);
	const range = one === undefined || "error" in one ? undefined : one.receipt.range;
	if (one === undefined || "error" in one || range === undefined)
		return tiles.pending.size > 0 ? null : undefined;
	return formatPeriod(range, format, one.receipt.calendar.timezone);
}

/** What the dates shown are the dates of: the tab, and the dates the viewer picked. */
export const datesKey = (tab: string, picks: Picks): string =>
	JSON.stringify([tab, Object.entries(picks).filter(([, pick]) => isDateRange(pick))]);

/**
 * The dates shown, kept while the tiles wait for the answer to a pick that does not change
 * them. A filter's pick sends every tile for a new answer, of the same dates: the control goes
 * on saying them. Another tab, or other dates picked, is another question (`key`): its dates
 * are not known until its tiles answer.
 */
export function useDatesKept(dates: string | null | undefined, key: string) {
	const [kept, setKept] = useState({ key, dates });
	if (dates === null) return kept.key === key ? kept.dates : null;
	if (kept.key !== key || kept.dates !== dates) setKept({ key, dates });
	return dates;
}
