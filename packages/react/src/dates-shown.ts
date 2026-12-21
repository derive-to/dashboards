import { isDateRange, type Picks, type TileResult } from "@derive-to/dashboards-core";
import { useState } from "react";
import { formatPeriod } from "./format-time";
import type { Messages } from "./messages";
import type { Stale } from "./tile-store";

// The dates a dashboard says it is showing: the span most of its tiles cover, from the answers
// to the picks as they are now. The one owner of that rule: which tiles count, what most is.

type Results = ReadonlyMap<string, TileResult>;

/** Whether a tile's answer was read: not refused, and not one the viewer may not see. */
export const wasRead = (
	result: TileResult,
): result is Exclude<TileResult, { error: unknown }> & { unreadable?: never } =>
	!("error" in result) && result.unreadable !== true;

/** The time a tile's answer covers, as a key two tiles share when they cover the same days. */
export const spanKey = (result: TileResult | undefined): string | undefined => {
	if (result === undefined || "error" in result) return undefined;
	const range = result.receipt.range;
	return range === undefined ? undefined : `${range.from}|${range.to}`;
};

/** What most tiles cover when most read every date: lifetime figures, which cover no range. */
export const EVERY_DATE = "every date";

/**
 * The span most of the tiles cover: more than half of the tiles that read their data. The
 * dashboard says it once and the tiles that cover it leave it out. It is a range's key
 * (`spanKey`), or `EVERY_DATE` when most read every date: a page of lifetime figures shows all
 * time, and says so. None when the tiles disagree. Tiles still `waiting` for their answer count
 * against it, since any of them may cover other dates: a span is most tiles' only once it would
 * stay so whatever they answer.
 */
export function sharedSpan(results: Results, waiting = 0): string | undefined {
	const counts = new Map<string, number>();
	let read = waiting;
	for (const result of results.values()) {
		if (!wasRead(result)) continue;
		read += 1;
		const key = spanKey(result) ?? EVERY_DATE;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	const [top] = [...counts].toSorted((a, b) => b[1] - a[1]);
	return top !== undefined && top[1] * 2 > read ? top[0] : undefined;
}

/**
 * A dashboard's tiles: their answers, the tiles still waiting for an answer to the picks as they
 * are (one that shows a remembered answer to them has its dates to say), and those that show an
 * earlier one because that answer did not come.
 */
type Tiles = {
	results: Results;
	waiting: ReadonlySet<string>;
	notUpdated: ReadonlyMap<string, Stale>;
};

/**
 * The span the grid's tiles leave out, said once for them. A tile that shows an earlier answer
 * says its own dates beside tiles that are up to date; where none is, they share the one the
 * dashboard says (`said`), and each says it where the dashboard cannot.
 */
export function gridSpan(
	results: Results,
	a: { notUpdated: Tiles["notUpdated"]; said: boolean },
): string | undefined {
	const updated = new Map([...results].filter(([widget]) => !a.notUpdated.has(widget)));
	if (updated.size > 0) return sharedSpan(updated);
	return a.said ? sharedSpan(results) : undefined;
}

/** The answer of a tile that covers the span most tiles do; none when the tiles share none. */
function sharedAnswer(results: Results, waiting = 0) {
	const shared = sharedSpan(results, waiting);
	const read = [...results.values()].flatMap((result) => (wasRead(result) ? [result] : []));
	// With no span shared, no tile's key is it.
	return read.find((result) => (spanKey(result) ?? EVERY_DATE) === shared);
}

/**
 * The answer that says the dates most tiles cover. A tile still waiting holds its last answer,
 * which is of the picks before, so only the tiles that have answered say, and they say once
 * they are most of the tiles whatever the rest answer: the first tile to answer does not speak
 * for a dashboard of five. Undefined when the tiles share none. Null while a tile that could
 * say is still waiting, or shows an answer to the picks before: its dates are not these picks'.
 */
function sayingOf(tiles: Tiles) {
	const unknown = (widget: string) => tiles.waiting.has(widget) || tiles.notUpdated.has(widget);
	const answered = new Map([...tiles.results].filter(([widget]) => !unknown(widget)));
	const one = sharedAnswer(answered, tiles.waiting.size);
	if (one !== undefined) return one;
	return tiles.waiting.size > 0 || (tiles.notUpdated.size > 0 && answered.size === 0)
		? null
		: undefined;
}

/**
 * The dates most tiles cover, as the date control says them ("Aug 23 to Nov 20", or "All time"
 * where most read every date). Undefined when the tiles share none. Null while a tile that
 * could say is still waiting: the control then says neither the dates of the picks before nor
 * that there are none.
 */
export function datesShown(
	tiles: Tiles,
	format: { locale?: string | undefined; messages: Messages },
): string | null | undefined {
	const one = sayingOf(tiles);
	if (one === undefined || one === null) return one;
	const range = one.receipt.range;
	if (range === undefined) return format.messages.tileAllTime;
	return formatPeriod(range, format, one.receipt.calendar.timezone);
}

/**
 * A widget whose answer covers the dates most tiles do: the one the dates shown are read from,
 * so what its query asks for ("the last 13 weeks") names them. Undefined when the tiles share
 * no dates, null while that is not known yet, as `datesShown`.
 */
export function sharedWidget(tiles: Tiles): string | null | undefined {
	const one = sayingOf(tiles);
	if (one === undefined || one === null) return one;
	// An all-time answer has no relative period to name, even if its query requested one.
	return one.receipt.range === undefined ? undefined : one.widgetId;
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
